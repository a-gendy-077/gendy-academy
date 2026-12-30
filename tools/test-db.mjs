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
  create schema net; create table net.sent (url text, body jsonb);
  create function net.http_post(url text, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.sent values (url, body); select 1::bigint $$;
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
for (const f of files.slice(last)) {
  if (f.includes('money')) await db.exec("insert into cars (make, model, cost, received_on, delivered_on) values ('كيا', 'قديمة', 1800, '2026-12-01', '2026-12-05'), ('فيات', '', null, '2026-12-01', null)");
  await run(f);
}
assert.deepEqual((await db.query("select i.title, i.amount, i.day::text as day, i.car = c.id as same, c.cost from income i join cars c on c.id = i.car")).rows, [{ title: 'كيا قديمة', amount: '1800.00', day: '2026-12-05', same: true, cost: null }]);
await db.exec('delete from income; delete from cars; delete from activity'); console.log('ok تكلفة العربيات القديمة اتنقلت للحسابات');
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

await t('المدرب يضيف طالب متابعة من غير كود', async () => { const id = (await as(T1, `insert into students (name, phone, start_date) values ('من غير كود', '01000000000', '2026-11-17') returning id`)).rows[0].id; await as(ADMIN, `delete from students where id = '${id}'`); await as(ADMIN, "update extras set enabled = false where name = 'enrolls'"); }); await t('المدرب يضيف طالب', () => as(T1, `insert into students (id, name, phone, start_date, trainer_id) values ('${S}', 'طالب تجربة', '01000000000', '2026-11-17', '${T1}')`));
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
await t('الأدمن يشوف السجل', async () => assert.equal((await as(ADMIN, "select * from activity where student_name <> 'من غير كود'")).rows.length, 4));
await t('المشرف يشوف السجل ويسجل، وما يمسحش طالب ولا يغير أدوار', async () => {
  assert.equal((await as(SUPER, "select * from activity where student_name <> 'من غير كود'")).rows.length, 4);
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
  await denied(as(T1, `update messages set author = '${ADMIN}'`)); await as(T1, "update messages set body = 'متغيرة'"); assert.equal((await as(ADMIN, "select * from messages where body = 'متغيرة'")).rows.length, 1);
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
  await up(T1, p(T1)); assert.equal((await as(SUPER, 'select * from storage.objects')).rows.length, 0); await as(T1, `insert into messages (file) values ('${f(p(T1))}')`); await denied(up(T1, p(ADMIN))); await denied(up(OFF, p(OFF)));
  assert.equal((await as(SUPER, 'select * from storage.objects')).rows.length, 1); assert.equal((await as(OFF, 'select * from storage.objects')).rows.length, 0);
  await as(T1, `insert into messages (file) values ('${f(p(T1))}')`);
  await denied(as(T1, `insert into messages (file) values ('${f(p(ADMIN))}')`));
  await assert.rejects(as(T1, "insert into messages (body) values ('  ')"), /check/); await assert.rejects(as(T1, "insert into messages (file) values ('{}')"), /check|policy/);
  await as(SUPER, 'delete from storage.objects'); assert.equal((await as(T1, 'select * from storage.objects')).rows.length, 1);
  await as(ADMIN, 'delete from storage.objects'); assert.equal((await as(T1, 'select * from storage.objects')).rows.length, 0);
  await as(ADMIN, 'delete from messages where file is not null');
});
await t('تسجيلات التنبيهات: الفريق يسمعها بس، ومحدش يغيرها', async () => {
  await db.query("insert into storage.objects (bucket_id, name) values ('voices', 'notice.mp3')");
  const see = u => as(u, "select * from storage.objects where bucket_id = 'voices'").then(r => r.rows.length);
  assert.equal(await see(T1), 1); assert.equal(await see(ADMIN), 1); assert.equal(await see(OFF), 0);
  await denied(as(ADMIN, "insert into storage.objects (bucket_id, name) values ('voices', 'x.mp3')")); await as(ADMIN, "delete from storage.objects where bucket_id = 'voices'"); assert.equal(await see(T1), 1);
  await db.query("delete from storage.objects where bucket_id = 'voices'");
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
// كل اللي بيتعمل هنا بيترجع لوضعه عشان الاختبارات اللي بعده
await t('شغلانة واحدة شغالة لكل واحد', async () => {
  const ids = (await as(ADMIN, `insert into tasks (title, kind, assignee) values ('لايف أول', 'ecu', '${T1}'), ('لايف تاني', 'ecu', '${T1}') returning id`)).rows.map(x => x.id);
  await as(T1, `update tasks set status = 'doing' where id = '${ids[0]}'`); await as(T1, `update tasks set status = 'doing' where id = '${ids[1]}'`);
  const r = (await as(T1, `select status, started_at is not null on_it from tasks where id in ('${ids[0]}', '${ids[1]}') order by title`)).rows;
  assert.deepEqual(r, [{ status: 'todo', on_it: false }, { status: 'doing', on_it: true }]);
  await denied(as(T1, `update tasks set started_at = now() - interval '1 day' where id = '${ids[1]}'`)); await denied(as(T1, `update tasks set worked = 5 where id = '${ids[1]}'`));
  await as(T1, `update tasks set fault = 'كهربا' where id = '${ids[1]}'`); assert.equal((await as(T1, `select fault from tasks where id = '${ids[1]}'`)).rows[0].fault, 'كهربا');
  // الوقت بيتجمع على كذا مرة، والوقوف مش محسوب
  const back = async x => { await db.exec('alter table tasks disable trigger user'); await db.exec(`update tasks set started_at = now() - interval '${x}' where id = '${ids[1]}'`); await db.exec('alter table tasks enable trigger user'); }, worked = async () => (await as(T1, `select worked from tasks where id = '${ids[1]}'`)).rows[0].worked;
  await back('30 minutes'); await as(T1, `update tasks set status = 'blocked', question = 'سؤال' where id = '${ids[1]}'`); assert.equal(await worked(), 1800);
  await as(T1, `update tasks set status = 'doing' where id = '${ids[1]}'`); await back('10 minutes'); await as(T1, `update tasks set status = 'done', report = 'تم' where id = '${ids[1]}'`); assert.equal(await worked(), 2400);
  await as(T1, `update tasks set status = 'doing' where id = '${ids[1]}'`); await back('3 days'); await as(T1, `update tasks set status = 'todo' where id = '${ids[1]}'`); assert.equal(await worked(), 2400 + 43200);
});
await t('الوصول والانصراف بوقت السيرفر ومحدش يعدل', async () => {
  await as(T1, 'select clock(true)'); await as(T1, 'select clock(true)');
  assert.equal((await as(T1, 'select * from shifts')).rows.length, 1);
  await denied(as(T1, `insert into shifts (who) values ('${T1}')`)); await denied(as(T1, 'update shifts set in_at = now()')); await denied(as(ADMIN, 'delete from shifts'));
  await as(SUPER, 'select clock(true)');
  assert.equal((await as(T1, 'select * from shifts')).rows.length, 1); assert.equal((await as(SUPER, 'select * from shifts')).rows.length, 2);
  await as(T1, 'select clock(false)');
  assert.equal((await as(T1, 'select * from shifts where out_at is not null')).rows.length, 1);
  assert.equal((await as(T1, "select * from tasks where status = 'doing'")).rows.length, 0);
  await db.exec("update shifts set in_at = now() - interval '2 days' where out_at is null"); await as(SUPER, 'select clock(true)');
  assert.deepEqual((await as(SUPER, `select forgot, out_at is null still from shifts where who = '${SUPER}' order by in_at`)).rows, [{ forgot: true, still: true }, { forgot: false, still: true }]);
  await denied(as(OFF, 'select clock(true)')); await denied(as(NOBODY, 'select clock(true)')); await denied(as('', 'select clock(true)', 'anon'));
  assert.equal((await as(OFF, 'select * from shifts')).rows.length, 0); await denied(as('', 'select * from shifts', 'anon'));
  await db.exec("delete from tasks where title like 'لايف%'");
});
await t('لينك العربية يبين الخطوة بس', async () => {
  const car = (await as(T1, "insert into cars (make, model, vin, phone, faults, cost, received_on) values ('كيا', 'سيراتو', 'VIN00000099', '01000000099', 'سر العطل', 500, current_date) returning id")).rows[0].id;
  const code = (await as(T1, `select share_car('${car}', true) c`)).rows[0].c, see = async () => (await as('', `select track_car('${code}') x`, 'anon')).rows[0].x;
  assert.equal((await as(T1, `select share_car('${car}', true) c`)).rows[0].c, code);
  assert.deepEqual(Object.keys(await see()).sort(), ['delivered_on', 'make', 'model', 'rating', 'received_on', 'step', 'year']); assert.equal((await see()).step, 0);
  await as(T1, `update cars set ready_at = now() where id = '${car}'`); assert.equal((await see()).step, 2);
  const rate = async (n, c = code) => (await as('', `select rate_car('${c}', ${n}, ' شغل نضيف ') ok`, 'anon')).rows[0].ok;
  assert.equal(await rate(5), false); // قبل التسليم مفيش تقييم
  await as(T1, `update cars set delivered_on = current_date where id = '${car}'`); assert.equal((await see()).step, 3);
  assert.equal((await as(T1, `select follow_on - delivered_on n from cars where id = '${car}'`)).rows[0].n, 30);
  await assert.rejects(rate(6), /check/); assert.equal(await rate(4, id(9)), false); assert.equal(await rate(4), true); assert.equal(await rate(1), false);
  assert.deepEqual((await as(ADMIN, `select rating, rating_note from cars where id = '${car}'`)).rows, [{ rating: 4, rating_note: 'شغل نضيف' }]);
  await denied(as(T1, `update cars set rating = 5 where id = '${car}'`)); await as(T1, `update cars set followed_at = now(), follow_note = 'تمام' where id = '${car}'`);
  assert.equal(((await as(T1, 'select * from cars')).rows[0].track), code);
  await db.exec(`update cars set received_on = current_date - 60, delivered_on = current_date - 40 where id = '${car}'`); assert.equal(await see(), null);
  await denied(as('', 'select * from cars', 'anon')); await denied(as('', `select share_car('${car}', true)`, 'anon')); await denied(as(OFF, `select share_car('${car}', true)`)); await denied(as(T1, `update cars set track = gen_random_uuid() where id = '${car}'`));
  await db.exec(`update cars set delivered_on = null where id = '${car}'`); await as(T1, `select share_car('${car}', false)`); assert.equal(await see(), null);
  assert.equal((await as('', `select track_car('${id(9)}') x`, 'anon')).rows[0].x, null); await db.exec(`delete from cars where id = '${car}'`);
});
await t('المخزن: الصرف للكل والإضافة للإدارة والرصيد ما ينزلش عن صفر', async () => {
  await denied(as(T1, "insert into parts (name, qty) values ('مكثف', 5)"));
  const p = (await as(SUPER, "insert into parts (name, qty, low) values ('مكثف', 5, 2) returning id")).rows[0].id;
  assert.equal((await as(T1, `select move_part('${p}', -2) q`)).rows[0].q, 3);
  await assert.rejects(as(T1, `select move_part('${p}', -4)`), /not enough/); await denied(as(T1, `select move_part('${p}', 3)`)); await denied(as(ADMIN, `update parts set qty = 99 where id = '${p}'`)); await denied(as(T1, `insert into part_moves (part, change) values ('${p}', 1)`));
  await assert.rejects(as(ADMIN, `select move_part('${p}', 0)`), /check/);
  const other = (await as(ADMIN, "insert into tasks (title, kind) values ('مش بتاعته', 'ecu') returning id")).rows[0].id;
  await denied(as(T1, `select move_part('${p}', -1, '${other}')`)); await as(ADMIN, `select move_part('${p}', 4, '${other}')`);
  assert.deepEqual((await as(T1, 'select change, who from part_moves order by at')).rows, [{ change: 5, who: SUPER }, { change: -2, who: T1 }, { change: 4, who: ADMIN }]);
  await denied(as('', 'select * from parts', 'anon')); assert.equal((await as(OFF, 'select * from parts')).rows.length, 0); await denied(as(OFF, `select move_part('${p}', -1)`));
  await db.exec(`delete from tasks where id = '${other}'`); await as(SUPER, 'delete from parts'); assert.equal((await as(ADMIN, 'select * from part_moves')).rows.length, 0);
});
await t('التجريبي: المواعيد وعرض السعر والعدد', async () => {
  await as(T1, "insert into bookings (day, car, phone) values (current_date + 1, 'كيا سيراتو', '01000000003')"); await as(T1, "update bookings set status = 'came'");
  await as(T1, 'delete from bookings'); assert.equal((await as(T1, 'select * from bookings')).rows.length, 1); await as(SUPER, 'delete from bookings');
  const car = (await as(T1, "insert into cars (make, received_on) values ('كيا', current_date) returning id")).rows[0].id, code = (await as(T1, `select share_car('${car}', true) c`)).rows[0].c;
  const see = async () => (await as('', `select track_quote('${code}') x`, 'anon')).rows[0].x, say = async (q, yes) => (await as('', `select answer_quote('${code}', '${q}', ${yes}, 'تمام') ok`, 'anon')).rows[0].ok;
  const offer = async n => (await as(SUPER, `insert into quotes (car, amount, details) values ('${car}', ${n}, 'تغيير البوردة') returning id`)).rows[0].id;
  assert.equal(await see(), null); await denied(as(T1, `insert into quotes (car, amount, details) values ('${car}', 5, 'لأ')`));
  const a = await offer(900); await new Promise(r => setTimeout(r, 20)); const b = await offer(700); assert.deepEqual(await see(), { id: b, amount: 700, details: 'تغيير البوردة', agreed: null });
  assert.equal(await say(a, true), false); assert.equal(await say(b, true), true); assert.equal(await say(b, false), false); assert.equal((await see()).agreed, true);
  await denied(as(SUPER, `update quotes set agreed = false where id = '${b}'`)); await denied(as('', 'select * from quotes', 'anon'));
  await as(SUPER, "update extras set enabled = false where name = 'quotes'"); assert.notEqual(await see(), null); await as(ADMIN, "update extras set enabled = false where name = 'quotes'"); assert.equal(await see(), null);
  await denied(as(T1, "insert into tools (name) values ('أفو')")); await as(SUPER, `insert into tools (name, holder) values ('أفو', '${T1}')`); assert.equal((await as(T1, 'select * from tools')).rows.length, 1);
  for (const x of ['extras', 'bookings', 'quotes', 'tools']) { await denied(as('', `select * from ${x}`, 'anon')); assert.equal((await as(OFF, `select * from ${x}`)).rows.length, 0); }
  await as(SUPER, 'delete from tools'); await db.exec(`delete from cars where id = '${car}'`);
});
await t('مكان المدرب: بموافقته وفي الشغل بس، والإدارة بس تشوفه، وبيتمسح لما ينصرف', async () => {
  const share = async who => (await as(who, 'select share_place(30.05, 31.24, 12.4) ok')).rows[0].ok, see = async who => (await as(who, 'select who, accuracy from places')).rows;
  await as(T1, 'select clock(false)'); assert.equal(await share(T1), false); assert.equal((await see(ADMIN)).length, 0);
  await as(T1, 'select clock(true)'); assert.equal(await share(T1), true); assert.equal(await share(T1), true);
  assert.deepEqual(await see(SUPER), [{ who: T1, accuracy: 12 }]); assert.equal((await see(T1)).length, 1); assert.equal((await see(T2)).length, 0); assert.equal((await see(OFF)).length, 0);
  assert.equal((await db.query("select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'places'")).rows.length, 1);
  await denied(as(T1, 'update places set lat = 1')); await denied(as(T1, `insert into places (who, lat, lng) values ('${T2}', 1, 1)`)); await denied(as('', 'select * from places', 'anon')); await denied(as('', 'select share_place(1, 1, 1)', 'anon'));
  await as(T2, 'select hide_place()'); assert.equal((await see(ADMIN)).length, 1); await as(T1, 'select hide_place()'); assert.equal((await see(ADMIN)).length, 0);
  await share(T1); await as(T1, 'select clock(false)'); assert.equal((await see(ADMIN)).length, 0);
});
await t('أمر الشغل للمدير والمشرف: طلب المدرب ما يتحولش لشغل من غير ردهم', async () => {
  const R = (await as(T1, `insert into tasks (title, kind, assignee, status, question) values ('طلب لنفسه', 'other', '${T1}', 'blocked', 'محتاج عدة') returning id`)).rows[0].id, st = async () => (await as(ADMIN, `select status from tasks where id = '${R}'`)).rows[0].status, set = (u, x) => as(u, `update tasks set ${x} where id = '${R}'`);
  await set(T1, "status = 'todo'"); assert.equal(await st(), 'blocked'); await set(T1, "status = 'doing'"); assert.equal(await st(), 'blocked');
  await set(T1, "status = 'done'"); assert.equal(await st(), 'done'); await set(T1, "status = 'todo'"); assert.equal(await st(), 'done'); await set(T1, "status = 'blocked'"); assert.equal(await st(), 'blocked');
  await set(SUPER, "answer = 'موافق'"); assert.equal(await st(), 'todo'); await set(T1, "status = 'doing'"); assert.equal(await st(), 'todo'); await set(T1, "status = 'done'"); await set(T1, "status = 'todo'"); assert.equal(await st(), 'todo');
  await as(ADMIN, `delete from tasks where id = '${R}'`);
});
await t('الشات الخاص: الاتنين بس يشوفوه، ولا حتى المدير', async () => {
  const say = (u, to, body) => as(u, `insert into messages (peer, body) values ('${to}', '${body}') returning *`).then(r => r.rows[0]), sees = async (u, x) => (await as(u, `select * from messages where id = '${x}'`)).rows.length;
  const m = await say(T1, T2, 'كلام بينا');
  assert.deepEqual([await sees(T1, m.id), await sees(T2, m.id), await sees(ADMIN, m.id), await sees(SUPER, m.id), await sees(OFF, m.id)], [1, 1, 0, 0, 0]); await denied(as('', 'select * from messages', 'anon'));
  await denied(say(T1, T1, 'لنفسه')); await denied(say(T1, OFF, 'لموقوف')); await denied(say(OFF, T1, 'دخيل')); await denied(as(T1, `insert into messages (peer, author, body) values ('${T2}', '${ADMIN}', 'مزورة')`));
  await as(ADMIN, `delete from messages where id = '${m.id}'`); assert.equal(await sees(T2, m.id), 1); await as(T2, `delete from messages where id = '${m.id}'`); assert.equal(await sees(T1, m.id), 1);
  const r = (await as(T2, `insert into messages (peer, body, reply) values ('${T1}', 'رد', '${m.id}') returning id`)).rows[0].id; await as(T1, `delete from messages where id = '${m.id}'`); assert.equal((await as(T1, `select reply from messages where id = '${r}'`)).rows[0].reply, null);
  const g = (await as(T1, "insert into messages (body) values ('للجروب') returning id")).rows[0].id; assert.equal(await sees(ADMIN, g), 1); assert.equal(await sees(T2, g), 1); assert.equal(await sees(OFF, g), 0);
  // ملف المحادثة الخاصة
  const path = `${T1}/${id(7)}`; await as(T1, `insert into storage.objects (bucket_id, name) values ('chat', '${path}')`); await as(T1, `insert into messages (peer, file) values ('${T2}', '{"path":"${path}","name":"x","type":"image/jpeg"}')`);
  const file = async u => (await as(u, "select * from storage.objects where bucket_id = 'chat'")).rows.length; assert.deepEqual([await file(T1), await file(T2), await file(ADMIN), await file(SUPER)], [1, 1, 0, 0]);
  await db.exec("delete from messages where peer is not null or body = 'للجروب'; delete from storage.objects");
});
await t('تعديل الرسالة لصاحبها في ربع ساعة، والتفاعل باسم صاحبه', async () => {
  const m = (await as(T1, `insert into messages (peer, body) values ('${T2}', 'قبل') returning id`)).rows[0].id, get = async () => (await as(T1, `select * from messages where id = '${m}'`)).rows[0], fix = (u, x) => as(u, `update messages set body = '${x}' where id = '${m}'`);
  await fix(T2, 'سرقة'); assert.equal((await get()).body, 'قبل'); await fix(T1, 'بعد'); assert.equal((await get()).body, 'بعد'); assert.ok((await get()).edited_at);
  await denied(as(T1, `update messages set author = '${ADMIN}' where id = '${m}'`)); await denied(as(T1, `update messages set peer = null where id = '${m}'`)); await denied(as(T1, "update messages set signs = '{}'"));
  await as(T2, `select react('${m}', '👍')`); await as(ADMIN, `select react('${m}', '😂')`); assert.deepEqual((await get()).signs, { [T2]: '👍' }); await as(T2, `select react('${m}', '')`); assert.deepEqual((await get()).signs, {});
  await denied(as(T2, `select react('${m}', '<b>')`)); await denied(as(OFF, `select react('${m}', '👍')`));
  await db.exec(`update messages set at = now() - interval '16 minutes' where id = '${m}'`); await fix(T1, 'متأخر'); assert.equal((await get()).body, 'بعد');
  const n = (await as(ADMIN, "insert into messages (body, notice) values ('إعلان', true) returning id")).rows[0].id; await as(ADMIN, `update messages set body = 'غيره' where id = '${n}'`); assert.equal((await as(T1, `select body from messages where id = '${n}'`)).rows[0].body, 'إعلان');
  await db.exec(`delete from messages where id in ('${m}', '${n}')`);
});
await t('وصلت واتقرت: كل واحد يعلم باسمه، وعلامة الخاص للطرف التاني بس', async () => {
  const mark = (u, place, at, seen) => as(u, `select mark_chat('${place}', ${at}, ${seen})`), rows = async u => (await as(u, 'select * from chat_marks')).rows;
  await mark(T2, T1, 'now()', false); let r = (await rows(T1)).find(x => x.who === T2 && x.chat === T1); assert.ok(r.got_at); assert.equal(r.read_at, null);
  await mark(T2, T1, "now() + interval '1 day'", true); r = (await rows(T1)).find(x => x.who === T2 && x.chat === T1); assert.ok(r.read_at <= new Date()); const was = +r.read_at; await mark(T2, T1, "now() - interval '1 day'", true); assert.equal(+(await rows(T1)).find(x => x.who === T2 && x.chat === T1).read_at, was);
  assert.equal((await rows(ADMIN)).some(x => x.chat === T1), false); await mark(T2, 'all', 'now()', true); assert.ok((await rows(ADMIN)).some(x => x.who === T2 && x.chat === 'all'));
  await denied(mark(OFF, 'all', 'now()', true)); await denied(mark(T1, id(0), 'now()', true)); await denied(as(T1, "insert into chat_marks (who, chat) values (auth.uid(), 'all')")); await denied(as('', 'select * from chat_marks', 'anon'));
  await as(T2, 'select here()'); await as(OFF, 'select here()'); assert.deepEqual((await as(T1, 'select who from last_seen')).rows.map(x => x.who), [T2]); assert.equal((await as(OFF, 'select * from last_seen')).rows.length, 0); await denied(as('', 'select here()', 'anon'));
});
await t('اشتراك جديد: الكود عند المدير والمشرف بس، ومرة واحدة، وبيقف بعد 5 غلط', async () => {
  const ask = (u, n = 'طالب جديد') => as(u, `insert into enrolls (name, phone, start_date, paid) values ('${n}', '01000000009', '2027-01-02', true) returning id`).then(r => r.rows[0].id), go = async (u, x, c) => (await as(u, `select activate_course('${x}', '${c}') r`)).rows[0].r, codes = async u => (await as(u, 'select * from enroll_codes')).rows;
  await denied(ask(T1)); await as(ADMIN, "update extras set enabled = true where name = 'enrolls'");
  const a = await ask(T1); await denied(ask(OFF)); assert.equal((await codes(T1)).length, 0); const [c] = await codes(ADMIN); assert.deepEqual(await codes(SUPER), [c]); await assert.rejects(as(T1, "insert into enrolls (name, phone, start_date) values ('ما دفعش', '01000000009', '2027-01-02')"), /check/); assert.match(c.code, /^\d{6}$/);
  const bad = c.code === '000000' ? '111111' : '000000'; for (const left of [4, 3, 2, 1, 0, 0]) assert.deepEqual(await go(T1, a, bad), { left }); assert.deepEqual(await go(T1, a, c.code), { left: 0 });
  await denied(as(T1, `select renew_code('${a}')`)); await denied(as(T2, `select renew_code('${a}')`)); await as(SUPER, `select renew_code('${a}')`); const code = (await codes(ADMIN))[0].code;
  await denied(go(T2, a, code)); await denied(go(OFF, a, code)); await denied(as('', `select activate_course('${a}', '${code}')`, 'anon')); await denied(as(T1, "insert into enrolls (name, phone, start_date, done_at) values ('مزور', '01000000009', '2027-01-02', now())")); await denied(as(T1, 'update enrolls set done_at = now()'));
  const { student } = await go(T1, a, ' ' + code + ' '); assert.equal((await as(T1, `select name, status from students where id = '${student}'`)).rows[0].status, 'active'); assert.equal((await codes(ADMIN)).length, 0); await denied(go(T1, a, code));
  await as(ADMIN, `delete from enrolls where id = '${a}'`); assert.equal((await as(ADMIN, 'select * from enrolls')).rows.length, 1);
  const b = await ask(SUPER, 'طلب اتلغى'); await as(T1, `delete from enrolls where id = '${b}'`); assert.equal((await as(ADMIN, 'select * from enrolls')).rows.length, 2); await as(SUPER, `delete from enrolls where id = '${b}'`); assert.equal((await as(ADMIN, 'select * from enrolls')).rows.length, 1); assert.equal((await as(OFF, 'select * from enrolls')).rows.length, 0); await denied(as('', 'select * from enrolls', 'anon'));
  await as(ADMIN, `delete from students where id = '${student}'`);
});
await t('الجامعي 8 محاضرات والباقي 16، والنوع بيتنقل مع كود التفعيل', async () => {
  const mk = async k => (await as(ADMIN, `insert into students (name, phone, start_date, kind) values ('نوع ${k}', '01000000033', '2026-11-17', '${k}') returning id`)).rows[0].id, mark = (id, n) => as(T1, `insert into attendance (student_id, slot, status, held_on) values ('${id}', ${n}, 'present', '2026-11-17')`);
  const u = await mk('uni'), g = await mk('eng'); await assert.rejects(mk('xx'), /check/);
  for (let i = 1; i <= 8; i++) { await mark(u, i); await mark(g, i); } await assert.rejects(mark(u, 9), /too_many/); await mark(g, 9);
  await assert.rejects(as(ADMIN, `update students set kind = 'uni' where id = '${g}'`), /too_many/); await as(ADMIN, `update students set kind = 'tech' where id = '${u}'`); await mark(u, 9);
  const e = (await as(T1, "insert into enrolls (name, phone, start_date, paid, kind) values ('طالب جامعي', '01000000034', '2027-01-02', true, 'uni') returning id")).rows[0].id, code = (await as(ADMIN, `select code from enroll_codes where enroll = '${e}'`)).rows[0].code, made = (await as(T1, `select activate_course('${e}', '${code}') r`)).rows[0].r.student;
  assert.equal((await as(T1, `select kind from students where id = '${made}'`)).rows[0].kind, 'uni');
  const f = (await as(T1, "insert into students (name, phone, start_date) values ('متابعة الأول', '01000000035', '2026-12-01') returning id")).rows[0].id, e2 = (await as(T1, "insert into enrolls (name, phone, start_date, paid) values (' متابعة الأول ', '01000000035', '2027-01-02', true) returning id")).rows[0].id, c2 = (await as(ADMIN, `select code from enroll_codes where enroll = '${e2}'`)).rows[0].code;
  assert.equal((await as(T1, `select activate_course('${e2}', '${c2}') r`)).rows[0].r.student, f); assert.equal((await as(T1, "select * from students where phone = '01000000035'")).rows.length, 1);
  for (const id of [u, g, made, f]) await as(ADMIN, `delete from students where id = '${id}'`);
});
await t('نسيت كلمة السر: طلب واحد لكل حساب، ومن غير ما يبان مين موجود', async () => {
  const ask = n => as('', `select forgot_password('${n}') x`, 'anon'), all = u => as(u, 'select * from resets'), user = (await as(ADMIN, `select username u from profiles where id = '${T1}'`)).rows[0].u;
  assert.deepEqual((await ask(user)).rows, (await ask('nobody_here')).rows); await ask(' ' + user.toUpperCase() + ' ');
  assert.deepEqual((await all(ADMIN)).rows.map(r => r.who), [T1]); assert.equal((await all(SUPER)).rows.length, 1); assert.equal((await all(T1)).rows.length, 0); assert.equal((await all(OFF)).rows.length, 0); await denied(as('', 'select * from resets', 'anon'));
  await denied(as(T1, `insert into resets (who) values ('${T2}')`)); await denied(as(ADMIN, 'update resets set done_at = now()'));
  await db.exec(`update profiles set must_change = true where id = '${T1}'`); assert.ok((await all(ADMIN)).rows[0].done_at); await db.exec(`update profiles set must_change = false where id = '${T1}'`); await db.exec('delete from resets');
});
await t('الحسابات: المدير والمشرف بس يشوفوا الفلوس، والمدرب يبعت مبلغ شغلانته من غير ما يقراه', async () => {
  const all = (u, role) => as(u, 'select * from income', role), T9 = id(8); await db.exec('delete from income');
  await db.exec(`insert into auth.users values ('${T9}'); insert into profiles (id, username, full_name, role, active) values ('${T9}', 'nine', 'مدرب تاني', 'trainer', true)`);
  const car = (await as(T1, "insert into cars (make, model, cost, received_on) values ('سكودا', 'اوكتافيا', 750, current_date) returning *")).rows[0]; assert.equal(car.cost, null);
  assert.equal((await as(T1, `update cars set cost = 90 where id = '${car.id}' returning cost`)).rows[0].cost, null);
  assert.deepEqual((await all(SUPER)).rows.map(r => [r.title, r.amount, r.car]), [['سكودا اوكتافيا', '750.00', car.id], ['سكودا اوكتافيا', '90.00', car.id]]);
  const job = (await as(ADMIN, `insert into tasks (title, kind, assignee, car) values ('تغيير البوردة', 'car', '${T1}', '${car.id}') returning id`)).rows[0].id, price = (u, n, role) => as(u, `select job_price('${job}', ${n})`, role);
  await denied(price(T1, 500)); await as(T1, `update tasks set status = 'done', report = 'تمام' where id = '${job}'`);
  for (const bad of ['-1', 'null', '100000000', "'NaN'"]) await assert.rejects(price(T1, bad), /invalid|numeric/);
  await price(T1, 500); await price(T1, 650.456); for (const u of [T9, OFF, NOBODY]) await denied(price(u, 5)); await denied(price('', 5, 'anon'));
  const row = (await all(ADMIN)).rows.find(r => r.task === job); assert.deepEqual([row.amount, row.title, row.car, row.created_by, row.source], ['650.46', 'تغيير البوردة', car.id, T1, 'car']);
  for (const u of [T1, T9, OFF, NOBODY]) assert.equal((await all(u)).rows.length, 0); await denied(all('', 'anon'));
  await denied(as(T1, "insert into income (source, title, amount) values ('car', 'من بره', 5)")); await as(T1, 'update income set amount = 1'); await as(T1, 'delete from income'); assert.equal((await all(ADMIN)).rows.length, 3);
  for (const r of (await as(T1, 'select * from cars')).rows) assert.equal(r.cost, null);
  await db.exec(`alter table tasks disable trigger user; update tasks set done_at = now() - interval '2 days' where id = '${job}'; alter table tasks enable trigger user`); await denied(price(T1, 5)); await price(SUPER, 700);
  await as(SUPER, "insert into income (source, course, title, amount) values ('course', 'keys', 'طالب المفاتيح', 3000)"); await assert.rejects(as(SUPER, "insert into income (source, title, amount) values ('course', 'من غير كورس', 3000)"), /check/); await assert.rejects(as(SUPER, "insert into income (source, course, title, amount) values ('course', 'cook', 'كورس غلط', 3000)"), /check/);
  await as(SUPER, `insert into quotes (car, amount, details) values ('${car.id}', 900, 'عرض')`); assert.equal((await as(T1, 'select * from quotes')).rows.length, 0); assert.ok((await as(ADMIN, 'select * from quotes')).rows.length > 0);
  await as(ADMIN, `delete from tasks where id = '${job}'`); await as(ADMIN, `delete from cars where id = '${car.id}'`); const kept = (await all(ADMIN)).rows; assert.equal(kept.length, 4); assert.ok(kept.every(r => !r.car && !r.task));
  assert.ok((await as(ADMIN, "select * from activity where kind = 'income_edit' and detail ->> 'amount' = '700.00'")).rows.length); assert.equal((await as(T1, 'select * from activity')).rows.length, 0);
  await db.exec(`delete from income; delete from activity where kind like 'income%'; delete from auth.users where id = '${T9}'`);
});
await t('ملفات العربية: الكل يرفع، والمدير والمشرف بس يشوفوا، والمسح للمدير', async () => {
  await db.exec('delete from activity'); const uuid = () => crypto.randomUUID(), car = (await as(T1, "insert into cars (make, model, year, received_on) values ('كيا', 'سيراتو', 2015, current_date) returning id")).rows[0].id;
  const up = (u, path, role) => as(u, `insert into storage.objects (bucket_id, name) values ('cars', '${path}')`, role), add = (u, path, x = {}) => as(u, `insert into car_files (car, kind, name, size, path) values ('${x.car || car}', '${x.kind || 'original'}', '${x.name ?? 'read.bin'}', ${x.size ?? 2097152}, '${path}')`), rows = (u, role) => as(u, 'select * from car_files order by created_at', role).then(r => r.rows), seen = u => as(u, "select * from storage.objects where bucket_id = 'cars'").then(r => r.rows.length);
  const a = `${T1}/${uuid()}`, b = `${SUPER}/${uuid()}`; await up(T1, a); await add(T1, a); await up(SUPER, b); await add(SUPER, b, { kind: 'edited', name: 'mod.bin' });
  for (const u of [ADMIN, SUPER]) { assert.deepEqual((await rows(u)).map(r => [r.kind, r.name, r.car_name, r.make, r.created_by]), [['original', 'read.bin', 'كيا سيراتو 2015', 'كيا', T1], ['edited', 'mod.bin', 'كيا سيراتو 2015', 'كيا', SUPER]]); assert.equal(await seen(u), 2); }
  for (const u of [T1, OFF, NOBODY]) { assert.equal((await rows(u)).length, 0); assert.equal(await seen(u), 0); } await denied(rows('', 'anon'));
  for (const u of [OFF, NOBODY]) { await denied(up(u, `${u}/${uuid()}`)); await denied(add(u, `${u}/${uuid()}`)); } await denied(up(T1, `${SUPER}/${uuid()}`)); await denied(add(T1, `${SUPER}/${uuid()}`));
  const mine = () => `${T1}/${uuid()}`; await assert.rejects(add(T1, mine(), { kind: 'other' }), /check/); await assert.rejects(add(T1, mine(), { name: ' ' }), /check/); await assert.rejects(add(T1, mine(), { size: 0 }), /check/); await assert.rejects(add(T1, mine(), { car: uuid() }), /invalid car/); await assert.rejects(add(T1, a), /unique/);
  await denied(as(T1, `insert into car_files (car, kind, name, size, path, created_by) values ('${car}', 'original', 'x', 1, '${mine()}', '${ADMIN}')`)); await denied(as(SUPER, "update car_files set name = 'غيره'"));
  for (const u of [T1, SUPER]) { await as(u, 'delete from car_files'); await as(u, "delete from storage.objects where bucket_id = 'cars'"); } assert.equal((await rows(ADMIN)).length, 2); assert.equal(await seen(ADMIN), 2);
  await as(T1, `update cars set model = 'K3', make = 'KIA' where id = '${car}'`); assert.deepEqual((await rows(ADMIN)).map(r => [r.car_name, r.make]), [['KIA K3 2015', 'KIA'], ['KIA K3 2015', 'KIA']]);
  await as(ADMIN, `delete from cars where id = '${car}'`); assert.deepEqual((await rows(SUPER)).map(r => [r.car, r.car_name, r.make]), [[null, 'KIA K3 2015', 'KIA'], [null, 'KIA K3 2015', 'KIA']]);
  await as(ADMIN, "delete from car_files where kind = 'edited'"); assert.equal((await rows(ADMIN)).length, 1); assert.deepEqual((await as(ADMIN, "select kind, detail ->> 'name' as n from activity where kind like 'file%' order by id")).rows.map(r => [r.kind, r.n]), [['file_add', 'read.bin'], ['file_add', 'mod.bin'], ['file_delete', 'mod.bin']]);
  assert.deepEqual((await db.query("select public, file_size_limit::int as max from storage.buckets where id = 'cars'")).rows, [{ public: false, max: 26214400 }]);
  await db.exec("delete from car_files; delete from storage.objects; delete from activity");
});
await t('الإشعار بيروح لأصحابه بس، والموبايل بيتسجل لصاحبه', async () => {
  const key = 'B' + 'a'.repeat(86), auth = 'a'.repeat(22), save = (u, tok, role) => as(u, `select save_device('${tok}', '${key}', '${auth}') as ok`, role), tok = x => x.repeat(30);
  const sent = async () => { const r = (await db.query('select p.kind, p.who, p.row_id from pushes p join net.sent s on s.body ->> \'id\' = p.id::text')).rows; await db.exec('delete from pushes; delete from net.sent'); return r.map(x => [x.kind, [...x.who].sort()]); };
  await db.exec('delete from pushes; delete from net.sent');
  await as(ADMIN, "insert into messages (body) values ('محدش مسجل موبايل')"); assert.deepEqual(await sent(), []);
  for (const u of [OFF, NOBODY]) await denied(save(u, tok('x'))); await denied(save('', tok('x'), 'anon')); await assert.rejects(save(T1, 'short'), /check/);
  for (const [u, x] of [[ADMIN, 'a'], [T1, 'b'], [SUPER, 'c']]) assert.equal((await save(u, tok(x))).rows[0].ok, true);
  for (const x of ['devices', 'pushes']) for (const r of ['authenticated', 'anon']) await denied(as(ADMIN, `select * from ${x}`, r));
  for (const x of ["push('message', gen_random_uuid(), '{}')", 'push_leads(null)']) await denied(as(ADMIN, 'select ' + x));
  await as(T1, "insert into messages (body) values ('للجروب')"); assert.deepEqual(await sent(), [['message', [ADMIN, SUPER]]]);
  await as(ADMIN, `insert into messages (body, peer) values ('خاص', '${T1}')`); assert.deepEqual(await sent(), [['message', [T1]]]);
  const call = (await as(ADMIN, `insert into calls (people, video) values ('{${T1},${SUPER}}', false) returning id`)).rows[0].id; assert.deepEqual(await sent(), [['call', [T1, SUPER]]]);
  await as(T1, `select answer_call('${call}', true)`); assert.deepEqual(await sent(), [['hush', [T1]]]);
  await as(ADMIN, `select end_call('${call}')`); assert.deepEqual(await sent(), [['hush', [T1, SUPER]]]);
  const job = (await as(ADMIN, `insert into tasks (title, kind, assignee) values ('شغل بإشعار', 'car', '${T1}') returning id`)).rows[0].id; assert.deepEqual(await sent(), [['job', [T1]]]);
  await as(ADMIN, `insert into messages (body, task) values ('على الشغلانة', '${job}')`); assert.deepEqual(await sent(), [['message', [T1, SUPER]]]);
  await as(T1, `update tasks set status = 'blocked', question = 'أجيب منين' where id = '${job}'`); assert.deepEqual(await sent(), [['ask', [ADMIN, SUPER]]]);
  await as(SUPER, `update tasks set answer = 'من المخزن' where id = '${job}'`); assert.deepEqual(await sent(), [['answer', [T1]]]);
  await as(T1, `update tasks set status = 'done', report = 'خلص' where id = '${job}'`); assert.deepEqual(await sent(), [['done', [ADMIN, SUPER]]]);
  // نفس الموبايل دخل عليه حد تاني، وبعدها خرج
  await save(SUPER, tok('b')); await as(ADMIN, `insert into messages (body, peer) values ('مش لحد', '${T1}')`); assert.deepEqual(await sent(), []);
  await as(T1, `select drop_device('${tok('b')}')`); assert.equal((await db.query('select * from devices')).rows.length, 3); await as(SUPER, `select drop_device('${tok('b')}')`); assert.equal((await db.query('select * from devices')).rows.length, 2);
  await db.exec(`update devices set dead = true where token = '${tok('c')}'`); assert.equal((await save(SUPER, tok('c'))).rows[0].ok, false);
  // خدمة الإرسال واقعة: الرسالة بتتبعت عادي
  await db.exec('alter table net.sent rename to away'); await as(T1, "insert into messages (body) values ('برضه وصلت')"); await db.exec('alter table net.away rename to sent'); assert.equal((await as(ADMIN, "select * from messages where body = 'برضه وصلت'")).rows.length, 1);
  await db.exec(`delete from messages where peer is not null or task = '${job}' or body in ('محدش مسجل موبايل', 'للجروب', 'برضه وصلت'); delete from calls where id = '${call}'; delete from tasks where id = '${job}'; delete from devices; delete from pushes`);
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
