// الحسابات: المصاريف والكورسات والعربيات. للمدير والمشرف بس، والسيرفر نفسه ما بيبعتش المبالغ لحد غيرهم
import { store } from './store.js';
import { h, icon, toast, dialog, field, area, download } from './ui.js';
import { addDays, today } from './plan.js';

let x; export const setupMoney = y => { x = y; };
export const COURSES = { ecu: 'إصلاح وبرمجة الكنترول', keys: 'المفاتيح', wiring: 'الوايرنج', winols: 'الوينولز' };
const sum = list => list.reduce((a, r) => a + Math.round(r.amount * 100), 0) / 100;
const month = () => x.ui.month, newest = (a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at);
// شغلانة اتفتحت تاني بعد ما خلصت: مبلغها بيستنى لحد ما تخلص
const waits = r => { const t = r.task && x.jobOf(r.task); return !!t && t.status !== 'done'; };
const all = source => store.data.income.filter(r => r.source === source), of = (source, m) => all(source).filter(r => r.day.startsWith(m)), got = (source, m) => sum(of(source, m).filter(r => !waits(r)));
const spent = m => sum(store.data.expenses.filter(e => e.spent_on.startsWith(m)));
export const jobMoney = id => store.data.income.find(r => r.task === id);
export const amountOf = text => { const t = x.digits(text || ''), n = Math.round(Number(t) * 100) / 100; return t && n >= 0 && n < 1e8 ? n : NaN; };

const subTabs = cur => h`${x.manageTabs('money')}${x.tabs('الحسابات', [['money', 'الكل'], ['courses', 'الكورسات'], ['carmoney', 'العربيات'], ['expenses', 'المصاريف']], cur)}`;
export { subTabs as moneyTabs };
const row = r => { const t = r.task && x.jobOf(r.task), c = r.car && x.carOf(r.car), of = r.source === 'course' ? `كورس ${COURSES[r.course]}` : [c && x.carName(c) !== r.title && x.carName(c), t?.assignee && x.name(t.assignee)].filter(Boolean).join('، ') || (r.task ? 'شغلانة' : 'عربية');
  return h`<li><button data-act="income" data-id="${r.id}"><span><b>${r.title}</b><span class="sub">${of}</span>${r.note && h`<span class="sub">${r.note}</span>`}${waits(r) && h`<span class="sub">الشغلانة اتفتحت تاني، والمبلغ مستني لحد ما تخلص</span>`}</span><span class="end"><b>${r.amount > 0 ? x.money(r.amount) : 'من غير مقابل'}</b><span class="sub">${x.shortDate(r.day)}</span></span></button></li>`; };
const meters = list => { const top = Math.max(...list.map(r => r[1]), 1); return h`<ul class="cats">${list.map(([t, n, sub]) => h`<li><span>${t}${sub && h`<span class="sub"> ${sub}</span>`}</span><b>${x.money(n)}</b><span class="meter" aria-hidden="true"><i style="width:${n / top * 100}%"></i></span></li>`)}</ul>`; };

