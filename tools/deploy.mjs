// رفع البرنامج على جيت هاب من غير برنامج git: node tools/deploy.mjs "وصف التعديل"
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = 'a-gendy-077/gendy-academy';
const root = fileURLToPath(new URL('../', import.meta.url));
const INCLUDE = ['README.md', 'package.json', 'docs', 'supabase', 'tools', 'desktop'];
const SKIP = /(^|\/)(\.|node_modules)|\.local\.|^desktop\/(bin|obj)\//; // ملفات مخفية أو محلية ما تترفعش

const api = (method, path, body) => {
  const r = spawnSync('gh', ['api', '-X', method, `repos/${REPO}/${path}`, ...(body ? ['--input', '-'] : [])], { input: body && JSON.stringify(body), encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status) throw new Error(`${path}: ${r.stderr || r.error}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
};
writeFileSync(root + 'docs/version.txt', new Date().toISOString()); // الصفحات المفتوحة بتعرف منه إن فيه جديد
const files = INCLUDE.flatMap(p => p.includes('.') ? [p] : readdirSync(root + p, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').slice(root.length))).filter(p => !SKIP.test(p));

const head = api('GET', 'git/ref/heads/main').object.sha;
const tree = files.map(path => ({ path, mode: '100644', type: 'blob', sha: api('POST', 'git/blobs', { content: readFileSync(root + path).toString('base64'), encoding: 'base64' }).sha }));
const t = api('POST', 'git/trees', { tree });
const c = api('POST', 'git/commits', { message: process.argv[2] || 'تحديث البرنامج', tree: t.sha, parents: [head] });
api('PATCH', 'git/refs/heads/main', { sha: c.sha });
console.log(`اترفع ${files.length} ملف\n${files.join('\n')}`);
