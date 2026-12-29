// بيبني تطبيق أندرويد ويوقعه ويحطه في docs/app، وبعد رفع الموقع الموبايلات بتحدث نفسها: node tools/release-apk.mjs
// قبلها زود الرقم في android/version.txt . أدوات البناء في E:/android-tools (أو ANDROID_TOOLS)
// للتجربة: node tools/release-apk.mjs --test <home> <version> <out folder>
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), T = (process.env.ANDROID_TOOLS || 'E:/android-tools') + '/', stop = m => { console.error(m); process.exit(1); };
const only = d => `${T}${d}/${readdirSync(T + d)[0]}/`, bt = only('build'), jar = only('platform') + 'android.jar', java = only('jdk') + 'bin/';
const run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { encoding: 'utf8', cwd }); if (r.status) stop(`${cmd}\n${r.stdout}\n${r.stderr || r.error}`); };
const tool = (name, main, args) => run(java + 'java.exe', ['-cp', `${bt}lib/${name}.jar`, main, ...args]), D8 = 'com.android.tools.r8.D8', SIGN = 'com.android.apksigner.ApkSignerTool';
const test = process.argv[2] === '--test', HOME = test ? process.argv[3] : 'https://elgendy-center.gendy-academy.workers.dev/';
const version = +(test ? process.argv[4] : readFileSync(root + 'android/version.txt', 'utf8')), out = test ? process.argv[5] + '/' : root + 'docs/app/';
if (!version) stop('رقم النسخة مش مظبوط في android/version.txt');
if (!test && existsSync(out + 'android.txt') && +readFileSync(out + 'android.txt', 'utf8').split('\n')[0] >= version) stop('زود رقم النسخة في android/version.txt الأول.');

// مفتاح توقيع التطبيق: من غيره أندرويد بيرفض أي تحديث، فلازم يتحفظ منه نسخة احتياطية
const store = root + 'tools/android-key.local.p12', pass = root + 'tools/android-key.local.txt';
if (!existsSync(store)) {
  if (existsSync(root + 'docs/app/android.txt')) stop('ملف tools/android-key.local.p12 مش موجود، رجعه من النسخة الاحتياطية.');
  writeFileSync(pass, randomBytes(24).toString('base64url'));
  run(java + 'keytool.exe', ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', pass, '-alias', 'app', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '20000', '-dname', 'CN=Elgendy Center']);
}
const key = createPrivateKey(readFileSync(root + 'tools/update-key.local.pem')), n = Buffer.from(createPublicKey(key).export({ format: 'jwk' }).n, 'base64url').toString('base64');
// مفتاح الإشعارات: السري بيتحط في أسرار السيرفر باسم PUSH_KEY، والعام جوه التطبيق. لو ضاع بيتعمل غيره والموبايلات بتسجل من جديد
const pushFile = root + 'tools/push-key.local.json';
if (!existsSync(pushFile)) writeFileSync(pushFile, JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })));
const jwk = JSON.parse(readFileSync(pushFile, 'utf8')), PUSH = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const w = mkdtempSync(tmpdir() + '/apk-').replaceAll('\\', '/') + '/', walk = d => readdirSync(d, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.replaceAll('\\', '/'));
cpSync(root + 'android', w + 'a', { recursive: true });
if (test) writeFileSync(w + 'a/AndroidManifest.xml', readFileSync(w + 'a/AndroidManifest.xml', 'utf8').replace('usesCleartextTraffic="false"', 'usesCleartextTraffic="true" android:debuggable="true"'));
writeFileSync(w + 'a/src/com/elgendy/center/Where.java', `package com.elgendy.center;\nfinal class Where { static final String HOME = "${HOME}", KEY = "${n}", PUSH = "${PUSH}"; static final int VERSION = ${version}; }\n`);
for (const d of ['cls', 'dex', 'gen']) mkdirSync(w + d);
run(bt + 'aapt2.exe', ['compile', '--dir', w + 'a/res', '-o', w + 'res.zip']);
run(bt + 'aapt2.exe', ['link', '-I', jar, '--manifest', w + 'a/AndroidManifest.xml', '--java', w + 'gen', '--version-code', String(version), '--version-name', `1.${version}`, '-o', w + 'raw.apk', w + 'res.zip']);
run(java + 'javac.exe', ['-encoding', 'UTF-8', '-source', '11', '-target', '11', '-Xlint:-options', '-classpath', jar, '-d', w + 'cls', ...walk(w + 'a/src'), ...walk(w + 'gen')]);
tool('d8', D8, ['--release', '--min-api', '26', '--lib', jar, '--output', w + 'dex', ...walk(w + 'cls')]);
run(bt + 'aapt.exe', ['add', w + 'raw.apk', 'classes.dex'], w + 'dex');
run(bt + 'zipalign.exe', ['-f', '4', w + 'raw.apk', w + 'ok.apk']);
tool('apksigner', SIGN, ['sign', '--ks', store, '--ks-pass', 'file:' + pass, '--ks-key-alias', 'app', '--out', w + 'done.apk', w + 'ok.apk']);
tool('apksigner', SIGN, ['verify', w + 'done.apk']);
const apk = readFileSync(w + 'done.apk'), sha = createHash('sha256').update(apk).digest('hex');
mkdirSync(out, { recursive: true });
writeFileSync(out + 'ElgendyCenter.apk', apk);
writeFileSync(out + 'android.txt', `${version}\n${sha}\n${sign('sha256', Buffer.from(`android\n${version}\n${sha}`), key).toString('base64')}\n`);
rmSync(w, { recursive: true, force: true });
console.log(`تطبيق أندرويد ${version} جاهز، ${Math.round(apk.length / 1024)} كيلو، في ${out}`);
