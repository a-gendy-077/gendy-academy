// رفع الموقع على Cloudflare: node tools/deploy-cf.mjs "وصف التعديل"
// بيرفع ملفات الموقع بس (docs)، من غير كود القاعدة والأدوات. محتاج دخول مرة واحدة: npx wrangler@4 login
import { spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), stop = m => { console.error(m); process.exit(1); };
const odd = readdirSync(root + 'docs', { recursive: true }).filter(f => /\.local\.|\.(pem|p12|env|key)$/i.test(f));
if (odd.length) stop('فيه ملفات خاصة جوه docs، الرفع وقف: ' + odd.join('، '));
writeFileSync(root + 'docs/version.txt', new Date().toISOString()); // الصفحات المفتوحة بتعرف منه إن فيه جديد
const note = (process.argv[2] || 'update').replace(/["\r\n]/g, ' ');
const r = spawnSync(`npx --yes wrangler@4 deploy --message "${note}"`, { cwd: root, shell: true, stdio: 'inherit', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' } });
if (r.status) stop('الرفع ما كملش.');
