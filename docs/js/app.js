import { store, AppError } from './store.js';
import { h, icon, toast, dialog, field, area, select, download, saveBlob } from './ui.js';
import { MAX_FILES, kindOf, sizeText, pickFiles, prepareFile, avatarFrom } from './media.js';
import { announce, askNotify, notifyState } from './notify.js';
import {
  PLAN, LEAVES, LEAF, WEEKS, SLOTS, today, addDays, fullDate, shortDate, numDate, iso, isSession, prevSession, nextSession,
  slotDate, slotOn, endDate, summarize, plural, sessionsCount, studentsCount, intlPhone, cleanPhone,
} from './plan.js';

const app = document.getElementById('app');
const STATUS = { active: 'مستمر', paused: 'موقوف', done: 'أنهى التدريب' };
const MARK = { present: 'حضر', absent: 'غاب', excused: 'بعذر' };
const STATE = { ...MARK, missing: 'من غير تسجيل', today: 'النهارده', next: 'لسه ما جتش', na: 'قبل ما يبدأ' };
const LEVEL = ['لسه', 'بيتدرب', 'أتقن'];
const ui = { q: '', show: 'active', trainer: '', date: null, mine: null, draft: '', who: '', oldDone: false, month: today().slice(0, 7), files: [], sending: [] };

// ---------------------------------------------------------------- قراءة البيانات
let ix;
function index() {
  const { students, attendance, stages, profiles } = store.data;
  ix = { marks: {}, levels: {}, who: Object.fromEntries(profiles.map(p => [p.id, p])), st: Object.fromEntries(students.map(s => [s.id, s])), sum: {} };
  for (const a of attendance) (ix.marks[a.student_id] ||= {})[a.slot] = a;
  for (const s of stages) (ix.levels[s.student_id] ||= {})[s.stage] = s;
  for (const s of students) ix.sum[s.id] = summarize(s, ix.marks[s.id], ix.levels[s.id]);
}
const isAdmin = () => store.me.role === 'admin', isLead = () => store.me.role !== 'trainer';
const ROLE = { admin: 'CEO', supervisor: 'مشرف', trainer: 'مدرب' };
const staff = () => store.data.profiles.filter(p => p.role !== 'admin');
const face = p => p?.avatar ? h`<img class="face" src="${p.avatar}" width="192" height="192" alt="">` : h`<span class="face">${icon('user')}</span>`;
const name = id => ix.who[id]?.full_name || 'غير محدد';
const trainers = () => store.data.profiles.filter(p => p.role === 'trainer');
const byName = (a, b) => a.name.localeCompare(b.name, 'ar');
const percent = n => n == null ? 'لسه' : h`<bdi>${n}%</bdi>`;
const when = at => { const d = new Date(at); return `${iso(d) === today() ? 'النهارده' : shortDate(iso(d))} ${d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}`; };

// ---------------------------------------------------------------- الفيشة: 16 سن = 8 أسابيع في حصتين
const GLYPH = { present: 'check', absent: 'x', excused: 'dash' };
const plugLabel = s => `حضر ${s.present}، غاب ${s.absent}، بعذر ${s.excused}، من غير تسجيل ${s.missing}`;
const miniPlug = s => h`<span class="plug mini" role="img" aria-label="${plugLabel(s)}" title="${plugLabel(s)}">${s.states.map(x => h`<i class="pin ${x}"></i>`)}</span>`;
function bigPlug(st) {
  const s = ix.sum[st.id];
  const row = odd => h`<span class="plug-day">${odd ? 'الثلاثاء' : 'السبت'}</span>${WEEKS.map((w, i) => {
    const slot = i * 2 + odd, x = s.states[slot], m = ix.marks[st.id]?.[slot], d = m?.held_on || slotDate(st, slot);
    return h`<button type="button" class="pin ${x}" data-act="pin" data-id="${st.id}" data-slot="${slot}" ${(x === 'next' || x === 'na') && h`disabled`}
      aria-label="الأسبوع ${w}، ${fullDate(d)}، ${STATE[x]}"><span class="hole">${GLYPH[x] && icon(GLYPH[x])}</span><bdi>${numDate(d)}</bdi>${m?.note && h`<span class="noted" title="${m.note}"></span>`}</button>`;
  })}`;
  return h`<div class="plug big"><span></span>${WEEKS.map((_, i) => h`<span class="plug-week"><span class="wide">أسبوع </span>${i + 1}</span>`)}${row(0)}${row(1)}</div>
    <ul class="legend">${['present', 'absent', 'excused', 'missing', 'next'].map(k => h`<li><span class="pin ${k}"><span class="hole">${GLYPH[k] && icon(GLYPH[k])}</span></span>${STATE[k]}</li>`)}</ul>`;
}
const meter = n => h`<span class="meter" role="img" aria-label="أتقن ${n} من ${LEAVES.length}"><i style="width:${n / LEAVES.length * 100}%"></i></span>`;

// ---------------------------------------------------------------- الكروت
function weekLabel(s) {
  if (s.status !== 'active') return STATUS[s.status];
  if (today() < s.start_date) return `يبدأ ${shortDate(s.start_date)}`;
  if (endDate(s) < today()) return 'خلصت الـ 8 أسابيع';
  let w = 0;
  for (let i = 0; i < SLOTS; i++) if (slotDate(s, i) <= today()) w = i >> 1;
  return `الأسبوع ${WEEKS[w]}`;
}
function studentCard(s) {
  const x = ix.sum[s.id], a = x.alerts.find(a => a.bad) || x.alerts[0];
  return h`<li class="card"><a href="#/student/${s.id}"><span class="card-who"><b>${s.name}</b><span class="sub">${weekLabel(s)}، ${name(s.trainer_id)}</span></span>
    ${miniPlug(x)}${a && h`<span class="flag ${a.bad && 'bad'}">${a.t}</span>`}
    <span class="prog">${meter(x.mastered)}<span>${x.mastered} من ${LEAVES.length}</span></span></a></li>`;
}

// ---------------------------------------------------------------- الدخول
const LOGO = h`<img src="assets/logo.png" alt="ELGENDY ACADEMY" width="949" height="299">`;
const frontPage = (title, text, form) => h`<main class="front"><span class="brand">${LOGO}</span><section class="front-side"><h1>${title}</h1><p>${text}</p>${form}</section></main>`;
function loginView() {
  const form = store.trial ? h`<div class="actions"><button class="btn primary big" data-act="trial" data-role="admin">الدخول كـ CEO</button><button class="btn big" data-act="trial" data-role="supervisor">الدخول كمشرف</button><button class="btn big" data-act="trial" data-role="trainer">الدخول كمدرب</button></div>
      <p class="front-note">نسخة تجريبية بأسامي وهمية. ما تسجلش طلبة حقيقيين دلوقتي.</p>`
    : h`<form id="login" class="front-form">
        ${field('اسم الدخول', 'username', { attrs: 'required autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr"' })}
        ${field('كلمة السر', 'password', { type: 'password', attrs: 'required autocomplete="current-password" dir="ltr"' })}
        <p class="form-error" role="alert" hidden></p>
        <button class="btn primary big">دخول</button>
        <p class="hint">نسيت كلمة السر؟ الإدارة تقدر تعمل لك واحدة جديدة.</p></form>`;
  return frontPage('دخول فريق الأكاديمية', 'للمدربين والإدارة بس.', form);
}
const WEEKS_F = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة'];
const firstPasswordView = () => frontPage(`أهلاً ${store.me.full_name}`, 'اختار كلمة سر خاصة بيك. اللي دخلت بيها مؤقتة، والجديدة محدش هيعرفها غيرك.',
  h`<form id="newpass" class="front-form">${passwordFields()}<p class="form-error" role="alert" hidden></p><button class="btn primary big">حفظ كلمة السر</button><button type="button" class="btn big" data-act="logout">خروج</button></form>`);
const passwordFields = () => h`${field('كلمة السر الجديدة', 'password', { type: 'password', hint: '8 حروف أو أرقام على الأقل', attrs: 'required minlength="8" maxlength="72" autocomplete="new-password" dir="ltr"' })}
  ${field('اكتبها تاني', 'again', { type: 'password', attrs: 'required autocomplete="new-password" dir="ltr"' })}`;
const passwordProblem = v => v.password.length < 8 ? { field: 'password', text: 'لازم 8 حروف أو أرقام على الأقل.' } : v.password !== v.again ? { field: 'again', text: 'الكلمتين مش زي بعض.' } : null;

