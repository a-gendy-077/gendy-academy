-- نوع الطالب: الجامعي 8 محاضرات، والطالب العادي والمهندس والفني 16. رقم الحصة وتاريخها زي ما هم، والجامعي بيقف بعد أول 8

alter table public.students add column kind text not null default 'normal' check (kind in ('uni', 'normal', 'eng', 'tech'));
alter table public.enrolls add column kind text not null default 'normal' check (kind in ('uni', 'normal', 'eng', 'tech'));
grant insert (kind) on public.enrolls to authenticated;

create function public.eight_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'students' then
    if new.kind = 'uni' and old.kind <> 'uni' and (select count(*) from public.attendance where student_id = new.id) > 8 then
      raise exception 'too_many_sessions'; end if;
  elsif exists (select 1 from public.students s where s.id = new.student_id and s.kind = 'uni')
    and (select count(*) from public.attendance a where a.student_id = new.student_id and a.slot <> new.slot) >= 8 then
    raise exception 'too_many_sessions'; end if;
  return new;
end $$;
revoke execute on function public.eight_only() from public, anon, authenticated;
create trigger eight_only before update of kind on public.students for each row execute function public.eight_only();
create trigger eight_only before insert on public.attendance for each row execute function public.eight_only();

create or replace function public.activate_course(what uuid, given text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.enrolls; c public.enroll_codes; made uuid;
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  select * into e from public.enrolls where id = what and done_at is null for update;
  if e.id is null or not (e.asked_by = auth.uid() or public.can_oversee()) then raise exception 'permission denied'; end if;
  select * into c from public.enroll_codes where enroll = what;
  if c.tries >= 5 then return jsonb_build_object('left', 0); end if;
  if c.code is distinct from btrim(given) then
    update public.enroll_codes set tries = tries + 1 where enroll = what;
    return jsonb_build_object('left', 4 - c.tries);
  end if;
  -- متضاف في المتابعة قبل كده؟ التفعيل يتربط بيه من غير ما يتكرر
  select id into made from public.students where phone = e.phone and btrim(name) = btrim(e.name) order by created_at desc limit 1;
  if made is null then insert into public.students (name, phone, start_date, trainer_id, notes, kind) values (btrim(e.name), e.phone, e.start_date, e.trainer_id, e.notes, e.kind) returning id into made; end if;
  update public.enrolls set done_at = now(), done_by = auth.uid(), student = made where id = what;
  delete from public.enroll_codes where enroll = what;
  return jsonb_build_object('student', made);
end $$;

-- إضافة طالب للمتابعة متاحة للفريق كله، والكود لتفعيل الكورس بس
drop policy add on public.students;
create policy add on public.students for insert to authenticated with check ((select public.is_member()));
