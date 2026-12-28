-- الجندي جراج: ملف لكل عربية، وكل شغلانة ممكن تتربط بعربية

create table public.cars (
  id uuid primary key default gen_random_uuid(),
  make text not null check (char_length(btrim(make)) between 2 and 60),
  model text not null default '' check (char_length(model) <= 60),
  year smallint check (year between 1950 and 2100),
  vin text not null default '' check (vin = '' or vin ~ '^[A-Z0-9]{5,20}$'),
  phone text not null default '' check (phone = '' or phone ~ '^\+?[0-9]{8,15}$'),
  faults text not null default '' check (char_length(faults) <= 4000),
  repairs text not null default '' check (char_length(repairs) <= 4000),
  cost numeric(10, 2) check (cost >= 0),
  received_on date not null,
  delivered_on date check (delivered_on >= received_on),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index cars_received on public.cars (received_on desc);

alter table public.tasks add column car uuid references public.cars on delete set null;
create index tasks_car on public.tasks (car);
grant insert (car), update (car) on public.tasks to authenticated;

create function public.log_car() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.cars;
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by') then return null; end if;
  if tg_op = 'DELETE' then c := old; else c := new; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(), btrim(c.make || ' ' || c.model),
    case tg_op when 'INSERT' then 'car_add' when 'DELETE' then 'car_delete' else
      case when old.delivered_on is null and new.delivered_on is not null then 'car_out' else 'car_edit' end end, '{}');
  return null;
end $$;
create trigger log after insert or update or delete on public.cars for each row execute function public.log_car();

-- زي ملفات الطلبة: الفريق كله يشوف ويسجل، والمسح للمدير بس
alter table public.cars enable row level security;
create policy read on public.cars for select to authenticated using ((select public.is_member()));
create policy add on public.cars for insert to authenticated with check ((select public.is_member()));
create policy edit on public.cars for update to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy remove on public.cars for delete to authenticated using ((select public.is_admin()));
revoke all on public.cars from anon, authenticated;
grant select, delete, insert (make, model, year, vin, phone, faults, repairs, cost, received_on, delivered_on),
  update (make, model, year, vin, phone, faults, repairs, cost, received_on, delivered_on) on public.cars to authenticated;
grant all on public.cars to service_role;
revoke execute on function public.log_car() from public, anon, authenticated;
alter publication supabase_realtime add table public.cars;