// ---------------------------------------------------------------- لوحة الأدمن
function dashboardView() {
  const all = store.data.students, active = all.filter(s => s.status === 'active');
  const watch = active.map(s => [s, ix.sum[s.id].alerts]).filter(([, a]) => a.length)
    .sort((a, b) => b[1].some(x => x.bad) - a[1].some(x => x.bad) || b[1].length - a[1].length || byName(a[0], b[0]));
  const dates = [];
  for (let d = isSession(today()) ? today() : prevSession(today()); dates.length < 8; d = prevSession(d)) dates.push(d);
  const rolls = dates.map(d => {
    const r = { d, present: 0, excused: 0, absent: 0, missing: 0 };
    for (const s of all) {
      const k = slotOn(s, d); if (k < 0) continue;
      const m = ix.marks[s.id]?.[k];
      if (m) r[m.status]++; else if (s.status === 'active') r.missing++;
    }
    r.n = r.present + r.excused + r.absent + r.missing;
    return r;
  });
  const max = Math.max(1, ...rolls.map(r => r.n));
  const now = rolls[0], live = now.d === today();
  const soon = active.filter(s => { const e = endDate(s); return e >= today() && e <= addDays(today(), 14); }).sort((a, b) => endDate(a).localeCompare(endDate(b)));
  const ROLL = [['present', 'حضر'], ['excused', 'بعذر'], ['absent', 'غاب'], ['missing', 'من غير تسجيل']];

  return h`<header class="head"><div><h1>المتابعة</h1><p>${live ? 'حصة النهارده' : `آخر حصة ${fullDate(now.d)}`}، ${now.missing ? `${studentsCount(now.missing)} لسه من غير تسجيل` : now.n ? 'وكل الطلبة اتسجلوا' : 'ومفيش طلبة كان ليهم حصة'}${!isSession(today()) && `. الحصة الجاية ${fullDate(nextSession(today()))}`}</p></div>
      <div class="actions"><button class="btn" data-act="export">${icon('sheet')}تنزيل كشف إكسل</button><a class="btn" href="#/today">${icon('day')}كشف الحصة</a></div></header>
    <dl class="panel stats"><div class="lead"><dt>${live ? 'حضروا النهارده' : 'حضروا آخر حصة'}</dt><dd>${now.present} <small>من ${now.n}</small></dd></div><div><dt>طلبة مستمرين</dt><dd>${active.length}</dd></div><div><dt>محتاجين متابعة</dt><dd>${watch.length}</dd></div>
      <div><dt>هيخلصوا خلال أسبوعين</dt><dd>${soon.length}</dd></div><div><dt>أنهوا التدريب</dt><dd>${all.filter(s => s.status === 'done').length}</dd></div></dl>
    <div class="cols">
    <section class="panel"><h2>محتاجين متابعة</h2>${watch.length ? h`<ul class="plain">${watch.slice(0, 5).map(([s, a]) => { const x = a.find(x => x.bad) || a[0]; return h`<li><a href="#/student/${s.id}"><b>${s.name}</b><span class="sub">${weekLabel(s)}، ${name(s.trainer_id)}</span><span class="flag ${x.bad && 'bad'}">${x.t}</span></a></li>`; })}</ul>${watch.length > 5 && h`<button class="more" data-act="watching">عرض الكل، ${watch.length}</button>`}` : h`<p class="empty">مفيش طالب محتاج متابعة دلوقتي.</p>`}</section>
    <section class="panel"><h2>الحضور في آخر 8 حصص</h2>
      <ul class="legend roll-legend">${ROLL.map(([k, t]) => h`<li><i class="seg ${k}"></i>${t}</li>`)}</ul>
      <table class="rolls"><thead class="vh"><tr><th>الحصة</th><th>التوزيع</th><th>حضروا</th></tr></thead><tbody>${rolls.map(r => h`<tr><th scope="row">${numDate(r.d)}<span class="sub">${fullDate(r.d).split(' ')[0]}</span></th>
        <td>${r.n ? h`<span class="bar" style="width:${r.n / max * 100}%" title="${ROLL.map(([k, t]) => `${t} ${r[k]}`).join('، ')}">${ROLL.map(([k]) => r[k] > 0 && h`<i class="seg ${k}" style="flex-grow:${r[k]}"></i>`)}</span>` : h`<span class="sub">مفيش طلبة</span>`}</td>
        <td>${r.n > 0 && `${r.present} من ${r.n}`}</td></tr>`)}</tbody></table></section>
    </div>
    <section class="panel"><h2>المدربين</h2><div class="scroll"><table class="data"><thead><tr><th>المدرب</th><th>طلبة مستمرين</th><th>نسبة الحضور</th><th>متوسط المراحل المتقنة</th><th>محتاجين متابعة</th><th>آخر تسجيل</th></tr></thead>
      <tbody>${trainers().map(t => {
        const mine = active.filter(s => s.trainer_id === t.id), sums = mine.map(s => ix.sum[s.id]);
        const p = sums.reduce((a, s) => a + s.present, 0), g = p + sums.reduce((a, s) => a + s.absent, 0);
        const last = [...store.data.attendance, ...store.data.stages].reduce((a, m) => m.marked_by === t.id && m.marked_at > a ? m.marked_at : a, '');
        return h`<tr><th scope="row">${t.full_name}${!t.active && h` <span class="tag">موقوف</span>`}</th><td>${mine.length}</td><td>${percent(g ? Math.round(p / g * 100) : null)}</td>
          <td>${mine.length ? `${Math.round(sums.reduce((a, s) => a + s.mastered, 0) / mine.length)} من ${LEAVES.length}` : 'لسه'}</td><td>${sums.filter(s => s.alerts.length).length}</td><td>${last ? when(last) : 'لسه'}</td></tr>`;
      })}</tbody></table></div>${!trainers().length && h`<p class="empty">مفيش مدربين لسه.${isAdmin() && h` <a href="#/team">ضيف أول مدرب</a>`}</p>`}</section>

    <section class="panel"><h2>قربوا يخلصوا</h2>${soon.length ? h`<ul class="plain">${soon.map(s => h`<li><a href="#/student/${s.id}"><b>${s.name}</b><span class="sub">أتقن ${ix.sum[s.id].mastered} من ${LEAVES.length}</span><span class="flag">آخر حصة ${shortDate(endDate(s))}</span></a></li>`)}</ul>` : h`<p class="empty">محدش هيخلص خلال الأسبوعين الجايين.</p>`}</section>`;
}

// ---------------------------------------------------------------- كشف الحصة
const defaultMine = () => !isAdmin() && store.data.students.some(s => s.trainer_id === store.me.id && s.status === 'active');
function todayView() {
  const last = isSession(today()) ? today() : prevSession(today());
  const date = ui.date || last, mine = ui.mine ?? defaultMine();
  const future = date > today();
  const roll = store.data.students.filter(s => s.status === 'active' && slotOn(s, date) >= 0 && (!mine || s.trainer_id === store.me.id)).sort(byName);
  const done = roll.filter(s => ix.marks[s.id]?.[slotOn(s, date)]).length;
  return h`<header class="head"><div><h1>كشف الحصة</h1><p>${date === today() ? 'النهارده' : future ? 'حصة جاية، التسجيل بيفتح في يومها' : date === last ? 'آخر حصة' : 'حصة سابقة'}</p></div>
      <div class="stepper"><button class="icon-btn" data-act="date" data-to="${prevSession(date)}" aria-label="الحصة اللي قبلها">${icon('right')}</button><strong>${fullDate(date)}</strong>
      <button class="icon-btn" data-act="date" data-to="${nextSession(date)}" aria-label="الحصة اللي بعدها">${icon('left')}</button></div></header>
    <div class="bar-tools">${!isAdmin() && h`<div class="segmented">${[[true, 'طلبتي'], [false, 'كل الطلبة']].map(([v, t]) => h`<button data-act="mine" data-v="${String(v)}" aria-pressed="${String(mine === v)}">${t}</button>`)}</div>`}
      ${roll.length > 0 && !future && h`<p class="count">اتسجل ${done} من ${roll.length}</p>`}</div>
    ${roll.length ? h`<ul class="panel roll">${roll.map(s => {
      const slot = slotOn(s, date), m = ix.marks[s.id]?.[slot], sum = ix.sum[s.id];
      return h`<li><div class="roll-who"><a href="#/student/${s.id}"><b>${s.name}</b></a><span class="sub">الأسبوع ${WEEKS[slot >> 1]}، ${name(s.trainer_id)}</span></div>
        <div class="roll-next"><span class="sub">المرحلة الجاية</span><span>${sum.nextStage ? stageName(sum.nextStage) : 'خلص كل المراحل'}</span></div>
        <div class="marks" role="group" aria-label="حضور ${s.name}">${Object.entries(MARK).map(([k, t]) => h`<button class="${k}" id="m-${s.id}-${k}" data-act="mark" data-id="${s.id}" data-slot="${slot}" data-status="${k}" aria-pressed="${String(m?.status === k)}" ${future && h`disabled`}>${icon(GLYPH[k])}${t}</button>`)}</div></li>`;
    })}</ul>` : h`<div class="empty big"><p>${mine ? 'مفيش طلبة من طلبتك ليهم حصة في اليوم ده.' : 'مفيش طلبة ليهم حصة في اليوم ده.'}</p><button class="btn primary" data-act="add">${icon('plus')}إضافة طالب</button></div>`}`;
}
const stageName = l => l.group ? `${l.t} (${l.group})` : l.t;

