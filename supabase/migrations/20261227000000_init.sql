-- أكاديمية الجندي: قاعدة بيانات متابعة التطبيق العملي
-- كل الصلاحيات هنا، مش في الموقع: أي حد يفتح اللينك من غير حساب فعال ما يشوفش ولا سطر.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  full_name text not null check (char_length(full_name) between 2 and 80),
  role text not null default 'trainer' check (role in ('admin', 'supervisor', 'trainer')),
  active boolean not null default true,
  must_change boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 120),
  phone text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  start_date date not null,
  trainer_id uuid references public.profiles on delete set null,
  status text not null default 'active' check (status in ('active', 'paused', 'done')),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now()
);

-- slot: من 0 لـ 15، كل أسبوع حصتين (السبت زوجي والثلاثاء فردي)
create table public.attendance (
  student_id uuid not null references public.students on delete cascade,
  slot smallint not null check (slot between 0 and 15),
  status text not null check (status in ('present', 'absent', 'excused')),
  held_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  marked_by uuid references public.profiles on delete set null,
  marked_at timestamptz not null default now(),
  primary key (student_id, slot)
);

-- level: 1 بيتدرب، 2 أتقن
create table public.stages (
  student_id uuid not null references public.students on delete cascade,
  stage text not null check (char_length(stage) <= 40),
  level smallint not null check (level in (1, 2)),
  marked_by uuid references public.profiles on delete set null,
  marked_at timestamptz not null default now(),
  primary key (student_id, stage)
);

create table public.activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  student_id uuid,
  student_name text not null,
  kind text not null,
  detail jsonb not null default '{}'
);
create index activity_at on public.activity (at desc);

-- شات الفريق: الكاتب بيتحدد من السيرفر، فمحدش يكتب باسم غيره
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  author uuid default auth.uid() references public.profiles on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  at timestamptz not null default now()
);
create index messages_at on public.messages (at desc);

create function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and active);
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and active and role = 'admin');
$$;

-- المشرف: بيشوف السجل واللوحة زي الأدمن، من غير مسح طلبة ولا إدارة حسابات
create function public.can_oversee() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and active and role in ('admin', 'supervisor'));
$$;

create function public.password_changed() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change = false where id = (select auth.uid());
$$;

-- اسم اللي سجل ووقت التسجيل بيتكتبوا من السيرفر، مش من الموبايل
create function public.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then new.marked_by := auth.uid(); new.marked_at := now(); end if;
  return new;
end $$;
create trigger stamp before insert or update on public.attendance for each row execute function public.stamp();
create trigger stamp before insert or update on public.stages for each row execute function public.stamp();

create function public.log_student() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.students;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  insert into public.activity (actor, student_id, student_name, kind, detail)
  values (auth.uid(), r.id, r.name,
    case tg_op when 'INSERT' then 'student_add' when 'UPDATE' then 'student_edit' else 'student_delete' end,
    jsonb_build_object('status', r.status));
  return null;
end $$;
create trigger log after insert or update or delete on public.students for each row execute function public.log_student();

create function public.log_mark() returns trigger
language plpgsql security definer set search_path = '' as $$
declare sid uuid; sname text; d jsonb;
begin
  -- لما المدرب نفسه يتشال، marked_by بيبقى فاضي: ده مش تعديل يتسجل
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'marked_by' - 'marked_at') = (to_jsonb(old) - 'marked_by' - 'marked_at') then
    return null;
  end if;
  if tg_op = 'DELETE' then sid := old.student_id; else sid := new.student_id; end if;
  select name into sname from public.students where id = sid;
  if sname is null then return null; end if;
  if tg_table_name = 'attendance' then
    if tg_op = 'DELETE' then d := jsonb_build_object('slot', old.slot, 'status', null);
    else d := jsonb_build_object('slot', new.slot, 'status', new.status); end if;
  else
    if tg_op = 'DELETE' then d := jsonb_build_object('stage', old.stage, 'level', 0);
    else d := jsonb_build_object('stage', new.stage, 'level', new.level); end if;
  end if;
  insert into public.activity (actor, student_id, student_name, kind, detail)
  values (auth.uid(), sid, sname, case tg_table_name when 'attendance' then 'attendance' else 'stage' end, d);
  return null;
end $$;
create trigger log after insert or update or delete on public.attendance for each row execute function public.log_mark();
create trigger log after insert or update or delete on public.stages for each row execute function public.log_mark();

alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.attendance enable row level security;
alter table public.stages enable row level security;
alter table public.activity enable row level security;
alter table public.messages enable row level security;

-- المدربين بيتضافوا ويتعدلوا من دالة team بس، فمفيش سياسة كتابة على profiles
create policy read on public.profiles for select to authenticated using ((select public.is_member()));
create policy read on public.students for select to authenticated using ((select public.is_member()));
create policy add on public.students for insert to authenticated with check ((select public.is_member()));
create policy edit on public.students for update to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy remove on public.students for delete to authenticated using ((select public.is_admin()));
create policy members on public.attendance for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy members on public.stages for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy read on public.activity for select to authenticated using ((select public.can_oversee()));

create policy read on public.messages for select to authenticated using ((select public.is_member()));
create policy say on public.messages for insert to authenticated with check ((select public.is_member()) and author = (select auth.uid()));
create policy remove on public.messages for delete to authenticated using ((select public.is_member()) and (author = (select auth.uid()) or (select public.is_admin())));

revoke all on public.profiles, public.students, public.attendance, public.stages, public.activity, public.messages from anon, authenticated;
grant select on public.profiles, public.activity to authenticated;
grant select, insert, update, delete on public.students, public.attendance, public.stages to authenticated;
grant select, delete, insert (body) on public.messages to authenticated;
grant all on public.profiles, public.students, public.attendance, public.stages, public.activity, public.messages to service_role;
revoke execute on function public.is_member(), public.is_admin(), public.can_oversee(), public.password_changed() from public, anon;
grant execute on function public.is_member(), public.is_admin(), public.can_oversee(), public.password_changed() to authenticated;

alter publication supabase_realtime add table public.profiles, public.students, public.attendance, public.stages, public.messages;