export function moneyView() {
  const m = month(), courses = got('course', m), cars = got('car', m), out = spent(m), left = Math.round((courses + cars - out) * 100) / 100;
  const moves = [...of('course', m), ...of('car', m)].filter(r => !waits(r) && +r.amount).map(r => ({ day: r.day, created_at: r.created_at, title: r.title, sub: r.source === 'course' ? `كورس ${COURSES[r.course]}` : 'العربيات', n: +r.amount, act: 'income', id: r.id }))
    .concat(store.data.expenses.filter(e => e.spent_on.startsWith(m)).map(e => ({ day: e.spent_on, created_at: e.created_at, title: e.title, sub: 'المصاريف', n: -e.amount, act: 'expense', id: e.id }))).sort(newest);
  const box = (k, t, n) => h`<li><a href="#/${k}"><span>${t}</span><b>${x.money(n)}</b></a></li>`;
  return h`${subTabs('money')}<div class="bento">${x.hero('tools', h`<h1>الحسابات</h1><p>${left < 0 ? 'المصاريف زادت بـ' : 'الباقي بعد المصاريف'}</p><p class="big-num">${x.money(Math.abs(left))}</p>
      <div class="bar-tools">${x.monthStep()}${moves.length > 0 && h`<button class="btn" data-act="export-money">${icon('sheet')}تنزيل إكسل</button>`}</div>`)}
    <ul class="sums">${box('courses', 'دخل الكورسات', courses)}${box('carmoney', 'دخل العربيات', cars)}${box('expenses', 'المصاريف', out)}</ul></div>
    ${moves.length ? h`<section class="panel"><h2>حركة الشهر</h2><ul class="spend">${moves.map(r => h`<li><button data-act="${r.act}" data-id="${r.id}"><span><b>${r.title}</b><span class="sub">${r.sub}</span></span><span class="end"><b class="${r.n > 0 && 'in'}">${r.n > 0 ? 'دخل' : 'صرف'} ${x.money(Math.abs(r.n))}</b><span class="sub">${x.shortDate(r.day)}</span></span></button></li>`)}</ul></section>`
      : h`<div class="empty big"><p>مفيش فلوس متسجلة في ${x.monthName(m)}. سجل دفعة كورس، أو مبلغ عربية، أو مصروف.</p></div>`}`;
}
function sourceView(source, tab, title, add, empty, parts) {
  const m = month(), list = of(source, m).sort(newest);
  return h`${subTabs(tab)}<div class="bento">${x.hero(source === 'car' ? 'car' : 'class', h`<h1>${title}</h1><p>دخل ${x.monthName(m)}</p><p class="big-num">${x.money(got(source, m))}</p><div class="bar-tools">${x.monthStep()}<button class="btn primary" data-act="new-income" data-source="${source}">${icon('plus')}${add}</button></div>`)}
    <dl class="nums two"><div><dt>الشهر اللي قبله</dt><dd>${x.money(got(source, x.moveMonth(m, -1)))}</dd></div><div><dt>من أول سنة ${m.slice(0, 4)}</dt><dd>${x.money(got(source, m.slice(0, 4)))}</dd></div></dl></div>
    ${list.length || source === 'course' ? h`<div class="cols"><section class="panel"><h2>${source === 'car' ? 'كل عربية بكام' : 'كل كورس بكام'}</h2>${meters(parts(list.filter(r => !waits(r))))}</section><section class="panel"><h2>${source === 'car' ? 'مبالغ الشهر' : 'دفعات الشهر'}</h2>${list.length ? h`<ul class="spend">${list.map(row)}</ul>` : h`<p class="empty">${empty}</p>`}</section></div>` : h`<div class="empty big"><p>${empty}</p></div>`}`;
}
const times = n => n === 1 ? 'دفعة واحدة' : n === 2 ? 'دفعتين' : n > 10 ? `${n} دفعة` : `${n} دفعات`;
export const coursesView = () => sourceView('course', 'courses', 'الكورسات', 'دفعة جديدة', 'لسه مفيش دفعات في الشهر ده.', list => Object.entries(COURSES).map(([k, t]) => { const mine = list.filter(r => r.course === k); return [t, sum(mine), mine.length > 0 && times(mine.length)]; }));
export const carMoneyView = () => sourceView('car', 'carmoney', 'العربيات', 'مبلغ جديد', 'مفيش مبالغ في الشهر ده. أول ما مدرب يخلص شغلانة ويكتب مبلغها هتظهر هنا.', list => {
  const by = new Map(); for (const r of list) { const k = r.car ? x.carName(x.carOf(r.car) || { make: r.title, model: '' }) : 'شغل من غير عربية متسجلة', id = r.car || ''; by.set(id, [k, [...(by.get(id)?.[1] || []), r]]); }
  return [...by.values()].map(([t, rows]) => [t, sum(rows)]).sort((a, b) => b[1] - a[1]);
});