// ---------------------------------------------------------------- الطلبة
// كل طالب في عمود القسم اللي واقف عنده، والعمود الأخير للي أتقن الكل
const COLUMNS = [['hw', 'الهارد وير', 'مفيش طلبة في الهارد وير'], ['sw', 'السوفت وير', 'مفيش طلبة في السوفت وير'], ['fin', 'التطبيق النهائي', 'مفيش حد وصل هنا لسه'], ['all', 'أتقن الكل', 'أول طالب يتقن كل المراحل هيبان هنا']];
function studentsList() {
  const q = ui.q.trim().toLowerCase(), qPhone = cleanPhone(q);
  const list = store.data.students.filter(s => (q || (ui.show === 'watch' ? ix.sum[s.id].alerts.length : s.status === ui.show))
    && (!ui.trainer || s.trainer_id === ui.trainer) && (!q || s.name.toLowerCase().includes(q) || (/^\+?\d+$/.test(qPhone) && s.phone.includes(qPhone))))
    .sort((a, b) => b.start_date.localeCompare(a.start_date) || byName(a, b));
  if (!list.length) return h`<div class="empty big"><p>${q ? `مفيش طالب بالاسم أو الرقم ده: ${ui.q}` : store.data.students.length ? 'مفيش طلبة في القسم ده.' : 'لسه مفيش طلبة. ضيف أول طالب وابدأ المتابعة.'}</p></div>`;
  return h`<div class="board">${COLUMNS.map(([k, title, none]) => { const own = list.filter(s => (ix.sum[s.id].nextStage?.id.match(/^[a-z]+/)[0] || 'all') === k);
    return h`<section class="column ${!own.length && 'none'}"><h2>${title}${own.length > 0 && h`<span>${own.length}</span>`}</h2>${own.length ? h`<ul>${own.map(studentCard)}</ul>` : h`<p class="empty">${none}</p>`}</section>`; })}</div>`;
}
function studentsView() {
  const n = k => store.data.students.filter(s => k === 'watch' ? ix.sum[s.id].alerts.length : s.status === k).length;
  return h`<header class="head"><div><h1>الطلبة</h1><p>كل طالب في القسم اللي وصله في المنهج</p></div><button class="btn primary small-only" data-act="add">${icon('plus')}طالب جديد</button>
    <div class="bar-tools"><label class="search">${icon('search')}<span class="vh">بحث</span><input id="q" type="search" value="${ui.q}" placeholder="اسم الطالب أو رقم التليفون"></label>
      <label class="vh" for="by">المدرب</label><select id="by"><option value="">كل المدربين</option>${trainers().map(t => h`<option value="${t.id}" ${ui.trainer === t.id && h`selected`}>${t.full_name}</option>`)}</select>
      <div class="segmented">${[['active', 'مستمرين'], ['watch', 'محتاجين متابعة'], ['done', 'أنهوا'], ['paused', 'موقوفين']].map(([k, t]) => h`<button data-act="show" data-v="${k}" aria-pressed="${String(ui.show === k)}">${t} <bdi>${n(k)}</bdi></button>`)}</div></div></header>
    <div id="list">${studentsList()}</div>`;
}

// ---------------------------------------------------------------- ملف الطالب
function studentView(id) {
  const s = ix.st[id];
  if (!s) return h`<div class="empty big"><p>ملف الطالب ده مش موجود، يمكن اتمسح.</p><a class="btn" href="#/students">رجوع للطلبة</a></div>`;
  const x = ix.sum[id], lv = ix.levels[id] || {};
  const leaf = (lid, t, sub) => {
    const m = lv[lid], level = m?.level || 0;
    return h`<li class="leaf l${level} ${x.nextStage?.id === lid && 'next-up'}"><div><span>${t}</span>${sub && h`<span class="sub">${sub}</span>`}
      ${m ? h`<span class="sub">${name(m.marked_by)}، ${shortDate(iso(new Date(m.marked_at)))}</span>` : x.nextStage?.id === lid && h`<span class="sub next-tag">المرحلة الجاية</span>`}</div>
      <div class="levels" role="group" aria-label="${t}">${LEVEL.map((w, i) => h`<button id="v-${lid}-${i}" class="v${i}" data-act="level" data-id="${id}" data-stage="${lid}" data-level="${i}" aria-pressed="${String(level === i)}">${w}</button>`)}</div></li>`;
  };
  return h`<a class="back" href="#/students">${icon('right')}الطلبة</a>
    <header class="panel"><div class="file-head"><div><h1>${s.name}</h1><p>${weekLabel(s)}، ${name(s.trainer_id)}</p></div>
      <div class="actions"><a class="btn primary" href="tel:${s.phone}">${icon('phone')}اتصال</a><a class="btn" href="https://wa.me/${intlPhone(s.phone)}" target="_blank" rel="noopener">${icon('chat')}واتساب</a>
      <button class="btn" data-act="edit" data-id="${id}">${icon('edit')}تعديل</button><button class="btn" data-act="print">${icon('print')}طباعة</button></div></div>
    ${x.alerts.length > 0 && h`<ul class="alerts">${x.alerts.map(a => h`<li class="${a.bad && 'bad'}">${a.t}</li>`)}</ul>`}
    ${!x.nextStage && s.status === 'active' && h`<div class="finish"><p>أتقن كل المراحل.</p><button class="btn primary" data-act="finish" data-id="${id}">إنهاء التدريب</button></div>`}
    <dl class="facts"><div><dt>التليفون</dt><dd><bdi>${s.phone}</bdi></dd></div><div><dt>تاريخ البداية</dt><dd>${fullDate(s.start_date)}</dd></div><div><dt>تاريخ النهاية</dt><dd>${fullDate(endDate(s))}</dd></div>
      <div><dt>نسبة الحضور</dt><dd>${percent(x.rate)}</dd></div><div><dt>المراحل المتقنة</dt><dd>${x.mastered} من ${LEAVES.length}</dd></div></dl>
    ${s.notes && h`<p class="notes"><b>ملاحظات</b> ${s.notes}</p>`}</header>
    <section class="panel"><h2>تأكيد الحضور</h2><p class="sub screen">دوس على الحصة عشان تسجل الحضور أو تكتب ملاحظة.</p>${bigPlug(s)}</section>
    <p class="stages-note screen">المراحل بالترتيب، وأي مرحلة ممكن تتعاد لو الطالب طلب لحد الإتقان.</p>
    ${PLAN.map(sec => h`<section class="stages"><h2>${sec.title}</h2><ol>${sec.items.map((i, n) => h`<li class="stage ${i.of && 'group'}">${i.of && h`<div class="shot-text"><span class="label">المرحلة ${WEEKS_F[n]}</span><h3>${i.t}</h3><p>أتقن ${i.of.filter(([l]) => lv[l]?.level === 2).length} من ${i.of.length}</p></div>`}
      ${!i.of && h`<span class="label">المرحلة ${WEEKS_F[n]}</span>`}<ul>${i.of ? i.of.map(([l, t]) => leaf(l, t)) : leaf(i.id, i.t, i.sub)}</ul></li>`)}</ol></section>`)}
    <div class="signs"><span>توقيع المدرب</span><span>توقيع المتدرب</span></div>
    ${isAdmin() && h`<button class="btn quiet-danger" data-act="remove" data-id="${id}">مسح ملف الطالب</button>`}`;
}

