-- «نسيت كلمة السر»: طلب بس، من غير أي كلمة سر. طلب واحد مفتوح لكل حساب، والرد واحد لأي اسم عشان محدش يعرف الأسامي الموجودة

create table public.resets (
  id uuid primary key default gen_random_uuid(),
  who uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  done_at timestamptz
);
create unique index one_open_reset on public.resets (who) where done_at is null;
alter table public.resets enable row level security;
revoke all on public.resets from anon, authenticated;
grant select on public.resets to authenticated;
create policy read on public.resets for select to authenticated using ((select public.can_oversee()));
alter publication supabase_realtime add table public.resets;

create function public.forgot_password(login text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.resets (who) select id from public.profiles where username = lower(btrim(login)) and active
    on conflict (who) where done_at is null do update set at = now() where public.resets.at < now() - interval '1 hour';
end $$;
revoke execute on function public.forgot_password(text) from public;
grant execute on function public.forgot_password(text) to anon, authenticated;

-- كلمة سر جديدة اتعملت، أو صاحب الحساب افتكرها وغيرها: الطلب خلص
create function public.reset_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.resets set done_at = now() where who = new.id and done_at is null;
  return new;
end $$;
revoke execute on function public.reset_done() from public, anon, authenticated;
create trigger reset_done after update of must_change on public.profiles for each row execute function public.reset_done();
