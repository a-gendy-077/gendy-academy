// بيجرب كود R2 من غير حساب: التوقيع على مثال أمازون المنشور، والصلاحيات على مخزن وهمي على الجهاز
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { signUrl } from '../supabase/functions/files/r2.ts';
import { handle, MAX } from '../supabase/functions/files/handler.ts';
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok', name); };

await t('التوقيع مطابق للمثال الرسمي', async () => {
  const url = await signUrl({ endpoint: 'https://examplebucket.s3.amazonaws.com', bucket: '', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' }, 'GET', 'test.txt', 86400, {}, new Date('2013-05-24T00:00:00Z'));
  assert.equal(new URL(url).searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

// مخزن وهمي: بيحسب التوقيع من الطلب اللي وصله فعلاً، فأي تغيير في الحجم أو النوع أو المكان بيترفض
const disk = new Map(), conf = { bucket: 'files', key: 'k', secret: 's' }; let down = false;
const srv = createServer((q, r) => {
  const parts = []; q.on('data', x => parts.push(x)); q.on('end', async () => {
    const u = new URL(q.url, bucket.endpoint), s = k => u.searchParams.get(k), key = u.pathname.slice('/files/'.length), d = s('X-Amz-Date') || '';
    const when = new Date(d.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z')), names = (s('X-Amz-SignedHeaders') || '').split(';').filter(x => x !== 'host');
    const good = d && Date.now() < +when + s('X-Amz-Expires') * 1000 && await signUrl(bucket, q.method, key, +s('X-Amz-Expires'), Object.fromEntries(names.map(x => [x, q.headers[x] || ''])), when) === u.href;
    if (down || !good) return r.writeHead(down ? 500 : 403).end();
    if (q.method === 'PUT') disk.set(key, { body: Buffer.concat(parts), type: q.headers['content-type'] });
    if (q.method === 'DELETE') disk.delete(key);
    const f = disk.get(key); r.writeHead(q.method === 'GET' && !f ? 404 : 200, f && { 'content-type': f.type }).end(q.method === 'GET' ? f?.body : '');
  });
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const bucket = { ...conf, endpoint: `http://127.0.0.1:${srv.address().port}` };

const id = x => `00000000-0000-0000-0000-00000000000${x}`, people = { boss: { id: id(1), role: 'admin', active: true }, sup: { id: id(5), role: 'supervisor', active: true }, one: { id: id(2), role: 'trainer', active: true }, two: { id: id(3), role: 'trainer', active: true }, off: { id: id(4), role: 'trainer', active: false } };
const ledger = new Map(), messages = new Map(); // path → مين يشوفها
const deps = { bucket, cap: 1000, fetch, person: async k => people[k] || null, visible: async (k, p) => p.filter(x => messages.get(x)?.includes(k)), used: async p => p.filter(x => messages.has(x)),
  reserve: async (p, w, s) => [...ledger.values()].reduce((a, b) => a + b, 0) + s <= deps.cap && !!ledger.set(p, s), forget: async p => p.forEach(x => ledger.delete(x)) };
const ask = (who, b) => handle(who, b, deps), put = (url, body, type) => fetch(url, { method: 'PUT', body, headers: { 'content-type': type } });
let file;

await t('الغريب والموقوف ممنوعين من كل حاجة', async () => { for (const who of ['', 'x', 'off']) for (const action of ['put', 'get', 'remove']) assert.ok([401, 403].includes((await ask(who, { action, size: 5, type: 'image/jpeg', paths: ['r2/a/b'] }))[0])); });
await t('الرفع بالحجم والنوع المتفق عليهم بس', async () => {
  const [s, b] = await ask('one', { action: 'put', size: 5, type: 'image/jpeg' }); assert.equal(s, 200); file = b.path; assert.ok(file.startsWith(`r2/${people.one.id}/`));
  assert.equal((await put(b.url, 'أكبر من المتفق', 'image/jpeg')).status, 403); assert.equal((await put(b.url, '12345', 'text/html')).status, 403); assert.equal((await fetch(b.url)).status, 403);
  assert.equal((await put(b.url, '12345', 'image/jpeg')).status, 200); assert.equal(disk.size, 1);
});
await t('طلبات غلط بتترفض', async () => {
  for (const b of [{ size: 0 }, { size: -1 }, { size: 1.5 }, { size: 'x' }, { type: 'x' }, { type: 'image/png\nx: y' }]) assert.deepEqual(await ask('one', { action: 'put', size: 5, type: 'image/png', ...b }), [400, { error: 'invalid' }]);
  assert.deepEqual(await ask('one', { action: 'put', size: MAX + 1, type: 'image/png' }), [400, { error: 'big' }]);
  for (const paths of [undefined, [], ['../secret'], ['r2/x'], [`${people.one.id}/${id(9)}`]]) assert.equal((await ask('one', { action: 'get', paths }))[0], 400); assert.equal((await ask('one', { action: 'no', paths: [file] }))[0], 400);
});
await t('الفتح لأصحاب الشغلانة والإدارة بس', async () => {
  messages.set(file, ['one', 'boss', 'sup']);
  for (const who of ['one', 'boss']) { const [, b] = await ask(who, { action: 'get', paths: [file] }); assert.equal(await (await fetch(b.urls[0].url)).text(), '12345'); }
  assert.deepEqual((await ask('two', { action: 'get', paths: [file] }))[1].urls, []); assert.equal((await fetch(`${bucket.endpoint}/files/${file}`)).status, 403);
});
await t('المسح بعد الرسالة ما تتمسح، ولصاحبه أو الإدارة', async () => {
  assert.equal((await ask('boss', { action: 'remove', paths: [file] }))[1].removed, 0); messages.delete(file);
  assert.equal((await ask('two', { action: 'remove', paths: [file] }))[1].removed, 0); assert.equal(disk.size, 1);
  down = true; assert.equal((await ask('sup', { action: 'remove', paths: [file] }))[1].removed, 0); assert.equal(ledger.size, 1); down = false;
  assert.equal((await ask('sup', { action: 'remove', paths: [file] }))[1].removed, 1); assert.equal(disk.size, 0); assert.equal(ledger.size, 0);
});
await t('بيقف قبل ما المساحة المجانية تخلص', async () => { assert.equal((await ask('one', { action: 'put', size: 900, type: 'video/mp4' }))[0], 200); assert.deepEqual(await ask('two', { action: 'put', size: 200, type: 'video/mp4' }), [409, { error: 'full' }]); });
srv.close(); console.log(`${n} اختبار نجحوا`);