// ---------------------------------------------------------------- المدربين والسجل والحساب
function teamView() {
  return h`${manageTabs('team')}<header class="head"><div><h1>الفريق</h1><p>كل واحد ودوره في الأكاديمية</p></div>${isAdmin() && h`<button class="btn" data-act="add-trainer">${icon('plus')}إضافة حساب</button>`}</header>
    ${staff().length ? h`<ul class="panel team">${staff().map(t => h`<li class="${!t.active && 'off'}"><div class="with-face">${face(t)}<div><b>${t.full_name}</b><span class="sub">${ROLE[t.role]}، اسم الدخول <bdi>${t.username}</bdi>${t.must_change && '، لسه ما دخلش بكلمة سر خاصة بيه'}</span><span>${t.duty ? `مسؤول عن ${t.duty}` : h`<span class="sub">دوره لسه ما اتحددش</span>`}</span></div></div>
      <span>${t.role === 'trainer' && studentsCount(store.data.students.filter(s => s.trainer_id === t.id && s.status === 'active').length)}</span>
      <div class="actions"><button class="btn" data-act="duty" data-id="${t.id}">تحديد الدور</button>${isAdmin() && h`<button class="btn" data-act="reset" data-id="${t.id}">كلمة سر جديدة</button><button class="btn" data-act="toggle" data-id="${t.id}">${t.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button>`}</div></li>`)}</ul>`
    : h`<div class="empty big"><p>لسه مفيش مدربين. ضيف المدربين التلاتة عشان يقدروا يدخلوا ويسجلوا.</p></div>`}`;
}
const LOG = { expense_add: 'سجل مصروف', expense_edit: 'عدل مصروف', expense_delete: 'مسح مصروف', task_add: 'ضاف مهمة', task_delete: 'مسح مهمة' };
function logText(a) {
  const d = a.detail || {};
  if (LOG[a.kind]) return LOG[a.kind];
  if (a.kind === 'task_status') return { todo: 'رجع للمطلوب مهمة', doing: 'بدأ مهمة', done: 'خلص مهمة' }[d.status];
  if (a.kind === 'student_add') return 'ضاف الطالب';
  if (a.kind === 'student_edit') return d.status === 'done' ? 'أنهى تدريب' : 'عدل بيانات';
  if (a.kind === 'student_delete') return 'مسح ملف';
  if (a.kind === 'attendance') return d.status ? { present: 'سجل حضور', absent: 'سجل غياب', excused: 'سجل غياب بعذر' }[d.status] : 'لغى تسجيل حضور';
  return d.level === 2 ? 'سجل إتقان لـ' : d.level === 1 ? 'بدأ تدريب' : 'رجع مرحلة من الأول لـ';
}
const logExtra = a => a.kind === 'attendance' ? `الأسبوع ${WEEKS[a.detail.slot >> 1]}، ${a.detail.slot % 2 ? 'الثلاثاء' : 'السبت'}` : a.kind === 'stage' ? LEAF[a.detail.stage]?.t : a.kind.startsWith('expense') ? (a.detail.was && +a.detail.was !== +a.detail.amount ? `من ${money(a.detail.was)} لـ ${money(a.detail.amount)}` : money(a.detail.amount)) : a.kind === 'task_add' ? name(a.detail.assignee) : '';
const logList = list => list.length ? h`<ul class="log">${list.map(a => h`<li><p>${a.actor ? name(a.actor) : 'النظام'} ${logText(a)} ${ix.st[a.student_id] ? h`<a href="#/student/${a.student_id}">${a.student_name}</a>` : a.student_name}</p><span class="sub">${logExtra(a)}</span><time class="sub">${when(a.at)}</time></li>`)}</ul>` : h`<p class="empty">لسه مفيش تسجيلات.</p>`;
const logView = () => h`${manageTabs('log')}<header class="head"><div><h1>السجل</h1><p>آخر 300 عملية، مين سجل إيه وإمتى</p></div></header><section class="panel">${logList(store.data.activity)}</section>`;
const NOTIFY = { on: 'شغالة على الجهاز ده. هيوصلك إشعار لما تيجي رسالة في الشات أو مهمة جديدة ليك.', ask: 'فعلها عشان يوصلك إشعار لما تيجي رسالة في الشات أو مهمة جديدة ليك.', off: 'مقفولة من إعدادات المتصفح. افتح إعدادات الموقع من جنب العنوان واسمح بالإشعارات.', none: 'المتصفح ده مش بيدعم الإشعارات. على الآيفون ضيف البرنامج للشاشة الرئيسية الأول.' };
const accountView = () => h`<header class="head"><div class="with-face big">${face(store.me)}<div><h1>${store.me.full_name}</h1><p>${ROLE[store.me.role]}، اسم الدخول <bdi>${store.me.username}</bdi></p></div></div></header>
  <div class="actions"><button class="btn primary" data-act="photo">${store.me.avatar ? 'تغيير الصورة' : 'إضافة صورة شخصية'}</button>${store.me.avatar && h`<button class="btn" data-act="no-photo">شيل الصورة</button>`}${!store.trial && h`<button class="btn" data-act="password">تغيير كلمة السر</button>`}<button class="btn" data-act="logout">خروج</button></div>
  <section class="panel install"><h2>الإشعارات</h2><p>${NOTIFY[notifyState()]}</p>${notifyState() === 'ask' && h`<button class="btn" data-act="notify">تفعيل الإشعارات</button>`}</section>
  <section class="panel install"><h2>البرنامج على الموبايل</h2><p>افتح اللينك من موبايلك، وبعدها:</p><ul><li>أندرويد: من قائمة كروم اختار «إضافة إلى الشاشة الرئيسية».</li><li>آيفون: من زرار المشاركة في سفاري اختار «إضافة إلى الشاشة الرئيسية».</li></ul></section>`;

// ---------------------------------------------------------------- المهام: المدير والمشرف بيوزعوا، وكل واحد بيشوف مهامه
const KIND = { ecu: 'صيانة كنترول', car: 'صيانة عربية', training: 'تدريب', other: 'شغل تاني' };
const TASK = { todo: 'مطلوب', doing: 'شغال عليه', done: 'خلص' };
const isMine = t => t.assignee === store.me.id;
const lateTask = t => t.status !== 'done' && t.due && t.due < today();
function taskCard(t) {
  const step = isMine(t) && { todo: ['doing', 'ابدأ الشغل'], doing: ['done', 'خلصت'] }[t.status];
  return h`<li class="card task"><button class="card-open" data-act="task" data-id="${t.id}"><b>${t.title}</b><span class="sub">${KIND[t.kind]}${t.subject && h`، <bdi>${t.subject}</bdi>`}</span>
    ${isLead() && h`<span>${t.assignee ? name(t.assignee) : 'لسه ما اتحددش لمين'}</span>`}${t.report && h`<span class="sub report">${t.report}</span>`}
    ${t.status === 'done' ? h`<span class="sub">خلص ${shortDate(iso(new Date(t.done_at)))}</span>` : t.due && h`<span class="flag ${lateTask(t) && 'bad'}">${lateTask(t) ? 'متأخر، كان مطلوب' : 'مطلوب'} ${t.due === today() ? 'النهارده' : shortDate(t.due)}</span>`}</button>
    ${step && h`<button class="btn ${step[0] === 'done' && 'primary'}" data-act="step" data-id="${t.id}" data-to="${step[0]}">${step[1]}</button>`}</li>`;
}
function tasksView() {
  const list = store.data.tasks.filter(t => isLead() ? !ui.who || t.assignee === ui.who : isMine(t));
  const open = (a, b) => (a.due || '9').localeCompare(b.due || '9') || a.created_at.localeCompare(b.created_at), late = list.filter(lateTask).length, left = list.filter(t => t.status !== 'done').length;
  return h`<header class="head"><div><h1>المهام</h1><p>${left ? `${left} لسه ما خلصوش${late ? `، منهم ${late} متأخر` : ''}` : 'مفيش شغل مفتوح دلوقتي'}${store.me.duty && `. دورك: ${store.me.duty}`}</p></div>
    ${isLead() && h`<div class="bar-tools"><label class="vh" for="who">الموظف</label><select id="who"><option value="">كل الفريق</option>${store.data.profiles.map(p => h`<option value="${p.id}" ${ui.who === p.id && h`selected`}>${p.full_name}</option>`)}</select><button class="btn" data-act="task">${icon('plus')}مهمة جديدة</button></div>`}</header>
    <div class="board three">${Object.entries(TASK).map(([k, title]) => {
      const own = list.filter(t => t.status === k).sort(k === 'done' ? (a, b) => b.done_at.localeCompare(a.done_at) : open), some = k === 'done' && !ui.oldDone ? own.slice(0, 10) : own;
      return h`<section class="column"><h2>${title}${own.length > 0 && h`<span>${own.length}</span>`}</h2>${own.length ? h`<ul>${some.map(taskCard)}</ul>` : h`<p class="empty">${{ todo: 'مفيش مهام مستنية', doing: 'مفيش حاجة شغالين عليها', done: 'لسه مفيش مهام خلصت' }[k]}</p>`}${own.length > some.length && h`<button class="more" data-act="old-done">عرض الأقدم، ${own.length - some.length}</button>`}</section>`;
    })}</div>`;
}
async function setStep(id, status) {
  const t = store.data.tasks.find(x => x.id === id), was = t.status;
  const ok = await put('tasks', x => x.id === id, { ...t, status, done_at: status === 'done' ? new Date().toISOString() : null }, () => store.saveTask(id, { status }));
  if (ok) toast(`${t.title}: ${TASK[status]}`, { undo: () => setStep(id, was) });
}
function taskDialog(t) {
  const lead = isLead(), people = [['', 'لسه ما اتحددش'], ...store.data.profiles.filter(p => p.active || p.id === t?.assignee).map(p => [p.id, p.duty ? `${p.full_name} (${p.duty})` : p.full_name])];
  const d = dialog({
    title: lead ? t ? 'تعديل المهمة' : 'مهمة جديدة' : t.title, ok: t ? 'حفظ' : 'إضافة المهمة',
    body: lead ? h`${field('المطلوب', 'title', { value: t?.title, attrs: 'required maxlength="120" autocomplete="off"' })}
      ${select('نوع الشغل', 'kind', Object.entries(KIND), t?.kind || 'ecu')}
      ${field('العربية أو الكنترول', 'subject', { value: t?.subject, hint: 'اختياري. مثال: النترا 2017', attrs: 'maxlength="120" autocomplete="off"' })}
      ${select('على مين', 'assignee', people, t?.assignee || ui.who)}
      ${field('مطلوب قبل يوم', 'due', { value: t?.due || '', type: 'date', hint: 'اختياري' })}
      ${area('تفاصيل', 'notes', t?.notes || '', 2000)}
      ${t && select('الحالة', 'status', Object.entries(TASK), t.status)}${t && area('اتعمل إيه', 'report', t.report, 2000)}
      ${t && h`<p class="sub">ضافها ${name(t.created_by)}، ${when(t.created_at)}</p><button type="button" class="link-danger" data-clear>مسح المهمة</button>`}`
      : h`<dl class="task-info"><div><dt>نوع الشغل</dt><dd>${KIND[t.kind]}</dd></div>${t.subject && h`<div><dt>العربية أو الكنترول</dt><dd><bdi>${t.subject}</bdi></dd></div>`}${t.due && h`<div><dt>مطلوب قبل يوم</dt><dd>${fullDate(t.due)}</dd></div>`}${t.notes && h`<div><dt>تفاصيل</dt><dd class="pre">${t.notes}</dd></div>`}<div><dt>من</dt><dd>${name(t.created_by)}</dd></div></dl>
      <fieldset class="field"><legend>الحالة</legend><div class="choices">${Object.entries(TASK).map(([k, x]) => h`<label class="present"><input type="radio" name="status" value="${k}" ${t.status === k && h`checked`}><span>${x}</span></label>`)}</div></fieldset>
      ${area('اتعمل إيه', 'report', t.report, 2000)}`,
    async submit(v) {
      const row = { ...v, report: (v.report || '').trim() };
      if (lead) {
        Object.assign(row, { title: v.title.trim(), subject: v.subject.trim(), notes: v.notes.trim(), assignee: v.assignee || null, due: v.due || null, status: v.status || 'todo' });
        if (row.title.length < 2) return { field: 'title', text: 'اكتب المطلوب.' };
      }
      await store.saveTask(t?.id, row); await store.reload(); render();
      toast(t ? 'المهمة اتحفظت' : 'المهمة اتضافت');
    },
  });
  d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title: 'مسح المهمة؟', ok: 'مسح المهمة', danger: true, body: h`<p>«${t.title}» هتتمسح نهائي من عند الكل.</p>`, async submit() { await store.deleteTask(t.id); await store.reload(); render(); toast('المهمة اتمسحت'); } }); });
}

