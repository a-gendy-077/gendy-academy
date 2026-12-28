-- صورة شخصية لكل حساب، ومرفقات في الشات، وعلامة "بيكتب"

-- الصورة بتتصغر على الجهاز لمربع صغير وبتتحفظ مع الحساب نفسه
alter table public.profiles add column avatar text not null default ''
  check (avatar = '' or (char_length(avatar) <= 60000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'));

create function public.set_avatar(what text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set avatar = what where id = (select auth.uid()) and active;
$$;
revoke execute on function public.set_avatar(text) from public, anon;
grant execute on function public.set_avatar(text) to authenticated;

-- الرسالة ممكن تبقى كلام أو ملف أو الاتنين
alter table public.messages alter column body set default '';
alter table public.messages add column file jsonb check (file is null or coalesce(
  jsonb_typeof(file) = 'object' and char_length(file->>'path') <= 100 and char_length(file->>'name') between 1 and 200
  and char_length(file->>'type') <= 100 and pg_column_size(file) <= 2000, false));
alter table public.messages drop constraint messages_body_check;
alter table public.messages add constraint messages_body_check
  check (char_length(body) <= 2000 and (file is not null or char_length(btrim(body)) > 0));
drop policy say on public.messages;
create policy say on public.messages for insert to authenticated with check ((select public.is_member()) and author = (select auth.uid())
  and (file is null or file->>'path' ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}$')));
grant insert (file) on public.messages to authenticated;

-- الملفات في مساحة خاصة: الفريق بس يفتحها، وكل واحد يرفع في فولدره
insert into storage.buckets (id, name, public, file_size_limit) values ('chat', 'chat', false, 26214400);
create policy chat_read on storage.objects for select to authenticated using (bucket_id = 'chat' and (select public.is_member()));
create policy chat_add on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (select public.is_member()) and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}$'));
create policy chat_remove on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (select public.is_member()) and (name like (select auth.uid())::text || '/%' or (select public.is_admin())));

-- "بيكتب" بتتبعت لحظي للفريق بس ومش بتتحفظ
create policy typing_read on realtime.messages for select to authenticated using ((select realtime.topic()) = 'typing' and (select public.is_member()));
create policy typing_send on realtime.messages for insert to authenticated with check ((select realtime.topic()) = 'typing' and (select public.is_member()));
