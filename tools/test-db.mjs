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
const files = readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort(), run = f => db.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8')), last = files.findIndex(f => f.includes('workday'));
for (const f of files.slice(0, last)) await run(f);
await db.exec(`insert into tasks (title, kind, due, status) values ('قديمة لبعدين', 'ecu', current_date + 5, 'todo'), ('قديمة متأخرة', 'car', current_date - 3, 'doing'), ('قديمة خلصت', 'other', null, 'done'); insert into messages (body) values ('كلام قديم')`);
for (const f of files.slice(last)) await run(f);
const old = (await db.query("select title, status, day - (now() at time zone 'Africa/Cairo')::date as d from tasks order by title")).rows;
assert.deepEqual(old.map(x => [x.title, x.status, x.d]), [['قديمة خلصت', 'done', 0], ['قديمة لبعدين', 'todo', 0], ['قديمة متأخرة', 'doing', -3]]);
assert.equal((await db.query('select * from messages where task is null and not notice')).rows.length, 1);
await db.exec('delete from tasks; delete from messages; delete from activity'); console.log('ok البيانات القديمة اتنقلت كاملة');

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
await t('R2: الملف في فولدر صاحبه، والحجز للسيرفر بس وبيقف عند الحد', async () => {
  const F = u => `r2/${u}/${id(8)}`, msg = p => as(T1, `insert into messages (file) values ('{"path":"${p}","name":"x","type":"image/jpeg"}')`);
  await msg(F(T1)); await denied(msg(F(ADMIN))); await denied(msg('x' + F(T1))); await as(T1, "delete from messages where file is not null");
  const book = (n, size, uid = T1, role = 'service_role') => as(uid, `select reserve_file('r2/${T1}/${id(n)}', '${T1}', ${size}, 100) as ok`, role).then(r => r.rows[0].ok);
  assert.equal(await book(1, 60), true); assert.equal(await book(2, 60), false); assert.equal(await book(3, 40), true);
  await denied(book(4, 1, ADMIN, 'authenticated')); await denied(as(ADMIN, 'select * from r2_files')); await db.exec('delete from r2_files');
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
  await denied(as(T1, "insert into tasks (title, kind) values ('مهمة', 'ecu')")); await denied(as(T1, `insert into tasks (title, kind, assignee) values ('مهمة', 'ecu', '${T1}')`));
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
await t('يوم الشغل: الواقف يسأل، والإدارة ترد، والموظف ما يغيرش غير شغله', async () => {
  const J = (await as(SUPER, `insert into tasks (title, kind, assignee, hour) values ('كنترول واقف', 'ecu', '${T1}', '11:00') returning id`)).rows[0].id, get = async () => (await as(ADMIN, `select * from tasks where id = '${J}'`)).rows[0], set = (u, x) => as(u, `update tasks set ${x} where id = '${J}'`);
  await set(T1, "seen_at = '2020-01-01'"); assert.ok((await get()).seen_at > new Date('2026-01-01'));
  await assert.rejects(set(T1, "status = 'blocked'"), /check/);
  await set(T1, "status = 'blocked', question = 'بوردة بـ 400', answer = 'موافق', day = '2030-01-01'");
  let r = await get(); assert.equal(r.status, 'blocked'); assert.equal(r.answer, ''); assert.ok(r.asked_at); assert.ok(r.day < new Date('2029-01-01'));
  assert.equal((await as(T2, `select * from tasks where id = '${J}'`)).rows.length, 0); await set(T2, "status = 'done'"); assert.equal((await get()).status, 'blocked');
  await set(ADMIN, "answer = 'موافق'"); r = await get(); assert.equal(r.status, 'todo'); assert.equal(r.answered_by, ADMIN); assert.ok(r.answered_at);
  assert.equal((await as(SUPER, "select detail from activity where kind = 'task_answer'")).rows[0].detail.answer, 'موافق');
  await set(T1, "status = 'blocked', question = 'سؤال تاني'"); assert.equal((await get()).answer, '');
  await denied(set(T1, `answered_by = '${T1}'`));
  await set(SUPER, `assignee = '${T2}'`); assert.equal((await get()).seen_at, null); await set(SUPER, `assignee = '${T1}'`);
  const R = (await as(T1, `insert into tasks (title, kind, assignee, status, question, report, day) values ('طلب عدة', 'other', '${T1}', 'blocked', 'مكواة جديدة', 'مزور', '2030-01-01') returning *`)).rows[0]; assert.equal(R.report, ''); assert.ok(R.day < new Date('2029-01-01'));
  await denied(as(T1, `insert into tasks (title, kind, assignee, status, question) values ('على غيري', 'other', '${T2}', 'blocked', 'x')`)); await denied(as(OFF, `insert into tasks (title, kind, assignee, status, question) values ('دخيل', 'other', '${OFF}', 'blocked', 'x')`));
  // الردود جوه الشغلانة لصاحبها والإدارة
  await as(T1, `insert into messages (task, body) values ('${J}', 'رد خاص')`); await denied(as(T2, `insert into messages (task, body) values ('${J}', 'دخيل')`));
  assert.equal((await as(T2, "select * from messages where body = 'رد خاص'")).rows.length, 0); assert.equal((await as(ADMIN, "select * from messages where body = 'رد خاص'")).rows.length, 1);
  await as(ADMIN, `delete from tasks where id in ('${J}', '${R.id}')`); assert.equal((await as(ADMIN, "select * from messages where body = 'رد خاص'")).rows.length, 0);
});
await t('الجراج: الفريق يسجل العربية، والمسح للمدير، والشغلانة تفضل لو العربية اتمسحت', async () => {
  const C = (await as(T1, "insert into cars (make, model, year, vin, phone, faults, cost, received_on) values ('هيونداي', 'النترا', 2017, 'KMHDH41EBHU123456', '01000000000', 'بتقطع', 1500, '2026-12-20') returning *")).rows[0]; assert.equal(C.created_by, T1);
  for (const bad of ["year = 1800", "vin = 'رقم'", "cost = -5", "delivered_on = '2026-12-01'", "phone = 'x'"]) await assert.rejects(as(T1, `update cars set ${bad}`), /check/);
  await as(T2, "update cars set repairs = 'لحام', delivered_on = '2026-12-22'"); await denied(as(T1, `update cars set created_by = '${T2}'`)); await denied(as(OFF, "insert into cars (make, received_on) values ('دخيل', '2026-12-01')"));
  await as(SUPER, `insert into tasks (title, kind, assignee, car) values ('شغل العربية', 'car', '${T1}', '${C.id}')`); await as(T1, "update tasks set car = null where title = 'شغل العربية'"); assert.equal((await as(T1, "select car from tasks where title = 'شغل العربية'")).rows[0].car, C.id);
  await as(T1, 'delete from cars'); await as(SUPER, 'delete from cars'); assert.equal((await as(T1, 'select * from cars')).rows.length, 1); assert.equal((await as(OFF, 'select * from cars')).rows.length, 0);
  await as(ADMIN, 'delete from cars'); assert.equal((await as(ADMIN, "select car from tasks where title = 'شغل العربية'")).rows[0].car, null); await as(ADMIN, "delete from tasks where title = 'شغل العربية'");
  assert.deepEqual((await as(ADMIN, "select kind from activity where kind like 'car%' order by id")).rows.map(x => x.kind), ['car_add', 'car_out', 'car_delete']);
});
await t('المكالمات: اللي فيها بس يشوفها ويرد ويوصل على قناتها', async () => {
  const ring = async (u, p) => (await as(u, `insert into calls (people, video) values ('{${p.join()}}', true) returning id`)).rows[0].id, get = async c => (await as(ADMIN, `select * from calls where id = '${c}'`)).rows[0];
  const C = await ring(ADMIN, [T1, SUPER]), wire = u => as(u, 'insert into realtime.messages values (2)');
  await denied(ring(OFF, [T1])); await denied(ring(T1, [T1])); await denied(as(T1, `insert into calls (caller, people) values ('${ADMIN}', '{${T2}}')`)); await denied(as(T1, 'update calls set ended_at = now()'));
  assert.equal((await as(T2, 'select * from calls')).rows.length, 0);
  await db.exec(`set app.topic = 'call:${C}'`); await wire(T1); await wire(ADMIN); await denied(wire(T2)); await denied(wire(OFF));
  await as(T2, `select answer_call('${C}', true)`); await as(T2, `select end_call('${C}')`); await as(T1, `select end_call('${C}')`); assert.deepEqual([(await get(C)).joined, (await get(C)).ended_at], [[], null]);
  await as(T1, `select answer_call('${C}', true)`); await as(T1, `select answer_call('${C}', true)`); await as(SUPER, `select answer_call('${C}', false)`);
  assert.deepEqual([(await get(C)).joined, (await get(C)).declined, (await get(C)).ended_at], [[T1], [SUPER], null]);
  await as(T1, `select end_call('${C}')`); assert.ok((await get(C)).ended_at); await denied(wire(T1)); await db.exec("set app.topic = ''");
  const N = await ring(ADMIN, [T1]); await as(T1, `select answer_call('${N}', false)`); assert.ok((await get(N)).ended_at);
});
await t('الإعلان من الإدارة بس، وكل واحد يأكد بنفسه', async () => {
  const N = (await as(SUPER, "insert into messages (body, notice) values ('السبت الساعة 5', true) returning id")).rows[0].id;
  await denied(as(T1, "insert into messages (body, notice) values ('مزور', true)"));
  await as(T1, `insert into notice_acks (message) values ('${N}')`); await denied(as(T1, `insert into notice_acks (message, who) values ('${N}', '${ADMIN}')`)); await denied(as(OFF, `insert into notice_acks (message) values ('${N}')`));
  assert.deepEqual((await as(SUPER, 'select who from notice_acks')).rows.map(x => x.who), [T1]); assert.equal((await as(OFF, 'select * from notice_acks')).rows.length, 0); await denied(as(T1, 'delete from notice_acks'));
  await as(ADMIN, 'delete from messages where notice');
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