// ---------------------------------------------------------------- الإدارة: مصاريف بس، من غير دخل
const CATS = { rent: 'إيجار', salaries: 'مرتبات', bills: 'كهربا ومياه ونت', tools: 'عدد وأجهزة', parts: 'قطع غيار', training: 'مستلزمات التدريب', ads: 'إعلانات', other: 'حاجات تانية' };
const money = n => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه`;
const monthName = m => new Date(m + '-01T12:00:00').toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
const moveMonth = (m, by) => { const [y, n] = m.split('-').map(Number), k = y * 12 + n - 1 + by; return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; };
const inMonth = m => store.data.expenses.filter(e => e.spent_on.startsWith(m)), total = list => list.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const manageTabs = cur => h`<nav class="segmented tabs" aria-label="الإدارة">${[['expenses', 'المصاريف'], ['team', 'الفريق'], ['log', 'السجل']].map(([k, t]) => h`<a href="#/${k}" ${k === cur && h`aria-current="page"`}>${t}</a>`)}</nav>`;
function expensesView() {
  const m = ui.month, list = inMonth(m).sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at)), sum = total(list);
  const cats = Object.keys(CATS).map(k => [k, total(list.filter(e => e.category === k))]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  return h`${manageTabs('expenses')}<header class="head"><div><h1>المصاريف</h1><p>كل اللي اتصرف على الأكاديمية</p></div>
      <div class="bar-tools"><div class="stepper"><button class="icon-btn" data-act="month" data-by="-1" aria-label="الشهر اللي قبله">${icon('right')}</button><strong>${monthName(m)}</strong><button class="icon-btn" data-act="month" data-by="1" aria-label="الشهر اللي بعده" ${m >= today().slice(0, 7) && h`disabled`}>${icon('left')}</button></div>
      ${list.length > 0 && h`<button class="btn" data-act="export-spend">${icon('sheet')}تنزيل إكسل</button>`}<button class="btn" data-act="expense">${icon('plus')}مصروف جديد</button></div></header>
    <dl class="panel stats three"><div class="lead"><dt>إجمالي ${monthName(m)}</dt><dd>${money(sum)}</dd></div><div><dt>الشهر اللي قبله</dt><dd>${money(total(inMonth(moveMonth(m, -1))))}</dd></div><div><dt>من أول سنة ${m.slice(0, 4)}</dt><dd>${money(total(inMonth(m.slice(0, 4))))}</dd></div></dl>
    ${list.length ? h`<div class="cols"><section class="panel"><h2>اتصرفوا في إيه</h2><ul class="cats">${cats.map(([k, n]) => h`<li><span>${CATS[k]}</span><b>${money(n)}</b><span class="meter" role="img" aria-label="${Math.round(n / sum * 100)}% من مصاريف الشهر"><i style="width:${n / cats[0][1] * 100}%"></i></span></li>`)}</ul></section>
      <section class="panel"><h2>مصاريف الشهر</h2><ul class="spend">${list.map(e => h`<li><button data-act="expense" data-id="${e.id}"><span><b>${e.title}</b><span class="sub">${CATS[e.category]}، سجله ${name(e.created_by)}</span>${e.note && h`<span class="sub">${e.note}</span>`}</span><span class="end"><b>${money(e.amount)}</b><span class="sub">${shortDate(e.spent_on)}</span></span></button></li>`)}</ul></section></div>`
    : h`<div class="empty big"><p>مفيش مصاريف متسجلة في ${monthName(m)}.</p></div>`}`;
}
function expenseDialog(e) {
  const d = dialog({
    title: e ? 'تعديل المصروف' : 'مصروف جديد', ok: e ? 'حفظ التعديل' : 'إضافة المصروف',
    body: h`${field('اتصرف في إيه', 'title', { value: e?.title, attrs: 'required maxlength="120" autocomplete="off"' })}
      ${field('المبلغ بالجنيه', 'amount', { value: e?.amount, attrs: 'required inputmode="decimal" autocomplete="off" dir="ltr"' })}
      ${select('النوع', 'category', Object.entries(CATS), e?.category || 'parts')}
      ${field('يوم الصرف', 'spent_on', { value: e?.spent_on || today(), type: 'date', attrs: `required max="${today()}"` })}
      ${area('ملاحظة', 'note', e?.note || '')}${e && h`<button type="button" class="link-danger" data-clear>مسح المصروف</button>`}`,
    async submit(v) {
      const amount = Number(v.amount.replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632).replace(/٫/g, '.').replace(/[,٬\s]/g, '')), title = v.title.trim();
      if (title.length < 2) return { field: 'title', text: 'اكتب اتصرف في إيه.' };
      if (!(amount >= 0.01 && amount < 1e8)) return { field: 'amount', text: 'اكتب المبلغ أرقام بس. مثال: 1500' };
      if (!v.spent_on || v.spent_on > today()) return { field: 'spent_on', text: 'اختار تاريخ النهارده أو قبله.' };
      await store.saveExpense(e?.id, { title, amount: Math.round(amount * 100) / 100, category: v.category, spent_on: v.spent_on, note: v.note.trim() });
      ui.month = v.spent_on.slice(0, 7); await store.reload(); render(); toast(e ? 'التعديل اتحفظ' : 'المصروف اتسجل');
    },
  });
  d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title: 'مسح المصروف؟', ok: 'مسح المصروف', danger: true, body: h`<p>«${e.title}» بمبلغ ${money(e.amount)} هيتشال من الحساب. المسح نفسه هيفضل في السجل.</p>`, async submit() { await store.deleteExpense(e.id); await store.reload(); render(); toast('المصروف اتمسح'); } }); });
}
const dutyDialog = p => dialog({
  title: `دور ${p.full_name}`, ok: 'حفظ الدور', body: field('مسؤول عن', 'duty', { value: p.duty, hint: 'مثال: صيانة الكنترولات. بيظهر له وبيظهر لك وانت بتوزع المهام.', attrs: 'maxlength="200" autocomplete="off"' }),
  async submit(v) { await store.setDuty(p.id, v.duty.trim()); await store.reload(); render(); toast('الدور اتحفظ'); },
});

// ---------------------------------------------------------------- شات الفريق
const seenKey = () => `gendy-academy-seen-${store.me.id}`;
const unread = () => { const seen = localStorage.getItem(seenKey()) || ''; return store.data.messages.filter(m => m.author !== store.me.id && m.at > seen).length; };
const typers = new Map(); // مين بيكتب دلوقتي، وكل واحد بيتشال لوحده لو سكت
const typingText = () => { const n = [...typers.keys()].map(name); return n.length ? h`${n.length > 2 ? `${n.length} من الفريق` : n.join(' و')} ${n.length > 1 ? 'بيكتبوا' : 'بيكتب'}<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>` : ''; };
const drawTyping = () => { const el = document.getElementById('typing'); if (el) el.innerHTML = typingText(); };
function onTyping(who, on) {
  if (!ix?.who[who] || who === store.me?.id) return;
  clearTimeout(typers.get(who)); typers.delete(who);
  if (on) typers.set(who, setTimeout(() => { typers.delete(who); drawTyping(); }, 4000));
  drawTyping();
}
let toldAt = 0;
function tellTyping() {
  const on = !!ui.draft.trim();
  if (on ? Date.now() - toldAt < 2000 : !toldAt) return;
  toldAt = on ? Date.now() : 0; store.typing(on);
}
function fileView(m) {
  const f = m.file, kind = kindOf(f.type), src = store.url(f.path) || f.local;
  if (kind === 'image') return h`<button class="shot" data-act="view" data-id="${m.id}" ${m.sending && h`disabled`} aria-label="فتح الصورة ${f.name}"><img data-path="${f.path}" ${src && h`src="${src}"`} style="width:${Math.round((f.w || 320) * Math.min(1, 320 / (f.w || 320), 340 / (f.h || 240)))}px;aspect-ratio:${f.w || 320}/${f.h || 240}" alt=""></button>`;
  return h`<button class="doc" data-act="${kind === 'file' ? 'save-file' : 'view'}" data-id="${m.id}" ${m.sending && h`disabled`}>${icon(kind === 'file' ? 'file' : 'play')}<span><bdi>${f.name}</bdi><span class="sub">${{ file: 'تنزيل', video: 'فيديو', audio: 'صوت' }[kind]}، <bdi>${sizeText(f.size)}</bdi></span></span></button>`;
}
const chips = () => ui.files.map((f, i) => h`<li><span><bdi>${f.name}</bdi> <bdi class="sub">${sizeText(f.size)}</bdi></span><button type="button" class="icon-btn" data-act="unpick" data-i="${i}" aria-label="شيل ${f.name}">${icon('x')}</button></li>`);
function chatView() {
  let day = '';
  const all = [...store.data.messages, ...ui.sending];
  return h`<header class="head"><div><h1>الكوميونيتي</h1><p>شات خاص بفريق الأكاديمية، محدش من بره يشوفه</p></div></header>
    <section class="panel chat"><ol id="talk" tabindex="0" aria-label="الرسايل">${all.length ? all.map(m => {
      const d = iso(new Date(m.at)), fresh = d !== day, mine = m.author === store.me.id, who = ix.who[m.author]; day = d;
      return h`${fresh && h`<li class="day">${d === today() ? 'النهارده' : fullDate(d)}</li>`}<li class="msg ${mine && 'mine'}">${!mine && h`<b>${face(who)}<span>${who?.full_name || 'حساب اتشال'}${who && h` <span class="sub">${ROLE[who.role]}</span>`}</span></b>`}${m.file && fileView(m)}${m.body && h`<p>${m.body}</p>`}
        <span class="sub">${m.sending ? 'بيتبعت' : h`<time>${new Date(m.at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}</time>`}${!m.sending && (mine || isAdmin()) && h`<button data-act="unsay" data-id="${m.id}">مسح</button>`}</span></li>`;
    }) : h`<li class="empty">لسه مفيش رسايل. اكتب أول رسالة للفريق.</li>`}</ol>
    <p id="typing" aria-live="polite">${typingText()}</p>
    ${ui.files.length > 0 && h`<ul class="picked">${chips()}</ul>`}
    <form id="say"><button type="button" class="icon-btn" data-act="attach" aria-label="إضافة صور أو ملفات">${icon('clip')}</button><label class="vh" for="draft">الرسالة</label><textarea id="draft" rows="1" maxlength="2000" placeholder="اكتب رسالة">${ui.draft}</textarea><button class="btn primary" aria-label="إرسال">${icon('send')}</button></form></section>`;
}
// روابط الصور مؤقتة، فبتتجاب من السيرفر وتتحط في مكانها من غير إعادة رسم
const asked = new Set();
async function loadPictures() {
  const need = store.data.messages.filter(m => m.file && kindOf(m.file.type) === 'image' && !store.url(m.file.path) && !asked.has(m.file.path)).map(m => m.file.path);
  if (!need.length) return;
  need.forEach(p => asked.add(p));
  try { await store.loadUrls(need); } catch { /* هتتجاب تاني مع أول تحديث */ } finally { need.forEach(p => asked.delete(p)); }
  for (const i of document.querySelectorAll('img[data-path]')) if (!i.src && store.url(i.dataset.path)) i.src = store.url(i.dataset.path);
}
async function addFiles(list) {
  if (!list.length) return;
  if (ui.files.length + list.length > MAX_FILES) throw new AppError(`أقصى عدد ${MAX_FILES} ملفات في المرة.`);
  const ready = [];
  for (const f of list) ready.push(await prepareFile(f));
  ui.files.push(...ready);
  render(); document.getElementById('draft')?.focus();
}
async function say() {
  const body = ui.draft.trim(), files = ui.files;
  if (!body && !files.length) return;
  ui.draft = ''; ui.files = []; tellTyping();
  // الرسالة بتظهر فوراً، ولو ما وصلتش بترجع في الخانة. الكلام بيروح مع أول ملف
  const rows = (files.length ? files : [null]).map((f, i) => ({ id: 'wait-' + crypto.randomUUID(), author: store.me.id, body: i ? '' : body, at: new Date().toISOString(), sending: true, f, file: f && { ...f, blob: null, path: '', local: kindOf(f.type) === 'image' ? URL.createObjectURL(f.blob) : '' } }));
  ui.sending.push(...rows); render(); toEnd();
  while (rows.length) {
    const r = rows[0];
    try {
      const saved = await store.sendMessage(r.body, r.f);
      if (!store.me) return;
      if (!store.data.messages.some(m => m.id === saved.id)) store.data.messages.push(saved);
      rows.shift(); ui.sending = ui.sending.filter(x => x !== r); render();
      if (r.file?.local) setTimeout(() => URL.revokeObjectURL(r.file.local), 30000);
    } catch (e) {
      ui.sending = ui.sending.filter(x => !rows.includes(x));
      if (r.body) ui.draft = ui.draft ? `${r.body}\n${ui.draft}` : r.body;
      ui.files = [...rows.map(x => x.f).filter(Boolean), ...ui.files]; if (store.me) render();
      throw e;
    }
  }
}
const toEnd = () => { const t = document.getElementById('talk'); if (t) t.scrollTop = t.scrollHeight; };
const saveFile = async m => saveBlob(m.file.name, await store.getFile(m.file.path));
async function viewFile(m) {
  const kind = kindOf(m.file.type);
  if (!store.url(m.file.path)) await store.loadUrls([m.file.path]);
  const src = store.url(m.file.path);
  if (!src) throw new AppError('الملف ده مش موجود.');
  const d = dialog({ title: `من ${name(m.author)}`, body: h`${kind === 'image' ? h`<img src="${src}" alt="${m.file.name}">` : kind === 'video' ? h`<video src="${src}" controls playsinline></video>` : h`<audio src="${src}" controls></audio>`}<button type="button" class="btn" data-save>${icon('sheet')}تنزيل</button>` });
  d.classList.add('viewer');
  d.querySelector('[data-save]').onclick = () => saveFile(m).catch(e => toast(e.message, { bad: true }));
}
async function changePhoto() {
  const [f] = await pickFiles('image/*');
  if (!f) return;
  await store.setAvatar(await avatarFrom(f)); await store.reload(); render(); toast('الصورة اتحفظت');
}

// ---------------------------------------------------------------- التنقل والرسم
const ROUTES = {
  dashboard: { t: 'المتابعة', i: 'gauge', v: dashboardView, lead: true }, today: { t: 'كشف الحصة', i: 'day', v: todayView },
  students: { t: 'الطلبة', i: 'users', v: studentsView }, tasks: { t: 'المهام', i: 'tool', v: tasksView }, chat: { t: 'الشات', i: 'chat', v: chatView }, expenses: { t: 'الإدارة', i: 'wallet', v: expensesView, lead: true },
  team: { n: 'الفريق', v: teamView, lead: true, in: 'expenses' }, log: { n: 'السجل', v: logView, lead: true, in: 'expenses' },
  student: { v: studentView, in: 'students' }, account: { v: accountView },
};
const allowed = r => !r.lead || isLead();
let shown = '';
function render() {
  if (!store.me) { shown = ''; app.innerHTML = loginView(); return; }
  if (store.me.must_change) { shown = ''; app.innerHTML = firstPasswordView(); return; }
  index();
  let [, key, id] = location.hash.split('/');
  if (!ROUTES[key] || !allowed(ROUTES[key])) key = allowed(ROUTES.dashboard) ? 'dashboard' : 'today';
  const at = key + (id || ''), same = at === shown, f = document.activeElement;
  const keep = same && f?.id && app.contains(f) ? { id: f.id, pos: f.type === 'search' || f.id === 'draft' ? f.selectionStart : null } : null;
  const nav = Object.entries(ROUTES).filter(([, r]) => r.t && allowed(r));
  const cur = ROUTES[key].in || key;
  if (key === 'chat' && store.data.messages.length) localStorage.setItem(seenKey(), store.data.messages.at(-1).at);
  const news = { chat: [unread(), 'رسايل جديدة'], tasks: [store.data.tasks.filter(t => isMine(t) && t.status === 'todo').length, 'مهام جديدة ليك'] }, talk = document.getElementById('talk'), up = same && talk && talk.scrollHeight - talk.scrollTop - talk.clientHeight > 80 ? talk.scrollTop : null;
  app.innerHTML = h`<div class="shell">
    <header class="top">
      <a class="me" href="#/account" ${key === 'account' && h`aria-current="page"`}>${store.me.avatar ? face(store.me) : icon('user')}<span>${store.me.full_name}</span></a>
      <nav aria-label="الأقسام">${nav.map(([k, r]) => h`<a href="#/${k}" ${k === cur && h`aria-current="page"`}>${icon(r.i)}<span>${r.t}</span>${news[k]?.[0] > 0 && h`<span class="news">${news[k][0]}<span class="vh"> ${news[k][1]}</span></span>`}</a>`)}<button class="btn primary" data-act="add">${icon('plus')}طالب جديد</button></nav>
      <a class="brand" href="#/">${LOGO}</a></header>
    <main id="main" tabindex="-1">${ROUTES[key].v(id)}${store.trial && h`<p class="trial">نسخة تجريبية: الأسامي وهمية والتسجيل محفوظ على الجهاز ده بس.</p>`}</main></div>`;
  document.title = `${key === 'student' ? ix.st[id]?.name || 'الطلبة' : ROUTES[key].n || ROUTES[key].t || 'حسابي'}، أكاديمية الجندي`;
  if (keep) { const el = document.getElementById(keep.id); el?.focus({ preventScroll: true }); if (keep.pos != null) el?.setSelectionRange(keep.pos, keep.pos); }
  const box = document.getElementById('talk'); if (box) { box.scrollTop = up ?? box.scrollHeight; loadPictures(); }
  if (!same) { if (shown) document.getElementById('main').focus({ preventScroll: true }); scrollTo(0, 0); }
  shown = at;
}
addEventListener('hashchange', render);

// ---------------------------------------------------------------- التعديلات: الشاشة بتتغير فوراً ولو الحفظ فشل بترجع زي ما كانت
async function put(table, match, row, save) {
  const list = store.data[table], i = list.findIndex(match), old = list[i];
  if (i >= 0) list.splice(i, 1);
  if (row) list.push(row);
  render();
  try { const saved = await save(); if (row && saved) Object.assign(row, saved); return true; } catch (e) {
    const now = store.data[table], j = now.findIndex(match);
    if (j >= 0) now.splice(j, 1);
    if (old) now.push(old);
    render(); toast(e.message, { bad: true });
    return false;
  }
}
const stamp = () => ({ marked_by: store.me.id, marked_at: new Date().toISOString() });
async function setMark(s, slot, next) {
  const old = ix.marks[s.id]?.[slot];
  const m = next && { student_id: s.id, slot, status: next.status, held_on: next.held_on || old?.held_on || slotDate(s, slot), note: next.note ?? old?.note ?? '' };
  const ok = await put('attendance', a => a.student_id === s.id && a.slot === slot, m && { ...m, ...stamp() }, () => m ? store.saveMark(m) : store.clearMark(s.id, slot));
  if (ok) toast(m ? `${s.name}: ${MARK[m.status]}` : `اتلغى تسجيل ${s.name}`, { undo: () => setMark(s, slot, old || null) });
}
async function setLevel(s, stage, level) {
  const old = ix.levels[s.id]?.[stage]?.level || 0;
  if (old === level) return;
  const m = level && { student_id: s.id, stage, level };
  const ok = await put('stages', a => a.student_id === s.id && a.stage === stage, m && { ...m, ...stamp() }, () => m ? store.saveStage(m) : store.clearStage(s.id, stage));
  if (ok) toast(`${LEAF[stage].t}: ${LEVEL[level]}`, { undo: () => setLevel(s, stage, old) });
}

function studentDialog(s) {
  const options = [['', 'من غير مدرب'], ...trainers().filter(t => t.active || t.id === s?.trainer_id).map(t => [t.id, t.full_name])];
  let warned = '';
  dialog({
    title: s ? 'تعديل بيانات الطالب' : 'إضافة طالب', ok: s ? 'حفظ التعديل' : 'إضافة الطالب',
    body: h`${field('اسم الطالب', 'name', { value: s?.name, attrs: 'required maxlength="120" autocomplete="off"' })}
      ${field('رقم التليفون', 'phone', { value: s?.phone, type: 'tel', attrs: 'required inputmode="tel" autocomplete="off" dir="ltr"' })}
      ${field('تاريخ البداية', 'start_date', { value: s?.start_date || today(), type: 'date', hint: 'مواعيد الـ 16 حصة وتاريخ النهاية بيتحسبوا من هنا.', attrs: 'required' })}
      ${select('المدرب المسؤول', 'trainer_id', options, s ? s.trainer_id || '' : store.me.role === 'trainer' ? store.me.id : '')}
      ${s && select('الحالة', 'status', Object.entries(STATUS), s.status)}
      ${area('ملاحظات', 'notes', s?.notes || '', 2000)}`,
    async submit(v) {
      const row = { ...v, name: v.name.trim().replace(/\s+/g, ' '), phone: cleanPhone(v.phone), trainer_id: v.trainer_id || null, notes: v.notes.trim() };
      if (row.name.length < 3) return { field: 'name', text: 'اكتب اسم الطالب.' };
      if (!/^\+?\d{8,15}$/.test(row.phone)) return { field: 'phone', text: 'الرقم مش مظبوط. مثال: 01012345678' };
      if (!/^\d{4}-\d\d-\d\d$/.test(row.start_date)) return { field: 'start_date', text: 'اختار تاريخ البداية.' };
      const twin = store.data.students.find(x => x.id !== s?.id && x.phone === row.phone);
      if (twin && warned !== row.phone) { warned = row.phone; return { field: 'phone', text: `الرقم ده متسجل باسم ${twin.name}. لو طالب تاني فعلاً، دوس حفظ مرة كمان.` }; }
      const saved = s ? await store.editStudent(s.id, row) : await store.addStudent(row);
      await store.reload();
      if (s) render(); else location.hash = `#/student/${saved.id}`;
      toast(s ? 'التعديل اتحفظ' : `${row.name} اتضاف`);
    },
  });
}

