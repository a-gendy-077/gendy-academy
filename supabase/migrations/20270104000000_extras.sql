-- حاجات تجريبية: مواعيد العربيات، وعرض السعر، وسجل العدد. كل واحدة بتتقفل لوحدها ومن غير ما الشغل الأساسي يتأثر

create table public.extras (
  name text primary key check (name in ('bookings', 'quotes', 'tools')),
  enabled boolean not null default true
);
insert into public.extras (name) values ('bookings'), ('quotes'), ('tools');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  hour time,
  car text not null check (char_length(btrim(car)) between 2 and 120),
  phone text not null default '' check (char_length(phone) <= 20),
  note text not null default '' check (char_length(note) <= 1000),
  status text not null default 'open' check (status in ('open', 'came', 'missed')),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index bookings_day on public.bookings (day);

-- العرض بعد ما يتبعت ما بيتعدلش: أي تغيير عرض جديد، وصاحب العربية بيرد على الأحدث بس
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  car uuid not null references public.cars on delete cascade,
  amount numeric(10, 2) not null check (amount > 0),
  details text not null check (char_length(btrim(details)) between 2 and 2000),
  agreed boolean,
  reply_note text not null default '' check (char_length(reply_note) <= 500),
  replied_at timestamptz,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index quotes_car on public.quotes (car, created_at desc);

create table public.tools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  serial text not null default '' check (char_length(serial) <= 60),
  holder uuid references public.profiles on delete set null,
  state text not null default 'ok' check (state in ('ok', 'repair', 'lost')),
  service_on date,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

alter table public.extras enable row level security;
alter table public.bookings enable row level security;
alter table public.quotes enable row level security;
alter table public.tools enable row level security;
create policy read on public.extras for select to authenticated using ((select public.is_member()));
create policy edit on public.extras for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy read on public.bookings for select to authenticated using ((select public.is_member()));
create policy add on public.bookings for insert to authenticated with check ((select public.is_member()));
create policy edit on public.bookings for update to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy remove on public.bookings for delete to authenticated using ((select public.can_oversee()));
create policy read on public.quotes for select to authenticated using ((select public.is_member()));
create policy add on public.quotes for insert to authenticated with check ((select public.can_oversee()));
create policy read on public.tools for select to authenticated using ((select public.is_member()));
create policy add on public.tools for insert to authenticated with check ((select public.can_oversee()));
create policy edit on public.tools for update to authenticated using ((select public.can_oversee())) with check ((select public.can_oversee()));
create policy remove on public.tools for delete to authenticated using ((select public.can_oversee()));
revoke all on public.extras, public.bookings, public.quotes, public.tools from anon, authenticated;
grant select, update (enabled) on public.extras to authenticated;
grant select, delete, insert (day, hour, car, phone, note), update (day, hour, car, phone, note, status) on public.bookings to authenticated;
grant select, insert (car, amount, details) on public.quotes to authenticated;
grant select, delete, insert (name, serial, holder, state, service_on, note), update (name, serial, holder, state, service_on, note) on public.tools to authenticated;
grant all on public.extras, public.bookings, public.quotes, public.tools to service_role;
alter publication supabase_realtime add table public.extras, public.bookings, public.quotes, public.tools;

-- صاحب العربية بيشوف آخر عرض من نفس اللينك، ويوافق أو يرفض مرة واحدة
create function public.track_quote(code uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'amount', q.amount, 'details', q.details, 'agreed', q.agreed)
  from public.cars c join public.quotes q on q.car = c.id
  where c.track = code and c.delivered_on is null and exists (select 1 from public.extras e where e.name = 'quotes' and e.enabled)
  order by q.created_at desc limit 1;
$$;
create function public.answer_quote(code uuid, quote uuid, yes boolean, note text default '') returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if yes is null or (public.track_quote(code) ->> 'id')::uuid is distinct from quote then return false; end if;
  update public.quotes set agreed = yes, reply_note = left(btrim(coalesce(note, '')), 500), replied_at = now() where id = quote and agreed is null;
  return found;
end $$;
revoke execute on function public.track_quote(uuid), public.answer_quote(uuid, uuid, boolean, text) from public;
grant execute on function public.track_quote(uuid), public.answer_quote(uuid, uuid, boolean, text) to anon, authenticated;
