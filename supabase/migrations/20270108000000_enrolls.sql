-- اشتراك جديد (تجريبي): المدرب بيطلب كود لطالب دفع تمن الكورس، والمدير أو المشرف يديله الكود، والطالب يتضاف لما الكود يتكتب صح

alter table public.extras drop constraint extras_name_check;
alter table public.extras add constraint extras_name_check check (name in ('bookings', 'quotes', 'tools', 'enrolls'));
insert into public.extras (name) values ('enrolls');

create table public.enrolls (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  phone text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  start_date date not null,
  trainer_id uuid references public.profiles on delete set null,
  notes text not null default '' check (char_length(notes) <= 2000),
  paid boolean not null default false check (paid), -- الطلب ما يتبعتش غير بعد الدفع
  asked_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles on delete set null,
  student uuid references public.students on delete set null
);
create index enrolls_open on public.enrolls (created_at) where done_at is null;
-- الكود في جدول لوحده عشان ما يوصلش لأي جهاز غير أجهزة المدير والمشرف
create table public.enroll_codes (
  enroll uuid primary key references public.enrolls on delete cascade,
  code text not null,
  tries integer not null default 0
);
alter table public.enrolls enable row level security;
alter table public.enroll_codes enable row level security;
create policy read on public.enrolls for select to authenticated using ((select public.is_member()));
create policy ask on public.enrolls for insert to authenticated with check ((select public.is_member()) and asked_by = (select auth.uid())
  and exists (select 1 from public.extras e where e.name = 'enrolls' and e.enabled));
create policy remove on public.enrolls for delete to authenticated
  using (done_at is null and (select public.is_member()) and (asked_by = (select auth.uid()) or (select public.can_oversee())));
create policy managers on public.enroll_codes for select to authenticated using ((select public.can_oversee()));
revoke all on public.enrolls, public.enroll_codes from anon, authenticated;
grant select, delete, insert (name, phone, start_date, trainer_id, notes, paid) on public.enrolls to authenticated;
grant select on public.enroll_codes to authenticated;
grant all on public.enrolls, public.enroll_codes to service_role;
alter publication supabase_realtime add table public.enrolls;

-- 6 أرقام من مولد عشوائي آمن
create function public.new_code() returns text
language sql volatile set search_path = '' as $$
  select lpad(((('x' || left(replace(gen_random_uuid()::text, '-', ''), 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
$$;
create function public.give_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.enroll_codes (enroll, code) values (new.id, public.new_code());
  return null;
end $$;
create trigger give_code after insert on public.enrolls for each row execute function public.give_code();

create function public.renew_code(what uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_oversee() then raise exception 'permission denied'; end if;
  update public.enroll_codes set code = public.new_code(), tries = 0 where enroll = what;
end $$;

-- 5 محاولات غلط ويقف لحد ما الإدارة تعمل كود جديد. والصح بيضيف الطالب ويتحرق
create function public.activate_course(what uuid, given text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.enrolls; c public.enroll_codes; made uuid;
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  select * into e from public.enrolls where id = what and done_at is null for update;
  if e.id is null or not (e.asked_by = auth.uid() or public.can_oversee()) then raise exception 'permission denied'; end if;
  select * into c from public.enroll_codes where enroll = what;
  if c.tries >= 5 then return jsonb_build_object('left', 0); end if;
  if c.code is distinct from btrim(given) then
    update public.enroll_codes set tries = tries + 1 where enroll = what;
    return jsonb_build_object('left', 4 - c.tries);
  end if;
  insert into public.students (name, phone, start_date, trainer_id, notes) values (btrim(e.name), e.phone, e.start_date, e.trainer_id, e.notes) returning id into made;
  update public.enrolls set done_at = now(), done_by = auth.uid(), student = made where id = what;
  delete from public.enroll_codes where enroll = what;
  return jsonb_build_object('student', made);
end $$;

revoke execute on function public.new_code(), public.give_code() from public, anon, authenticated;
revoke execute on function public.renew_code(uuid), public.activate_course(uuid, text) from public, anon;
grant execute on function public.renew_code(uuid), public.activate_course(uuid, text) to authenticated;

-- طول ما القسم مفتوح، الإضافة من غير كود للمدير والمشرف بس
drop policy add on public.students;
create policy add on public.students for insert to authenticated with check ((select public.can_oversee())
  or ((select public.is_member()) and not exists (select 1 from public.extras e where e.name = 'enrolls' and e.enabled)));