function pinDialog(s, slot) {
  const m = ix.marks[s.id]?.[slot], d = slotDate(s, slot);
  dialog({
    title: `الأسبوع ${WEEKS[slot >> 1]}، ${fullDate(d)}`, ok: 'حفظ الحصة',
    body: h`<fieldset class="field"><legend>الحضور</legend><div class="choices">${Object.entries(MARK).map(([k, t]) => h`<label class="${k}"><input type="radio" name="status" value="${k}" ${m?.status === k && h`checked`}><span>${icon(GLYPH[k])}${t}</span></label>`)}</div></fieldset>
      ${field('اتعملت يوم', 'held_on', { value: m?.held_on || d, type: 'date', hint: 'غيره لو الحصة اتعوضت في يوم تاني.', attrs: `required max="${today()}"` })}
      ${area('ملاحظة', 'note', m?.note || '')}
      ${m && h`<p class="sub">سجلها ${name(m.marked_by)}، ${when(m.marked_at)}</p><button type="button" class="link-danger" data-clear>إلغاء تسجيل الحصة</button>`}`,
    async submit(v, form) {
      if (!v.status) throw new AppError('اختار حضر أو غاب أو بعذر.');
      if (!v.held_on || v.held_on > today()) return { field: 'held_on', text: 'اختار تاريخ النهارده أو قبله.' };
      setMark(s, slot, { status: v.status, held_on: v.held_on, note: v.note.trim() });
    },
  }).querySelector('[data-clear]')?.addEventListener('click', e => { e.target.closest('dialog').close(); setMark(s, slot, null); });
}

