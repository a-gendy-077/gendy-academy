// بيشغل ملف قاعدة البيانات على Postgres محلي ويتأكد من صلاحيات الأدمن والمدرب والغريب
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create publication supabase_realtime;
  create schema storage; create schema realtime; grant usage on schema storage, realtime to authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text); alter table storage.objects enable row level security;
  create table realtime.messages (id int); alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('app.topic', true), '') $$;
  grant all on storage.objects, realtime.messages to authenticated;
`);
for (const f of readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort()) await db.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));

const id = n => `00000000-0000-0000-0000-00000000000${n}`;
const [ADMIN, T1, OFF, NOBODY, SUPER] = [1, 2, 3, 4, 5].map(id);
await db.exec(`
  insert into auth.users values ('${ADMIN}'), ('${T1}'), ('${OFF}'), ('${NOBODY}'), ('${SUPER}');
  insert into public.profiles (id, username, full_name, role, active) values
    ('${ADMIN}', 'boss', 'الأدمن', 'admin', true), ('${T1}', 'one', 'مدرب', 'trainer', true), ('${OFF}', 'off', 'موقوف', 'trainer', false), ('${SUPER}', 'super', 'مشرف', 'supervisor', true);
`);
const as = async (uid, sql, role = 'authenticated') => {
  await db.exec(`set app.uid = '${uid}'; set role ${role}`);
  try { return await db.query(sql); } finally { await db.exec(`reset role; set app.uid = ''`); }
};
const denied = p => assert.rejects(p, /permission denied|row-level security/);
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok', name); };
const S = id(9);

await t('المدرب يضيف طالب', () => as(T1, `insert into students (id, name, phone, start_date, trainer_id) values ('${S}', 'طالب تجربة', '01000000000', '2026-11-17', '${T1}')`));
await t('المدرب يسجل حضور والاسم من السيرفر', async () => {
  await as(T1, `insert into attendance (student_id, slot, status, held_on, marked_by) values ('${S}', 1, 'present', '2026-11-17', '${ADMIN}')`);
  assert.equal((await as(T1, 'select marked_by from attendance')).rows[0].marked_by, T1);
});
await t('المدرب يسجل مرحلة ويعدلها', async () => {
  await as(T1, `insert into stages (student_id, stage, level) values ('${S}', 'hw1', 1)`);
  await as(T1, `insert into stages (student_id, stage, level) values ('${S}', 'hw1', 2) on conflict (student_id, stage) do update set level = excluded.level`);
});
await t('المدرب ما يمسحش طالب', async () => {
  await as(T1, `delete from students`);
  assert.equal((await as(ADMIN, 'select * from students')).rows.length, 1);
});
await t('المدرب ما يعملش نفسه أدمن', () => denied(as(T1, `update profiles set role = 'admin' where id = '${T1}'`)));
await t('المدرب ما يشوفش السجل', async () => assert.equal((await as(T1, 'select * from activity')).rows.length, 0));
await t('محدش يزور السجل', () => denied(as(ADMIN, `insert into activity (student_name, kind) values ('x', 'y')`)));
await t('الأدمن يشوف السجل', async () => assert.equal((await as(ADMIN, 'select * from activity')).rows.length, 4));
await t('المشرف يشوف السجل ويسجل، وما يمسحش طالب ولا يغير أدوار', async () => {
  assert.equal((await as(SUPER, 'select * from activity')).rows.length, 4);
  await as(SUPER, `update students set notes = 'تمام'`);
  await as(SUPER, 'delete from students');
  assert.equal((await as(ADMIN, 'select * from students')).rows.length, 1);
  await denied(as(SUPER, `update profiles set role = 'admin' where id = '${SUPER}'`));
});
await t('الشات: كل واحد يكتب باسمه ويمسح رسالته بس، والأدمن يمسح أي رسالة', async () => {
  await as(T1, "insert into messages (body) values ('من المدرب')");
  await as(SUPER, "insert into messages (body) values ('من المشرف')");
  assert.deepEqual((await as(T1, 'select author from messages order by body')).rows.map(r => r.author), [T1, SUPER]);
  await denied(as(T1, `insert into messages (author, body) values ('${ADMIN}', 'مزورة')`));
  await denied(as(T1, "update messages set body = 'متغيرة'"));
  await as(T1, 'delete from messages');
  assert.deepEqual((await as(ADMIN, 'select author from messages')).rows.map(r => r.author), [SUPER]);
  await as(ADMIN, 'delete from messages');
  assert.equal((await as(ADMIN, 'select * from messages')).rows.length, 0);
  await as(ADMIN, "insert into messages (body) values ('باقية')");
  await denied(as(OFF, "insert into messages (body) values ('دخيل')"));
});
await t('الصورة الشخصية: كل واحد يغير صورته بس، وصورة بس', async () => {
  await as(T1, "select set_avatar('data:image/jpeg;base64,AAAA')");
  assert.deepEqual((await as(ADMIN, "select id from profiles where avatar <> ''")).rows.map(x => x.id), [T1]);
  for (const bad of ['https://evil.example/x.jpg', 'data:text/html;base64,AAAA', 'data:image/jpeg;base64,AA"onerror=1']) await assert.rejects(as(T1, `select set_avatar('${bad}')`), /check/);
});
await t('مرفقات الشات: الفريق بس، وكل واحد في فولدره', async () => {
  const p = u => `${u}/${id(8)}`, up = (u, name) => as(u, `insert into storage.objects (bucket_id, name) values ('chat', '${name}')`), f = path => JSON.stringify({ path, name: 'صورة.jpg', type: 'image/jpeg', size: 5 });
  await up(T1, p(T1)); await denied(up(T1, p(ADMIN))); await denied(up(OFF, p(OFF)));
  assert.equal((await as(SUPER, 'select * from storage.objects')).rows.length, 1); assert.equal((await as(OFF, 'select * from storage.objects')).rows.length, 0);
  await as(T1, `insert into messages (file) values ('${f(p(T1))}')`);
  await denied(as(T1, `insert into messages (file) values ('${f(p(ADMIN))}')`));
  await assert.rejects(as(T1, "insert into messages (body) values ('  ')"), /check/); await assert.rejects(as(T1, "insert into messages (file) values ('{}')"), /check|policy/);
  await as(SUPER, 'delete from storage.objects'); assert.equal((await as(T1, 'select * from storage.objects')).rows.length, 1);
  await as(ADMIN, 'delete from storage.objects'); assert.equal((await as(T1, 'select * from storage.objects')).rows.length, 0);
  await as(ADMIN, 'delete from messages where file is not null');
});
await t('بيكتب: قناة الفريق بس', async () => {
  await db.exec("set app.topic = 'typing'"); await as(T1, 'insert into realtime.messages values (1)'); await denied(as(OFF, 'insert into realtime.messages values (1)'));
  await db.exec("set app.topic = 'other'"); await denied(as(T1, 'insert into realtime.messages values (1)'));
});
const T2 = id(6);
await db.exec(`insert into auth.users values ('${T2}'); insert into public.profiles (id, username, full_name, role) values ('${T2}', 'two', 'مدرب تاني', 'trainer')`);
await t('المصاريف للمدير والمشرف بس، وكل حركة في السجل', async () => {
  await as(SUPER, "insert into expenses (title, amount, category, spent_on) values ('إيجار', 6000, 'rent', '2026-12-01')");
  await as(ADMIN, 'update expenses set amount = 6500.50');
  const r = (await as(ADMIN, 'select * from expenses')).rows[0];
  assert.equal(r.created_by, SUPER); assert.equal(+r.amount, 6500.5);
  assert.equal((await as(T1, 'select * from expenses')).rows.length, 0);
  await denied(as(T1, "insert into expenses (title, amount, category, spent_on) values ('مزور', 5, 'other', '2026-12-01')"));
  await denied(as(SUPER, `update expenses set created_by = '${ADMIN}'`));
  await assert.rejects(as(SUPER, "insert into expenses (title, amount, category, spent_on) values ('سالب', -5, 'other', '2026-12-01')"), /check/);
  await as(T1, 'delete from expenses'); assert.equal((await as(ADMIN, 'select * from expenses')).rows.length, 1);
  await as(SUPER, 'delete from expenses');
  assert.deepEqual((await as(SUPER, "select kind from activity where kind like 'expense%' order by id")).rows.map(x => x.kind), ['expense_add', 'expense_edit', 'expense_delete']);
});
await t('المهام: الموظف يشوف مهامه بس ويغير الحالة والتقرير بس', async () => {
  await as(SUPER, `insert into tasks (title, kind, assignee) values ('إصلاح كنترول', 'ecu', '${T1}'), ('فحص عربية', 'car', '${T2}'), ('من غير حد', 'other', null)`);
  assert.deepEqual((await as(T1, 'select title from tasks')).rows.map(x => x.title), ['إصلاح كنترول']);
  await as(T1, `update tasks set status = 'done', report = 'اتصلح', title = 'متغير', assignee = '${T2}'`);
  const r = (await as(ADMIN, 'select * from tasks order by title')).rows, a = r.find(x => x.assignee === T1);
  assert.equal(a.title, 'إصلاح كنترول'); assert.equal(a.status, 'done'); assert.equal(a.report, 'اتصلح'); assert.ok(a.done_at);
  assert.equal(r.filter(x => x.status === 'todo').length, 2);
  await denied(as(T1, "insert into tasks (title, kind) values ('مهمة', 'ecu')"));
  await as(T1, 'delete from tasks'); assert.equal((await as(ADMIN, 'select * from tasks')).rows.length, 3);
  await as(SUPER, `update tasks set status = 'doing' where assignee = '${T1}'`);
  assert.equal((await as(T1, 'select done_at from tasks')).rows[0].done_at, null);
});
await t('الدور بيحدده المدير والمشرف، والمشرف ما يغيرش دور المدير', async () => {
  await as(SUPER, `select set_duty('${T1}', ' صيانة الكنترولات ')`); await as(SUPER, `select set_duty('${ADMIN}', 'حاجة')`);
  await denied(as(T1, `select set_duty('${T1}', 'مدير')`));
  const r = (await as(T1, 'select id, duty from profiles')).rows;
  assert.equal(r.find(x => x.id === T1).duty, 'صيانة الكنترولات'); assert.equal(r.find(x => x.id === ADMIN).duty, '');
});
for (const [who, uid] of [['الموقوف', OFF], ['حساب من غير ملف', NOBODY]]) await t(who + ' ما يشوفش حاجة ولا يكتب', async () => {
  for (const tb of ['students', 'attendance', 'stages', 'profiles', 'activity', 'messages', 'tasks', 'expenses']) assert.equal((await as(uid, `select * from ${tb}`)).rows.length, 0);
  await denied(as(uid, `insert into students (name, phone, start_date) values ('دخيل هنا', '01000000000', '2026-11-17')`));
});
await t('الزائر من غير دخول ممنوع', () => denied(as('', 'select * from students', 'anon')));
await t('تغيير كلمة السر يخص صاحبها بس', async () => {
  await as(T1, 'select password_changed()');
  const r = await as(ADMIN, 'select id from profiles where not must_change');
  assert.deepEqual(r.rows.map(x => x.id), [T1]);
});
await t('مسح مدرب ما يمسحش شغله', async () => {
  await db.exec(`delete from auth.users where id = '${T1}'`);
  assert.equal((await as(ADMIN, 'select * from attendance')).rows.length, 1);
  assert.equal((await as(ADMIN, 'select * from tasks')).rows.length, 3);
});
await t('الأدمن يمسح طالب وكل بياناته', async () => {
  await as(ADMIN, 'delete from students');
  assert.equal((await as(ADMIN, 'select * from attendance')).rows.length, 0);
  const kinds = (await as(ADMIN, 'select kind from activity order by id')).rows.map(x => x.kind);
  assert.equal(kinds.at(-1), 'student_delete');
});
console.log(n + ' اختبار نجحوا');
