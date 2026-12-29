-- متابعة لايف: مين شغال على إيه، الوصول والانصراف، لينك لصاحب العربية، ومخزن القطع

-- 1) الشغلانة اللي شغالين عليها دلوقتي: واحدة بس لكل واحد. وworked: مجموع ثواني الشغل الفعلي من غير وقت الوقوف
alter table public.tasks add column started_at timestamptz, add column worked integer not null default 0,
  add column fault text not null default '' check (char_length(fault) <= 60);
grant insert (fault), update (fault) on public.tasks to authenticated;

create or replace function public.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare lead boolean := auth.uid() is null or public.can_oversee(); sent public.tasks := new;
begin
  if tg_op = 'UPDATE' then
    if not lead then
      new := old;
      new.status := sent.status; new.report := sent.report; new.question := sent.question; new.seen_at := sent.seen_at; new.fault := sent.fault;
    end if;
    new.seen_at := case when new.assignee is distinct from old.assignee then null
      when old.seen_at is not null then old.seen_at when new.seen_at is not null then now() end;
    if new.answer <> '' and new.answer is distinct from old.answer then
      new.answered_by := auth.uid(); new.answered_at := now();
      if old.status = 'blocked' then new.status := 'todo'; end if;
    end if;
    if new.status = 'blocked' and old.status <> 'blocked' then
      new.asked_at := now(); new.answer := ''; new.answered_by := null; new.answered_at := null;
    end if;
    new.done_at := case when new.status = 'done' then coalesce(old.done_at, now()) end;
    -- المرة الواحدة بتتحسب 12 ساعة بالكتير، عشان اللي نسي يقفل ما يبوظش الوقت
    new.worked := case when new.assignee is distinct from old.assignee then 0
      when old.status = 'doing' and new.status <> 'doing' then old.worked + coalesce(greatest(1, least(43200, extract(epoch from now() - old.started_at)))::integer, 0) else old.worked end;
    new.started_at := case when new.status <> 'doing' then null
      when old.status = 'doing' and new.assignee is not distinct from old.assignee then old.started_at else now() end;
  else
    if not lead then
      new.report := ''; new.day := (now() at time zone 'Africa/Cairo')::date; new.hour := null;
    end if;
    new.answer := ''; new.seen_at := null;
    new.asked_at := case when new.status = 'blocked' then now() end;
    new.done_at := case when new.status = 'done' then now() end;
    new.started_at := case when new.status = 'doing' then now() end;
  end if;
  return new;
end $$;

-- اللي يبدأ شغلانة، اللي كان شغال عليها قبلها بترجع في الدور
create function public.one_at_a_time() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks set status = 'todo' where assignee = new.assignee and status = 'doing' and id <> new.id;
  return null;
end $$;
create trigger one_at_a_time after insert or update of status, assignee on public.tasks
  for each row when (new.status = 'doing' and new.assignee is not null) execute function public.one_at_a_time();

-- 2) الوصول والانصراف: الوقت من السيرفر، ومحدش يسجل لغيره ولا يعدل بعدين
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  who uuid not null references public.profiles on delete cascade,
  in_at timestamptz not null default now(),
  out_at timestamptz check (out_at >= in_at),
  forgot boolean not null default false
);
create index shifts_who on public.shifts (who, in_at desc);
create unique index shifts_open on public.shifts (who) where out_at is null and not forgot;
alter table public.shifts enable row level security;
create policy read on public.shifts for select to authenticated
  using ((select public.can_oversee()) or ((select public.is_member()) and who = (select auth.uid())));
revoke all on public.shifts from anon, authenticated;
grant select on public.shifts to authenticated;
grant all on public.shifts to service_role;
alter publication supabase_realtime add table public.shifts;

create function public.clock(arrive boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  -- اللي نسي يسجل انصراف: بعد 16 ساعة الوردية بتتقفل من غير وقت، ومش بنخمن مشي إمتى
  update public.shifts set forgot = true where who = me and out_at is null and not forgot and in_at < now() - interval '16 hours';
  if arrive then
    insert into public.shifts (who) values (me) on conflict do nothing;
  else
    update public.shifts set out_at = now() where who = me and out_at is null and not forgot;
    update public.tasks set status = 'todo' where assignee = me and status = 'doing';
  end if;
end $$;

-- 3) لينك صاحب العربية: من غير حساب، وبيبين نوع العربية وخطوتها بس
-- وبعد التسليم بيقيم الشغل من نفس اللينك مرة واحدة، والعربية بيتعملها ميعاد متابعة بعد شهر
alter table public.cars add column ready_at timestamptz, add column track uuid unique,
  add column rating smallint check (rating between 1 and 5), add column rating_note text not null default '' check (char_length(rating_note) <= 500), add column rated_at timestamptz,
  add column follow_on date, add column followed_at timestamptz, add column follow_note text not null default '' check (char_length(follow_note) <= 500);