const newPassword = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from(crypto.getRandomValues(new Uint32Array(10)), n => c[n % c.length]).join(''); };
const handOver = (t, username, password) => dialog({
  title: t, body: h`<p>ابعت البيانات دي لصاحب الحساب. كلمة السر مش هتظهر تاني، وهيطلب منه يغيرها أول ما يدخل.</p>
    <dl class="handover"><div><dt>اسم الدخول</dt><dd><bdi>${username}</bdi></dd></div><div><dt>كلمة السر المؤقتة</dt><dd><bdi>${password}</bdi></dd></div></dl>`,
});
function trainerDialog() {
  dialog({
    title: 'إضافة حساب', ok: 'إضافة الحساب',
    body: h`${field('الاسم', 'full_name', { attrs: 'required maxlength="80" autocomplete="off"' })}
      ${select('الدور', 'role', [['trainer', 'مدرب'], ['supervisor', 'مشرف، بيشوف ويسجل كل حاجة']], 'trainer')}
      ${field('اسم الدخول', 'username', { hint: 'حروف إنجليزي صغيرة وأرقام، من 3 لـ 20.', attrs: 'required maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr"' })}
      <p class="hint">البرنامج هيعمل كلمة سر مؤقتة ويوريهالك بعد الإضافة.</p>`,
    async submit(v) {
      const full_name = v.full_name.trim(), username = v.username.trim().toLowerCase(), password = newPassword();
      if (full_name.length < 2) return { field: 'full_name', text: 'اكتب الاسم.' };
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return { field: 'username', text: 'حروف إنجليزي وأرقام بس، من غير مسافات، من 3 لـ 20.' };
      await store.addTrainer({ full_name, username, password, role: v.role });
      await store.reload(); render();
      store.trial ? toast(`${full_name} اتضاف`) : handOver(`${full_name} اتضاف`, username, password);
    },
  });
}

