// مواعيد الحصص والتنبيهات، بنفس تواريخ الكشف الورقي
import assert from 'node:assert/strict';
import { slotsOf, lectureNo, LEAVES, slotDate, slotOn, endDate, summarize, intlPhone, cleanPhone, isSession } from '../docs/js/plan.js';

const st = { start_date: '2026-11-17', status: 'active' }; // بدأ ثلاثاء
assert.equal(LEAVES.length, 33); assert.equal(new Set(LEAVES.map(l => l.id)).size, 33);
assert.equal(slotDate(st, 1), '2026-11-17'); assert.equal(slotDate(st, 2), '2026-11-21');
assert.equal(slotDate(st, 3), '2026-11-24'); assert.equal(slotDate(st, 4), '2026-11-28'); assert.equal(slotDate(st, 5), '2026-12-01');
assert.equal(endDate(st), '2027-01-05');
assert.equal(slotOn(st, '2026-11-14'), -1); assert.equal(slotOn(st, '2026-11-21'), 2); assert.equal(slotOn(st, '2026-11-22'), -1);
assert.ok(isSession('2026-11-17') && isSession('2026-11-21') && !isSession('2026-11-22'));
// أي يوم بداية: عدد الحصص 14 لـ 16 وكلها سبت أو ثلاثاء
for (let d = 14; d <= 20; d++) { const s = { start_date: `2026-11-${d}` }; for (let i = 0; i < 16; i++) assert.ok(isSession(slotDate(s, i))); }

let x = summarize(st, {}, {}, '2026-11-24');
assert.deepEqual([x.states[0], x.states[1], x.states[3], x.states[4]], ['na', 'missing', 'today', 'next']);
assert.equal(x.expected, 15); assert.equal(x.missing, 2); assert.equal(x.rate, null);
const m = s => ({ status: s });
x = summarize(st, { 1: m('present'), 2: m('absent'), 3: m('absent') }, {}, '2026-11-25');
assert.ok(x.alerts.some(a => a.t === 'غاب آخر حصتين')); assert.equal(x.rate, 33);
x = summarize(st, { 1: m('absent'), 2: m('absent'), 3: m('excused') }, {}, '2026-11-25'); assert.equal(x.alerts.length, 0);
x = summarize({ ...st, status: 'paused' }, {}, {}, '2026-12-25'); assert.equal(x.alerts.length, 0);
// الجامعي: 8 محاضرات كاملة أياً كان يوم البداية
for (let d = 14; d <= 20; d++) { const s = { kind: 'uni', status: 'active', start_date: `2026-11-${d}` }, ks = slotsOf(s); assert.equal(ks.length, 8); assert.ok(ks.every(k => isSession(slotDate(s, k)) && slotDate(s, k) >= s.start_date)); assert.equal(slotOn(s, slotDate(s, ks[0])), ks[0]); assert.equal(slotOn(s, slotDate(s, ks[7] + 1)), -1); assert.equal(lectureNo(s, ks[7]), 8); assert.equal(summarize(s, {}, {}, '2027-03-01').missing, 8); assert.equal(summarize(s, {}, {}, '2027-03-01').expected, 8); }
assert.equal(endDate({ ...st, kind: 'uni' }), '2026-12-12');
assert.equal(intlPhone('01012345678'), '201012345678'); assert.equal(intlPhone('+966512345678'), '966512345678');
assert.equal(cleanPhone('٠١٠ ١٢٣-٤٥٦٧٨'), '01012345678');
console.log('مواعيد الحصص والتنبيهات سليمة');
