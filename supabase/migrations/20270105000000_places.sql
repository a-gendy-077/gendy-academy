-- مكان المدرب: آخر نقطة بس، من غير أي سجل لتحركاته. بيتسجل بموافقته وهو في الشغل، وبيتمسح لما يوقفه أو ينصرف
create table public.places (
  who uuid primary key references public.profiles on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy integer not null default 0 check (accuracy >= 0),
  at timestamptz not null default now()
);
alter table public.places enable row level security;
create policy read on public.places for select to authenticated
  using (((select public.can_oversee()) and at > now() - interval '12 hours') or ((select public.is_member()) and who = (select auth.uid())));
revoke all on public.places from anon, authenticated;
grant select on public.places to authenticated;
grant all on public.places to service_role;

create function public.share_place(lat double precision, lng double precision, accuracy double precision) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() then raise exception 'permission denied'; end if;
  if not exists (select 1 from public.shifts s where s.who = me and s.out_at is null and not s.forgot and s.in_at > now() - interval '16 hours') then
    delete from public.places p where p.who = me;
    return false;
  end if;
  insert into public.places as p (who, lat, lng, accuracy) values (me, share_place.lat, share_place.lng, least(greatest(share_place.accuracy, 0), 100000)::integer)
  on conflict (who) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, at = now();
  return true;
end $$;
create function public.hide_place() returns void
language sql security definer set search_path = '' as $$ delete from public.places where who = auth.uid(); $$;
create function public.place_ends() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.places where who = new.who;
  return null;
end $$;
create trigger place_ends after update on public.shifts for each row when (new.out_at is not null or new.forgot) execute function public.place_ends();
revoke execute on function public.share_place(double precision, double precision, double precision), public.hide_place(), public.place_ends() from public, anon, authenticated;
grant execute on function public.share_place(double precision, double precision, double precision), public.hide_place() to authenticated;
