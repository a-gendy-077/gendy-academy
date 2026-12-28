-- يوم الشغل: كل شغلانة ليها يوم، والواقف بيطلب قرار من الإدارة، والردود جوه الشغلانة، والإعلان بيتأكد وصوله

alter table public.tasks
  add column day date not null default (now() at time zone 'Africa/Cairo')::date,
  add column hour time,
  add column question text not null default '' check (char_length(question) <= 500),
  add column asked_at timestamptz,
  add column answer text not null default '' check (char_length(answer) <= 500),
  add column answered_by uuid references public.profiles on delete set null,
  add column answered_at timestamptz,
  add column seen_at timestamptz;
alter table public.tasks drop constraint tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('todo', 'doing', 'blocked', 'done') and (status <> 'blocked' or btrim(question) <> ''));

-- المهام القديمة: اللي خلص في يومه، والمفتوح ينزل في شغل النهارده عشان ما يستخباش
update public.tasks set day = case when status = 'done' and done_at is not null then (done_at at time zone 'Africa/Cairo')::date
  else least(coalesce(due, (now() at time zone 'Africa/Cairo')::date), (now() at time zone 'Africa/Cairo')::date) end;

-- الموظف يغير الحالة والنتيجة والسؤال في شغله بس، والباقي للمدير والمشرف
create or replace function public.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare lead boolean := auth.uid() is null or public.can_oversee(); sent public.tasks := new;
begin
  if tg_op = 'UPDATE' then
    if not lead then
      new := old;
      new.status := sent.status; new.report := sent.report; new.question := sent.question; new.seen_at := sent.seen_at;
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
  else
    if not lead then
      new.report := ''; new.day := (now() at time zone 'Africa/Cairo')::date; new.hour := null;
    end if;
    new.answer := ''; new.seen_at := null;
    new.asked_at := case when new.status = 'blocked' then now() end;
    new.done_at := case when new.status = 'done' then now() end;
  end if;
  return new;
end $$;

create or replace function public.log_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.answered_at is distinct from old.answered_at and new.answer <> '' then
    insert into public.activity (actor, student_name, kind, detail) values (auth.uid(), new.title, 'task_answer', jsonb_build_object('answer', new.answer));
    return null;
  end if;
  if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(),
    case tg_op when 'DELETE' then old.title else new.title end,
    case tg_op when 'INSERT' then 'task_add' when 'UPDATE' then 'task_status' else 'task_delete' end,
    case tg_op when 'DELETE' then '{}'::jsonb else jsonb_build_object('status', new.status, 'assignee', new.assignee) end);
  return null;
end $$;

-- الموظف ما يوزعش شغل، بس يقدر يبعت طلب باسمه يستنى قرار الإدارة
create policy request on public.tasks for insert to authenticated
  with check ((select public.is_member()) and assignee = (select auth.uid()) and status = 'blocked');
grant insert (day, hour, question), update (day, hour, question, answer, seen_at) on public.tasks to authenticated;

-- الرسالة يا رد جوه شغلانة، يا إعلان من الإدارة، يا كلام قديم من أيام الشات
alter table public.messages add column task uuid references public.tasks on delete cascade;
alter table public.messages add column notice boolean not null default false check (not notice or task is null);
create index messages_task on public.messages (task, at desc);
grant insert (task, notice) on public.messages to authenticated;
drop policy read on public.messages;
create policy read on public.messages for select to authenticated
  using ((select public.is_member()) and (task is null or exists (select 1 from public.tasks t where t.id = task)));
drop policy say on public.messages;
create policy say on public.messages for insert to authenticated with check ((select public.is_member()) and author = (select auth.uid())
  and (not notice or (select public.can_oversee()))
  and (task is null or exists (select 1 from public.tasks t where t.id = task))
  and (file is null or file->>'path' ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}$')));

-- مين وصله الإعلان
create table public.notice_acks (
  message uuid not null references public.messages on delete cascade,
  who uuid not null default auth.uid() references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (message, who)
);
alter table public.notice_acks enable row level security;
create policy read on public.notice_acks for select to authenticated using ((select public.is_member()));
create policy ack on public.notice_acks for insert to authenticated with check ((select public.is_member()) and who = (select auth.uid()));
revoke all on public.notice_acks from anon, authenticated;
grant select, insert (message) on public.notice_acks to authenticated;
grant all on public.notice_acks to service_role;
alter publication supabase_realtime add table public.notice_acks;