grant update (ready_at, follow_on, followed_at, follow_note) on public.cars to authenticated;

create function public.plan_follow() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.delivered_on is null then
    new.follow_on := null; new.followed_at := null; new.follow_note := '';
  elsif new.follow_on is null and (tg_op = 'INSERT' or old.delivered_on is null) and new.delivered_on > (now() at time zone 'Africa/Cairo')::date - 30 then
    new.follow_on := new.delivered_on + 30;
  end if;
  return new;
end $$;
create trigger plan_follow before insert or update on public.cars for each row execute function public.plan_follow();

create function public.share_car(what uuid, share boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare code uuid;
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  update public.cars set track = case when share then coalesce(track, gen_random_uuid()) end where id = what returning track into code;
  return code;
end $$;

create function public.track_car(code uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('make', c.make, 'model', c.model, 'year', c.year, 'received_on', c.received_on, 'delivered_on', c.delivered_on, 'rating', c.rating,
    'step', case when c.delivered_on is not null then 3 when c.ready_at is not null then 2
      when exists (select 1 from public.tasks t where t.car = c.id and (t.seen_at is not null or t.status <> 'todo')) then 1 else 0 end)
  from public.cars c
  where c.track = code and (c.delivered_on is null or c.delivered_on > (now() at time zone 'Africa/Cairo')::date - 30);
$$;

create function public.rate_car(code uuid, stars integer, note text default '') returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.cars set rating = stars, rating_note = left(btrim(coalesce(note, '')), 500), rated_at = now()
  where track = code and rating is null and delivered_on > (now() at time zone 'Africa/Cairo')::date - 30;
  return found;
end $$;

-- 4) المخزن: الكمية ما بتتغيرش غير بحركة متسجل فيها مين وكام وعلى أنهي شغلانة
create table public.parts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null default 'part' check (kind in ('part', 'ecu', 'supply')),
  qty integer not null default 0 check (qty between 0 and 100000),
  low integer not null default 1 check (low between 0 and 100000),
  place text not null default '' check (char_length(place) <= 80),
  created_at timestamptz not null default now()
);
create table public.part_moves (
  id uuid primary key default gen_random_uuid(),
  part uuid not null references public.parts on delete cascade,
  change integer not null check (change <> 0),
  who uuid references public.profiles on delete set null,
  task uuid references public.tasks on delete set null,
  at timestamptz not null default now()
);
create index part_moves_part on public.part_moves (part, at desc);
create index part_moves_task on public.part_moves (task);
alter table public.parts enable row level security;
alter table public.part_moves enable row level security;
create policy read on public.parts for select to authenticated using ((select public.is_member()));
create policy add on public.parts for insert to authenticated with check ((select public.can_oversee()));
create policy edit on public.parts for update to authenticated using ((select public.can_oversee())) with check ((select public.can_oversee()));
create policy remove on public.parts for delete to authenticated using ((select public.can_oversee()));
create policy read on public.part_moves for select to authenticated using ((select public.is_member()));
revoke all on public.parts, public.part_moves from anon, authenticated;
grant select, delete, insert (name, kind, qty, low, place), update (name, kind, low, place) on public.parts to authenticated;
grant select on public.part_moves to authenticated;
grant all on public.parts, public.part_moves to service_role;
alter publication supabase_realtime add table public.parts, public.part_moves;

create function public.first_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.qty > 0 then insert into public.part_moves (part, change, who) values (new.id, new.qty, auth.uid()); end if;
  return null;
end $$;
create trigger first_stock after insert on public.parts for each row execute function public.first_stock();

-- الصرف لأي حد من الفريق، والإضافة للإدارة. ولو اتنين صرفوا في نفس اللحظة الرصيد ما ينزلش تحت الصفر
create function public.move_part(what uuid, by_qty integer, job uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare rest integer;
begin
  if not public.is_member() or (by_qty > 0 and not public.can_oversee()) then raise exception 'permission denied'; end if;
  if job is not null and not public.can_oversee() and not exists (select 1 from public.tasks where id = job and assignee = auth.uid()) then raise exception 'permission denied'; end if;
  update public.parts set qty = qty + by_qty where id = what and qty + by_qty >= 0 returning qty into rest;
  if rest is null then raise exception 'not enough'; end if;
  insert into public.part_moves (part, change, who, task) values (what, by_qty, auth.uid(), job);
  return rest;
end $$;

revoke execute on function public.one_at_a_time(), public.first_stock(), public.plan_follow() from public, anon, authenticated;
revoke execute on function public.clock(boolean), public.share_car(uuid, boolean), public.track_car(uuid), public.rate_car(uuid, integer, text), public.move_part(uuid, integer, uuid) from public, anon;
grant execute on function public.clock(boolean), public.share_car(uuid, boolean), public.move_part(uuid, integer, uuid) to authenticated;
grant execute on function public.track_car(uuid), public.rate_car(uuid, integer, text) to anon, authenticated;
