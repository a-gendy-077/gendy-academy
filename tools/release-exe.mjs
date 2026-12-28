// بيبني برنامج ويندوز ويوقعه ويحطه في docs/app، وبعد رفع الموقع كل الأجهزة بتحدث نفسها
// قبلها زود رقم Version في desktop/ElgendyAcademy.csproj ، وبعدها: node tools/release-exe.mjs
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), KEY = root + 'tools/update-key.local.pem', CODE = root + 'desktop/Updater.cs', stop = m => { console.error(m); process.exit(1); };
const code = readFileSync(CODE, 'utf8'), mark = '"@@KEY@@"';
if (!existsSync(KEY)) {
  if (!code.includes(mark)) stop('ملف tools/update-key.local.pem مش موجود. من غيره الأجهزة هترفض أي تحديث، رجعه من النسخة الاحتياطية.');
  writeFileSync(KEY, generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
}
const key = createPrivateKey(readFileSync(KEY)), n = Buffer.from(createPublicKey(key).export({ format: 'jwk' }).n, 'base64url').toString('base64');
if (code.includes(mark)) writeFileSync(CODE, code.replace(mark, `"${n}"`)); else if (!code.includes(n)) stop('المفتاح مش هو اللي في البرنامج.');

const version = readFileSync(root + 'desktop/ElgendyAcademy.csproj', 'utf8').match(/<Version>([\d.]+)</)[1], out = root + 'docs/app/';
const now = existsSync(out + 'version.txt') && readFileSync(out + 'version.txt', 'utf8').split('\n')[0];
if (now && now.localeCompare(version, 'en', { numeric: true }) >= 0) stop(`زود رقم النسخة الأول، المنشور ${now}.`);
if (spawnSync('dotnet', ['build', root + 'desktop', '-c', 'Release', '--nologo', '-v', 'q'], { stdio: 'inherit' }).status) stop('البناء وقف');
mkdirSync(out, { recursive: true });
const exe = readFileSync(root + 'desktop/bin/ElgendyAcademy.exe'), text = `${version}\n${createHash('sha256').update(exe).digest('hex')}`;
writeFileSync(out + 'ElgendyAcademy.exe', exe);
writeFileSync(out + 'version.txt', `${text}\n${sign('sha256', Buffer.from(text), key).toString('base64')}\n`);
copyFileSync(out + 'ElgendyAcademy.exe', root + 'ElgendyAcademy.exe');
console.log(`نسخة ${version} جاهزة في docs/app. فاضل رفع الموقع.`);