const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replace(/"/g, '""')}"`; };
function exportSpend() {
  const rows = inMonth(ui.month).sort((a, b) => a.spent_on.localeCompare(b.spent_on)).map(e => [e.spent_on, e.title, CATS[e.category], e.amount, name(e.created_by), e.note]);
  download(`مصاريف أكاديمية الجندي ${ui.month}.csv`, [['اليوم', 'اتصرف في إيه', 'النوع', 'المبلغ', 'سجله', 'ملاحظة'], ...rows, ['', 'الإجمالي', '', total(inMonth(ui.month)), '', '']].map(r => r.map(cell).join(',')).join('\r\n'));
}
function exportSheet() {
  const head = ['الاسم', 'التليفون', 'البداية', 'النهاية', 'المدرب', 'الحالة', 'حضر', 'غاب', 'بعذر', 'من غير تسجيل', 'مراحل متقنة', 'من', ...Array.from({ length: SLOTS }, (_, i) => `أسبوع ${(i >> 1) + 1} ${i % 2 ? 'ثلاثاء' : 'سبت'}`), 'ملاحظات'];
  const rows = store.data.students.map(s => { const x = ix.sum[s.id]; return [s.name, `${s.phone}\u200e`, s.start_date, endDate(s), name(s.trainer_id), STATUS[s.status], x.present, x.absent, x.excused, x.missing, x.mastered, LEAVES.length, ...x.states.map(k => MARK[k] || ''), s.notes]; });
  download(`طلبة أكاديمية الجندي ${today()}.csv`, [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'));
}

const ACTIONS = {
  trial: d => { store.enter(d.role); location.hash = '#/'; render(); },
  async logout() { await store.logout(); Object.assign(ui, { q: '', show: 'active', trainer: '', date: null, mine: null, draft: '', who: '', oldDone: false, month: today().slice(0, 7), files: [], sending: [] }); location.hash = ''; render(); },
  mark: d => { const s = ix.st[d.id], slot = +d.slot; return setMark(s, slot, ix.marks[s.id]?.[slot]?.status === d.status ? null : { status: d.status }); },
  level: d => setLevel(ix.st[d.id], d.stage, +d.level),
  pin: d => pinDialog(ix.st[d.id], +d.slot),
  date: d => { ui.date = d.to; render(); }, watching: () => { ui.show = 'watch'; location.hash = '#/students'; }, mine: d => { ui.mine = d.v === 'true'; render(); }, show: d => { ui.show = d.v; ui.q = ''; render(); },
  add: () => studentDialog(), edit: d => studentDialog(ix.st[d.id]), print: () => print(), export: exportSheet, 'add-trainer': trainerDialog,
  async finish(d) { await store.editStudent(d.id, { status: 'done' }); await store.reload(); render(); toast(`${ix.st[d.id].name} أنهى التدريب`); },
  task: d => taskDialog(store.data.tasks.find(t => t.id === d.id)), step: d => setStep(d.id, d.to), 'old-done': () => { ui.oldDone = true; render(); },
  expense: d => expenseDialog(store.data.expenses.find(e => e.id === d.id)), month: d => { ui.month = moveMonth(ui.month, +d.by); render(); }, 'export-spend': exportSpend, duty: d => dutyDialog(ix.who[d.id]),
  attach: () => pickFiles('', true).then(addFiles), unpick: d => { ui.files.splice(+d.i, 1); render(); }, view: d => viewFile(store.data.messages.find(m => m.id === d.id)), 'save-file': d => saveFile(store.data.messages.find(m => m.id === d.id)),
  async notify() { await askNotify(); render(); }, photo: changePhoto, async 'no-photo'() { await store.setAvatar(''); await store.reload(); render(); toast('الصورة اتشالت'); },
  unsay: d => dialog({ title: 'مسح الرسالة؟', ok: 'مسح', danger: true, body: h`<p>هتتمسح من عند الفريق كله ومش هترجع.</p>`, async submit() { await store.deleteMessage(store.data.messages.find(m => m.id === d.id)); store.data.messages = store.data.messages.filter(m => m.id !== d.id); render(); } }),
  remove(d) {
    const s = ix.st[d.id];
    dialog({ title: `مسح ملف ${s.name}؟`, ok: 'مسح الملف', danger: true, body: h`<p>هيتمسح الملف والحضور والمراحل نهائي ومش هينفع يرجعوا. لو الطالب وقف بس، غير حالته لموقوف من التعديل.</p>`,
      async submit() { await store.deleteStudent(s.id); await store.reload(); location.hash = '#/students'; toast(`ملف ${s.name} اتمسح`); } });
  },
  reset(d) {
    const t = ix.who[d.id];
    dialog({ title: `كلمة سر جديدة لـ ${t.full_name}؟`, ok: 'عمل كلمة سر', body: h`<p>كلمة السر القديمة هتقف، وهتظهر لك واحدة مؤقتة تبعتها له.</p>`,
      async submit() { const p = newPassword(); await store.resetPassword(t.id, p); await store.reload(); render(); handOver('كلمة السر اتغيرت', t.username, p); } });
  },
  toggle(d) {
    const t = ix.who[d.id], go = async () => { await store.setActive(t.id, !t.active); await store.reload(); render(); };
    if (!t.active) return go().then(() => toast(`حساب ${t.full_name} اتفعل`));
    dialog({ title: `إيقاف حساب ${t.full_name}؟`, ok: 'إيقاف الحساب', danger: true, body: h`<p>مش هيقدر يدخل ولا يشوف الطلبة. اللي سجله قبل كده هيفضل موجود، وتقدر تفعله تاني في أي وقت.</p>`, async submit() { await go(); toast(`حساب ${t.full_name} وقف`); } });
  },
  password: () => dialog({ title: 'تغيير كلمة السر', ok: 'حفظ كلمة السر', body: passwordFields(), async submit(v) { const bad = passwordProblem(v); if (bad) return bad; await store.changePassword(v.password); toast('كلمة السر اتغيرت'); } }),
};
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  try { await ACTIONS[b.dataset.act](b.dataset); } catch (ex) { toast(ex.message, { bad: true }); }
});
app.addEventListener('keydown', e => { if (e.target.id === 'draft' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); e.target.form.requestSubmit(); } });
app.addEventListener('paste', e => { const list = [...e.clipboardData.files]; if (e.target.id === 'draft' && list.length) { e.preventDefault(); addFiles(list).catch(ex => toast(ex.message, { bad: true })); } });
app.addEventListener('input', e => { if (e.target.id === 'draft') { ui.draft = e.target.value; tellTyping(); } if (e.target.id === 'q') { ui.q = e.target.value; document.getElementById('list').innerHTML = studentsList(); } });
app.addEventListener('change', e => { if (e.target.id === 'who') { ui.who = e.target.value; render(); } if (e.target.id === 'by') { ui.trainer = e.target.value; render(); } });
app.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'say') { document.getElementById('draft').focus(); return say().catch(ex => toast(ex.message, { bad: true })); }
  const f = e.target, v = Object.fromEntries(new FormData(f)), err = f.querySelector('.form-error'), btn = f.querySelector('.btn');
  err.hidden = true; btn.disabled = true;
  try {
    if (f.id === 'login') { await store.login(v.username, v.password); start(); }
    if (f.id === 'newpass') {
      const bad = passwordProblem(v); if (bad) throw new AppError(bad.text);
      await store.changePassword(v.password); await store.reload(); render();
    }
  } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { btn.disabled = false; }
});

// ---------------------------------------------------------------- التشغيل
let pending;
async function refresh() {
  if (!store.me) return;
  try { await store.reload(); announce(); render(); } catch { /* الشبكة مقطوعة: الشاشة تفضل زي ما هي */ }
}
// والصفحة متصغرة المتصفح بيأخر التوقيت، فبنحدث على طول
const refreshSoon = () => { clearTimeout(pending); if (document.hidden) refresh(); else pending = setTimeout(refresh, 600); };
function start() { store.watch(refreshSoon, onTyping)?.catch(() => {}); render(); announce(); }
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshSoon());

try { await store.init(); store.me ? start() : render(); } catch (e) {
  app.innerHTML = h`<div class="boot"><p>${e.message}</p><button class="btn primary" id="retry">إعادة المحاولة</button></div>`;
  document.getElementById('retry').onclick = () => location.reload();
}
navigator.serviceWorker?.addEventListener('message', e => { if (['chat', 'tasks'].includes(e.data?.open)) location.hash = `#/${e.data.open}`; });
if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
