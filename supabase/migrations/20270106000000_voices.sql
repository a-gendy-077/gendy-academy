-- تسجيلات التنبيهات: الفريق بيسمعها بس، ومحدش بيغيرها من البرنامج
insert into storage.buckets (id, name, public, file_size_limit) values ('voices', 'voices', false, 1048576);
create policy voices_read on storage.objects for select to authenticated using (bucket_id = 'voices' and (select public.is_member()));
