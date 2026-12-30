-- ملفات العربية: الأصلي قبل التعديل، والمتعدل بعده. أي حد في الفريق يرفع، والمدير والمشرف بس يشوفوا وينزلوا، والمسح للمدير

create table public.car_files (
  id uuid primary key default gen_random_uuid(),
  car uuid references public.cars on delete set null, -- لو ملف العربية اتمسح، ملفاتها بتفضل باسمها
  car_name text not null default '',
  make text not null default '', -- عشان تتقسم بالماركة
  kind text not null check (kind in ('original', 'edited')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  size bigint not null check (size > 0),
  path text not null unique,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index car_files_car on public.car_files (car);

alter table public.car_files enable row level security;
create policy read on public.car_files for select to authenticated using ((select public.can_oversee()));
create policy add on public.car_files for insert to authenticated with check ((select public.is_member())
  and path ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}$'));
create policy remove on public.car_files for delete to authenticated using ((select public.is_admin()));
revoke all on public.car_files from anon, authenticated;
grant select, delete, insert (car, kind, name, size, path) on public.car_files to authenticated;
grant all on public.car_files to service_role;
alter publication supabase_realtime add table public.car_files;

-- اسم العربية من السيرفر، وبيتغير مع ملفها
create function public.car_title(c public.cars) returns text language sql stable set search_path = '' as $$
  select btrim(concat_ws(' ', c.make, nullif(c.model, ''), c.year::text));
$$;
create function public.name_car_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select public.car_title(c), c.make into new.car_name, new.make from public.cars c where c.id = new.car;
  if not found then raise exception 'invalid car'; end if;
  return new;
end $$;
create trigger name before insert on public.car_files for each row execute function public.name_car_file();
create function public.rename_car_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.car_files set car_name = public.car_title(new), make = new.make where car = new.id;
  return null;
end $$;
create trigger rename_files after update of make, model, year on public.cars for each row execute function public.rename_car_files();

create function public.log_car_file() returns trigger
language plpgsql security definer set search_path = '' as $$
declare f public.car_files;
begin
  if tg_op = 'DELETE' then f := old; else f := new; end if;
  insert into public.activity (actor, student_name, kind, detail) values (auth.uid(), f.car_name,
    case tg_op when 'INSERT' then 'file_add' else 'file_delete' end, jsonb_build_object('name', f.name, 'kind', f.kind));
  return null;
end $$;
create trigger log after insert or delete on public.car_files for each row execute function public.log_car_file();
revoke execute on function public.car_title(public.cars), public.name_car_file(), public.rename_car_files(), public.log_car_file() from public, anon, authenticated;

-- الملفات نفسها في مساحة خاصة لوحدها
insert into storage.buckets (id, name, public, file_size_limit) values ('cars', 'cars', false, 26214400);
create policy cars_read on storage.objects for select to authenticated using (bucket_id = 'cars' and (select public.can_oversee()));
create policy cars_add on storage.objects for insert to authenticated
  with check (bucket_id = 'cars' and (select public.is_member()) and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}$'));
create policy cars_remove on storage.objects for delete to authenticated using (bucket_id = 'cars' and (select public.is_admin()));
