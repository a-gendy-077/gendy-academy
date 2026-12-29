-- الحسابات: فلوس الكورسات والعربيات. المدير والمشرف بس يشوفوها، والمدرب يبعت مبلغ شغلانته من غير ما يقرا أي مبلغ

create table public.income (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('course', 'car')),
  course text check (course in ('ecu', 'keys', 'wiring', 'winols')),
  title text not null check (char_length(btrim(title)) between 2 and 130),
  amount numeric(10, 2) not null check (amount >= 0),
  car uuid references public.cars on delete set null deferrable initially deferred,
  task uuid unique references public.tasks on delete set null, -- لو الشغلانة اتمسحت المبلغ بيفضل
  day date not null default (now() at time zone 'Africa/Cairo')::date,
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  check ((source = 'course') = (course is not null))
);
create index income_day on public.income (day desc);
create index income_car on public.income (car);

alter table public.income enable row level security;
create policy managers on public.income for all to authenticated using ((select public.can_oversee())) with check ((select public.can_oversee()));
revoke all on public.income from anon, authenticated;
grant select, delete, insert (source, course, title, amount, car, task, day, note), update (course, title, amount, car, day, note) on public.income to authenticated;
grant all on public.income to service_role;
alter publication supabase_realtime add table public.income;

-- المدرب يكتب مبلغ شغلانته هو، وفي خلال يوم من ما خلصت. والمدير والمشرف في أي وقت
create function public.job_price(job uuid, price numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = job;
  if t.id is null or not coalesce(public.can_oversee() or (public.is_member() and t.assignee = auth.uid() and t.status = 'done' and t.done_at > now() - interval '1 day'), false) then
    raise exception 'permission denied';
  end if;
  if price is null or price < 0 or price >= 100000000 then raise exception 'invalid amount'; end if;
  insert into public.income (source, title, amount, car, task) values ('car', t.title, round(price, 2), t.car, t.id)
  on conflict (task) do update set amount = excluded.amount;
end $$;
revoke execute on function public.job_price(uuid, numeric) from public, anon;
grant execute on function public.job_price(uuid, numeric) to authenticated;

-- التكلفة ما بقتش تتخزن في ملف العربية اللي الفريق كله بيشوفه: أي نسخة قديمة مفتوحة تكتبها بتروح للحسابات
create function public.move_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cost < 0 then return new; end if; -- الشرط القديم بيرفضه
  if new.cost > 0 then
    insert into public.income (source, title, amount, car) values ('car', btrim(new.make || ' ' || new.model), new.cost, new.id);
  end if;
  new.cost := null;
  return new;
end $$;
revoke execute on function public.move_cost() from public, anon, authenticated;

alter table public.cars disable trigger log;
insert into public.income (source, title, amount, car, day, created_by)
  select 'car', btrim(make || ' ' || model), cost, id, coalesce(delivered_on, received_on), created_by from public.cars where cost > 0;
update public.cars set cost = null where cost is not null;
set constraints all immediate;
alter table public.cars enable trigger log;
create trigger move_cost before insert or update on public.cars for each row execute function public.move_cost();

create function public.log_income() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.amount = old.amount and new.title = old.title and new.day = old.day and new.course is not distinct from old.course then return null; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(),
    case tg_op when 'DELETE' then old.title else new.title end,
    case tg_op when 'INSERT' then 'income_add' when 'UPDATE' then 'income_edit' else 'income_delete' end,
    case tg_op when 'INSERT' then jsonb_build_object('amount', new.amount)
      when 'UPDATE' then jsonb_build_object('amount', new.amount, 'was', old.amount)
      else jsonb_build_object('amount', old.amount) end);
  return null;
end $$;
revoke execute on function public.log_income() from public, anon, authenticated;
create trigger log after insert or update or delete on public.income for each row execute function public.log_income();

-- عرض السعر فيه مبلغ، فبقى للمدير والمشرف. وصاحب العربية لسه بيشوف عرضه من اللينك بتاعه
drop policy read on public.quotes;
create policy read on public.quotes for select to authenticated using ((select public.can_oversee()));
