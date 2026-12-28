-- إدارة الأكاديمية: مصاريف ومهام ودور كل موظف. المتحكم فيها المدير والمشرف بس.

alter table public.profiles add column duty text not null default '' check (char_length(duty) <= 200);

-- مصاريف بس، مفيش دخل
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  amount numeric(10, 2) not null check (amount > 0),
  category text not null check (category in ('rent', 'salaries', 'bills', 'tools', 'parts', 'training', 'ads', 'other')),
  spent_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index expenses_day on public.expenses (spent_on desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  kind text not null check (kind in ('ecu', 'car', 'training', 'other')),
  subject text not null default '' check (char_length(subject) <= 120),
  notes text not null default '' check (char_length(notes) <= 2000),
  assignee uuid references public.profiles on delete set null,
  due date,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  report text not null default '' check (char_length(report) <= 2000),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index tasks_assignee on public.tasks (assignee);

-- الموظف يغير حالة مهمته ويكتب عمل إيه بس، وأي تعديل تاني منه بيتجاهل
create function public.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare s text; r text;
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null and not public.can_oversee() then
      s := new.status; r := new.report;
      new := old;
      new.status := s; new.report := r;
    end if;
    new.done_at := case when new.status = 'done' then coalesce(old.done_at, now()) end;
  else
    new.done_at := case when new.status = 'done' then now() end;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.tasks for each row execute function public.guard_task();

create function public.set_duty(who uuid, what text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_oversee() then raise exception 'permission denied'; end if;
  update public.profiles set duty = btrim(what) where id = who and (role <> 'admin' or public.is_admin());
end $$;

create function public.log_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by') then return null; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(),
    case tg_op when 'DELETE' then old.title else new.title end,
    case tg_op when 'INSERT' then 'expense_add' when 'UPDATE' then 'expense_edit' else 'expense_delete' end,
    case tg_op when 'INSERT' then jsonb_build_object('amount', new.amount)
      when 'UPDATE' then jsonb_build_object('amount', new.amount, 'was', old.amount)
      else jsonb_build_object('amount', old.amount) end);
  return null;
end $$;
create trigger log after insert or update or delete on public.expenses for each row execute function public.log_expense();

create function public.log_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(),
    case tg_op when 'DELETE' then old.title else new.title end,
    case tg_op when 'INSERT' then 'task_add' when 'UPDATE' then 'task_status' else 'task_delete' end,
    case tg_op when 'DELETE' then '{}'::jsonb else jsonb_build_object('status', new.status, 'assignee', new.assignee) end);
  return null;
end $$;
create trigger log after insert or update or delete on public.tasks for each row execute function public.log_task();

alter table public.expenses enable row level security;
alter table public.tasks enable row level security;
create policy managers on public.expenses for all to authenticated using ((select public.can_oversee())) with check ((select public.can_oversee()));
create policy managers on public.tasks for all to authenticated using ((select public.can_oversee())) with check ((select public.can_oversee()));
create policy mine on public.tasks for select to authenticated using ((select public.is_member()) and assignee = (select auth.uid()));
create policy work on public.tasks for update to authenticated
  using ((select public.is_member()) and assignee = (select auth.uid())) with check ((select public.is_member()) and assignee = (select auth.uid()));

revoke all on public.expenses, public.tasks from anon, authenticated;
grant select, delete, insert (title, amount, category, spent_on, note), update (title, amount, category, spent_on, note) on public.expenses to authenticated;
grant select, delete, insert (title, kind, subject, notes, assignee, due, status, report), update (title, kind, subject, notes, assignee, due, status, report) on public.tasks to authenticated;
grant all on public.expenses, public.tasks to service_role;
revoke execute on function public.set_duty(uuid, text) from public, anon;
grant execute on function public.set_duty(uuid, text) to authenticated;

alter publication supabase_realtime add table public.expenses, public.tasks;
