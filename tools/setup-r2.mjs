// تشغيل تخزين الملفات على Cloudflare R2. الخطوات مكتوبة في README
//   node tools/setup-r2.mjs check   يجرب الحساب والمفاتيح: يرفع ملف صغير ويفتحه ويمسحه
//   node tools/setup-r2.mjs on      يخلي الملفات الجديدة تروح R2 (على الجهاز ده لحد ما الموقع يترفع)
//   node tools/setup-r2.mjs off     يرجع الملفات الجديدة على Supabase، واللي على R2 يفضل بيفتح
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { signUrl } from '../supabase/functions/files/r2.ts';

const at = p => new URL(`../${p}`, import.meta.url), ENV = at('supabase/r2.local.env'), CONFIG = at('docs/js/config.js'), PAGE = at('docs/index.html');
const SITE = 'https://elgendy-center.gendy-academy.workers.dev', stop = m => { console.error(m); process.exit(1); };
const cmd = process.argv[2];

if (cmd === 'off') {
  writeFileSync(CONFIG, readFileSync(CONFIG, 'utf8').replace(/FILES = '\w+'/, "FILES = 'supabase'"));
  console.log('الملفات الجديدة هتروح على Supabase. ارفع الموقع عشان تتطبق.'); process.exit();
}
if (!['check', 'on'].includes(cmd)) stop('اكتب: check أو on أو off');
if (!existsSync(ENV)) {
  writeFileSync(ENV, 'R2_ACCOUNT_ID=\nR2_BUCKET=elgendy-files\nR2_KEY=\nR2_SECRET=\n');
  stop('اتعمل ملف supabase/r2.local.env. املاه من حساب Cloudflare وشغل الأمر تاني. الملف ده بيفضل على جهازك ومش بيترفع.');
}
const env = Object.fromEntries(readFileSync(ENV, 'utf8').split(/\r?\n/).filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
if (!/^[0-9a-f]{32}$/.test(env.R2_ACCOUNT_ID) || !env.R2_BUCKET || !env.R2_KEY || !env.R2_SECRET) stop('ملف supabase/r2.local.env ناقص أو رقم الحساب مش مظبوط.');
const host = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket = { endpoint: host, bucket: env.R2_BUCKET, key: env.R2_KEY, secret: env.R2_SECRET };

const path = `check/${crypto.randomUUID()}`, body = 'elgendy', type = 'text/plain', step = (ok, name, r) => { if (!ok) stop(`${name}: ما نفعش (${r.status}). راجع المفاتيح والصلاحية واسم المخزن.`); console.log(`${name}: تمام`); };
let r = await fetch(await signUrl(bucket, 'PUT', path, 60, { 'content-length': String(body.length), 'content-type': type }), { method: 'PUT', body, headers: { 'content-type': type } }); step(r.ok, 'الرفع', r);
r = await fetch(await signUrl(bucket, 'GET', path, 60)); step(r.ok && await r.text() === body, 'الفتح', r);
r = await fetch(`${host}/${env.R2_BUCKET}/${path}`); step(!r.ok, 'مقفول على الغريب', r);
r = await fetch(await signUrl(bucket, 'DELETE', path, 60), { method: 'DELETE' }); step(r.ok, 'المسح', r);
r = await fetch(`${host}/${env.R2_BUCKET}/${path}`, { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } });
if (r.headers.get('access-control-allow-origin') !== SITE) stop('السماح للموقع: ناقص. حط محتوى tools/r2-cors.json في إعدادات CORS للمخزن.');
console.log('السماح للموقع: تمام');

if (cmd === 'on') {
  writeFileSync(CONFIG, readFileSync(CONFIG, 'utf8').replace(/FILES = '\w+'/, "FILES = 'r2'"));
  // الموقع يتصل بالمخزن ده بالاسم بس
  const page = readFileSync(PAGE, 'utf8').replace(/ https:\/\/\w+\.r2\.cloudflarestorage\.com/g, '');
  writeFileSync(PAGE, page.replace(/((?:img-src|media-src|connect-src) [^;"]*)/g, `$1 ${host}`));
  console.log('اتفعل على الجهاز ده. فاضل رفع الموقع.');
}
