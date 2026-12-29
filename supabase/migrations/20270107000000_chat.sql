-- الشات: جروب الفريق ومحادثة خاصة بين أي اتنين، ومعاه قفل أمر الشغل على المدير والمشرف

-- 1) المدرب بيطلب من الإدارة، وطلبه ما يتحولش لشغل من غير ردهم
create or replace function public.guard_task() returns trigger
language plpgsql set search_path = '' as $$
declare lead boolean := auth.uid() is null or public.can_oversee(); sent public.tasks := new;
begin
  if tg_op = 'UPDATE' then
    if not lead then
      new := old;
      new.status := sent.status; new.report := sent.report; new.question := sent.question; new.seen_at := sent.seen_at; new.fault := sent.fault;
      if old.created_by = old.assignee and old.hour is null and old.status <> 'doing'
        and (new.status = 'doing' or (new.status = 'todo' and old.answer = '')) then new.status := old.status; end if;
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

-- 2) peer فاضي يبقى الجروب، ومليان يبقى محادثة خاصة ما يشوفهاش غير الاتنين، ولا حتى المدير
alter table public.messages
  add column peer uuid references public.profiles on delete cascade check (peer is null or (task is null and not notice)),
  add column reply uuid references public.messages on delete set null,
  add column edited_at timestamptz,
  add column signs jsonb not null default '{}';
create index messages_peer on public.messages (peer, at desc) where peer is not null;
create index messages_reply on public.messages (reply) where reply is not null;
create index messages_file on public.messages ((file->>'path')) where file is not null;
grant insert (peer, reply), update (body) on public.messages to authenticated;

drop policy read on public.messages;
create policy read on public.messages for select to authenticated
  using ((select public.is_member()) and (task is null or exists (select 1 from public.tasks t where t.id = task))
    and (peer is null or (select auth.uid()) in (author, peer)));
drop policy say on public.messages;
create policy say on public.messages for insert to authenticated with check ((select public.is_member()) and author = (select auth.uid())
  and (not notice or (select public.can_oversee()))
  and (task is null or exists (select 1 from public.tasks t where t.id = task))
  and (peer is null or (peer <> (select auth.uid()) and exists (select 1 from public.profiles p where p.id = peer and p.active)))
  and (file is null or file->>'path' ~ ('^(r2/)?' || (select auth.uid())::text || '/[0-9a-f-]{36}$')));
-- التعديل لصاحب الرسالة في أول ربع ساعة، وفي الشات بس
create policy fix on public.messages for update to authenticated
  using ((select public.is_member()) and author = (select auth.uid()) and task is null and not notice and at > now() - interval '15 minutes')
  with check (author = (select auth.uid()));

create function public.mark_edit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end $$;
create trigger mark_edit before update on public.messages for each row execute function public.mark_edit();

-- التفاعل: واحد لكل شخص على الرسالة، والفاضي بيشيله
create function public.react(what uuid, sign text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() or sign not in ('', '👍', '❤️', '😂', '😮', '😢', '🙏') then raise exception 'permission denied'; end if;
  update public.messages set signs = case when sign = '' then signs - me::text else signs || jsonb_build_object(me::text, sign) end
    where id = what and task is null and not notice and (peer is null or me in (author, peer));
end $$;

-- 3) وصلت واتقرت: لكل واحد علامة في كل محادثة. chat هي all للجروب أو رقم الطرف التاني
create table public.chat_marks (
  who uuid not null references public.profiles on delete cascade,
  chat text not null check (chat ~ '^(all|[0-9a-f-]{36})$'),
  got_at timestamptz,
  read_at timestamptz,
  primary key (who, chat)
);
alter table public.chat_marks enable row level security;
create policy read on public.chat_marks for select to authenticated
  using ((select public.is_member()) and (who = (select auth.uid()) or chat = 'all' or chat = (select auth.uid())::text));
revoke all on public.chat_marks from anon, authenticated;
grant select on public.chat_marks to authenticated;
grant all on public.chat_marks to service_role;
alter publication supabase_realtime add table public.chat_marks;
-- الكلام القديم في الجروب ما يتعدش جديد على حد
insert into public.chat_marks (who, chat, got_at, read_at) select id, 'all', now(), now() from public.profiles;

create function public.mark_chat(place text, upto timestamptz, seen boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := least(upto, now());
begin
  if not public.is_member() or (place <> 'all' and not exists (select 1 from public.profiles where id::text = place)) then raise exception 'permission denied'; end if;
  insert into public.chat_marks as m (who, chat, got_at, read_at) values (auth.uid(), place, t, case when seen then t end)
  on conflict (who, chat) do update set got_at = greatest(m.got_at, excluded.got_at), read_at = greatest(m.read_at, excluded.read_at);
end $$;

-- 4) آخر ظهور
create table public.last_seen (
  who uuid primary key references public.profiles on delete cascade,
  at timestamptz not null default now()
);
alter table public.last_seen enable row level security;
create policy read on public.last_seen for select to authenticated using ((select public.is_member()));
revoke all on public.last_seen from anon, authenticated;
grant select on public.last_seen to authenticated;
grant all on public.last_seen to service_role;
create function public.here() returns void
language sql security definer set search_path = '' as $$
  insert into public.last_seen (who) select auth.uid() where public.is_member() on conflict (who) do update set at = now();
$$;

revoke execute on function public.mark_edit() from public, anon, authenticated;
revoke execute on function public.react(uuid, text), public.mark_chat(text, timestamptz, boolean), public.here() from public, anon;
grant execute on function public.react(uuid, text), public.mark_chat(text, timestamptz, boolean), public.here() to authenticated;

-- 5) الملف ما يفتحوش غير اللي يقدر يشوف رسالته
drop policy chat_read on storage.objects;
create policy chat_read on storage.objects for select to authenticated
  using (bucket_id = 'chat' and (select public.is_member()) and (name like (select auth.uid())::text || '/%'
    or exists (select 1 from public.messages m where m.file->>'path' = objects.name)));
