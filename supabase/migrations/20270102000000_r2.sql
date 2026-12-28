-- ملفات الردود على Cloudflare R2: دفتر بالمساحة المستعملة عشان ما نعديش المجاني، والملفات القديمة تفضل في مكانها

create table public.r2_files (
  path text primary key check (path ~ '^r2/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  who uuid references public.profiles on delete set null,
  size bigint not null check (size > 0),
  at timestamptz not null default now()
);
alter table public.r2_files enable row level security;
revoke all on public.r2_files from anon, authenticated;
grant all on public.r2_files to service_role;

-- بيحجز مكان الملف قبل الرفع، وواحد واحد عشان رفعتين مع بعض ما يعدوش الحد
create function public.reserve_file(new_path text, owner uuid, bytes bigint, cap bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('r2_files'));
  if (select coalesce(sum(size), 0) from public.r2_files) + bytes > cap then return false; end if;
  insert into public.r2_files (path, who, size) values (new_path, owner, bytes);
  return true;
end $$;
revoke execute on function public.reserve_file(text, uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.reserve_file(text, uuid, bigint, bigint) to service_role;

-- نفس شروط الرسالة، والملف ممكن يبقى في أي مكان من الاتنين بس في فولدر صاحبه
drop policy say on public.messages;
create policy say on public.messages for insert to authenticated with check ((select public.is_member()) and author = (select auth.uid())
  and (not notice or (select public.can_oversee()))
  and (task is null or exists (select 1 from public.tasks t where t.id = task))
  and (file is null or file->>'path' ~ ('^(r2/)?' || (select auth.uid())::text || '/[0-9a-f-]{36}$')));
