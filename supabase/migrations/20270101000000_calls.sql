-- المكالمات: السطر ده هو الرنة نفسها، وبيفضل سجل باللي رد واللي فاتته

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  caller uuid not null default auth.uid() references public.profiles on delete cascade,
  people uuid[] not null check (cardinality(people) between 1 and 7 and array_position(people, null) is null),
  video boolean not null default false,
  joined uuid[] not null default '{}',
  declined uuid[] not null default '{}',
  at timestamptz not null default now(),
  ended_at timestamptz
);
create index calls_at on public.calls (at desc);

alter table public.calls enable row level security;
create policy read on public.calls for select to authenticated
  using ((select public.is_member()) and (caller = (select auth.uid()) or (select auth.uid()) = any (people)));
create policy ring on public.calls for insert to authenticated
  with check ((select public.is_member()) and caller = (select auth.uid()) and not (select auth.uid()) = any (people));
revoke all on public.calls from anon, authenticated;
grant select, insert (people, video) on public.calls to authenticated;
grant all on public.calls to service_role;
alter publication supabase_realtime add table public.calls;

-- الرد أو الرفض باسم صاحب الحساب بس، ولو الكل رفض المكالمة بتقفل
create function public.answer_call(what uuid, yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() then return; end if;
  update public.calls set
    joined = case when yes and not me = any (joined) then joined || me else joined end,
    declined = case when yes then array_remove(declined, me) when me = any (declined) then declined else declined || me end
    where id = what and ended_at is null and me = any (people);
  update public.calls set ended_at = now() where id = what and ended_at is null and declined @> people;
end $$;
create function public.end_call(what uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calls set ended_at = now()
    where id = what and ended_at is null and public.is_member() and (caller = auth.uid() or auth.uid() = any (joined));
$$;
revoke execute on function public.answer_call(uuid, boolean), public.end_call(uuid) from public, anon;
grant execute on function public.answer_call(uuid, boolean), public.end_call(uuid) to authenticated;

-- توصيل الأجهزة ببعض: قناة لكل مكالمة ما يدخلهاش غير اللي فيها. الصوت والصورة نفسهم من جهاز لجهاز ومش بيتسجلوا
create policy call_read on realtime.messages for select to authenticated
  using (exists (select 1 from public.calls c where 'call:' || c.id::text = (select realtime.topic()) and c.ended_at is null));
create policy call_send on realtime.messages for insert to authenticated
  with check (exists (select 1 from public.calls c where 'call:' || c.id::text = (select realtime.topic()) and c.ended_at is null));
