-- الإشعار بيوصل الموبايل والتطبيق مقفول: القاعدة بتبلغ دالة push، وهي بتبعته متشفر لأجهزة أصحابه

create table public.devices (
  token text primary key check (token ~ '^[\w:-]+$' and length(token) between 20 and 400),
  who uuid not null references public.profiles on delete cascade,
  p256dh text not null check (p256dh ~ '^[\w-]{87}$'),
  auth text not null check (auth ~ '^[\w-]{22}$'),
  dead boolean not null default false,
  at timestamptz not null default now()
);
create index devices_who on public.devices (who) where not dead;
alter table public.devices enable row level security; -- من غير سياسات: محدش بيقراها غير السيرفر
revoke all on public.devices from anon, authenticated;
grant all on public.devices to service_role;

-- الموبايل بيسجل نفسه لصاحب الحساب المفتوح عليه. ولو العنوان بطل بيرجع false عشان يطلب واحد جديد
create function public.save_device(given text, public_key text, secret text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare gone boolean;
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  insert into public.devices as d (token, who, p256dh, auth) values (given, auth.uid(), public_key, secret)
    on conflict (token) do update set who = excluded.who, p256dh = excluded.p256dh, auth = excluded.auth, at = now()
    returning d.dead into gone;
  -- آخر 5 أجهزة لكل واحد
  delete from public.devices where who = auth.uid() and token not in (select token from public.devices where who = auth.uid() order by at desc limit 5);
  return not gone;
end $$;
create function public.drop_device(given text) returns void
language sql security definer set search_path = '' as $$
  delete from public.devices where token = given and who = auth.uid();
$$;
revoke execute on function public.save_device(text, text, text), public.drop_device(text) from public, anon;
grant execute on function public.save_device(text, text, text), public.drop_device(text) to authenticated;

-- طلبات الإرسال: رقم الطلب عشوائي ومحدش بيشوفه، والدالة بتنفذه مرة واحدة بس، فمش محتاجين مفتاح سري هنا
create table public.pushes (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  row_id uuid not null,
  who uuid[] not null,
  at timestamptz not null default now(),
  sent_at timestamptz
);
create index pushes_at on public.pushes (at);
alter table public.pushes enable row level security;
revoke all on public.pushes from anon, authenticated;
grant all on public.pushes to service_role;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net with schema extensions; end if;
end $$;

create function public.push(kind text, row_id uuid, who uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare job uuid; ready uuid[];
begin
  select array_agg(distinct d.who) into ready from public.devices d join public.profiles p on p.id = d.who and p.active where d.who = any (push.who) and not d.dead;
  if ready is null then return; end if;
  delete from public.pushes where at < now() - interval '1 day';
  insert into public.pushes (kind, row_id, who) values (push.kind, push.row_id, ready) returning id into job;
  perform net.http_post(url := 'https://yhdwwpbjrufagtlalbou.supabase.co/functions/v1/push', body := jsonb_build_object('id', job), timeout_milliseconds := 20000);
exception when others then
  raise warning 'push: %', sqlerrm; -- الرسالة نفسها لازم تتبعت حتى لو الإشعار وقع
end $$;
revoke execute on function public.push(text, uuid, uuid[]) from public, anon, authenticated;

create function public.push_leads(but uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from public.profiles where active and role in ('admin', 'supervisor') and id is distinct from but;
$$;
revoke execute on function public.push_leads(uuid) from public, anon, authenticated;

-- الرسالة: اللي يقدر يشوفها بس، من غير صاحبها
create function public.push_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who uuid[]; job public.tasks;
begin
  if new.peer is not null then who := array[new.peer];
  elsif new.task is not null then
    select * into job from public.tasks where id = new.task;
    -- صورة النتيجة مع «خلصت» ليها إشعارها
    if new.body = '' and job.status = 'done' and job.done_at > now() - interval '2 minutes' then return null; end if;
    who := public.push_leads(new.author) || job.assignee;
  else select array_agg(id) into who from public.profiles where active; end if;
  perform public.push('message', new.id, array_remove(who, new.author));
  return null;
end $$;
create trigger push after insert on public.messages for each row execute function public.push_message();

create function public.push_call() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then perform public.push('call', new.id, new.people);
  elsif new.ended_at is not null and old.ended_at is null then perform public.push('hush', new.id, new.people);
  -- رد أو رفض من جهاز تاني: موبايله يسكت
  elsif new.joined <> old.joined or new.declined <> old.declined then
    perform public.push('hush', new.id, array(select x from unnest(new.joined || new.declined) x where x <> all (old.joined || old.declined)));
  end if;
  return null;
end $$;
create trigger push after insert or update on public.calls for each row execute function public.push_call();

create function public.push_task() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status <> 'blocked') then
    perform public.push('ask', new.id, array_remove(public.push_leads(me), new.assignee));
  elsif new.status = 'done' and tg_op = 'UPDATE' and old.status <> 'done' and new.assignee is not null then
    perform public.push('done', new.id, array_remove(public.push_leads(me), new.assignee));
  elsif new.assignee is not null and new.assignee is distinct from me then
    if tg_op = 'INSERT' then
      if new.status <> 'done' then perform public.push('job', new.id, array[new.assignee]); end if;
    elsif new.assignee is distinct from old.assignee and new.status <> 'done' then perform public.push('job', new.id, array[new.assignee]);
    elsif new.answer <> '' and new.answer is distinct from old.answer then perform public.push('answer', new.id, array[new.assignee]); end if;
  end if;
  return null;
end $$;
create trigger push after insert or update on public.tasks for each row execute function public.push_task();
revoke execute on function public.push_message(), public.push_call(), public.push_task() from public, anon, authenticated;