function incomeDialog(r, source, car) {
  const course = source === 'course', what = course ? 'الدفعة' : 'المبلغ', cars = [...store.data.cars].sort((a, b) => !!a.delivered_on - !!b.delivered_on || b.received_on.localeCompare(a.received_on));
  const d = dialog({
    title: r ? `تعديل ${what}` : course ? 'دفعة كورس' : car ? `مبلغ على ${x.carName(car)}` : 'مبلغ على عربية', ok: r ? 'حفظ التعديل' : `تسجيل ${what}`,
    body: h`${course ? x.choose('أنهي كورس؟', 'course', Object.entries(COURSES), r?.course || 'ecu') : ''}
      ${course ? h`${field('اسم الطالب', 'title', { value: r?.title, attrs: 'required maxlength="120" autocomplete="off" list="payers"' })}<datalist id="payers">${store.data.students.map(s => h`<option value="${s.name}">`)}</datalist>`
        : h`${!car && !r?.task && cars.length > 0 && x.select('العربية', 'car', [['', 'مش متسجلة في الجراج'], ...cars.map(c => [c.id, x.carName(c)])], r?.car || '')}${field('مقابل إيه؟', 'title', { value: r?.title, attrs: 'required maxlength="120" autocomplete="off" placeholder="إصلاح كنترول"' })}`}
      ${field('المبلغ بالجنيه', 'amount', { value: r?.amount, attrs: 'required inputmode="decimal" autocomplete="off" dir="ltr"' })}
      ${x.quick('إمتى؟', 'day', [0, -1].map(n => addDays(today(), n)).map(v => [v, x.dayText(v)]), r?.day || today(), 'يوم تاني', field('اليوم', 'day', { value: r?.day || today(), type: 'date', attrs: `max="${today()}"` }))}
      ${x.moreFields(r?.note, 'ملاحظة، اختياري', area('ملاحظة', 'note', r?.note || ''))}${r && h`<button type="button" class="link-danger" data-clear>مسح ${what}</button>`}`,
    async submit(v) {
      const title = v.title.trim().replace(/\s+/g, ' '), amount = amountOf(v.amount);
      if (title.length < 2) return { field: 'title', text: course ? 'اكتب اسم الطالب.' : 'اكتب المبلغ مقابل إيه.' };
      if (!(amount > 0 || (r?.task && amount === 0))) return { field: 'amount', text: 'اكتب المبلغ أرقام بس. مثال: 1500' };
      if (!v.day || v.day > today()) return { field: 'day', text: 'اختار تاريخ النهارده أو قبله.' };
      await store.saveRow('income', r?.id, { title, amount, day: v.day, note: v.note.trim(), ...(course && { course: v.course }), ...('car' in v ? { car: v.car || null } : car && { car: car.id }), ...(!r && { source }) });
      if (!car) x.ui.month = v.day.slice(0, 7); await store.reload(); x.render(); toast(r ? 'التعديل اتحفظ' : `${what} ${course ? 'اتسجلت' : 'اتسجل'}`);
    },
  });
  d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title: `مسح ${what}؟`, ok: `مسح ${what}`, danger: true, body: h`<p>«${r.title}» بمبلغ ${x.money(r.amount)} هيتشال من الحسابات. المسح نفسه هيفضل في السجل.</p>`, async submit() { await store.deleteRow('income', r.id); await store.reload(); x.render(); toast(course ? 'الدفعة اتمسحت' : 'المبلغ اتمسح'); } }); });
}
const priceDialog = t => dialog({ title: `مبلغ ${t.title}`, ok: 'حفظ المبلغ', body: field('المبلغ بالجنيه', 'amount', { hint: 'لو من غير مقابل اكتب 0.', attrs: 'required inputmode="decimal" autocomplete="off" dir="ltr"' }), async submit(v) { const n = amountOf(v.amount); if (Number.isNaN(n)) return { field: 'amount', text: 'اكتب المبلغ أرقام بس. مثال: 1500' }; await store.jobPrice(t.id, n); await store.reload(); x.render(); toast('المبلغ اتسجل'); } });

// في صفحة العربية والشغلانة، للمدير والمشرف بس
export function carMoney(c) {
  const list = store.data.income.filter(r => r.car === c.id).sort(newest);
  return h`<section class="panel"><h2>حساب العربية${list.length > 0 && h`<span class="sub"> ${x.money(sum(list.filter(r => !waits(r))))}</span>`}</h2>${list.length ? h`<ul class="spend">${list.map(row)}</ul>` : h`<p class="empty">لسه مفيش مبالغ. المدرب بيكتب المبلغ لما يخلص الشغلانة، أو سجله من هنا.</p>`}<div class="actions"><button class="btn" data-act="new-income" data-source="car" data-car="${c.id}">${icon('plus')}إضافة مبلغ</button></div></section>`;
}
export const jobMoneyFact = t => { const r = jobMoney(t.id); return (r || (t.status === 'done' && ['car', 'ecu'].includes(t.kind))) && h`<div><dt>المبلغ</dt><dd>${r ? h`<button class="link" data-act="income" data-id="${r.id}">${+r.amount ? x.money(r.amount) : 'من غير مقابل'}</button>` : h`<button class="link" data-act="job-price" data-id="${t.id}">لسه ما اتكتبش، اكتبه</button>`}</dd></div>`; };

function exportMoney() {
  const m = month(), rows = [...store.data.income.filter(r => r.day.startsWith(m) && !waits(r) && +r.amount).map(r => [r.day, 'دخل', r.source === 'course' ? `كورس ${COURSES[r.course]}` : 'العربيات', r.title, +r.amount, x.name(r.created_by), r.note]), ...store.data.expenses.filter(e => e.spent_on.startsWith(m)).map(e => [e.spent_on, 'صرف', 'المصاريف', e.title, -e.amount, x.name(e.created_by), e.note])].sort((a, b) => a[0].localeCompare(b[0]));
  const num = v => typeof v === 'number' ? String(v) : x.cell(v), total = Math.round(rows.reduce((a, r) => a + r[4] * 100, 0)) / 100;
  download(`حسابات أكاديمية الجندي ${m}.csv`, [['اليوم', 'الحركة', 'القسم', 'البيان', 'المبلغ', 'سجله', 'ملاحظة'], ...rows, ['', '', '', 'الباقي', total, '', '']].map(r => r.map(num).join(',')).join('\r\n'));
}
export const MONEY_ACTIONS = {
  income: d => { const r = store.data.income.find(i => i.id === d.id); if (r) incomeDialog(r, r.source); },
  'new-income': d => incomeDialog(null, d.source, d.car && x.carOf(d.car)), 'job-price': d => priceDialog(x.jobOf(d.id)), 'export-money': exportMoney,
};
