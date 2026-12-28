// تجهيز السيرفر مرة واحدة، بعد ما صاحب الحساب يسجل دخوله: npx supabase login
// التشغيل: node tools/setup-cloud.mjs <project-ref>
// بيعمل الجداول والصلاحيات، ويرفع دالة الحسابات، ويعمل حسابات الفريق من tools/team.local.json
// كلمات السر المؤقتة بتتكتب في accounts.local.txt على الجهاز ده بس (ملفات .local مش بتترفع)
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ref = process.argv[2];
if (!/^[a-z0-9]{20}$/.test(ref || '')) { console.error('اكتب رقم المشروع: node tools/setup-cloud.mjs <project-ref>'); process.exit(1); }
const root = fileURLToPath(new URL('../', import.meta.url));
const team = JSON.parse(readFileSync(root + 'tools/team.local.json', 'utf8'));
const cli = (args, quiet) => {
  const r = spawnSync(`npx --yes supabase@3.8.0 ${args}`, { cwd: root, shell: true, encoding: 'utf8', stdio: ['inherit', quiet ? 'pipe' : 'inherit', 'inherit'] });
  if (r.status) { console.error('وقف عند: supabase ' + args.split(' ').slice(0, 2).join(' ')); process.exit(1); }
  return r.stdout;
};
cli(`link ${ref}`);
cli(`db push --remote=${ref} --yes`);
cli(`config push --remote=${ref} --yes`); // بيقفل التسجيل العام
// دالة الحسابات بتترفع لوحدها بعد موافقة صاحب المشروع: npx supabase functions deploy team --remote=<project-ref> --use-api
const list = JSON.parse(cli(`projects api-keys --remote=${ref} --reveal --output json`, true));
const key = (type, old) => (list.find(k => k.type === type) || list.find(k => k.name === old))?.api_key;
const keys = { anon: key('publishable', 'anon'), service_role: key('secret', 'service_role') };
if (!keys.anon || !keys.service_role) { console.error('مفاتيح المشروع ما رجعتش'); process.exit(1); }

const url = `https://${ref}.supabase.co`;
const call = async (path, body, method = 'POST') => {
  const r = await fetch(url + path, { method, headers: { apikey: keys.service_role, Authorization: `Bearer ${keys.service_role}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { ok: r.ok, body: text ? JSON.parse(text) : null };
};
const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
const have = (await call('/rest/v1/profiles?select=username', null, 'GET')).body.map(p => p.username);
for (const { username, full_name, role } of team) {
  if (have.includes(username)) { console.log(`${username} موجود`); continue; }
  const password = Array.from({ length: 10 }, () => abc[randomInt(abc.length)]).join('');
  const u = await call('/auth/v1/admin/users', { email: `${username}@team.gendyecu.com`, password, email_confirm: true });
  if (!u.ok) { console.error(username, u.body); process.exit(1); }
  const p = await call('/rest/v1/profiles', { id: u.body.id, username, full_name, role });
  if (!p.ok) { await call(`/auth/v1/admin/users/${u.body.id}`, null, 'DELETE'); console.error(username, p.body); process.exit(1); }
  appendFileSync(root + 'accounts.local.txt', `${full_name}\nاسم الدخول: ${username}\nكلمة السر المؤقتة: ${password}\n\n`);
  console.log(`${username} اتعمل`);
}
// المفتاح ده عام ومكانه الموقع. الحماية كلها في صلاحيات القاعدة
writeFileSync(root + 'docs/js/config.js', `export const SUPABASE_URL = '${url}';\nexport const SUPABASE_KEY = '${keys.anon}';\n`);
console.log('السيرفر جاهز. كلمات السر في accounts.local.txt');
