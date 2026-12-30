import { store, AppError } from './store.js';
import { h, icon, toast, dialog, field, area, select, download, saveBlob } from './ui.js';
import { MAX_FILES, kindOf, sizeText, pickFiles, prepareFile, avatarFrom, recordVoice } from './media.js';
import { call, callNames, hangUp, inCall, missed, onPhone, rejoin, setupCalls, syncCalls } from './calls.js';
import { setSound, setupSpeak, soundOn, stopVoice, tryVoice } from './speak.js';
import { drawMap, fitAll, goTo } from './map.js';
import { announce, askNotify, dailyReport, isLow, lateBy, lateCheck, needsFollow, needsUpdate, notifyState, lastTalk, remind, remindArrive, tryNotify, unreceived } from './notify.js';
import { CHAT_ACTIONS, chatName, chatNews, chatView, drawStatus, isChat, markChats, placeOf, search, setOnline, setupChat, typingRow } from './chat.js';
import { MONEY_ACTIONS, amountOf, carMoney, carMoneyView, coursesView, jobMoneyFact, moneyTabs, moneyView, setupMoney } from './money.js';
import { FILE_ACTIONS, carFiles, fileSlots, filesCount, filesList, filesView, kindName, setupFiles, wireSlots } from './files.js';
import { byMake, makeNames, makeOf } from './makes.js';
import { ENROLL_ACTIONS, enrollNews, enrollView, setupEnroll } from './enroll.js';
import {
  WORK, isWorkday, PLAN, LEAVES, LEAF, WEEKS, SLOTS, today, addDays, fullDate, shortDate, numDate, iso, isSession, prevSession, nextSession,
  KINDS, toDate, isUni, slotsOf, lectureNo, slotDate, slotOn, endDate, summarize, plural, sessionsCount, studentsCount, intlPhone, cleanPhone,
} from './plan.js';

const app = document.getElementById('app');
const STATUS = { active: 'مستمر', paused: 'موقوف', done: 'أنهى التدريب' };
const MARK = { present: 'حضر', absent: 'غاب', excused: 'بعذر' };
const STATE = { ...MARK, missing: 'من غير تسجيل', today: 'النهارده', next: 'لسه ما جتش', na: 'قبل ما يبدأ' };
const LEVEL = ['لسه', 'بيتدرب', 'أتقن'];
const fresh = () => ({ q: '', show: 'active', trainer: '', sort: '', date: null, mine: null, draft: '', files: [], reply: '', edit: '', sending: [], job: '', month: today().slice(0, 7), car: '', make: '', file: '', folder: '', oldCars: false, part: '', ring: new Set(), arch: { find: '', who: '', day: '', rows: [], busy: false } }), ui = fresh();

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
  const pin = (slot, label) => {
    const x = s.states[slot], m = ix.marks[st.id]?.[slot], d = m?.held_on || slotDate(st, slot);
    return h`<button type="button" class="pin ${x}" data-act="pin" data-id="${st.id}" data-slot="${slot}" ${(x === 'next' || x === 'na') && h`disabled`}
      aria-label="${label}، ${fullDate(d)}، ${STATE[x]}"><span class="hole">${GLYPH[x] && icon(GLYPH[x])}</span><bdi>${numDate(d)}</bdi>${m?.note && h`<span class="noted" title="${m.note}"></span>`}</button>`;
  };
  const row = odd => h`<span class="plug-day">${odd ? 'الثلاثاء' : 'السبت'}</span>${WEEKS.map((w, i) => pin(i * 2 + odd, `الأسبوع ${w}`))}`, uni = isUni(st) && slotsOf(st);
  return h`<div class="plug big ${uni && 'uni'}">${uni ? h`${uni.map((_, i) => h`<span class="plug-week"><span class="wide">محاضرة </span>${i + 1}</span>`)}${uni.map((k, i) => pin(k, `محاضرة ${i + 1}`))}` : h`<span></span>${WEEKS.map((_, i) => h`<span class="plug-week"><span class="wide">أسبوع </span>${i + 1}</span>`)}${row(0)}${row(1)}`}</div>
    <ul class="legend">${['present', 'absent', 'excused', 'missing', 'next'].map(k => h`<li><span class="pin ${k}"><span class="hole">${GLYPH[k] && icon(GLYPH[k])}</span></span>${STATE[k]}</li>`)}</ul>`;
}
const meter = n => h`<span class="meter" role="img" aria-label="أتقن ${n} من ${LEAVES.length}"><i style="width:${n / LEAVES.length * 100}%"></i></span>`;

// ---------------------------------------------------------------- الكروت
function weekLabel(s) {
  if (s.status !== 'active') return STATUS[s.status];
  if (today() < s.start_date) return `يبدأ ${shortDate(s.start_date)}`;
  if (endDate(s) < today()) return `خلصت الـ 8 ${isUni(s) ? 'محاضرات' : 'أسابيع'}`;
  if (isUni(s)) return `محاضرة ${Math.max(1, slotsOf(s).filter(k => slotDate(s, k) <= today()).length)} من 8`;
  let w = 0;
  for (let i = 0; i < SLOTS; i++) if (slotDate(s, i) <= today()) w = i >> 1;
  return `الأسبوع ${WEEKS[w]}`;
}
function studentCard(s) {
  const x = ix.sum[s.id], a = x.alerts.find(a => a.bad) || x.alerts[0];
  return h`<li class="card"><a href="#/student/${s.id}"><span class="card-who"><b>${s.name}</b><span class="sub">${KINDS[s.kind] || KINDS.normal}، ${weekLabel(s)}، ${name(s.trainer_id)}</span></span>
    ${miniPlug(x)}${a && h`<span class="flag ${a.bad && 'bad'}">${a.t}</span>`}
    <span class="prog">${meter(x.mastered)}<span>${x.mastered} من ${LEAVES.length}</span></span></a></li>`;
}

// ---------------------------------------------------------------- الدخول
const art = n => h`<img class="art" src="assets/art-${n}.svg" alt="" width="400" height="280">`;
// الكارت الرئيسي في أول الشاشة: عنوان ورقم مهم وزرايرها، والرسمة على الشمال
const hero = (pic, body) => h`<section class="hero"><div>${body}</div>${art(pic)}</section>`;
const score = (n, of, label, bar = true) => h`<div class="score"><p><b>${n}</b> <span>من ${of} ${label}</span></p>${bar && h`<span class="meter" role="img" aria-label="${n} من ${of} ${label}"><i style="width:${of ? n / of * 100 : 0}%"></i></span>`}</div>`;
const LOGO = h`<img src="assets/logo-elgendy-center.png" alt="ELGENDY CENTER" width="932" height="299">`;
const frontPage = (title, text, form) => h`<main class="front"><span class="brand">${LOGO}</span><div class="front-card">${art('car')}<section class="front-side"><h1>${title}</h1><p>${text}</p>${form}</section></div></main>`;
function loginView() {
  const form = store.trial ? h`<div class="actions"><button class="btn primary big" data-act="trial" data-role="admin">الدخول كـ CEO</button><button class="btn big" data-act="trial" data-role="supervisor">الدخول كمشرف</button><button class="btn big" data-act="trial" data-role="trainer">الدخول كمدرب</button></div>
      <p class="front-note">نسخة تجريبية بأسامي وهمية. ما تسجلش طلبة حقيقيين دلوقتي.</p>`
    : h`<form id="login" class="front-form">
        ${field('اسم الدخول', 'username', { attrs: 'required autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr"' })}
        ${field('كلمة السر', 'password', { type: 'password', attrs: 'required autocomplete="current-password" dir="ltr"' })}
        <p class="form-error" role="alert" hidden></p>
        <button class="btn primary big">دخول</button>
        <button type="button" class="link" data-act="forgot">نسيت كلمة السر؟</button></form>`;
  return frontPage('دخول فريق الأكاديمية', 'للمدربين والإدارة بس.', form);
}
const WEEKS_F = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة'];
const firstPasswordView = () => frontPage(`أهلاً ${store.me.full_name}`, 'اختار كلمة سر خاصة بيك. اللي دخلت بيها مؤقتة، والجديدة محدش هيعرفها غيرك.',
  h`<form id="newpass" class="front-form">${passwordFields()}<p class="form-error" role="alert" hidden></p><button class="btn primary big">حفظ كلمة السر</button><button type="button" class="btn big" data-act="logout">خروج</button></form>`);
const passwordFields = () => h`${field('كلمة السر الجديدة', 'password', { type: 'password', hint: '8 حروف أو أرقام على الأقل', attrs: 'required minlength="8" maxlength="72" autocomplete="new-password" dir="ltr"' })}
  ${field('اكتبها تاني', 'again', { type: 'password', attrs: 'required autocomplete="new-password" dir="ltr"' })}`;
const passwordProblem = v => v.password.length < 8 ? { field: 'password', text: 'لازم 8 حروف أو أرقام على الأقل.' } : v.password !== v.again ? { field: 'again', text: 'الكلمتين مش زي بعض.' } : null;

// ---------------------------------------------------------------- لايف: كل واحد شغال على إيه دلوقتي، وموجود ولا لأ
const tabs = (label, list, cur) => h`<nav class="segmented tabs" aria-label="${label}">${list.map(([k, t]) => h`<a href="#/${k}" ${k === cur && h`aria-current="page"`}>${t}</a>`)}</nav>`;
const classTabs = cur => { const n = enrollNews(); return tabs('الأكاديمية', [['today', 'كشف الحصة'], ['students', 'الطلبة'], ...(extra('enrolls') ? [['enrolls', h`اشتراك جديد${n > 0 && h`<span class="news">${n}<span class="vh"> طلبات مستنية</span></span>`}`]] : [])], cur); };
const chatTabs = cur => { const seen = reads(), n = store.data.tasks.filter(t => newReply(t, seen)).length; return tabs('الشات', [['chat', 'المحادثات'], ['inbox', h`ردود الشغل${n > 0 && h`<span class="news">${n}<span class="vh"> فيها رد جديد</span></span>`}`]], cur); };
const watchTabs = cur => tabs('المتابعة', [['live', 'الفريق دلوقتي'], ['dashboard', 'الطلبة']], cur);
const clockText = at => new Date(at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const ageText = at => spanText(Date.now() - new Date(at));
const took = t => t.worked > 0 && spanText(t.worked * 1000);
// وقت الانتهاء بالساعة والتاريخ. والمدة بتتحسب لوحدها: من «ابدأ»، ولو ما داسهاش يبقى من وقت الاستلام
const endedAt = t => t.done_at && `خلصت الساعة ${clockText(t.done_at)}، ${fullDate(iso(new Date(t.done_at)))}${iso(new Date(t.done_at)).slice(0, 4) !== today().slice(0, 4) ? ` ${new Date(t.done_at).getFullYear()}` : ''}`;
const spent = t => took(t) ? `خدت ${took(t)}` : t.done_at && t.seen_at && new Date(t.seen_at) < new Date(t.done_at) ? `${spanText(new Date(t.done_at) - new Date(t.seen_at))} من وقت ما استلمها` : '';
const endLine = t => t.status === 'done' && [endedAt(t), spent(t)].filter(Boolean).join('، ');
const pulse = h`<i class="pulse" aria-hidden="true"></i>`;
function spanText(ms) {
  const m = Math.max(0, Math.floor(ms / 60000)), hh = Math.floor(m / 60), mins = n => plural(n, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
  if (m < 1) return 'أقل من دقيقة';
  if (hh < 1) return mins(m);
  if (hh >= 24) return plural(Math.floor(hh / 24), 'يوم', 'يومين', 'أيام', 'يوم');
  return plural(hh, 'ساعة', 'ساعتين', 'ساعات', 'ساعة') + (m % 60 ? ` و${mins(m % 60)}` : '');
}
const age = at => h`<time data-since="${at}">${ageText(at)}</time>`;
const isIn = s => !s.out_at && !s.forgot && Date.now() - new Date(s.in_at) < 16 * 36e5;
const shiftsOf = (who, d) => store.data.shifts.filter(s => s.who === who && iso(new Date(s.in_at)) === d);
const myShift = () => store.data.shifts.find(s => s.who === store.me.id && isIn(s));
const clockButton = () => { const s = myShift(); return isAdmin() || notArrived() ? '' : s ? h`<button class="btn" data-act="clock-out">${icon('leave')}انصراف</button>` : h`<button class="btn primary" data-act="clock-in">${icon('come')}سجل حضورك</button>`; };
// اللي ما سجلش حضوره في يوم شغل، لحد آخر الدوام
const notArrived = () => !!store.me && !store.me.must_change && !isAdmin() && isWorkday() && new Date().getHours() < WORK.to && !myShift() && !shiftsOf(store.me.id, today()).length;
const arriveBar = () => notArrived() ? h`<section class="notice arrive"><div><p>أهلاً بك في يوم جديد</p><span class="sub">متنساش تسجل حضورك. الشغل من 9 الصبح لـ 5 مساءً.</span></div><button class="btn primary" data-act="clock-in">${icon('come')}سجل حضورك</button></section>` : '';
// بتطلع مرة واحدة في اليوم أول ما يفتح البرنامج، والشريط بيفضل موجود لحد ما يسجل
function morning() {
  if (!notArrived()) { document.querySelector('dialog.morning')?.close(); return askPlace(); }
  const key = `gendy-academy-hello-${store.me.id}`; remindArrive(true);
  if (new Date().getHours() < 5 || document.hidden || document.querySelector('dialog[open]') || onPhone() || localStorage.getItem(key) === today()) return;
  localStorage.setItem(key, today());
  dialog({ title: 'أهلاً بك في يوم جديد', ok: 'سجل حضورك', later: 'بعدين', body: h`<div class="with-face">${face(store.me)}<div><b>${store.me.full_name}</b><span class="sub">${fullDate(today())}</span></div></div><p>متنساش تسجل حضورك. الشغل من 9 الصبح لـ 5 مساءً.</p>`, async submit() { await ACTIONS['clock-in'](); } }).classList.add('morning');
}
function liveOf(p) {
  const own = store.data.tasks.filter(t => t.assignee === p.id), on = own.find(t => t.status === 'doing'), stop = asking().filter(t => t.assignee === p.id);
  const shifts = shiftsOf(p.id, today()), here = store.data.shifts.find(s => s.who === p.id && isIn(s)), last = shifts.at(-1);
  const next = own.filter(t => t.status === 'todo' && t.day <= today()).sort(inOrder), done = own.filter(t => t.status === 'done' && dayDone(t) === today()).sort((x, y) => y.done_at.localeCompare(x.done_at));
  const state = on ? ['run', 'شغال', 1] : stop.length ? ['bad', 'واقف', 0] : here ? ['', next.length ? 'ما بدأش شغل' : 'فاضي', 2] : last ? ['', 'انصرف', 3] : ['', 'لسه ما وصلش', 4];
  return { p, on, stop, here, last, next, done, state };
}
function liveCard({ p, on, stop, here, last, next, done, state }) {
  const s = sessionOf(p.id, today());
  return h`<section class="panel person live"><h2>${face(p)}<span>${p.full_name}<span class="sub">${here ? `وصل ${clockText(here.in_at)}` : last?.out_at ? `انصرف ${clockText(last.out_at)}` : 'ما سجلش وصول'}${(done.length + next.length + stop.length + !!on) > 0 && `، خلص ${done.length} من ${done.length + next.length + stop.length + !!on}`}</span></span><span class="state ${state[0]}">${state[1]}</span></h2>
    ${on ? h`<a class="on-now" href="#/tasks/${on.id}"><b>${on.title}</b><span>${pulse}شغال عليها دلوقتي${on.started_at && h` من ${age(on.started_at)}`}</span></a>` : next.length > 0 ? h`<a class="on-now quiet" href="#/tasks/${next[0].id}"><b>${next[0].title}</b><span>أول حاجة عليه، ولسه ما بدأهاش</span></a>` : done.length > 0 ? h`<a class="on-now quiet" href="#/tasks/${done[0].id}"><b>${done[0].title}</b><span>آخر حاجة، ${endLine(done[0])}</span></a>` : !stop.length && h`<p class="empty">مفيش شغل عليه النهارده.</p>`}
    ${stop.map(t => h`<div class="on-now stop"><b>${t.question}</b><span><a href="#/tasks/${t.id}">${t.title}</a>، مستني من ${age(t.asked_at)}</span>${!isMine(t) && answerButtons(t)}</div>`)}
    ${s && sessionLine(s, today())}</section>`;
}
// مكان المدربين: المدرب بيشاركه بنفسه من موبايله، والإدارة بتشوف آخر نقطة بس
let placeOff = false, spots = [], placeWatch = null, lastSpot = null, placeAt = 0, sentSpot = null, placeSoon, placeBusy = false, stopWatching = null, askedAt = 0, skew = 0;
// تطبيق الأندرويد من النسخة 3 بيقرا المكان بنفسه، فبيكمل والشاشة مقفولة. وده محتاج موافقة جديدة من المدرب
const phonePlace = () => window.ElgendyPhone?.version() >= 3;
const placeKey = () => `gendy-academy-place${phonePlace() ? '-all' : ''}-${store.me.id}`;
const ROUGH = 100, isRough = () => lastSpot?.accuracy > ROUGH, vague = () => window.ElgendyPhone?.version() >= 6 && !window.ElgendyPhone.precise();
const metres = (a, b) => Math.hypot((a.latitude - b.latitude) * 111320, (a.longitude - b.longitude) * 111320 * Math.cos(a.latitude * Math.PI / 180));
// الساعة على الكمبيوتر ممكن تكون مقدمة أو مأخرة، فبنقيس من وقت وصول النقطة
const oldSpot = p => Date.now() - skew - new Date(p.at) > 6e4;
const metresText = n => n <= 10 ? `${n} أمتار` : n < 1000 ? `${n} متر` : `${Math.round(n / 100) / 10} كيلو`;
const canShare = () => store.me.role === 'trainer' && !window.elgendyDesktop && 'geolocation' in navigator && myShift();
const placeBar = () => canShare() ? placeWatch != null ? h`<section class="place-bar on"><span><b>${pulse}مكانك ظاهر للإدارة</b><span class="sub">${vague() ? 'الموبايل سامح بمكان تقريبي بس. اسمح بالمكان الدقيق عشان يبان مظبوط.' : isRough() ? 'اللي واصل مكان تقريبي. من إعدادات الموبايل اسمح للبرنامج بالمكان الدقيق.' : phonePlace() ? 'بيتحدث مع كل حركة حتى لو الشاشة مقفولة، وبيقف لوحده لما تنصرف' : 'بيتحدث والبرنامج مفتوح قدامك، وبيقف لوحده لما تنصرف'}</span></span><span class="actions">${vague() && h`<button class="btn primary" data-act="place-precise">اسمح بالدقيق</button>`}<button class="btn" data-act="place-off">وقف</button></span></section>`
  : h`<section class="place-bar"><span><b>تشارك مكانك مع الإدارة؟</b><span class="sub">المدير والمشرف بس بيشوفوه، وتقدر توقفه في أي وقت</span></span><button class="btn" data-act="place-on">${icon('pin')}فعل اللوكيشن</button></section>` : '';
// الرنة بتوصل والبرنامج مقفول لو الموبايل سامح له يفضل شغال. البطارية بنعرف حالتها، والتشغيل التلقائي صاحب الموبايل بيأكده
const PHONES = { xiaomi: 'التشغيل التلقائي', redmi: 'التشغيل التلقائي', poco: 'التشغيل التلقائي', oppo: 'التشغيل التلقائي', realme: 'التشغيل التلقائي', oneplus: 'التشغيل التلقائي', vivo: 'التشغيل التلقائي', huawei: 'التشغيل التلقائي', honor: 'التشغيل التلقائي', tecno: 'التشغيل التلقائي', infinix: 'التشغيل التلقائي', itel: 'التشغيل التلقائي', samsung: 'بطارية غير مقيدة' };
const AUTO = 'gendy-academy-autostart';
// تطبيق قديم مش بيوصله حاجة وهو مقفول، فبنقول لصاحبه ينزل الجديد. النسخ قبل 6 بتنزله من المتصفح
let newest = 0, startedAt = 0;
async function checkApp() { if (!window.ElgendyPhone) return; try { const r = await fetch('app/android.txt', { cache: 'no-store' }); if (r.ok) newest = parseInt(await r.text(), 10) || 0; } catch { return; } tellApp(); if (oldApp() && !document.querySelector('.app-new') && !ui.draft && !document.querySelector('dialog[open]')) render(); }
const oldApp = () => !!window.ElgendyPhone && newest > window.ElgendyPhone.version();
const appBar = () => h`<section class="notice update app-new"><div>${icon('get')}<span><p>لازم تحدث تطبيق الموبايل</p><span class="sub">من غير التحديث الرسايل والمكالمات مش بتوصلك والتطبيق مقفول. ${window.ElgendyPhone.version() >= 6 ? 'هيتثبت وحسابك زي ما هو.' : 'هينزل من المتصفح، افتح الملف بعدها ودوس تثبيت، وحسابك زي ما هو.'}</span></span></div>${window.ElgendyPhone.version() >= 6 ? h`<button class="btn primary" data-act="new-app">حدث دلوقتي</button>` : h`<a class="btn primary" href="app/ElgendyCenter.apk">حدث دلوقتي</a>`}</section>`;
// إشعار مرة واحدة لكل نسخة، والتنبيه اللي على الواجهة بيفضل لحد ما يحدث
function tellApp() { const key = 'gendy-academy-app-told'; if (!oldApp() || !store.me || localStorage.getItem(key) === String(newest)) return; localStorage.setItem(key, newest); window.ElgendyPhone.post('tasks\nفيه تحديث جديد لتطبيق الموبايل\nافتح التطبيق ودوس «حدث دلوقتي»'); }
function ringBar() {
  const p = window.ElgendyPhone; if (oldApp() || !(p?.version() >= 4)) return '';
  if (p.version() >= 6 && !p.pushed() && Date.now() - startedAt > 45000) return h`<section class="place-bar"><span><b>الإشعارات لسه ما اشتغلتش على الموبايل ده</b><span class="sub">اتأكد إن الإنترنت شغال وإن خدمات جوجل متحدثة، وجرب تاني</span></span><button class="btn primary" data-act="push-again">جرب تاني</button></section>`;
  if (!p.awake()) return h`<section class="place-bar"><span><b>الرنة ممكن ما توصلكش والبرنامج مقفول</b><span class="sub">اسمح للبرنامج يفضل شغال في الخلفية</span></span><button class="btn primary" data-act="ring-allow">اسمح</button></section>`;
  const what = PHONES[p.maker()]; if (!what || localStorage.getItem(AUTO)) return '';
  return h`<section class="place-bar"><span><b>خطوة أخيرة عشان الرنة توصلك والبرنامج مقفول</b><span class="sub">افتح الإعدادات وشغل «${what}» لبرنامج Elgendy Center</span></span><span class="actions"><button class="btn primary" data-act="ring-auto">افتح الإعدادات</button><button class="btn" data-act="ring-done">عملتها</button></span></section>`;
}
// أول ما المدرب يسجل حضوره من الموبايل بنطلب منه يفعل اللوكيشن، مرة واحدة في اليوم، والموافقة منه هو
function askPlace() {
  if (!store.me || !canShare() || placeWatch != null || document.querySelector('dialog[open]') || !(window.ElgendyPhone || matchMedia('(pointer: coarse)').matches)) return;
  const key = `gendy-academy-place-ask${phonePlace() ? '-all' : ''}-${store.me.id}`; if (localStorage.getItem(key) === today()) return;
  localStorage.setItem(key, today());
  dialog({ title: 'فعل اللوكيشن', ok: 'فعل اللوكيشن', later: 'مش دلوقتي', body: h`<p>الإدارة محتاجة تشوف مكانك وانت في الشغل. ${phonePlace() ? 'هيفضل ظاهر لهم طول وقت الشغل، حتى لو الشاشة مقفولة أو فتحت برنامج تاني. ' : ''}لما الموبايل يسألك، اختار السماح والمكان الدقيق.</p><p class="hint">المدير والمشرف بس بيشوفوه. بيقف لوحده لما تنصرف، وتقدر توقفه في أي وقت.</p>`, submit() { ACTIONS['place-on'](); } });
}
async function sendPlace(force) {
  const c = lastSpot; clearTimeout(placeSoon); if (!c || placeWatch == null || placeBusy) return;
  // كل حركة متر ونص أو أكتر بتتبعت، مرة في الثانية بالكتير. ولو واقف بنأكد مكانه كل 20 ثانية
  const wait = placeAt + 900 - Date.now();
  if (!force && sentSpot && metres(c, sentSpot) < 1.5 && c.accuracy > sentSpot.accuracy / 2 && Date.now() - placeAt < 20000) return;
  if (!force && wait > 0) { placeSoon = setTimeout(sendPlace, wait); return; }
  placeAt = Date.now(); placeBusy = true;
  // الشبكة لو علقت بين برج وبرج، ما بنستناش الرد القديم: النقطة الجديدة أهم
  try { if (await Promise.race([store.sharePlace(c.latitude, c.longitude, c.accuracy), new Promise((_, no) => setTimeout(no, 8000))])) sentSpot = c; else if (placeWatch != null) { endPlace(); render(); } } catch { sentSpot = null; } finally { placeBusy = false; }
  // اتحرك واحنا بنبعت: آخر مكان بيتبعت على طول
  if (lastSpot && lastSpot !== c) sendPlace();
}
function gotSpot({ latitude, longitude, accuracy, speed, age = 0 }) {
  const was = isRough(), at = Date.now() - age, c = { latitude, longitude, accuracy, at };
  if (age > 30000) return;
  if (lastSpot) {
    // قراية أضعف بكتير من اللي قبلها بثواني بتخلي العلامة تنط، فبنسيبها. وكل ما القديمة تقدم بنقبل أضعف
    if (accuracy > 30 && accuracy > lastSpot.accuracy + 15 * Math.max(0, at - lastSpot.at) / 1000) return;
    // واقف مكانه: القمر الصناعي بيتهز كام متر حواليه، فبناخد المتوسط. وأول ما يتحرك بناخد القراية زي ما هي
    if (!(speed >= .5) && metres(c, lastSpot) < Math.min(accuracy, 15)) { const k = accuracy < lastSpot.accuracy ? .5 : .15; c.latitude = lastSpot.latitude + (latitude - lastSpot.latitude) * k; c.longitude = lastSpot.longitude + (longitude - lastSpot.longitude) * k; }
  }
  lastSpot = c; placeOff = false;
  if (was !== isRough()) render();
  sendPlace();
}
function noSpot(denied) {
  if (denied) { endPlace(); render(); toast('الوصول للمكان مقفول. اسمح بيه من إعدادات الموبايل وجرب تاني.', { bad: true }); }
  else if (!placeOff && (!lastSpot || phonePlace())) { placeOff = true; toast(phonePlace() ? 'اللوكيشن مقفول في الموبايل. افتحه من إعدادات الموبايل.' : 'اللوكيشن مقفول في الموبايل. افتحه من إعدادات الموبايل وسيب البرنامج مفتوح.', { bad: true }); }
}
window.elgendyPlace = (lat, lng, accuracy, speed, age) => { if (placeWatch !== 'phone') return; if (typeof lat === 'number') gotSpot({ latitude: lat, longitude: lng, accuracy, speed, age }); else noSpot(lat === false); };
function startPlace() {
  if (placeWatch != null) return;
  placeOff = false; askedAt = Date.now();
  if (phonePlace()) { placeWatch = 'phone'; window.ElgendyPhone.post('place\n1\n'); return; }
  placeWatch = navigator.geolocation.watchPosition(p => gotSpot(p.coords), e => { if (e.code !== 3) noSpot(e.code === 1); }, { enableHighAccuracy: true, maximumAge: 0 });
}
function endPlace() {
  if (placeWatch === 'phone') window.ElgendyPhone.post('place\n0\n'); else if (placeWatch != null) navigator.geolocation.clearWatch(placeWatch);
  clearTimeout(placeSoon); placeWatch = lastSpot = sentSpot = null; placeAt = 0; if (store.me) localStorage.removeItem(placeKey());
}
// لو نسي ينصرف وقفل الموبايل، المشاركة بتقف لوحدها 5 ونص عشان ما نتتبعش حد بره وقت الشغل
const offHours = () => { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(); return m < 480 || m >= 1050; };
const stopPlace = async () => { const was = placeWatch != null; endPlace(); if (was) await store.hidePlace(); };
async function loadSpots() { if (!store.me || !isLead() || document.hidden || !document.getElementById('places')) return; try { spots = await store.places(); } catch { return; } showSpots(); }
// كل نقطة جديدة بتتحط على الخريطة من غير ما الشاشة تتحمل من الأول
function watchSpots(yes) {
  if (yes === !!stopWatching) return;
  if (!yes) { stopWatching(); stopWatching = null; return; }
  stopWatching = store.watchPlaces?.(p => { if (!p.gone) skew = Date.now() - new Date(p.at); spots = spots.filter(s => s.who !== p.who); if (!p.gone) spots.push(p); if (!document.hidden) showSpots(); }, loadSpots) || null;
}
function showSpots() {
  const list = document.getElementById('places'), map = document.getElementById('map'); if (!list) return;
  const team = trainers().filter(t => t.active), own = team.map(t => ({ t, p: spots.find(s => s.who === t.id) })), on = own.filter(x => x.p);
  const rows = String(h`${own.map(({ t, p }) => h`<li><button type="button" data-act="see-place" data-id="${t.id}" ${!p && 'disabled'}>${face(t)}<span><b>${t.full_name}</b><span class="sub">${!p ? !shiftsOf(t.id, today()).some(isIn) ? 'مش في الشغل دلوقتي' : 'مش مشارك مكانه' : oldSpot(p) ? h`آخر مكان من ${age(p.at)}` : h`${pulse}مكانه دلوقتي، ${p.accuracy > 50 ? `تقريبي بفرق ${metresText(Math.round(p.accuracy / 50) * 50)}` : `بفرق لحد ${metresText(Math.max(3, Math.round(p.accuracy)))}`}`}</span></span></button>${p && h`<a class="icon-btn" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}" target="_blank" rel="noopener" aria-label="افتح مكان ${t.full_name} في خرايط جوجل" title="افتح في خرايط جوجل">${icon('pin')}</a>`}</li>`)}`);
  if (list.rows !== rows || !list.firstChild) { list.innerHTML = rows; list.rows = rows; }
  map.hidden = !on.length; document.getElementById('no-places').hidden = on.length > 0; document.getElementById('all-places').hidden = on.length < 2;
  if (on.length) drawMap(map, on.map(({ t, p }) => ({ ...p, t, old: oldSpot(p) })), p => h`${face(p.t)}<b>${p.t.full_name}</b>`);
}
const placesPanel = () => h`<section class="panel places"><div class="places-head"><h2>مكان المدربين</h2><button type="button" class="btn" id="all-places" data-act="all-places" hidden>عرض الكل</button></div><div class="places-body"><ul id="places"></ul><div class="map-box"><div id="map" dir="ltr" role="group" aria-label="خريطة مكان المدربين" hidden></div><p class="empty" id="no-places">لسه محدش مشارك مكانه. المدرب بيسجل وصوله من موبايله وبعدها يدوس «فعل اللوكيشن».</p></div></div></section>`;
function liveView() {
  const team = staff().filter(p => p.active).map(liveOf).sort((x, y) => x.state[2] - y.state[2]), on = team.filter(x => x.on).length, late = store.data.tasks.filter(t => lateBy(t)).sort(planOrder), low = store.data.parts.filter(isLow);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), -i));
  return h`${watchTabs('live')}<div class="bento">${hero('tools', h`<h1>الفريق دلوقتي</h1><p>${fullDate(today())}، الشاشة بتتحدث لوحدها</p>${score(on, team.length, 'شغالين دلوقتي')}`)}
    <dl class="nums"><div><dt>موجودين</dt><dd>${team.filter(x => x.here).length}</dd></div><div><dt>واقفين على قرار</dt><dd>${asking().length}</dd></div><div><dt>شغل متأخر</dt><dd>${late.length}</dd></div><div><dt>قطع قربت تخلص</dt><dd>${low.length}</dd></div></dl></div>
    <div class="people">${team.map(liveCard)}</div>
    ${placesPanel()}
    ${late.length > 0 && h`<section class="panel after"><h2>شغل متأخر</h2><ul class="jobs">${late.map(t => h`<li><a class="job" href="#/tasks/${t.id}"><span><b>${t.title}</b><span class="sub">${t.assignee ? name(t.assignee) : 'لسه ما اتحددش'}</span></span><span class="state late">${{ hour: `ميعادها كان ${t.hour && hourText(t.hour)}`, day: `مترحل من ${dayText(t.day)}`, due: `آخر ميعاد ${t.due && shortDate(t.due)}` }[lateBy(t)]}</span></a></li>`)}</ul></section>`}
    <section class="panel after"><h2>الوصول والانصراف في آخر 7 أيام</h2><div class="scroll" tabindex="0" role="group" aria-label="جدول الوصول والانصراف"><table class="data"><thead><tr><th>اليوم</th>${team.map(x => h`<th>${x.p.full_name}</th>`)}</tr></thead><tbody>${days.map(d => h`<tr><th scope="row">${dayText(d)}</th>${team.map(({ p }) => h`<td>${shiftsOf(p.id, d).map(s => h`<span class="shift">${clockText(s.in_at)} ${s.out_at ? `لـ ${clockText(s.out_at)}` : isIn(s) ? 'ولسه موجود' : 'وما سجلش انصراف'}</span>`)}${!shiftsOf(p.id, d).length && h`<span class="sub">مفيش</span>`}</td>`)}</tr>`)}</tbody></table></div></section>`;
}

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

  return h`${watchTabs('dashboard')}<div class="bento">${hero('class', h`<h1>متابعة الطلبة</h1><p>${live ? 'حصة النهارده' : `آخر حصة ${fullDate(now.d)}`}، ${now.missing ? `${studentsCount(now.missing)} لسه من غير تسجيل` : now.n ? 'وكل الطلبة اتسجلوا' : 'ومفيش طلبة كان ليهم حصة'}${!isSession(today()) && `. الحصة الجاية ${fullDate(nextSession(today()))}`}</p>${score(now.present, now.n, live ? 'حضروا النهارده' : 'حضروا آخر حصة')}
      <div class="actions"><a class="btn primary" href="#/today">${icon('day')}كشف الحصة</a><button class="btn" data-act="export">${icon('sheet')}تنزيل كشف إكسل</button></div>`)}
    <dl class="nums"><div><dt>طلبة مستمرين</dt><dd>${active.length}</dd></div><div><dt>محتاجين متابعة</dt><dd>${watch.length}</dd></div>
      <div><dt>هيخلصوا خلال أسبوعين</dt><dd>${soon.length}</dd></div><div><dt>أنهوا التدريب</dt><dd>${all.filter(s => s.status === 'done').length}</dd></div></dl></div>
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
// المتابعة حاجة والتفعيل حاجة: «إضافة طالب» بتفتح له كشف حضور، و«طلب كود» لتفعيل الكورس بعد الدفع
const addButtons = () => h`<div class="actions add-pair"><button class="btn primary" data-act="add">${icon('plus')}إضافة طالب</button>${extra('enrolls') && h`<button class="btn" data-act="enroll">${icon('lock')}طلب كود لطالب</button>`}</div>`;
function todayView() {
  const last = isSession(today()) ? today() : prevSession(today());
  const date = ui.date || last, mine = ui.mine ?? defaultMine();
  const future = date > today();
  const roll = store.data.students.filter(s => s.status === 'active' && slotOn(s, date) >= 0 && (!mine || s.trainer_id === store.me.id)).sort(byName);
  const done = roll.filter(s => ix.marks[s.id]?.[slotOn(s, date)]).length;
  return h`${classTabs('today')}<header class="head"><div><h1>كشف الحصة</h1><p>${date === today() ? 'النهارده' : future ? 'حصة جاية، التسجيل بيفتح في يومها' : date === last ? 'آخر حصة' : 'حصة سابقة'}</p></div>
      <div class="stepper"><button class="icon-btn" data-act="date" data-to="${prevSession(date)}" aria-label="الحصة اللي قبلها">${icon('right')}</button><strong>${fullDate(date)}</strong>
      <button class="icon-btn" data-act="date" data-to="${nextSession(date)}" aria-label="الحصة اللي بعدها">${icon('left')}</button></div></header>
    <div class="bar-tools">${!isAdmin() && h`<div class="segmented">${[[true, 'طلبتي'], [false, 'كل الطلبة']].map(([v, t]) => h`<button data-act="mine" data-v="${String(v)}" aria-pressed="${String(mine === v)}">${t}</button>`)}</div>`}
      ${roll.length > 0 && addButtons()}${roll.length > 0 && !future && h`<div class="count">${score(done, roll.length, 'اتسجلوا')}</div>`}</div>
    ${roll.length ? [[true, 'الطلبة الجامعيين', '8 محاضرات'], [false, 'المهندسين والفنيين والطلبة العاديين', '16 محاضرة']].map(([uni, title, count]) => [roll.filter(s => isUni(s) === uni), title, count]).filter(([own]) => own.length).map(([own, title, count]) => h`<h2 class="roll-head">${title}<span class="tag">${count}</span><span class="sub">${own.filter(s => ix.marks[s.id]?.[slotOn(s, date)]).length} من ${own.length} اتسجلوا</span></h2><ul class="panel roll">${own.map(s => {
      const slot = slotOn(s, date), m = ix.marks[s.id]?.[slot], sum = ix.sum[s.id];
      return h`<li><div class="roll-who"><a href="#/student/${s.id}"><b>${s.name}</b></a><span class="sub">${isUni(s) ? `محاضرة ${lectureNo(s, slot)} من 8` : `${KINDS[s.kind] || KINDS.normal}، الأسبوع ${WEEKS[slot >> 1]}`}، ${name(s.trainer_id)}</span></div>
        <div class="roll-next"><span class="sub">المرحلة الجاية</span><span>${sum.nextStage ? stageName(sum.nextStage) : 'خلص كل المراحل'}</span></div>
        <div class="marks" role="group" aria-label="حضور ${s.name}">${Object.entries(MARK).map(([k, t]) => h`<button class="${k}" id="m-${s.id}-${k}" data-act="mark" data-id="${s.id}" data-slot="${slot}" data-status="${k}" aria-pressed="${String(m?.status === k)}" ${future && h`disabled`}>${icon(GLYPH[k])}${t}</button>`)}</div></li>`;
    })}</ul>`) : h`<div class="empty big"><p>${mine ? 'مفيش طلبة من طلبتك ليهم حصة في اليوم ده.' : 'مفيش طلبة ليهم حصة في اليوم ده.'}</p>${addButtons()}</div>`}`;
}
const stageName = l => l.group ? `${l.t} (${l.group})` : l.t;

// ---------------------------------------------------------------- الطلبة
// كل طالب في عمود القسم اللي واقف عنده، والعمود الأخير للي أتقن الكل
const COLUMNS = [['hw', 'الهارد وير', 'مفيش طلبة في الهارد وير'], ['sw', 'السوفت وير', 'مفيش طلبة في السوفت وير'], ['fin', 'التطبيق النهائي', 'مفيش حد وصل هنا لسه'], ['all', 'أتقن الكل', 'أول طالب يتقن كل المراحل هيبان هنا']];
function studentsList() {
  const q = ui.q.trim().toLowerCase(), qPhone = cleanPhone(q);
  const list = store.data.students.filter(s => (q || (ui.show === 'watch' ? ix.sum[s.id].alerts.length : s.status === ui.show))
    && (!ui.trainer || s.trainer_id === ui.trainer) && (!ui.sort || (s.kind || 'normal') === ui.sort) && (!q || s.name.toLowerCase().includes(q) || (/^\+?\d+$/.test(qPhone) && s.phone.includes(qPhone))))
    .sort((a, b) => b.start_date.localeCompare(a.start_date) || byName(a, b));
  if (!list.length) return h`<div class="empty big"><p>${q ? `مفيش طالب بالاسم أو الرقم ده: ${ui.q}` : store.data.students.length ? 'مفيش طلبة في القسم ده.' : 'لسه مفيش طلبة. ضيف أول طالب وابدأ المتابعة.'}</p></div>`;
  return h`<div class="board">${COLUMNS.map(([k, title, none], i) => { const own = list.filter(s => (ix.sum[s.id].nextStage?.id.match(/^[a-z]+/)[0] || 'all') === k);
    return h`<section class="column ${!own.length && 'none'}"><h2><i class="num">${k === 'all' ? icon('check') : i + 1}</i>${title}<span>${own.length > 0 && own.length}</span></h2>${own.length ? h`<ul>${own.map(studentCard)}</ul>` : h`<p class="empty">${none}</p>`}</section>`; })}</div>`;
}
function studentsView() {
  const n = k => store.data.students.filter(s => k === 'watch' ? ix.sum[s.id].alerts.length : s.status === k).length;
  return h`${classTabs('students')}<header class="head"><div><h1>الطلبة</h1><p>كل طالب في القسم اللي وصله في المنهج</p></div>${addButtons()}</header>
    <div class="bar-tools"><label class="search">${icon('search')}<span class="vh">بحث</span><input id="q" type="search" value="${ui.q}" placeholder="اسم الطالب أو رقم التليفون"></label>
      <label class="vh" for="by">المدرب</label><select id="by"><option value="">كل المدربين</option>${trainers().map(t => h`<option value="${t.id}" ${ui.trainer === t.id && h`selected`}>${t.full_name}</option>`)}</select>
      <label class="vh" for="by-kind">نوع الطالب</label><select id="by-kind"><option value="">كل الأنواع</option>${Object.entries(KINDS).map(([k, t]) => h`<option value="${k}" ${ui.sort === k && h`selected`}>${t}</option>`)}</select>
      <div class="segmented">${[['active', 'مستمرين'], ['watch', 'محتاجين متابعة'], ['done', 'أنهوا'], ['paused', 'موقوفين']].map(([k, t]) => h`<button data-act="show" data-v="${k}" aria-pressed="${String(ui.show === k)}">${t} <bdi>${n(k)}</bdi></button>`)}</div></div>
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
    <div class="file"><header class="panel"><div class="file-head"><div><h1>${s.name}</h1><p>${KINDS[s.kind] || KINDS.normal}، ${isUni(s) ? '8 محاضرات' : '16 محاضرة'}. ${weekLabel(s)}، ${name(s.trainer_id)}</p></div>
      <div class="actions"><a class="btn primary" href="tel:${s.phone}">${icon('phone')}اتصال</a><a class="btn" href="https://wa.me/${intlPhone(s.phone)}" target="_blank" rel="noopener">${icon('chat')}واتساب</a>
      <button class="btn" data-act="edit" data-id="${id}">${icon('edit')}تعديل</button><button class="btn" data-act="print">${icon('print')}طباعة</button></div></div>
    ${x.alerts.length > 0 && h`<ul class="alerts">${x.alerts.map(a => h`<li class="${a.bad && 'bad'}">${a.t}</li>`)}</ul>`}
    ${!x.nextStage && s.status === 'active' && h`<div class="finish"><p>أتقن كل المراحل.</p><button class="btn primary" data-act="finish" data-id="${id}">إنهاء التدريب</button></div>`}
    <dl class="facts"><div><dt>التليفون</dt><dd><bdi>${s.phone}</bdi></dd></div><div><dt>تاريخ البداية</dt><dd>${fullDate(s.start_date)}</dd></div><div><dt>تاريخ النهاية</dt><dd>${fullDate(endDate(s))}</dd></div>
      <div><dt>نسبة الحضور</dt><dd>${percent(x.rate)}</dd></div><div><dt>المراحل المتقنة</dt><dd>${x.mastered} من ${LEAVES.length}</dd></div></dl>
    ${s.notes && h`<p class="notes"><b>ملاحظات</b> ${s.notes}</p>`}</header>
    <div class="file-main"><section class="panel"><h2>تأكيد الحضور</h2><p class="sub screen">دوس على الحصة عشان تسجل الحضور أو تكتب ملاحظة.</p>${bigPlug(s)}</section>
    <p class="stages-note screen">المراحل بالترتيب، وأي مرحلة ممكن تتعاد لو الطالب طلب لحد الإتقان.</p>
    ${PLAN.map(sec => h`<section class="stages"><h2>${sec.title}</h2><ol>${sec.items.map((i, n) => h`<li class="stage ${i.of && 'group'}">${i.of && h`<div class="shot-text"><span class="label">المرحلة ${WEEKS_F[n]}</span><h3>${i.t}</h3><p>أتقن ${i.of.filter(([l]) => lv[l]?.level === 2).length} من ${i.of.length}</p></div>`}
      ${!i.of && h`<span class="label">المرحلة ${WEEKS_F[n]}</span>`}<ul>${i.of ? i.of.map(([l, t]) => leaf(l, t)) : leaf(i.id, i.t, i.sub)}</ul></li>`)}</ol></section>`)}
    <div class="signs"><span>توقيع المدرب</span><span>توقيع المتدرب</span></div></div></div>
    ${isAdmin() && h`<button class="btn quiet-danger" data-act="remove" data-id="${id}">مسح ملف الطالب</button>`}`;
}

// ---------------------------------------------------------------- المدربين والسجل والحساب
const forgot = id => store.data.resets.some(r => r.who === id && !r.done_at);
function teamView() {
  // المشرف بيشوف المدير كمان، عشان يعمله كلمة سر جديدة لو نسيها
  const team = isAdmin() ? staff() : [...store.data.profiles.filter(p => p.role === 'admin'), ...staff()];
  return h`${manageTabs('team')}<header class="head"><div><h1>الفريق</h1><p>كل واحد ودوره في الأكاديمية</p></div>${isAdmin() && h`<button class="btn" data-act="add-trainer">${icon('plus')}إضافة حساب</button>`}</header>
    ${team.length ? h`<ul class="panel team">${team.map(t => h`<li class="${!t.active && 'off'}"><div class="with-face">${face(t)}<div><b>${t.full_name}</b><span class="sub">${ROLE[t.role]}، اسم الدخول <bdi>${t.username}</bdi>${forgot(t.id) && h`، <span class="flag bad">نسي كلمة السر</span>`}${t.must_change && '، لسه ما دخلش بكلمة سر خاصة بيه'}</span><span>${t.role === 'admin' ? '' : t.duty ? `مسؤول عن ${t.duty}` : h`<span class="sub">دوره لسه ما اتحددش</span>`}</span></div></div>
      <span>${t.role === 'trainer' && studentsCount(store.data.students.filter(s => s.trainer_id === t.id && s.status === 'active').length)}</span>
      <div class="actions">${t.role !== 'admin' && h`<button class="btn" data-act="duty" data-id="${t.id}">تحديد الدور</button>`}${t.id !== store.me.id && h`<button class="btn ${forgot(t.id) && 'primary'}" data-act="reset" data-id="${t.id}">كلمة سر جديدة</button>`}${isAdmin() && h`<button class="btn" data-act="toggle" data-id="${t.id}">${t.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button>`}</div></li>`)}</ul>`
    : h`<div class="empty big"><p>لسه مفيش مدربين. ضيف المدربين التلاتة عشان يقدروا يدخلوا ويسجلوا.</p></div>`}`;
}
const LOG = { expense_add: 'سجل مصروف', expense_edit: 'عدل مصروف', expense_delete: 'مسح مصروف', task_add: 'ضاف شغلانة', task_delete: 'مسح شغلانة', task_answer: 'رد على', car_add: 'سجل عربية', car_edit: 'عدل عربية', car_out: 'سلم عربية', car_delete: 'مسح عربية', file_add: 'رفع ملف عربية', file_delete: 'مسح ملف عربية', income_add: 'سجل مبلغ', income_edit: 'عدل مبلغ', income_delete: 'مسح مبلغ' };
function logText(a) {
  const d = a.detail || {};
  if (LOG[a.kind]) return LOG[a.kind];
  if (a.kind === 'task_status') return { todo: 'رجع للانتظار', doing: 'بدأ', blocked: 'طلب قرار في', done: 'خلص' }[d.status];
  if (a.kind === 'password') return 'عمل كلمة سر جديدة لـ';
  if (a.kind === 'student_add') return 'ضاف الطالب';
  if (a.kind === 'student_edit') return d.status === 'done' ? 'أنهى تدريب' : 'عدل بيانات';
  if (a.kind === 'student_delete') return 'مسح ملف';
  if (a.kind === 'attendance') return d.status ? { present: 'سجل حضور', absent: 'سجل غياب', excused: 'سجل غياب بعذر' }[d.status] : 'لغى تسجيل حضور';
  return d.level === 2 ? 'سجل إتقان لـ' : d.level === 1 ? 'بدأ تدريب' : 'رجع مرحلة من الأول لـ';
}
const logExtra = a => /^file_/.test(a.kind) ? h`${kindName(a.detail.kind)}، <bdi>${a.detail.name}</bdi>` : a.kind === 'attendance' ? ix.st[a.student_id]?.kind === 'uni' ? `محاضرة ${lectureNo(ix.st[a.student_id], a.detail.slot)}` : `الأسبوع ${WEEKS[a.detail.slot >> 1]}، ${a.detail.slot % 2 ? 'الثلاثاء' : 'السبت'}` : a.kind === 'stage' ? LEAF[a.detail.stage]?.t : /^(expense|income)/.test(a.kind) ? (a.detail.was && +a.detail.was !== +a.detail.amount ? `من ${money(a.detail.was)} لـ ${money(a.detail.amount)}` : money(a.detail.amount)) : a.kind === 'task_add' && a.detail.assignee ? name(a.detail.assignee) : a.kind === 'task_answer' ? a.detail.answer : '';
const logList = list => list.length ? h`<ul class="log">${list.map(a => h`<li><p>${a.actor ? name(a.actor) : 'النظام'} ${logText(a)} ${ix.st[a.student_id] ? h`<a href="#/student/${a.student_id}">${a.student_name}</a>` : a.student_name}</p><span class="sub">${logExtra(a)}</span><time class="sub">${when(a.at)}</time></li>`)}</ul>` : h`<p class="empty">لسه مفيش تسجيلات.</p>`;
const logView = () => h`${manageTabs('log')}<header class="head"><div><h1>السجل</h1><p>آخر 300 عملية، مين سجل إيه وإمتى</p></div></header><section class="panel">${logList(store.data.activity)}</section>`;
const NOTIFY = { on: 'شغالة على الجهاز ده. هيوصلك إشعار لأي شغل جديد أو قرار أو رد أو إعلان.', ask: 'فعلها عشان يوصلك إشعار لأي شغل جديد أو قرار أو رد أو إعلان.', old: 'دي نسخة قديمة من برنامج ويندوز ومش بتطلع إشعارات. خد النسخة الجديدة من المشرف وشغلها مكانها.', off: 'مقفولة من إعدادات المتصفح. افتح إعدادات الموقع من جنب العنوان واسمح بالإشعارات.', none: 'المتصفح ده مش بيدعم الإشعارات. على الآيفون ضيف البرنامج للشاشة الرئيسية الأول.' };
const accountView = () => h`<header class="head"><div class="with-face big">${face(store.me)}<div><h1>${store.me.full_name}</h1><p>${ROLE[store.me.role]}، اسم الدخول <bdi>${store.me.username}</bdi></p></div></div></header>
  <div class="actions"><button class="btn primary" data-act="photo">${store.me.avatar ? 'تغيير الصورة' : 'إضافة صورة شخصية'}</button>${store.me.avatar && h`<button class="btn" data-act="no-photo">شيل الصورة</button>`}${!store.trial && h`<button class="btn" data-act="password">تغيير كلمة السر</button>`}<button class="btn" data-act="logout">خروج</button></div>
  <section class="panel install"><h2>الإشعارات</h2><p>${NOTIFY[notifyState()]}</p>${notifyState() === 'ask' && h`<button class="btn" data-act="notify">تفعيل الإشعارات</button>`}${notifyState() === 'on' && h`<button class="btn" data-act="try-notify">جرب الإشعار</button>`}</section>
  <section class="panel install"><h2>الأصوات</h2><ul class="switches"><li><span><b>التنبيه بالكلام</b><span class="sub">بيقولك بصوت مسموع إن فيه أمر شغل، أو مين اللي بيرن عليك. القفل على الجهاز ده بس، ورنة المكالمات بتفضل شغالة.</span></span><button class="switch" role="switch" id="x-sound" aria-checked="${String(soundOn())}" aria-label="التنبيه بالكلام" data-act="sound"><i></i></button></li></ul>${soundOn() && h`<button class="btn" data-act="try-voice">جرب الصوت</button>`}</section>
  ${extrasPanel()}<section class="panel install"><h2>البرنامج على الموبايل</h2>${window.ElgendyPhone ? h`<p>انت على تطبيق الأندرويد، نسخة <bdi>${window.ElgendyPhone.version()}</bdi>. أي تحديث بيوصل لوحده.</p>` : h`<p>تطبيق الأندرويد بيرن ويوصل الإشعارات حتى لو مقفول من قدامك، وبيحدث نفسه.</p><a class="btn primary" href="app/ElgendyCenter.apk" download="ElgendyCenter.apk">نزل تطبيق الأندرويد</a><p class="hint">بعد التنزيل افتح الملف، ولو الموبايل سألك اسمح بالتثبيت من كروم. على الآيفون: من زرار المشاركة في سفاري اختار «إضافة إلى الشاشة الرئيسية».</p>`}</section>`;

// ---------------------------------------------------------------- يوم الشغل: كل واحد يفتح على يومه، والإدارة على القرارات والتقرير
const KIND = { ecu: 'صيانة كنترول', car: 'صيانة عربية', training: 'تدريب', other: 'شغل تاني' };
const jobOf = id => store.data.tasks.find(t => t.id === id), carOf = id => store.data.cars.find(c => c.id === id);
const isMine = t => t.assignee === store.me.id, open = t => t.status !== 'done';
const dayDone = t => t.done_at ? iso(new Date(t.done_at)) : '';
const doneBy = (t, d) => t.status === 'done' && dayDone(t) <= d;
const hourText = x => new Date(`2026-01-01T${x.slice(0, 5)}`).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const dayText = d => d === today() ? 'النهارده' : d === addDays(today(), 1) ? 'بكرة' : d === addDays(today(), -1) ? 'امبارح' : fullDate(d);
// اللي ما خلصش بيترحل لوحده لليوم اللي بعده لحد ما يخلص
const inDay = (t, d) => open(t) ? (d > today() ? t.day === d : t.day <= d) : dayDone(t) === d || (t.day <= d && dayDone(t) > d);
// الوقت المعتاد لكل نوع عطل، من الشغل اللي خلص واتسجل وقته
const FAULTS = ['كهربا', 'هاردوير كنترول', 'برمجة وسوفت وير', 'حساسات', 'إيرباج', 'فرامل وABS', 'مش بتدور', 'بتقطع في المشي'];
const faultList = () => [...new Set([...FAULTS, ...store.data.tasks.map(t => t.fault).filter(Boolean)])];
const usual = f => { const all = store.data.tasks.filter(t => t.fault === f && t.status === 'done' && t.worked > 0).map(t => t.worked); return all.length ? { f, n: all.length, avg: all.reduce((x, y) => x + y, 0) / all.length, min: Math.min(...all), max: Math.max(...all) } : null; };
const faultField = (v = '') => quick('نوع العطل', 'fault', [['', 'مش محدد'], ...faultList().slice(0, 11).map(f => [f, f])], v, 'نوع تاني', field('اكتب نوع العطل', 'fault', { value: v, attrs: 'maxlength="60" autocomplete="off"' }));
const span = s => spanText(s * 1000);
function timesView() {
  const rows = faultList().map(usual).filter(Boolean).sort((x, y) => y.n - x.n || y.avg - x.avg), top = Math.max(...rows.map(r => r.avg)), blank = store.data.tasks.filter(t => t.status === 'done' && t.worked > 0 && !t.fault && ['car', 'ecu'].includes(t.kind)).length;
  return h`${garageTabs('times')}<header class="head"><div><h1>وقت كل عطل</h1><p>الوقت الفعلي اللي بياخده كل نوع، عشان تدي العميل ميعاد مظبوط</p></div></header>
    ${rows.length ? h`<section class="panel"><ul class="cats times">${rows.map(r => h`<li><span><b>${r.f}</b><span class="sub">${r.n > 1 ? `من ${jobsCount(r.n)}، أسرع مرة ${span(r.min)} وأطول مرة ${span(r.max)}` : 'من شغلانة واحدة بس، الرقم هيتظبط مع الشغل'}</span></span><b class="avg">${span(r.avg)}</b><span class="meter" aria-hidden="true"><i style="width:${r.avg / top * 100}%"></i></span></li>`)}</ul></section>` : h`<div class="empty big">${art('car')}<p>لسه مفيش أوقات. أول ما الفريق يدوس «ابدأ» و«خلصت» ويكتب نوع العطل، المتوسط هيظهر هنا.</p></div>`}
    ${blank > 0 && h`<p class="stages-note">${jobsCount(blank)} خلصت من غير نوع عطل، فمش محسوبة هنا.</p>`}`;
}
// الترتيب: اللي ميعاده جه، بعده اللي من غير ميعاد والمترحل، وبعده المواعيد الجاية
function rank(t) {
  if (t.status === 'doing') return 0;
  if (!t.hour || t.day < today()) return 2;
  const [hh, mm] = t.hour.split(':').map(Number), n = new Date();
  return hh * 60 + mm <= n.getHours() * 60 + n.getMinutes() + 15 ? 1 : 3;
}
const inOrder = (a, b) => rank(a) - rank(b) || (a.hour || '').localeCompare(b.hour || '') || a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at);
const planOrder = (a, b) => (a.hour || '99').localeCompare(b.hour || '99') || a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at);
const myOpen = () => store.data.tasks.filter(t => isMine(t) && open(t) && t.status !== 'blocked' && t.day <= today()).sort(inOrder);
const asking = () => store.data.tasks.filter(t => t.status === 'blocked').sort((a, b) => a.asked_at.localeCompare(b.asked_at));

// الردود اللي لسه ما اتقرتش على الجهاز ده
const readKey = () => `gendy-academy-read-${store.me.id}`;
const reads = () => { try { return JSON.parse(localStorage.getItem(readKey())) || {}; } catch { return {}; } };
const newReply = (t, seen = reads()) => store.data.messages.some(m => m.task === t.id && m.author !== store.me.id && new Date(m.at) > new Date(seen[t.id] || 0));
function markSeen(id) {
  if (!id || document.hidden) return;
  const m = store.data.messages.findLast(x => x.task === id), r = reads();
  if (m && r[id] !== m.at) { r[id] = m.at; localStorage.setItem(readKey(), JSON.stringify(r)); }
}
const notices = () => store.data.messages.filter(m => m.notice);
const audience = m => store.data.profiles.filter(p => p.active && p.id !== m.author && new Date(p.created_at) <= new Date(m.at));
const got = (m, id) => store.data.acks.some(a => a.message === m.id && a.who === id);
const myNotices = () => notices().filter(m => audience(m).some(p => p.id === store.me.id) && !got(m, store.me.id));
const waiting = () => { return myNotices().length + (isLead() ? asking().filter(t => !isMine(t)).length : 0); };

// حصص التدريب بتنزل لوحدها من جدول الطلبة
function sessionOf(uid, d) {
  if (!isSession(d)) return null;
  const all = store.data.students.filter(s => s.status === 'active' && s.trainer_id === uid && slotOn(s, d) >= 0);
  return all.length ? { n: all.length, done: all.filter(s => ix.marks[s.id]?.[slotOn(s, d)]).length } : null;
}
const sessionLine = (x, d) => h`<a class="job session" href="#/today" data-act="roll" data-day="${d}">${icon('day')}<span><b>حصة ${fullDate(d).split(' ')[0]}</b><span class="sub">${studentsCount(x.n)}</span></span><span class="state ${x.done === x.n && 'ok'}">${d > today() ? 'جاية' : x.done === x.n ? 'اتسجلت' : `اتسجل ${x.done} من ${x.n}`}</span></a>`;

function stateOf(t, d = today()) {
  if (doneBy(t, d)) return ['ok', 'خلص'];
  if (d < today()) return ['late', 'اترحل'];
  if (t.status === 'blocked') return ['bad', 'مستني قرار'];
  if (t.status === 'doing') return ['run', h`${pulse}شغال عليها دلوقتي`];
  if (d > today()) return ['', 'مجدول'];
  if (lateBy(t) === 'hour') return ['late', 'ميعادها فات'];
  return isMine(t) ? ['', 'لسه'] : t.seen_at ? ['', 'استلمها'] : !t.assignee ? ['', 'لسه مش مع حد'] : ['', 'لسه ما استلمهاش'];
}
const carName = c => [c.make, c.model, c.year].filter(Boolean).join(' ');
const about = t => [t.hour && t.day >= today() && hourText(t.hour), t.car && carOf(t.car) ? !t.title.includes(carName(carOf(t.car))) && carName(carOf(t.car)) : t.subject].filter(Boolean).join('، ');
function jobRow(t, d = today(), seen = reads()) {
  const [k, text] = stateOf(t, d), more = doneBy(t, d) ? t.report : t.question && t.asked_at && iso(new Date(t.asked_at)) <= d && !t.answer ? t.question : '';
  return h`<li><a class="job" href="#/tasks/${t.id}"><span><b>${t.title}</b>${about(t) && h`<span class="sub">${about(t)}</span>`}${more && h`<span class="line">${more}</span>`}
    ${doneBy(t, d) && h`<span class="sub">${endLine(t)}</span>`}${t.status === 'doing' && t.started_at && d === today() && h`<span class="sub">بدأ من ${age(t.started_at)}</span>`}${t.day < d && !doneBy(t, d) && h`<span class="sub">مترحل من ${dayText(t.day)}</span>`}${t.due && open(t) && h`<span class="flag ${t.due < today() && 'bad'}">آخر ميعاد ${shortDate(t.due)}</span>`}</span>
    <span class="state ${k}">${newReply(t, seen) && h`<i class="dot"></i><span class="vh">فيه رد جديد، </span>`}${text}</span></a></li>`;
}
const part = (title, list, d) => list.length > 0 && h`<section class="panel"><h2>${title}</h2><ul class="jobs">${list.map(t => jobRow(t, d))}</ul></section>`;

const updateView = () => h`<section class="notice update"><div><p>${ui.updating ? 'التنزيل بدأ' : 'فيه نسخة جديدة من برنامج ويندوز'}</p><span class="sub">${ui.updating ? 'لما يخلص، دوس «فتح الملف» في القايمة اللي ظهرت فوق. القديم هيتقفل والجديد هيفتح مكانه بنفس حسابك.' : 'حدث مرة واحدة، وبعدها البرنامج هيحدث نفسه لوحده.'}</span></div><a class="btn primary" href="app/ElgendyAcademy.exe" download="ElgendyAcademy.exe" data-act="update-app">${ui.updating ? 'نزله تاني' : 'حدث البرنامج'}</a></section>`;
function noticesView() {
  const mine = myNotices(), since = Date.now() - 7 * 864e5;
  const sent = isLead() ? notices().filter(m => !mine.includes(m) && new Date(m.at) > since && audience(m).some(p => !got(m, p.id))) : [];
  return h`${mine.map(m => h`<section class="notice"><div><span class="sub">إعلان من ${name(m.author)}، ${when(m.at)}</span><p>${m.body}</p></div><button class="btn primary" data-act="ack" data-id="${m.id}">وصلني</button></section>`)}
    ${sent.map(m => h`<section class="notice quiet"><div><p>${m.body}</p><span class="sub">لسه ما وصلش ${audience(m).filter(p => !got(m, p.id)).map(p => p.full_name).join(' و')}</span></div>${(m.author === store.me.id || isAdmin()) && h`<button class="btn" data-act="unsay" data-id="${m.id}">مسح</button>`}</section>`)}`;
}
const answerButtons = t => h`<div class="actions"><button class="btn primary" data-act="answer" data-id="${t.id}" data-v="موافق">موافق</button><button class="btn" data-act="answer" data-id="${t.id}" data-v="لأ">لأ</button><button class="btn" data-act="answer-text" data-id="${t.id}">رد بالكتابة</button></div>`;
const answerLine = t => t.answer && h`<p class="answer"><b>رد ${name(t.answered_by)}</b> ${t.answer}</p>`;
const ownRequest = t => t.created_by === t.assignee && !t.hour && (!!t.answer || ix.who[t.assignee]?.role === 'trainer');
const workButtons = t => h`<div class="actions">${t.status !== 'doing' && !ownRequest(t) && h`<button class="btn primary big" data-act="start-job" data-id="${t.id}">${icon('play')}ابدأ</button>`}<button class="btn ${(t.status === 'doing' || ownRequest(t)) && 'primary'} big" data-act="finish-job" data-id="${t.id}">${icon('check')}خلصت</button>${ownRequest(t) && t.answer && h`<button class="btn big" data-act="got-answer" data-id="${t.id}">تمام، وصلني الرد</button>`}<button class="btn big" data-act="ask" data-id="${t.id}">واقف، محتاج قرار</button></div>`;
const receiveBar = list => list.length > 0 && h`<section class="notice"><div><span class="sub">${list.length === 1 ? 'شغل نازل لك ولسه ما استلمتوش' : `نازل لك ${jobsCount(list.length)} ولسه ما استلمتهاش`}</span><p>${list.map(t => t.title).join('، ')}</p></div><button class="btn primary" data-act="receive" data-ids="${list.map(t => t.id).join()}">${icon('check')}استلمت</button></section>`;
function nowCard() {
  const [t] = myOpen();
  if (!t) return h`<section class="hero"><div><h2>مفيش حاجة عليك دلوقتي</h2><p>أول ما ينزل لك شغل هيظهر هنا ويوصلك إشعار.</p></div>${art('tools')}</section>`;
  return h`<section class="hero now"><div><p class="sub">${t.status === 'doing' ? h`شغال عليها${t.started_at && h` من ${age(t.started_at)}`}` : rank(t) === 3 ? `اللي جاي، ${hourText(t.hour)}` : 'عليك دلوقتي'}${t.day < today() && `، مترحل من ${dayText(t.day)}`}</p><h2><a href="#/tasks/${t.id}">${t.title}</a></h2>
    ${(t.car && carOf(t.car) || t.subject) && h`<p class="now-on">${t.car && carOf(t.car) ? h`<a href="#/garage/${t.car}">${carName(carOf(t.car))}</a>` : t.subject}</p>`}${t.notes && h`<p class="pre">${t.notes}</p>`}${answerLine(t)}${workButtons(t)}</div>${art({ car: 'car', ecu: 'ecu', training: 'class' }[t.kind] || 'tools')}</section>`;
}
function myDay() {
  const mine = store.data.tasks.filter(isMine), rest = myOpen().slice(1), s = sessionOf(store.me.id, today());
  return h`<div class="bento">${nowCard()}${(s || rest.length > 0) && h`<div class="stack">${s && h`<div class="panel tight">${sessionLine(s, today())}</div>`}${part('بعدها', rest)}</div>`}</div>
    ${part('مستني رد الإدارة', mine.filter(t => t.status === 'blocked'))}${part('خلص النهارده', mine.filter(t => t.status === 'done' && dayDone(t) === today()))}
    ${part('الأيام الجاية', mine.filter(t => open(t) && t.day > today()).sort((a, b) => a.day.localeCompare(b.day) || planOrder(a, b)).slice(0, 10), addDays(today(), 1))}`;
}
function teamDay(d) {
  const list = store.data.tasks.filter(t => inDay(t, d)).sort(planOrder), people = store.data.profiles.filter(p => list.some(t => t.assignee === p.id) || (p.active && p.role === 'trainer') || sessionOf(p.id, d));
  const loose = list.filter(t => !ix.who[t.assignee]);
  return h`<section class="team-day"><h2>${d < today() ? `تقرير ${dayText(d)}` : d === today() ? 'شغل الفريق' : `خطة ${dayText(d)}`}</h2>
    ${loose.length > 0 && h`<section class="panel"><h2>لسه ما اتحددش لمين</h2><ul class="jobs">${loose.map(t => jobRow(t, d))}</ul></section>`}
    <div class="people">${people.map(p => { const own = list.filter(t => t.assignee === p.id), s = sessionOf(p.id, d);
      return h`<section class="panel person"><h2>${face(p)}<span>${p.full_name}${p.duty && h`<span class="sub">${p.duty}</span>`}</span>${d >= today() && h`<button class="icon-btn" data-act="job" data-who="${p.id}" aria-label="شغل جديد لـ ${p.full_name}">${icon('plus')}</button>`}</h2>
        ${s && sessionLine(s, d)}${own.length ? h`<ul class="jobs">${own.map(t => jobRow(t, d))}</ul>` : !s && h`<p class="empty">${d < today() ? 'ما كانش عليه شغل.' : 'مفيش حاجة عليه.'}</p>`}</section>`; })}</div></section>`;
}
const jobsCount = n => plural(n, 'شغلانة واحدة', 'شغلانتين', 'شغلانات', 'شغلانة');
function dayView(id) {
  if (id && !/^\d{4}-\d\d-\d\d$/.test(id)) return jobView(id);
  const d = isLead() ? id || today() : today(), ask = asking().filter(t => !isMine(t)), now = d === today();
  const more = h`<a class="more" href="#/archive/all">البحث في الشغل القديم والأرشيف</a>`;
  if (!isLead()) return h`<header class="head"><div><h1>يوم الشغل</h1><p>${fullDate(d)}${myShift() && `، وصلت ${clockText(myShift().in_at)}`}${store.me.duty && `. دورك: ${store.me.duty}`}</p></div><div class="actions">${clockButton()}<button class="btn" data-act="ask">اطلب من الإدارة</button></div></header>
    <div class="day">${arriveBar()}${ringBar()}${noticesView()}${receiveBar(store.data.tasks.filter(unreceived))}${placeBar()}${myDay()}${more}</div>`;
  const list = store.data.tasks.filter(t => inDay(t, d)), done = list.filter(t => doneBy(t, d)).length, stop = now ? list.filter(t => t.status === 'blocked').length : 0, box = now && (ask.length > 0 || isAdmin());
  return h`<div class="day"><div class="bento">${hero('car', h`<h1>يوم الشغل</h1><p>${fullDate(d)}</p>
      ${list.length ? d > today() ? h`<p class="big-num">${jobsCount(list.length)}</p>` : score(done, list.length, `خلصوا${stop ? `، و${stop} واقف` : ''}`) : h`<p>${d < today() ? 'مفيش شغل متسجل.' : 'لسه مفيش شغل على اليوم ده.'}</p>`}
      <div class="bar-tools"><button class="btn primary" data-act="job">${icon('plus')}شغل جديد</button><button class="btn" data-act="notice">إعلان للفريق</button>${now && clockButton()}<div class="stepper"><a class="icon-btn" href="#/tasks/${addDays(d, -1)}" aria-label="اليوم اللي قبله">${icon('right')}</a><strong>${dayText(d)}</strong><a class="icon-btn" href="#/tasks/${addDays(d, 1)}" aria-label="اليوم اللي بعده">${icon('left')}</a></div></div>`)}
      ${box && h`<section class="panel decide"><h2>محتاج قرارك${ask.length > 0 && h`<span class="news">${ask.length}</span>`}</h2>${ask.length ? h`<ul>${ask.map(t => h`<li><div><b>${t.question}</b><a class="sub" href="#/tasks/${t.id}">${name(t.assignee)}، ${t.title}، ${when(t.asked_at)}</a></div>${answerButtons(t)}</li>`)}</ul>` : h`<p class="empty">مفيش حاجة مستنياك.</p>`}</section>`}</div>
      ${now && arriveBar()}${now && noticesView()}${now && receiveBar(store.data.tasks.filter(unreceived))}${now && myOpen().length > 0 && nowCard()}${teamDay(d)}${more}</div>`;
}

// ---------------------------------------------------------------- الشغلانة: تفاصيلها وقرارها وردودها في صفحة واحدة
function jobView(id) {
  const t = jobOf(id);
  if (!t) return h`<div class="empty big"><p>الشغلانة دي اتمسحت أو اتنقلت لحد تاني.</p><a class="btn" href="#/tasks">رجوع ليوم الشغل</a></div>`;
  const [k, text] = stateOf(t), car = t.car && carOf(t.car);
  return h`<a class="back" href="#/tasks">${icon('right')}يوم الشغل</a>${receiveBar([t].filter(unreceived))}
    <div class="job-page"><section class="panel"><div class="job-head"><span class="state ${k}">${text}</span>${isLead() && h`<button class="btn" data-act="job" data-id="${t.id}">${icon('edit')}تعديل</button>`}</div>
      <h1>${t.title}</h1>
      ${t.status === 'doing' ? h`<p class="on-now"><b>${isMine(t) ? 'انت شغال عليها دلوقتي' : `${name(t.assignee)} شغال عليها دلوقتي`}</b><span>${pulse}${t.started_at ? h`بدأ من ${age(t.started_at)}` : 'لايف'}${took(t) && `، وقبلها ${took(t)}`}</span></p>` : t.status === 'done' ? h`<p class="on-now quiet"><b>${endedAt(t)}</b><span>${[spent(t) && spent(t) + (took(t) ? ' شغل فعلي' : ''), t.assignee && name(t.assignee)].filter(Boolean).join('، ')}</span></p>` : t.assignee && !isMine(t) && h`<p class="on-now quiet"><b>مع ${name(t.assignee)}</b><span>${t.seen_at ? `استلمها ${when(t.seen_at)}، ولسه ما بدأش` : 'لسه ما استلمهاش'}${took(t) && `، اشتغل عليها ${took(t)}`}</span></p>`}
      <dl class="facts"><div><dt>على مين</dt><dd>${t.assignee ? name(t.assignee) : 'لسه ما اتحددش'}</dd></div><div><dt>اليوم</dt><dd>${dayText(t.day)}${t.hour && `، ${hourText(t.hour)}`}</dd></div><div><dt>النوع</dt><dd>${KIND[t.kind]}</dd></div>
        ${car ? h`<div><dt>العربية</dt><dd><a href="#/garage/${car.id}">${carName(car)}</a></dd></div>` : t.subject && h`<div><dt>العربية أو الكنترول</dt><dd>${t.subject}</dd></div>`}${isLead() && jobMoneyFact(t)}<div><dt>${t.created_by === t.assignee ? 'طلبها' : 'من'}</dt><dd>${name(t.created_by)}</dd></div>${t.fault && h`<div><dt>نوع العطل</dt><dd>${t.fault}${isLead() && usual(t.fault) && open(t) && h`<span class="sub"> المعتاد ${span(usual(t.fault).avg)}</span>`}</dd></div>`}${t.due && h`<div><dt>آخر ميعاد</dt><dd>${shortDate(t.due)}</dd></div>`}</dl>
      ${car?.faults && h`<div class="told"><b>الأعطال</b><p class="pre">${car.faults}</p></div>`}${t.notes && h`<div class="told"><b>التفاصيل</b><p class="pre">${t.notes}</p></div>`}
      ${t.question && h`<div class="told"><b>محتاج قرار</b><p class="pre">${t.question}</p></div>`}${answerLine(t)}
      ${t.report && h`<div class="told"><b>اتعمل إيه</b><p class="pre">${t.report}</p></div>`}
      ${usedParts(t)}
      ${t.status === 'blocked' && isLead() && !isMine(t) ? answerButtons(t) : isMine(t) && open(t) && t.status !== 'blocked' ? workButtons(t) : isMine(t) && t.status === 'blocked' ? h`<div class="actions">${ownRequest(t) && !isLead() ? h`<button class="btn" data-act="drop-ask" data-id="${t.id}">مش محتاجه خلاص</button>` : h`<button class="btn" data-act="resume" data-id="${t.id}">اتحلت، هكمل شغل</button>`}</div>` : t.status === 'done' && (isLead() || (isMine(t) && !ownRequest(t))) && h`<div class="actions"><button class="btn" data-act="resume" data-id="${t.id}">افتحها تاني</button></div>`}</section>
      <section class="panel chat" aria-label="الردود">${threadView(t)}</section></div>`;
}
async function setJob(id, x, text, undo) {
  const t = jobOf(id); if (x.status && isMine(t) && !t.seen_at) x = { ...x, seen_at: new Date().toISOString() };
  const was = Object.fromEntries(Object.keys(x).map(k => [k, t[k]]));
  const ok = await put('tasks', r => r.id === id, { ...t, ...x, ...(x.status && { done_at: x.status === 'done' ? new Date().toISOString() : null }) }, () => store.saveTask(id, x));
  if (ok) toast(text, undo !== false ? { undo: () => setJob(id, was, 'رجعت زي ما كانت', false) } : {});
}
async function answer(id, text) {
  const t = jobOf(id), was = t.question;
  await store.answerTask(id, text); await store.reload(); render();
  toast(`ردك وصل ${name(t.assignee)}`, { undo: () => setJob(id, { status: 'blocked', question: was }, 'الطلب رجع مستني قرارك', false) });
}
const answerDialog = t => dialog({ title: 'رد على الطلب', ok: 'إرسال الرد', body: h`<p class="told">${t.question}</p>${area('ردك', 'answer', '')}`, async submit(v) { const x = v.answer.trim(); if (!x) return { field: 'answer', text: 'اكتب الرد.' }; await answer(t.id, x); } });
const noticeDialog = () => dialog({ title: 'إعلان للفريق', ok: 'إرسال الإعلان', body: h`${area('الإعلان', 'body', '', 2000)}<p class="hint">هيوصل للكل، وهيبان لك مين لسه ما داسش «وصلني».</p>`, async submit(v) { const x = v.body.trim(); if (x.length < 2) return { field: 'body', text: 'اكتب الإعلان.' }; await store.sendNotice(x); await store.reload(); render(); toast('الإعلان اتبعت'); } });
function finishDialog(t) {
  const pics = [], paid = ['car', 'ecu'].includes(t.kind); let saved = false, sent = false;
  const d = dialog({
    title: t.title, ok: 'خلصت', body: h`${area('عملت إيه؟', 'report', t.report, 2000)}${paid && field('تكلفة الشغلانة بالجنيه', 'price', { hint: t.report ? 'لو المبلغ اللي كتبته قبل كده ما اتغيرش، سيبها فاضية.' : 'بتروح لحسابات المدير والمشرف بس. لو من غير مقابل اكتب 0.', attrs: 'inputmode="decimal" autocomplete="off" dir="ltr"' })}${['car', 'ecu'].includes(t.kind) && faultField(t.fault)}<button type="button" class="btn" data-pics>${icon('clip')}إضافة صور أو ملفات</button><ul class="picked" data-list></ul>`,
    async submit(v) {
      const report = v.report.trim();
      if (report.length < 2) return { field: 'report', text: 'اكتب النتيجة في سطر.' };
      const price = paid && (v.price.trim() || !t.report) ? amountOf(v.price) : null;
      if (Number.isNaN(price)) return { field: 'price', text: 'اكتب التكلفة أرقام بس. مثال: 1500، ولو من غير مقابل اكتب 0' };
      if (!saved) { await store.saveTask(t.id, { status: 'done', report, ...('fault' in v && { fault: v.fault.trim() }) }); saved = true; }
      if (price != null && !sent) { try { await store.jobPrice(t.id, price); sent = true; } catch (e) { throw new AppError(`الشغلانة اتسجلت، بس التكلفة ما اتبعتتش. دوس «خلصت» تاني. ${e.message}`); } }
      while (pics.length) { try { await store.sendMessage('', pics[0], t.id); } catch (e) { show(); throw new AppError(`الشغلانة اتسجلت، بس الملف ما اترفعش. ${e.message}`); } pics.shift(); }
      await store.reload(); render(); toast(endLine(jobOf(t.id)) || 'اتسجلت', { undo: () => setJob(t.id, { status: 'todo' }, 'رجعت مفتوحة', false) });
    },
  });
  const list = d.querySelector('[data-list]'), show = () => { list.innerHTML = h`${pics.map((f, i) => h`<li><span><bdi>${f.name}</bdi></span><button type="button" class="icon-btn" data-i="${i}" aria-label="شيل ${f.name}">${icon('x')}</button></li>`)}`; };
  list.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { pics.splice(+b.dataset.i, 1); show(); } };
  d.querySelector('[data-pics]').onclick = async () => { try { const all = await pickFiles('', true); if (pics.length + all.length > MAX_FILES) throw new AppError(`أقصى عدد ${MAX_FILES} ملفات في المرة.`); for (const f of all) pics.push(await prepareFile(f)); show(); } catch (e) { toast(e.message, { bad: true }); } };
  d.addEventListener('close', () => { if (saved) store.reload().then(render, () => {}); });
}
const askDialog = t => dialog({
  title: t ? t.title : 'طلب من الإدارة', ok: 'إرسال الطلب',
  body: h`${!t && field('الموضوع', 'title', { attrs: 'required maxlength="120" autocomplete="off" placeholder="مكواة لحام جديدة"' })}${area(t ? 'واقف ليه، ومحتاج إيه؟' : 'محتاج إيه؟', 'question')}<p class="hint">هيوصل للمدير والمشرف، والرد هيرجع لك على نفس الشغلانة.</p>`,
  async submit(v) {
    const question = v.question.trim(), title = (v.title || '').trim();
    if (!t && title.length < 2) return { field: 'title', text: 'اكتب الموضوع.' };
    if (question.length < 2) return { field: 'question', text: 'اكتب محتاج إيه عشان الإدارة تعرف ترد.' };
    await (t ? store.saveTask(t.id, { status: 'blocked', question }) : store.saveTask(null, { title, kind: 'other', assignee: store.me.id, status: 'blocked', question }));
    await store.reload(); render(); toast('الطلب وصل للإدارة');
  },
});
// شغل جديد: المطلوب، ومين، وإمتى، وعلى أنهي عربية بالضغط. والباقي متشال في «تفاصيل أكتر»
const pick = (name, value, on, inner) => h`<label class="opt"><input type="radio" name="${name}" value="${value}" ${on && 'checked'}><span>${inner}</span></label>`;
const choose = (label, name, opts, value) => opts.length > 7 ? select(label, name, opts, value) : h`<fieldset class="field"><legend>${label}</legend><div class="opts">${opts.map(([v, x]) => pick(name, v, v === value, x))}</div></fieldset>`;
const quick = (label, name, opts, value, other, input) => { const on = opts.some(([v]) => v === value); return h`<fieldset class="field"><legend>${label}</legend><div class="opts">${opts.map(([v, x]) => pick(name + '_q', v, v === value, x))}${pick(name + '_q', '~', !on, other)}</div><div data-box="${name}" ${on && 'hidden'}>${input}</div></fieldset>`; };
const people = (label, name, list, value, none, sub) => h`<fieldset class="field"><legend>${label}</legend><div class="opts people-opts">${list.map(p => pick(name, p.id, p.id === value, h`${face(p)}<b>${p.full_name}${sub && h`<small>${sub(p)}</small>`}</b>`))}${pick(name, '', !value, none)}</div></fieldset>`;
const moreFields = (open, hint, inner) => h`<details class="more-fields" ${open && 'open'}><summary>تفاصيل أكتر<span class="sub">${hint}</span></summary>${inner}</details>`;
const number = (label, name, value, hint) => h`<div class="field"><label for="f-${name}">${label}</label><div class="num-row"><button type="button" class="icon-btn" data-step="1" aria-label="زود">${icon('plus')}</button><input id="f-${name}" name="${name}" value="${value}" min="0" required inputmode="numeric" autocomplete="off" dir="ltr"><button type="button" class="icon-btn" data-step="-1" aria-label="نقص">${icon('minus')}</button></div>${hint && h`<p class="hint">${hint}</p>`}</div>`;
const loadOf = p => { const own = store.data.tasks.filter(t => t.assignee === p.id && open(t) && t.day <= today()); return own.some(t => t.status === 'doing') ? 'شغال دلوقتي' : own.length ? `عليه ${jobsCount(own.length)}` : 'فاضي'; };
function jobDialog(t, first = {}) {
  const who = t?.assignee || first.who || '', at = location.hash.split('/')[2], day = t?.day || (/^\d{4}-/.test(at) && at > today() ? at : today()), car = (t ? t.car : first.car) || '', kind = t?.kind || (car ? 'car' : 'ecu');
  const team = store.data.profiles.filter(p => p.active || p.id === who).sort((x, y) => (x.role !== 'trainer') - (y.role !== 'trainer') || (x.role === 'admin') - (y.role === 'admin'));
  const cars = store.data.cars.filter(c => !c.delivered_on || c.id === car).sort((x, y) => (y.id === car) - (x.id === car) || y.received_on.localeCompare(x.received_on));
  const more = t ? t.hour || t.fault || t.subject || t.notes || t.due : first.notes;
  const d = dialog({
    title: t ? 'تعديل الشغلانة' : 'شغل جديد', ok: t ? 'حفظ التعديل' : 'إضافة الشغل',
    body: h`${field('إيه المطلوب؟', 'title', { value: t?.title || first.title, attrs: 'required maxlength="120" autocomplete="off" placeholder="مثال: كشف كهربا وتغيير حساس"' })}
      ${people('مين هيعملها؟', 'assignee', team, who, 'أحدد بعدين', loadOf)}
      ${quick('إمتى؟', 'day', [0, 1].map(n => addDays(today(), n)).map(x => [x, dayText(x)]), day, 'يوم تاني', field('اختار اليوم', 'day', { value: day, type: 'date' }))}
      ${cars.length > 0 && choose('على أنهي عربية؟', 'car', [['', 'مش على عربية'], ...cars.map(c => [c.id, carName(c)])], car)}
      ${moreFields(more, 'الساعة، والنوع، والعطل، وملاحظات. كلها اختياري', h`${choose('نوع الشغل', 'kind', Object.entries(KIND), kind)}
        <div class="pair">${field('الساعة', 'hour', { value: t?.hour?.slice(0, 5), type: 'time' })}${field('الكنترول', 'subject', { value: t?.subject, attrs: 'maxlength="120" autocomplete="off" placeholder="BOSCH ME7"' })}</div>
        ${faultField(t?.fault)}${area('ملاحظات للمهندس', 'notes', t?.notes || first.notes || '', 2000)}${t?.due && field('آخر ميعاد', 'due', { value: t.due, type: 'date' })}`)}
      ${t && h`<button type="button" class="link-danger" data-clear>مسح الشغلانة</button>`}`,
    async submit(v) {
      const row = { ...v, title: v.title.trim(), subject: v.subject.trim(), notes: v.notes.trim(), fault: v.fault.trim(), assignee: v.assignee || null, hour: v.hour || null, car: v.car || null };
      if ('due' in v) row.due = v.due || null;
      if (row.title.length < 2) return { field: 'title', text: 'اكتب المطلوب.' };
      if (!row.day || (!t && row.day < today())) return { field: 'day', text: 'اختار النهارده أو يوم جاي.' };
      await store.saveTask(t?.id, row); await store.reload(); render(); toast(t ? 'التعديل اتحفظ' : row.assignee ? `نزلت في يوم ${name(row.assignee)}` : 'الشغلانة اتضافت');
    },
  });
  const f = d.querySelector('form'), title = f.elements.title; let auto = first.keep ? '' : first.title || '', touched = !!t;
  f.addEventListener('change', e => {
    if (e.target.name === 'kind') touched = true;
    // العربية بتكتب المطلوب والنوع لوحدها، لو المستخدم ما كتبش حاجة
    if (e.target.name === 'car') { const c = carOf(e.target.value); if (!touched) f.elements.kind.value = c ? 'car' : 'ecu'; if (!title.value.trim() || title.value === auto) title.value = auto = c ? `إصلاح ${carName(c)}` : ''; }
  });
  d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title: 'مسح الشغلانة؟', ok: 'مسح', danger: true, body: h`<p>«${t.title}» والردود والملفات اللي عليها هتتمسح من عند الكل ومش هترجع.</p>`, async submit() { await store.deleteTask(t.id); await store.reload(); location.hash = '#/tasks'; render(); toast('الشغلانة اتمسحت'); } }); });
}
// اللي طلبه لنفسه مستلمه من الأول، وأي حاجة تانية بيستلمها بنفسه
const told = new Set();
function markJobsSeen() {
  if (document.hidden) return;
  for (const t of myOpen()) if (!t.seen_at && !unreceived(t) && !told.has(t.id)) { told.add(t.id); store.saveTask(t.id, { seen_at: new Date().toISOString() }).catch(() => told.delete(t.id)); }
}

// ---------------------------------------------------------------- الجندي جراج: ملف لكل عربية
function carCard(c) {
  const now = store.data.tasks.filter(t => t.car === c.id && open(t)), stop = now.some(t => t.status === 'blocked');
  const on = now.filter(t => t.status === 'doing' && t.assignee), who = [...new Set(now.map(t => t.assignee ? name(t.assignee) : 'لسه ما اتحددش'))].join(' و');
  const ready = !c.delivered_on && c.ready_at, live = !c.delivered_on && !ready && on.length > 0, state = c.delivered_on ? '' : ready ? 'جاهزة للتسليم' : live ? h`${pulse}${on.map(t => name(t.assignee)).join(' و')} شغال عليها دلوقتي` : stop ? `مع ${who}، واقفة ومستنية قرار` : now.length ? !now.some(t => t.assignee) ? 'لسه ما اتحددش مع مين' : `مع ${who}، ${now.every(t => t.seen_at) ? 'واستلمها' : 'لسه ما استلمهاش'}` : 'لسه مش مع حد';
  return h`<li class="card ${!c.delivered_on && 'car-card'}"><a href="#/garage/${c.id}">${!c.delivered_on && art('car')}<span class="car-info"><span class="card-who"><b>${carName(c)}</b><span class="sub">${c.delivered_on ? `اتسلمت ${shortDate(c.delivered_on)}` : `دخلت ${shortDate(c.received_on)}`}</span></span>
    ${c.faults && h`<span class="report">${c.faults}</span>`}${state && h`<span class="state ${ready ? 'ok' : live ? 'run' : stop && 'bad'}">${state}</span>`}${live && on[0].started_at && h`<span class="sub">بدأ من ${age(on[0].started_at)}</span>`}</span></a></li>`;
}
// كل ماركة لوحدها
const makeBar = () => { const all = byMake(store.data.cars, c => c.make); return all.length > 1 && h`<div class="segmented makes" role="group" aria-label="الماركة">${[{ key: '', name: 'كل الماركات', rows: store.data.cars }, ...all].map(m => h`<button id="mk-${m.key}" data-act="car-make" data-id="${m.key}" aria-pressed="${ui.make === m.key ? 'true' : 'false'}">${m.name} <bdi>${m.rows.length}</bdi></button>`)}</div>`; };
function carsList() {
  if (ui.make && !store.data.cars.some(c => makeOf(c.make).key === ui.make)) ui.make = '';
  const q = ui.car.trim().toLowerCase(), qn = cleanPhone(q), hit = c => (!ui.make || makeOf(c.make).key === ui.make) && (!q || [carName(c), makeOf(c.make).name, c.vin, c.faults, c.repairs].some(x => x.toLowerCase().includes(q)) || (/^\+?\d+$/.test(qn) && c.phone.includes(qn)));
  const list = store.data.cars.filter(hit), here = list.filter(c => !c.delivered_on).sort((a, b) => a.received_on.localeCompare(b.received_on)), out = list.filter(c => c.delivered_on).sort((a, b) => b.delivered_on.localeCompare(a.delivered_on));
  if (!list.length) return h`<div class="empty big">${!q && art('car')}<p>${q ? `مفيش عربية فيها «${ui.car.trim()}».` : 'لسه مفيش عربيات. سجل أول عربية دخلت الجراج.'}</p></div>`;
  const some = q || ui.oldCars ? out : out.slice(0, 9);
  return h`<section class="garage"><h2>في الجراج <span>${here.length}</span></h2>${here.length ? h`<ul>${here.map(carCard)}</ul>` : h`<p class="empty">مفيش عربيات في الجراج دلوقتي.</p>`}</section>
    ${out.length > 0 && h`<section class="garage"><h2>اتسلمت <span>${out.length}</span></h2><ul>${some.map(carCard)}</ul>${some.length < out.length && h`<button class="more" data-act="old-cars">عرض الأقدم، ${out.length - some.length}</button>`}</section>`}`;
}
// بعد الإصلاح بشهر: نكلم صاحب العربية ونطمن
const followList = () => { const due = store.data.cars.filter(needsFollow).sort((x, y) => x.follow_on.localeCompare(y.follow_on)); return due.length > 0 && h`<section class="panel"><h2>ميعاد متابعة بعد الإصلاح</h2><ul class="jobs">${due.map(c => h`<li><div class="job"><span><a href="#/garage/${c.id}"><b>${carName(c)}</b></a><span class="sub">اتسلمت ${shortDate(c.delivered_on)}، وميعادها ${dayText(c.follow_on)}</span></span>${followButtons(c)}</div></li>`)}</ul></section>`; };
const followButtons = c => h`<div class="actions">${c.phone && h`<a class="btn" href="tel:${c.phone}">${icon('phone')}اتصال</a>`}<button class="btn primary" data-act="followed" data-id="${c.id}">${icon('check')}كلمناه</button></div>`;
const followDialog = c => dialog({ title: `متابعة ${carName(c)}`, ok: 'حفظ', body: h`${area('العربية عاملة إيه؟', 'note', c.follow_note || '')}<p class="hint">لو فيه مشكلة، سجلها عربية جديدة في الجراج أو ادي الشغل لحد.</p>`, async submit(v) { await store.saveCar(c.id, { followed_at: new Date().toISOString(), follow_note: v.note.trim() }); await store.reload(); render(); toast('المتابعة اتسجلت'); } });
const stars = n => h`<span class="stars" role="img" aria-label="${n} من 5">${[1, 2, 3, 4, 5].map(i => h`<i class="${i <= n && 'on'}">${icon('star')}</i>`)}</span>`;
function garageView(id) {
  if (id) return carView(id);
  const rated = store.data.cars.filter(c => c.rating);
  return h`${garageTabs('garage')}<header class="head"><div><h1>الجندي جراج</h1><p>كل عربية دخلت، وعطلها، ومع مين${rated.length > 0 && `. تقييم أصحاب العربيات ${(rated.reduce((x, c) => x + c.rating, 0) / rated.length).toFixed(1)} من 5`}</p></div><button class="btn primary" data-act="car">${icon('plus')}عربية جديدة</button>
    <div class="bar-tools wide-tools"><label class="search">${icon('search')}<span class="vh">بحث في العربيات</span><input id="carq" type="search" value="${ui.car}" placeholder="نوع العربية أو رقم الشاسيه أو التليفون"></label></div></header>${followList()}${makeBar()}<div id="cars">${carsList()}</div>`;
}
function carView(id) {
  const c = carOf(id);
  if (!c) return h`<div class="empty big"><p>العربية دي مش موجودة، يمكن اتمسحت.</p><a class="btn" href="#/garage">رجوع للجراج</a></div>`;
  const jobs = store.data.tasks.filter(t => t.car === id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return h`<a class="back" href="#/garage">${icon('right')}الجندي جراج</a>
    <header class="panel"><div class="file-head"><div><h1>${carName(c)}</h1><p>${c.delivered_on ? `اتسلمت ${fullDate(c.delivered_on)}` : `في الجراج من ${fullDate(c.received_on)}`}${!c.delivered_on && c.ready_at && '، وجاهزة للتسليم'}</p></div>
      <div class="actions">${!c.delivered_on && isLead() && h`<button class="btn primary" data-act="job" data-car="${id}">${icon('plus')}اديها لحد</button>`}${!c.delivered_on && h`<button class="btn" data-act="car-ready" data-id="${id}">${c.ready_at ? 'لسه مش جاهزة' : h`${icon('check')}جاهزة`}</button>`}<button class="btn" data-act="car-link" data-id="${id}">${icon('link')}لينك لصاحبها</button>${!c.delivered_on && h`<button class="btn" data-act="car-out" data-id="${id}">اتسلمت لصاحبها</button>`}<button class="btn" data-act="car" data-id="${id}">${icon('edit')}تعديل</button>${c.phone && h`<a class="btn" href="tel:${c.phone}">${icon('phone')}اتصال</a>`}<button class="btn" data-act="print">${icon('print')}طباعة</button></div></div>
      <dl class="facts"><div><dt>نوع العربية</dt><dd>${c.make}</dd></div><div><dt>الموديل</dt><dd>${c.model || 'مش متسجل'}</dd></div><div><dt>سنة الصنع</dt><dd>${c.year || 'مش متسجلة'}</dd></div><div><dt>رقم الشاسيه</dt><dd><bdi>${c.vin || 'مش متسجل'}</bdi></dd></div><div><dt>التليفون</dt><dd><bdi>${c.phone || 'مش متسجل'}</bdi></dd></div>
        <div><dt>تاريخ الاستلام</dt><dd>${fullDate(c.received_on)}</dd></div><div><dt>تاريخ التسليم</dt><dd>${c.delivered_on ? fullDate(c.delivered_on) : 'لسه'}</dd></div>${c.follow_on && h`<div><dt>المتابعة بعد الإصلاح</dt><dd>${c.followed_at ? `اتكلمنا ${shortDate(iso(new Date(c.followed_at)))}` : fullDate(c.follow_on)}</dd></div>`}</dl>${needsFollow(c) && h`<div class="finish"><p>جه ميعاد المتابعة. كلموا صاحبها واطمنوا على العربية.</p>${followButtons(c)}</div>`}</header>
    ${(c.rating || c.follow_note) && h`<div class="cols">${c.rating && h`<section class="panel"><h2>تقييم صاحب العربية</h2>${stars(c.rating)}${c.rating_note && h`<p class="pre">${c.rating_note}</p>`}<span class="sub">${when(c.rated_at)}</span></section>`}${c.follow_note && h`<section class="panel"><h2>المتابعة بعد الإصلاح</h2><p class="pre">${c.follow_note}</p></section>`}</div>`}
    <div class="cols"><section class="panel"><h2>تقرير الأعطال</h2><p class="pre">${c.faults || h`<span class="empty">لسه ما اتكتبش.</span>`}</p></section><section class="panel"><h2>عمليات الإصلاح</h2><p class="pre">${c.repairs || h`<span class="empty">لسه ما اتكتبتش.</span>`}</p></section></div>
    ${isLead() && carFiles(c)}${isLead() && carMoney(c)}${quotesPanel(c)}<section class="panel"><h2>شغل الفريق على العربية</h2>${jobs.length ? h`<ul class="jobs">${jobs.map(t => h`<li><a class="job" href="#/tasks/${t.id}"><span><b>${t.title}</b><span class="sub">${t.assignee ? name(t.assignee) : 'لسه ما اتحددش'}، ${open(t) ? dayText(t.day) : endLine(t)}</span>${t.report && h`<span class="line">${t.report}</span>`}</span><span class="state ${stateOf(t)[0]}">${stateOf(t)[1]}</span></a></li>`)}</ul>` : h`<p class="empty">${isLead() ? 'لسه مش مع حد. دوس «اديها لحد» عشان تنزل في يومه.' : 'مفيش شغل عليك في العربية دي.'}</p>`}</section>
    ${isAdmin() && h`<button class="btn quiet-danger" data-act="car-remove" data-id="${id}">مسح ملف العربية</button>`}`;
}
const digits = x => x.replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
function carDialog(c, from) {
  const makes = [...new Set([...makeNames, ...store.data.cars.map(x => makeOf(x.make).name)])];
  let warned = '', id = c?.id, came = !from, done = false, files;
  const d = dialog({
    title: c ? 'تعديل بيانات العربية' : 'عربية جديدة', ok: c ? 'حفظ التعديل' : 'تسجيل العربية',
    body: h`<div class="pair">${field('نوع العربية', 'make', { value: c?.make ?? from?.car.slice(0, 60), attrs: 'required maxlength="60" autocomplete="off" list="makes" placeholder="هيونداي"' })}${field('الموديل', 'model', { value: c?.model, attrs: 'maxlength="60" autocomplete="off" placeholder="النترا"' })}</div><datalist id="makes">${makes.map(m => h`<option value="${m}">`)}</datalist>
      ${field('تليفون صاحبها', 'phone', { value: c?.phone ?? from?.phone, type: 'tel', attrs: 'inputmode="tel" autocomplete="off" dir="ltr" placeholder="01012345678"' })}
      ${area('بتشتكي من إيه؟', 'faults', c?.faults || from?.note || '', 4000)}
      ${fileSlots()}
      ${moreFields(c, 'السنة، والشاسيه، والإصلاحات، والتواريخ', h`<div class="pair">${field('سنة الصنع', 'year', { value: c?.year ?? '', attrs: 'inputmode="numeric" maxlength="4" autocomplete="off" dir="ltr"' })}${field('رقم الشاسيه', 'vin', { value: c?.vin, attrs: 'maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr"' })}</div>
      ${area('عمليات الإصلاح', 'repairs', c?.repairs || '', 4000)}
      <div class="pair">${field('تاريخ الاستلام', 'received_on', { value: c?.received_on || today(), type: 'date', attrs: 'required' })}${field('تاريخ التسليم', 'delivered_on', { value: c?.delivered_on || '', type: 'date', hint: 'سيبه فاضي لحد ما تتسلم' })}</div>${c?.delivered_on && !c.followed_at && field('ميعاد المتابعة بعد الإصلاح', 'follow_on', { value: c.follow_on || '', type: 'date', hint: 'بيوصلكم تذكير في اليوم ده. فضيه لو مش محتاجة متابعة.' })}`)}`,
    async submit(v) {
      const row = { make: v.make.trim(), model: v.model.trim(), year: digits(v.year) ? Number(digits(v.year)) : null, vin: v.vin.toUpperCase().replace(/[\s-]/g, ''), phone: cleanPhone(v.phone), faults: v.faults.trim(), repairs: v.repairs.trim(), received_on: v.received_on, delivered_on: v.delivered_on || null, ...('follow_on' in v && { follow_on: v.follow_on || null }) };
      if (row.make.length < 2) return { field: 'make', text: 'اكتب نوع العربية.' };
      if (row.year != null && !(row.year >= 1950 && row.year <= new Date().getFullYear() + 1)) return { field: 'year', text: 'السنة 4 أرقام. مثال: 2017' };
      if (row.phone && !/^\+?\d{8,15}$/.test(row.phone)) return { field: 'phone', text: 'الرقم مش مظبوط. مثال: 01012345678' };
      if (row.vin && !/^[A-Z0-9]{5,20}$/.test(row.vin)) return { field: 'vin', text: 'حروف إنجليزي وأرقام بس، من 5 لـ 20.' };
      if (!row.received_on) return { field: 'received_on', text: 'اختار تاريخ الاستلام.' };
      if (row.delivered_on && row.delivered_on < row.received_on) return { field: 'delivered_on', text: 'التسليم لازم يكون بعد الاستلام.' };
      const twin = row.vin && store.data.cars.find(x => x.id !== id && x.vin === row.vin && !x.delivered_on);
      if (twin && warned !== row.vin) { warned = row.vin; return { field: 'vin', text: `الشاسيه ده لعربية موجودة في الجراج: ${carName(twin)}. لو مقصود، دوس حفظ مرة كمان.` }; }
      // لو ملف ما اترفعش، الزرار بيكمل على نفس العربية من غير ما يسجلها تاني
      const n = files.count(); id = (await store.saveCar(id, row)).id; if (!came) { await store.saveRow('bookings', from.id, { status: 'came' }); came = true; }
      await files.send(id); done = true; await store.reload();
      if (c) render(); else location.hash = `#/garage/${id}`;
      toast(`${c ? 'التعديل اتحفظ' : `${carName(row)} اتسجلت`}${n ? `، ومعاه${c ? '' : 'ا'} ${filesCount(n)}` : ''}`);
    },
  });
  files = wireSlots(d);
  d.addEventListener('close', () => { if (!done && id !== c?.id) store.reload().then(render, () => {}); });
}
async function carOut(id, delivered_on = today()) {
  const c = carOf(id), left = delivered_on && store.data.tasks.filter(t => t.car === id && open(t)).length;
  const ok = await put('cars', x => x.id === id, { ...c, delivered_on }, () => store.saveCar(id, { delivered_on }));
  if (ok) toast(delivered_on ? `${carName(c)} اتسلمت${left ? `، ولسه عليها ${jobsCount(left)} مفتوحة` : ''}` : 'رجعت للجراج', delivered_on ? { undo: () => carOut(id, null) } : {});
}

async function carReady(id, ready_at = carOf(id).ready_at ? null : new Date().toISOString()) {
  const c = carOf(id), was = c.ready_at || null;
  if (await put('cars', x => x.id === id, { ...c, ready_at }, () => store.saveCar(id, { ready_at }))) toast(ready_at ? `${carName(c)} جاهزة للتسليم` : `${carName(c)} رجعت تحت الشغل`, { undo: () => carReady(id, was) });
}
async function carLink(id) {
  const c = carOf(id), url = new URL(`track.html#${c.track || await store.shareCar(id, true)}`, location.href).href;
  if (!c.track) { await store.reload(); render(); }
  const d = dialog({ title: `لينك ${carName(c)}`, body: h`<p>صاحب العربية يفتح اللينك ويعرف وصلت لفين من غير ما يتصل. بيشوف نوع العربية وخطوتها بس، من غير أعطال ولا أسامي${extra('quotes') && '، ومعاهم عرض السعر لو عملت واحد'}. وبعد التسليم يقدر يقيم الشغل من نفس اللينك.</p>
    <div class="field"><label for="f-link">اللينك</label><input id="f-link" value="${url}" readonly dir="ltr"></div>
    <div class="actions"><button type="button" class="btn primary" data-copy>نسخ اللينك</button>${c.phone && h`<a class="btn" href="https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(`تقدر تتابع عربيتك ${carName(c)} من هنا: ${url}`)}" target="_blank" rel="noopener">${icon('chat')}ابعته واتساب</a>`}</div>
    <p class="hint">بعد التسليم اللينك بيقف لوحده بشهر.</p><button type="button" class="link-danger" data-stop>وقف اللينك</button>` });
  d.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(url); } catch { d.querySelector('#f-link').select(); document.execCommand('copy'); } toast('اللينك اتنسخ'); };
  d.querySelector('[data-stop]').onclick = async () => { try { await store.shareCar(id, false); await store.reload(); d.close(); render(); toast('اللينك وقف، واللي معاه مش هيفتح تاني'); } catch (e) { toast(e.message, { bad: true }); } };
}

// ---------------------------------------------------------------- المخزن: قطع الغيار والكنترولات، والصرف منه على الشغلانة
const PART = { part: 'قطعة غيار', ecu: 'كنترول', supply: 'مستلزمات' };
const garageTabs = cur => { const low = store.data.parts.filter(isLow).length; return tabs('الجراج', [['garage', 'العربيات'], ['parts', h`المخزن${low > 0 && h`<span class="news">${low}<span class="vh"> قربت تخلص</span></span>`}`], ...(isLead() ? [['files', 'الملفات'], ['times', 'وقت كل عطل']] : []), ...(extra('bookings') ? [['bookings', 'المواعيد']] : []), ...(extra('tools') ? [['tools', 'العدد']] : [])], cur); };
const partOf = id => store.data.parts.find(p => p.id === id);
function partsList() {
  const q = ui.part.trim().toLowerCase(), list = store.data.parts.filter(p => !q || [p.name, p.place, PART[p.kind]].some(x => x.toLowerCase().includes(q))).sort((x, y) => isLow(y) - isLow(x) || byName(x, y));
  if (!list.length) return h`<div class="empty big">${!q && art('ecu')}<p>${q ? `مفيش حاجة في المخزن فيها «${ui.part.trim()}».` : isLead() ? 'المخزن فاضي. سجل أول قطعة أو كنترول.' : 'المخزن فاضي. الإدارة هي اللي بتسجل القطع.'}</p></div>`;
  return h`<ul class="panel stock">${list.map(p => h`<li><button class="part" data-act="part" data-id="${p.id}"><b>${p.name}</b><span class="sub">${PART[p.kind]}${p.place && `، ${p.place}`}</span></button>
    <span class="state ${p.qty ? isLow(p) ? 'late' : '' : 'bad'}">${p.qty ? isLow(p) ? 'قرب يخلص' : 'موجود' : 'خلص'}</span><span class="qty"><b>${p.qty}</b></span>
    <div class="actions"><button class="btn" data-act="take-part" data-id="${p.id}" ${!p.qty && h`disabled`}>صرف</button>${isLead() && h`<button class="btn" data-act="stock-part" data-id="${p.id}">إضافة</button>`}</div></li>`)}</ul>`;
}
const partsView = () => h`${garageTabs('parts')}<header class="head"><div><h1>المخزن</h1><p>قطع الغيار والكنترولات، واللي قرب يخلص بيظهر الأول</p></div>${isLead() && h`<button class="btn primary" data-act="new-part">${icon('plus')}صنف جديد</button>`}
  <div class="bar-tools wide-tools"><label class="search">${icon('search')}<span class="vh">بحث في المخزن</span><input id="partq" type="search" value="${ui.part}" placeholder="اسم القطعة أو مكانها"></label></div></header><div id="parts">${partsList()}</div>`;
const count = v => /^\d{1,5}$/.test(digits(v)) ? Number(digits(v)) : NaN;
function partDialog(p) {
  const d = dialog({
    title: p ? 'تعديل الصنف' : 'صنف جديد', ok: p ? 'حفظ التعديل' : 'إضافة للمخزن',
    body: h`${field('الاسم', 'name', { value: p?.name, attrs: 'required maxlength="120" autocomplete="off" placeholder="كنترول BOSCH ME7.9.7"' })}${choose('النوع', 'kind', Object.entries(PART), p?.kind || 'part')}
      ${!p && number('العدد الموجود', 'qty', 1)}
      ${moreFields(p, 'حد التنبيه، ومكانه', h`${number('نبهني لما يوصل', 'low', p?.low ?? 1)}${field('مكانه', 'place', { value: p?.place, attrs: 'maxlength="80" autocomplete="off" placeholder="دولاب 2"' })}`)}${p && h`<button type="button" class="link-danger" data-clear>مسح الصنف</button>`}`,
    async submit(v) {
      const row = { name: v.name.trim(), kind: v.kind, low: count(v.low), place: v.place.trim() };
      if (row.name.length < 2) return { field: 'name', text: 'اكتب اسم الصنف.' };
      if (!p) { row.qty = count(v.qty); if (Number.isNaN(row.qty)) return { field: 'qty', text: 'اكتب العدد أرقام بس.' }; }
      if (Number.isNaN(row.low)) return { field: 'low', text: 'اكتب العدد أرقام بس.' };
      const twin = store.data.parts.find(x => x.id !== p?.id && x.name === row.name); if (twin) return { field: 'name', text: 'الاسم ده متسجل في المخزن قبل كده.' };
      await store.savePart(p?.id, row); await store.reload(); render(); toast(p ? 'التعديل اتحفظ' : `${row.name} اتضاف للمخزن`);
    },
  });
  d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title: `مسح ${p.name}؟`, ok: 'مسح الصنف', danger: true, body: h`<p>الصنف وكل حركات الصرف والإضافة بتاعته هتتمسح ومش هترجع.</p>`, async submit() { await store.deletePart(p.id); await store.reload(); render(); toast('الصنف اتمسح'); } }); });
}
function partHistory(p) {
  const rows = store.data.moves.filter(m => m.part === p.id).sort((x, y) => y.at.localeCompare(x.at)).slice(0, 50);
  const d = dialog({ title: p.name, body: h`<p class="told">الموجود ${p.qty}، والتنبيه لما يوصل ${p.low}</p>${rows.length ? h`<ul class="log">${rows.map(m => { const t = m.task && jobOf(m.task); return h`<li><p><b>${m.change > 0 ? `ضاف ${m.change}` : `صرف ${-m.change}`}</b> ${name(m.who)}</p>${t && h`<span class="sub">${t.title}</span>`}<time class="sub">${when(m.at)}</time></li>`; })}</ul>` : h`<p class="empty">لسه مفيش حركات.</p>`}${isLead() && h`<button type="button" class="btn" data-edit>${icon('edit')}تعديل الصنف</button>`}` });
  d.querySelector('[data-edit]')?.addEventListener('click', () => { d.close(); partDialog(p); });
}
function moveDialog(p, sign, job) {
  const jobs = store.data.tasks.filter(t => open(t) && (isLead() || isMine(t))).sort(inOrder), stock = store.data.parts.filter(x => x.qty).sort(byName);
  if (!p && !stock.length) throw new AppError('المخزن مفيهوش حاجة تتصرف.');
  dialog({
    title: p ? `${sign < 0 ? 'صرف' : 'إضافة'} ${p.name}` : 'صرف قطعة من المخزن', ok: sign < 0 ? 'صرف' : 'إضافة',
    body: h`${!p && select('القطعة', 'part', stock.map(x => [x.id, `${x.name}، موجود ${x.qty}`]))}${number('العدد', 'n', 1, p && `الموجود دلوقتي ${p.qty}`)}
      ${sign < 0 && !job && jobs.length > 0 && choose('على شغلانة؟', 'job', [['', 'من غير شغلانة'], ...jobs.map(t => [t.id, t.title])], '')}`,
    async submit(v) {
      const n = count(v.n), what = p || partOf(v.part);
      if (!(n > 0)) return { field: 'n', text: 'اكتب العدد أرقام بس.' };
      if (sign < 0 && n > what.qty) return { field: 'n', text: `الموجود ${what.qty} بس.` };
      await store.movePart(what.id, sign * n, job || v.job || null); await store.reload(); render();
      const left = partOf(what.id); toast(sign > 0 ? `${what.name} بقى ${left.qty}` : isLow(left) ? `اتصرف، و${left.qty ? `فاضل ${left.qty} بس` : 'كده خلص من المخزن'}` : `اتصرف، وفاضل ${left.qty}`);
    },
  });
}
function usedParts(t) {
  const used = {}; for (const m of store.data.moves) if (m.task === t.id) used[m.part] = (used[m.part] || 0) - m.change;
  const list = Object.entries(used).filter(([id, n]) => n > 0 && partOf(id)), can = open(t) && (isMine(t) || isLead()) && store.data.parts.length > 0;
  return (list.length > 0 || can) && h`<div class="told used"><b>قطع من المخزن</b>${list.length > 0 && h`<p>${list.map(([id, n]) => `${partOf(id).name} (${n})`).join('، ')}</p>`}${can && h`<button class="btn" data-act="use-part" data-job="${t.id}">${icon('box')}صرف قطعة</button>`}</div>`;
}

// ---------------------------------------------------------------- التجريبي: مواعيد العربيات، وعرض السعر، وسجل العدد
const EXTRA = { enrolls: ['اشتراك جديد بالكود', 'المدرب يطلب كود لطالب دفع، والمدير أو المشرف يديهوله'], bookings: ['مواعيد العربيات', 'حجز ميعاد لكل عربية قبل ما تيجي'], quotes: ['عرض السعر', 'صاحب العربية يوافق على السعر من اللينك قبل الإصلاح'], tools: ['سجل العدد والأجهزة', 'كل جهاز مع مين، وميعاد صيانته'] };
const extra = k => !!store.data.extras.find(x => x.name === k)?.enabled;
const trialTag = h`<span class="tag">تجريبي</span>`;
const extrasPanel = () => isAdmin() && store.data.extras.length > 0 && h`<section class="panel install"><h2>حاجات تجريبية</h2><p>جربوها، ولو واحدة مش نافعة اقفلها. بتختفي من عند الكل، واللي اتسجل فيها بيفضل محفوظ لو فتحتها تاني.</p><ul class="switches">${Object.entries(EXTRA).map(([k, [t, text]]) => h`<li><span><b>${t}</b><span class="sub">${text}</span></span><button class="switch" role="switch" id="x-${k}" aria-checked="${String(extra(k))}" aria-label="${t}" data-act="extra" data-k="${k}"><i></i></button></li>`)}</ul></section>`;
const clearRow = (d, table, id, title, body, done) => d.querySelector('[data-clear]')?.addEventListener('click', () => { d.close(); dialog({ title, ok: 'مسح', danger: true, body: h`<p>${body}</p>`, async submit() { await store.deleteRow(table, id); await store.reload(); render(); toast(done); } }); });

function bookingsView() {
  const list = store.data.bookings.filter(b => b.status === 'open').sort((x, y) => x.day.localeCompare(y.day) || (x.hour || '99').localeCompare(y.hour || '99')), days = [...new Set(list.map(b => b.day))];
  return h`${garageTabs('bookings')}<header class="head"><div><h1>المواعيد ${trialTag}</h1><p>العربيات اللي جاية، يوم بيوم</p></div><button class="btn primary" data-act="booking">${icon('plus')}ميعاد جديد</button></header>
    ${days.length ? days.map(d => { const own = list.filter(b => b.day === d); return h`<section class="panel"><h2>${d < today() ? `فات ميعادها، ${dayText(d)}` : dayText(d)} <span class="sub">${plural(own.length, 'عربية واحدة', 'عربيتين', 'عربيات', 'عربية')}</span></h2><ul class="jobs">${own.map(b => h`<li><div class="job"><span><b>${b.car}</b><span class="sub">${[b.hour ? hourText(b.hour) : 'من غير ساعة', b.phone].filter(Boolean).join('، ')}</span>${b.note && h`<span class="line">${b.note}</span>`}</span><div class="actions"><button class="btn primary" data-act="booking-came" data-id="${b.id}">وصلت</button>${d <= today() && h`<button class="btn" data-act="booking-missed" data-id="${b.id}">ما جتش</button>`}<button class="btn" data-act="booking" data-id="${b.id}">تعديل</button></div></div></li>`)}</ul></section>`; }) : h`<div class="empty big">${art('car')}<p>مفيش مواعيد جاية. سجل أول ميعاد لما عميل يكلمك.</p></div>`}`;
}
function bookingDialog(b) {
  const d = dialog({
    title: b ? 'تعديل الميعاد' : 'ميعاد جديد', ok: b ? 'حفظ التعديل' : 'حجز الميعاد',
    body: h`${field('العربية', 'car', { value: b?.car, attrs: 'required maxlength="120" autocomplete="off" placeholder="هيونداي النترا 2017"' })}${field('رقم التليفون', 'phone', { value: b?.phone, type: 'tel', attrs: 'inputmode="tel" autocomplete="off" dir="ltr" placeholder="01012345678"' })}
      ${quick('هتيجي إمتى؟', 'day', [0, 1, 2].map(n => addDays(today(), n)).map(x => [x, dayText(x)]), b?.day || addDays(today(), 1), 'يوم تاني', field('اختار اليوم', 'day', { value: b?.day || addDays(today(), 1), type: 'date' }))}<p class="hint" data-load></p>
      ${moreFields(b?.hour || b?.note, 'الساعة، وبتشتكي من إيه', h`${field('الساعة', 'hour', { value: b?.hour?.slice(0, 5), type: 'time' })}${area('بتشتكي من إيه؟', 'note', b?.note || '', 1000)}`)}${b && isLead() && h`<button type="button" class="link-danger" data-clear>مسح الميعاد</button>`}`,
    async submit(v) {
      const row = { day: v.day, hour: v.hour || null, car: v.car.trim(), phone: cleanPhone(v.phone), note: v.note.trim() };
      if (!row.day || (!b && row.day < today())) return { field: 'day', text: 'اختار النهارده أو يوم جاي.' };
      if (row.car.length < 2) return { field: 'car', text: 'اكتب نوع العربية.' };
      if (row.phone && !/^\+?\d{8,15}$/.test(row.phone)) return { field: 'phone', text: 'الرقم مش مظبوط. مثال: 01012345678' };
      await store.saveRow('bookings', b?.id, row); await store.reload(); render(); toast(b ? 'التعديل اتحفظ' : `اتحجز ${dayText(row.day)}`);
    },
  });
  const day = d.querySelector('[name=day]'), load = () => { const n = store.data.bookings.filter(x => x.status === 'open' && x.id !== b?.id && x.day === day.value).length; d.querySelector('[data-load]').textContent = n ? `اليوم ده عليه ${plural(n, 'ميعاد واحد', 'ميعادين', 'مواعيد', 'ميعاد')} قبل ده.` : 'اليوم ده فاضي.'; };
  day.addEventListener('input', load); load();
  if (b) clearRow(d, 'bookings', b.id, 'مسح الميعاد؟', `ميعاد ${b.car} هيتشال ومش هيرجع.`, 'الميعاد اتمسح');
}
async function bookingMissed(id, status = 'missed') { await store.saveRow('bookings', id, { status }); await store.reload(); render(); toast(status === 'open' ? 'الميعاد رجع' : 'اتسجل إنها ما جتش', status === 'open' ? {} : { undo: () => bookingMissed(id, 'open') }); }

// عرض السعر: الأحدث هو اللي صاحب العربية بيشوفه ويرد عليه
const quotesOf = id => store.data.quotes.filter(q => q.car === id).sort((x, y) => y.created_at.localeCompare(x.created_at));
const quoteState = q => q.agreed == null ? ['late', 'مستني رده'] : q.agreed ? ['ok', 'وافق'] : ['bad', 'ما وافقش'];
function quotesPanel(c) {
  if (!extra('quotes')) return '';
  const list = quotesOf(c.id), can = isLead() && !c.delivered_on;
  return (list.length > 0 || can) && h`<section class="panel"><h2>عرض السعر ${trialTag}</h2>${list.length ? h`<ul class="jobs">${list.map((q, i) => h`<li><div class="job"><span><b>${money(q.amount)}</b><span class="line pre">${q.details}</span><span class="sub">${name(q.created_by)}، ${when(q.created_at)}${q.replied_at && `. الرد ${when(q.replied_at)}`}</span>${q.reply_note && h`<span class="line">رده: ${q.reply_note}</span>`}</span><span class="state ${i && q.agreed == null ? '' : quoteState(q)[0]}">${i && q.agreed == null ? 'اتبدل بعرض أحدث' : quoteState(q)[1]}</span></div></li>`)}</ul>` : h`<p class="empty">لسه مفيش عرض. اكتب السعر وابعت اللينك، وصاحب العربية يوافق أو يرفض من عنده.</p>`}${can && h`<div class="actions"><button class="btn" data-act="quote" data-id="${c.id}">${icon('plus')}${list.length ? 'عرض جديد' : 'عمل عرض سعر'}</button></div>`}</section>`;
}
const quoteDialog = c => dialog({
  title: `عرض سعر ${carName(c)}`, ok: 'حفظ وفتح اللينك',
  body: h`${field('المبلغ بالجنيه', 'amount', { attrs: 'required inputmode="decimal" autocomplete="off" dir="ltr"' })}${area('هيتعمل إيه بالمبلغ ده؟', 'details', '', 2000)}<p class="hint">المبلغ والكلام ده هيظهروا لصاحب العربية. بعد الحفظ العرض ما بيتعدلش، ولو عايز تغير اعمل عرض جديد.</p>`,
  async submit(v) {
    const amount = Math.round(Number(digits(v.amount)) * 100) / 100, details = v.details.trim();
    if (!(amount > 0 && amount < 1e8)) return { field: 'amount', text: 'اكتب المبلغ أرقام بس. مثال: 1500' };
    if (details.length < 2) return { field: 'details', text: 'اكتب هيتعمل إيه عشان صاحب العربية يعرف بيوافق على إيه.' };
    await store.saveRow('quotes', null, { car: c.id, amount, details }); await store.reload(); render(); setTimeout(() => carLink(c.id).catch(e => toast(e.message, { bad: true })));
  },
});

const TOOL = { ok: 'شغال', repair: 'في الصيانة', lost: 'ضايع' };
const toolDue = x => x.state === 'ok' && x.service_on && x.service_on <= today();
function toolsView() {
  const list = [...store.data.tools].sort((x, y) => toolDue(y) - toolDue(x) || (y.state !== 'ok') - (x.state !== 'ok') || byName(x, y));
  return h`${garageTabs('tools')}<header class="head"><div><h1>العدد والأجهزة ${trialTag}</h1><p>كل جهاز مع مين، وميعاد صيانته</p></div>${isLead() && h`<button class="btn primary" data-act="tool">${icon('plus')}جهاز جديد</button>`}</header>
    ${list.length ? h`<section class="panel"><ul class="jobs">${list.map(x => h`<li><div class="job"><span><b>${x.name}</b><span class="sub">${x.holder ? `مع ${name(x.holder)}` : 'في المركز'}${x.serial && h`، <bdi>${x.serial}</bdi>`}</span>${x.note && h`<span class="line">${x.note}</span>`}${x.service_on && h`<span class="flag ${toolDue(x) && 'bad'}">${toolDue(x) ? 'جه ميعاد صيانته' : 'صيانته'} ${shortDate(x.service_on)}</span>`}</span><span class="state ${x.state === 'lost' ? 'bad' : x.state === 'repair' ? 'late' : ''}">${TOOL[x.state]}</span>${isLead() && h`<button class="btn" data-act="tool" data-id="${x.id}">تعديل</button>`}</div></li>`)}</ul></section>` : h`<div class="empty big">${art('tools')}<p>${isLead() ? 'سجل أول جهاز، وحدد مع مين.' : 'لسه مفيش أجهزة متسجلة. الإدارة هي اللي بتسجلها.'}</p></div>`}`;
}
function toolDialog(x) {
  const d = dialog({
    title: x ? 'تعديل الجهاز' : 'جهاز جديد', ok: x ? 'حفظ التعديل' : 'إضافة الجهاز',
    body: h`${field('الاسم', 'name', { value: x?.name, attrs: 'required maxlength="120" autocomplete="off" placeholder="جهاز كشف أعطال"' })}
      ${people('مع مين؟', 'holder', store.data.profiles.filter(p => p.active || p.id === x?.holder), x?.holder, 'في المركز')}
      ${moreFields(x, 'الحالة، والرقم، وميعاد الصيانة، وملاحظات', h`${choose('الحالة', 'state', Object.entries(TOOL), x?.state || 'ok')}${field('الرقم أو العلامة', 'serial', { value: x?.serial, hint: 'عشان تفرق بين جهازين زي بعض', attrs: 'maxlength="60" autocomplete="off"' })}${field('ميعاد الصيانة الجاي', 'service_on', { value: x?.service_on, type: 'date' })}${area('ملاحظات', 'note', x?.note || '')}`)}${x && h`<button type="button" class="link-danger" data-clear>مسح الجهاز</button>`}`,
    async submit(v) {
      const row = { name: v.name.trim(), serial: v.serial.trim(), holder: v.holder || null, state: v.state, service_on: v.service_on || null, note: v.note.trim() };
      if (row.name.length < 2) return { field: 'name', text: 'اكتب اسم الجهاز.' };
      await store.saveRow('tools', x?.id, row); await store.reload(); render(); toast(x ? 'التعديل اتحفظ' : `${row.name} اتسجل`);
    },
  });
  if (x) clearRow(d, 'tools', x.id, `مسح ${x.name}؟`, 'الجهاز هيتشال من السجل ومش هيرجع.', 'الجهاز اتمسح');
}

// ---------------------------------------------------------------- الإشعارات: كل اللي حصل في أسبوعين، والجديد متعلم
const alertsKey = () => `gendy-academy-alerts-${store.me.id}`;
const alertsSeen = () => +localStorage.getItem(alertsKey()) || Date.now() - 864e5;
function alertsOf() {
  const lead = isLead(), now = Date.now(), list = [], me = store.me.id;
  const add = (at, i, k, title, text, to) => { const x = +new Date(at); if (at && x <= now && now - x < 14 * 864e5) list.push({ at: x, i, k, title, text, to }); };
  for (const t of store.data.tasks) {
    const to = `tasks/${t.id}`, mine = isMine(t), who = t.assignee ? name(t.assignee) : 'لسه ما اتحددش', why = (lead || mine) && lateBy(t);
    if (mine && t.created_by !== me) add(t.created_at, 'tool', '', 'نزل لك شغل جديد', t.title, to);
    if (mine && t.answer && t.answered_by !== me) add(t.answered_at, 'check', 'ok', `رد ${name(t.answered_by)}: ${t.answer}`, t.title, to);
    if (lead && !mine && t.assignee) {
      if (t.status === 'blocked') add(t.asked_at, 'ask', 'bad', `${who} محتاج قرار`, t.question, to);
      if (t.status === 'doing') add(t.started_at, 'play', 'run', `${who} بدأ شغل`, t.title, to);
      if (t.status === 'done') add(t.done_at, 'check', 'ok', `${who} خلص${took(t) ? ` في ${took(t)}` : ''}`, t.title, to);
    }
    if (why) add(why === 'hour' ? +new Date(`${t.day}T${t.hour.slice(0, 5)}`) + 18e5 : `${addDays(why === 'due' ? t.due : t.day, 1)}T09:00`, 'day', 'late', mine ? 'عليك شغل متأخر' : `شغل متأخر: ${who}`, t.title, to);
  }
  if (lead) for (const c of store.data.cars) { if (c.rated_at) add(c.rated_at, 'star', c.rating > 3 ? 'ok' : 'bad', `تقييم ${c.rating} من 5: ${carName(c)}`, c.rating_note || 'صاحب العربية قيم الشغل', `garage/${c.id}`); if (needsFollow(c)) add(`${c.follow_on}T09:00`, 'phone', 'late', `ميعاد متابعة: ${carName(c)}`, 'كلموا صاحبها واطمنوا على العربية', `garage/${c.id}`); }
  if (lead) for (const r of store.data.resets) if (!r.done_at && r.who !== me) add(r.at, 'lock', 'bad', `${name(r.who)} نسي كلمة السر`, 'محتاج كلمة سر جديدة', 'team');
  if (lead && extra('enrolls')) for (const e of store.data.enrolls) if (!e.done_at && e.asked_by !== me) add(e.created_at, 'users', 'late', `${name(e.asked_by)} محتاج كود تفعيل`, `${e.name}، دفع تمن الكورس`, 'enrolls');
  if (lead && extra('quotes')) for (const q of store.data.quotes) if (carOf(q.car)) add(q.replied_at, q.agreed ? 'check' : 'x', q.agreed ? 'ok' : 'bad', `صاحب ${carName(carOf(q.car))} ${q.agreed ? 'وافق على' : 'ما وافقش على'} ${money(q.amount)}`, q.reply_note || q.details, `garage/${q.car}`);
  if (lead && extra('tools')) for (const x of store.data.tools) if (toolDue(x)) add(`${x.service_on}T09:00`, 'tool', 'late', `ميعاد صيانة: ${x.name}`, x.holder ? `مع ${name(x.holder)}` : 'في المركز', 'tools');
  for (const m of notices()) if (m.author !== me) add(m.at, 'users', '', `إعلان من ${name(m.author)}`, m.body, 'tasks');
  for (const c of store.data.calls.filter(missed)) add(c.at, 'phone', 'bad', `مكالمة فاتتك من ${name(c.caller)}`, c.video ? 'فيديو' : 'صوت', 'calls');
  if (lead) for (const p of store.data.parts.filter(isLow)) add(store.data.moves.findLast(m => m.part === p.id)?.at, 'box', 'late', p.qty ? `قرب يخلص من المخزن: ${p.name}` : `خلص من المخزن: ${p.name}`, p.qty ? `فاضل ${p.qty}` : 'محتاج يتجاب', 'parts');
  return list.sort((x, y) => y.at - x.at).slice(0, 80);
}
function alertsView() {
  const list = alertsOf(); let day = '';
  return h`<header class="head"><div><h1>الإشعارات</h1><p>كل اللي حصل في آخر أسبوعين</p></div>${notifyState() === 'ask' && h`<button class="btn primary" data-act="notify">${icon('bell')}فعل الإشعارات على الجهاز</button>`}</header>
    ${list.length ? h`<section class="panel feed">${list.map(x => { const d = iso(new Date(x.at)), first = d !== day; day = d; return h`${first && h`<h2>${dayText(d)}</h2>`}<a class="job" href="#/${x.to}"><i class="tick ${x.k}">${icon(x.i)}</i><span><b>${x.title}</b><span class="line">${x.text}</span></span>${x.at > ui.since && h`<span class="new">جديد</span>`}<time class="sub">${clockText(x.at)}</time></a>`; })}</section>` : h`<div class="empty big"><p>مفيش إشعارات لسه.</p></div>`}`;
}
// الرسايل: كل كلام على شغلانة في سطر، والأحدث فوق
function inboxView() {
  const seen = reads(), rows = store.data.tasks.map(t => { const all = store.data.messages.filter(m => m.task === t.id); return { t, last: all.at(-1), n: all.filter(m => m.author !== store.me.id && new Date(m.at) > new Date(seen[t.id] || 0)).length }; }).filter(x => x.last).sort((x, y) => new Date(y.last.at) - new Date(x.last.at));
  return h`${chatTabs('inbox')}<header class="head"><div><h1>ردود الشغل</h1><p>الكلام على كل شغلانة لوحده، والأحدث فوق</p></div></header>
    ${rows.length ? h`<section class="panel feed">${rows.map(({ t, last, n }) => { const other = last.author !== store.me.id ? last.author : isMine(t) ? t.created_by : t.assignee; return h`<a class="job" href="#/tasks/${t.id}">${face(ix.who[other])}<span><b>${t.title}</b><span class="line">${last.author === store.me.id ? 'انت' : name(last.author)}: ${last.body || (last.file?.d ? 'رسالة صوتية' : last.file?.name)}</span></span>${n > 0 && h`<span class="news">${n}<span class="vh"> رسايل جديدة</span></span>`}<time class="sub">${when(last.at)}</time></a>`; })}</section>` : h`<div class="empty big"><p>لسه مفيش رسايل. افتح أي شغلانة واكتب عليها.</p></div>`}`;
}

// ---------------------------------------------------------------- الأرشيف: بحث بالكلمة أو الشخص أو اليوم
function archiveRows() {
  const { find, who, day } = ui.arch, q = find.trim().toLowerCase(), has = (...x) => !q || x.some(y => y?.toLowerCase().includes(q));
  const jobs = store.data.tasks.filter(t => has(t.title, t.subject, t.notes, t.report, t.question, t.answer, t.car && carOf(t.car) && carName(carOf(t.car))) && (!who || t.assignee === who) && (!day || t.day === day || dayDone(t) === day)).map(t => ({ at: t.done_at || t.day + 'T12:00:00', t }));
  const words = new Map([...store.data.messages, ...ui.arch.rows].map(m => [m.id, m]));
  const says = [...words.values()].filter(m => !m.peer && has(m.body, m.file?.name) && (!who || m.author === who) && (!day || iso(new Date(m.at)) === day)).map(m => ({ at: m.at, m }));
  return [...jobs, ...says].sort((a, b) => new Date(b.at) - new Date(a.at));
}
function archiveList() {
  const all = archiveRows(), list = all.slice(0, 100);
  if (!list.length) return h`<p class="empty">${ui.arch.busy ? 'بيدور.' : 'مفيش حاجة بالبحث ده.'}</p>`;
  return h`<ul class="jobs">${list.map(({ t, m }) => {
    if (t) return h`<li><a class="job" href="#/tasks/${t.id}"><span><b>${t.title}</b><span class="sub">${[t.assignee && name(t.assignee), endLine(t) || dayText(t.day), about(t)].filter(Boolean).join('، ')}</span>${t.report && h`<span class="line">${t.report}</span>`}</span><span class="state ${stateOf(t)[0]}">${stateOf(t)[1]}</span></a></li>`;
    const on = m.task && jobOf(m.task), body = h`<span>${m.body && h`<span class="pre">${m.body}</span>`}${m.file && !on && fileView(m)}${m.file && on && h`<bdi>${m.file.name}</bdi>`}<span class="sub">${name(m.author)}، ${when(m.at)}${on && `، ${on.title}`}</span></span><span class="state">${m.notice ? 'إعلان' : on ? 'رد' : 'الجروب'}</span>`;
    return h`<li>${on ? h`<a class="job" href="#/tasks/${on.id}">${body}</a>` : h`<div class="job">${body}</div>`}</li>`;
  })}</ul>${all.length > list.length && h`<p class="empty">ظاهر أحدث 100. ضيق البحث عشان توصل للأقدم.</p>`}`;
}
const archiveView = () => h`<a class="back" href="#/tasks">${icon('right')}يوم الشغل</a><header class="head"><div><h1>الأرشيف</h1><p>الشغل والردود والإعلانات، وكلام الجروب</p></div></header>
  <div class="bar-tools"><label class="search">${icon('search')}<span class="vh">بحث</span><input id="arch-find" type="search" value="${ui.arch.find}" placeholder="كلمة من الشغلانة أو الرد"></label>
    <label class="vh" for="arch-who">الشخص</label><select id="arch-who"><option value="">كل الفريق</option>${store.data.profiles.map(p => h`<option value="${p.id}" ${ui.arch.who === p.id && h`selected`}>${p.full_name}</option>`)}</select><label class="vh" for="arch-day">اليوم</label><input id="arch-day" type="date" value="${ui.arch.day}"></div>
  <section class="panel" id="arch">${archiveList()}</section>`;
let digging;
function dig(x = {}) {
  Object.assign(ui.arch, x, { rows: [], busy: true }); drawArchive(); clearTimeout(digging);
  const mine = ui.arch;
  digging = setTimeout(async () => { const asked = JSON.stringify([mine.find, mine.who, mine.day]); let rows = []; try { rows = await store.archive(mine); } catch (e) { toast(e.message, { bad: true }); } if (JSON.stringify([ui.arch.find, ui.arch.who, ui.arch.day]) !== asked) return; Object.assign(ui.arch, { rows, busy: false }); drawArchive(); loadPictures(); }, 350);
}
const drawArchive = () => { const el = document.getElementById('arch'); if (el) el.innerHTML = archiveList(); };

// ---------------------------------------------------------------- الإدارة: المصاريف. الدخل والملخص في money.js
const CATS = { rent: 'إيجار', salaries: 'مرتبات', bills: 'كهربا ومياه ونت', tools: 'عدد وأجهزة', parts: 'قطع غيار', training: 'مستلزمات التدريب', ads: 'إعلانات', other: 'حاجات تانية' };
const money = n => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه`;
const monthName = m => new Date(m + '-01T12:00:00').toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
const moveMonth = (m, by) => { const [y, n] = m.split('-').map(Number), k = y * 12 + n - 1 + by; return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; };
const inMonth = m => store.data.expenses.filter(e => e.spent_on.startsWith(m)), total = list => list.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100;
const manageTabs = cur => tabs('الإدارة', [['money', 'الحسابات'], ['team', 'الفريق'], ['log', 'السجل']], cur);
const monthStep = () => { const m = ui.month; return h`<div class="stepper"><button class="icon-btn" data-act="month" data-by="-1" aria-label="الشهر اللي قبله">${icon('right')}</button><strong>${monthName(m)}</strong><button class="icon-btn" data-act="month" data-by="1" aria-label="الشهر اللي بعده" ${m >= today().slice(0, 7) && h`disabled`}>${icon('left')}</button></div>`; };
function expensesView() {
  const m = ui.month, list = inMonth(m).sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at)), sum = total(list);
  const cats = Object.keys(CATS).map(k => [k, total(list.filter(e => e.category === k))]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  return h`${moneyTabs('expenses')}<div class="bento">${hero('tools', h`<h1>المصاريف</h1><p>إجمالي ${monthName(m)}</p><p class="big-num">${money(sum)}</p>
      <div class="bar-tools">${monthStep()}
      ${list.length > 0 && h`<button class="btn" data-act="export-spend">${icon('sheet')}تنزيل إكسل</button>`}<button class="btn primary" data-act="expense">${icon('plus')}مصروف جديد</button></div>`)}
    <dl class="nums two"><div><dt>الشهر اللي قبله</dt><dd>${money(total(inMonth(moveMonth(m, -1))))}</dd></div><div><dt>من أول سنة ${m.slice(0, 4)}</dt><dd>${money(total(inMonth(m.slice(0, 4))))}</dd></div></dl></div>
    ${list.length ? h`<div class="cols"><section class="panel"><h2>اتصرفوا في إيه</h2><ul class="cats">${cats.map(([k, n]) => h`<li><span>${CATS[k]}</span><b>${money(n)}</b><span class="meter" role="img" aria-label="${Math.round(n / sum * 100)}% من مصاريف الشهر"><i style="width:${n / cats[0][1] * 100}%"></i></span></li>`)}</ul></section>
      <section class="panel"><h2>مصاريف الشهر</h2><ul class="spend">${list.map(e => h`<li><button data-act="expense" data-id="${e.id}"><span><b>${e.title}</b><span class="sub">${CATS[e.category]}، سجله ${name(e.created_by)}</span>${e.note && h`<span class="sub">${e.note}</span>`}</span><span class="end"><b>${money(e.amount)}</b><span class="sub">${shortDate(e.spent_on)}</span></span></button></li>`)}</ul></section></div>`
    : h`<div class="empty big"><p>مفيش مصاريف متسجلة في ${monthName(m)}.</p></div>`}`;
}
function expenseDialog(e) {
  const d = dialog({
    title: e ? 'تعديل المصروف' : 'مصروف جديد', ok: e ? 'حفظ التعديل' : 'إضافة المصروف',
    body: h`${field('اتصرف في إيه؟', 'title', { value: e?.title, attrs: 'required maxlength="120" autocomplete="off" placeholder="فاتورة الكهربا"' })}
      ${field('المبلغ بالجنيه', 'amount', { value: e?.amount, attrs: 'required inputmode="decimal" autocomplete="off" dir="ltr"' })}
      <fieldset class="field"><legend>النوع</legend><div class="opts">${Object.entries(CATS).map(([k, x]) => pick('category', k, k === (e?.category || 'parts'), x))}</div></fieldset>
      ${quick('إمتى؟', 'spent_on', [0, -1].map(n => addDays(today(), n)).map(x => [x, dayText(x)]), e?.spent_on || today(), 'يوم تاني', field('يوم الصرف', 'spent_on', { value: e?.spent_on || today(), type: 'date', attrs: `max="${today()}"` }))}
      ${moreFields(e?.note, 'ملاحظة، اختياري', area('ملاحظة', 'note', e?.note || ''))}${e && h`<button type="button" class="link-danger" data-clear>مسح المصروف</button>`}`,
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
  title: `دور ${p.full_name}`, ok: 'حفظ الدور', body: field('مسؤول عن', 'duty', { value: p.duty, hint: 'مثال: صيانة الكنترولات. بيظهر له وبيظهر لك وانت بتوزع الشغل.', attrs: 'maxlength="200" autocomplete="off"' }),
  async submit(v) { await store.setDuty(p.id, v.duty.trim()); await store.reload(); render(); toast('الدور اتحفظ'); },
});

// ---------------------------------------------------------------- الردود والملفات جوه الشغلانة
const typers = new Map(); // مين بيكتب دلوقتي وفي أنهي موضوع، وكل واحد بيتشال لوحده لو سكت
const typingText = () => { const n = [...typers].filter(([, x]) => x.task === ui.job).map(([id]) => name(id)); return n.length ? h`${n.length > 2 ? `${n.length} من الفريق` : n.join(' و')} ${n.length > 1 ? 'بيكتبوا' : 'بيكتب'}<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>` : ''; };
function drawTyping() {
  const el = document.getElementById('typing'), chat = ui.job.startsWith('chat:'), t = document.getElementById('talk'), end = t && t.scrollHeight - t.scrollTop - t.clientHeight < 80;
  if (el) el.innerHTML = chat ? typingRow(ui.job) : typingText();
  if (chat && end) toEnd();
  drawStatus();
}
function onTyping(who, on, task) {
  if (!ix?.who[who] || who === store.me?.id) return;
  if (task?.startsWith('chat:') && task !== 'chat:all') { if (task !== `chat:${store.me.id}`) return; task = `chat:${who}`; }
  const was = typers.get(who); clearTimeout(was?.timer); typers.delete(who);
  if (on) typers.set(who, { task, timer: setTimeout(() => { typers.delete(who); drawTyping(); }, 4000) });
  if ((was?.task || '') !== (on ? task : '')) drawTyping();
}
let toldAt = 0;
function tellTyping() {
  const on = !!ui.draft.trim() && !ui.edit;
  if (on ? Date.now() - toldAt < 2000 : !toldAt) return;
  toldAt = on ? Date.now() : 0; store.typing(on, ui.job);
}
function fileView(m) {
  const f = m.file, kind = kindOf(f.type), src = store.url(f.path) || f.local;
  if (kind === 'audio' && f.d) return voiceView(m.id, f.d, m.sending);
  if (kind === 'image') return h`<button class="shot" data-act="view" data-id="${m.id}" ${m.sending && h`disabled`} aria-label="فتح الصورة ${f.name}"><img data-path="${f.path}" ${src && h`src="${src}"`} style="width:${Math.round((f.w || 320) * Math.min(1, 320 / (f.w || 320), 340 / (f.h || 240)))}px;aspect-ratio:${f.w || 320}/${f.h || 240}" alt=""></button>`;
  return h`<button class="doc" data-act="${kind === 'file' ? 'save-file' : 'view'}" data-id="${m.id}" ${m.sending && h`disabled`}>${icon(kind === 'file' ? 'file' : 'play')}<span><bdi>${f.name}</bdi><span class="sub">${{ file: 'تنزيل', video: 'فيديو', audio: 'صوت' }[kind]}، <bdi>${sizeText(f.size)}</bdi></span></span></button>`;
}

const chips = () => ui.files.map((f, i) => h`<li class="${f.d && 'has-voice'}">${f.d ? voiceView(`pick-${i}`, f.d) : h`<span><bdi>${f.name}</bdi> <bdi class="sub">${sizeText(f.size)}</bdi></span>`}<button type="button" class="icon-btn" data-act="unpick" data-i="${i}" aria-label="شيل ${f.name}">${icon('x')}</button></li>`);
function threadView(t) {
  let day = '';
  const all = [...store.data.messages, ...ui.sending].filter(m => m.task === t.id);
  const to = isMine(t) ? t.created_by : t.assignee;
  return h`<div class="talk-head"><h2>الردود</h2>${to && to !== store.me.id && ix.who[to]?.active && h`<button class="icon-btn" data-act="call" data-who="${to}" aria-label="مكالمة صوت مع ${name(to)}">${icon('phone')}</button><button class="icon-btn" data-act="call" data-who="${to}" data-video="1" aria-label="مكالمة فيديو مع ${name(to)}">${icon('video')}</button>`}</div><ol id="talk" tabindex="0" aria-label="الردود">${all.length ? all.map(m => {
      const d = iso(new Date(m.at)), first = d !== day, mine = m.author === store.me.id, who = ix.who[m.author]; day = d;
      return h`${first && h`<li class="day-mark">${d === today() ? 'النهارده' : fullDate(d)}</li>`}<li class="msg ${mine && 'mine'}">${!mine && h`<b>${face(who)}<span>${who?.full_name || 'حساب اتشال'}${who && h` <span class="sub">${ROLE[who.role]}</span>`}</span></b>`}${m.file && fileView(m)}${m.body && h`<p>${m.body}</p>`}
        <span class="sub">${m.sending ? 'بيتبعت' : h`<time>${new Date(m.at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}</time>`}${!m.sending && (mine || isAdmin()) && h`<button data-act="unsay" data-id="${m.id}">مسح</button>`}</span></li>`;
    }) : h`<li class="empty">لسه مفيش ردود. الكلام هنا بيوصل ${isMine(t) ? 'للإدارة' : t.assignee ? `لـ ${name(t.assignee)} والإدارة` : 'للإدارة'} بس.</li>`}</ol>
    ${composer(t.id, 'الرد', 'اكتب رد')}`;
}
// خانة الكتابة: نفسها في الشغلانة وفي الشات
function composer(place, label, hint) {
  const over = ui.edit || ui.reply, m = over && message(over);
  return h`${!place.startsWith('chat:') && h`<p id="typing" aria-live="polite">${typingText()}</p>`}
    ${m && h`<div class="over"><span><b>${ui.edit ? 'تعديل الرسالة' : `رد على ${m.author === store.me.id ? 'رسالتك' : name(m.author)}`}</b><span>${m.body || m.file?.name}</span></span><button type="button" class="icon-btn" data-act="unreply" aria-label="إلغاء">${icon('x')}</button></div>`}
    ${ui.files.length > 0 && h`<ul class="picked">${chips()}</ul>`}
    ${rec && rec.place === place && h`<div class="recording"><button type="button" class="icon-btn" data-act="rec-drop" aria-label="إلغاء التسجيل">${icon('x')}</button><i></i><span>بيسجل</span><bdi id="rec-time">${mmss((Date.now() - rec.at) / 1000)}</bdi><button type="button" class="btn primary" data-act="rec-done">${icon('check')}تم</button></div>`}
    <form id="say" ${rec && rec.place === place && h`hidden`}><button type="button" class="icon-btn" data-act="rec" aria-label="تسجيل رسالة صوتية">${icon('mic')}</button><button type="button" class="icon-btn" data-act="attach" aria-label="إضافة صور أو ملفات">${icon('clip')}</button><label class="vh" for="draft">${label}</label><textarea id="draft" rows="1" maxlength="2000" placeholder="${hint}">${ui.draft}</textarea><button class="btn primary" aria-label="إرسال">${icon('send')}</button></form>`;
}
// ---------------------------------------------------------------- الرسايل الصوتية: التسجيل بينزل في الخانة تسمعه قبل ما تبعته
let rec = null, starting = false;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, 0)}`;
const player = new Audio(); let playing = '';
const voiceView = (key, d, off) => h`<div class="voice" data-voice="${key}" data-d="${d}"><button type="button" class="icon-btn" data-act="listen" data-id="${key}" ${off && h`disabled`} aria-label="تشغيل الرسالة الصوتية">${icon('play')}</button><input type="range" min="0" max="${d}" step="0.1" value="0" aria-label="مكان التشغيل" ${off && h`disabled`}><bdi>${mmss(d)}</bdi></div>`;
function drawVoice() {
  for (const el of document.querySelectorAll('.voice')) {
    const on = el.dataset.voice === playing, b = el.querySelector('button'), r = el.querySelector('input'), run = on && !player.paused, now = on ? player.currentTime : 0;
    if (el.dataset.run !== String(run)) { el.dataset.run = run; b.innerHTML = icon(run ? 'pause' : 'play'); b.setAttribute('aria-label', run ? 'وقف الرسالة الصوتية' : 'تشغيل الرسالة الصوتية'); }
    if (document.activeElement !== r || run) r.value = now; r.style.setProperty('--at', `${Math.min(100, now / el.dataset.d * 100)}%`); el.querySelector('bdi').textContent = mmss(on && now ? now : el.dataset.d);
  }
}
for (const e of ['timeupdate', 'play', 'pause', 'ended']) player.addEventListener(e, () => { if (e === 'ended') hush(); if (e === 'play') stopVoice(); drawVoice(); });
function hush() { player.pause(); if (player.src.startsWith('blob:')) URL.revokeObjectURL(player.src); player.removeAttribute('src'); playing = ''; drawVoice(); }
async function listen(key) {
  if (playing === key) return player.paused ? player.play() : player.pause();
  hush(); playing = key;
  if (key.startsWith('pick-')) player.src = URL.createObjectURL(ui.files[key.slice(5)].blob);
  else { const { path } = message(key).file; if (!store.url(path)) await store.loadUrls([path]); if (playing !== key) return; if (!store.url(path)) { playing = ''; throw new AppError('الرسالة الصوتية دي مش موجودة.'); } player.src = store.url(path); }
  try { await player.play(); } catch (e) { if (e.name !== 'AbortError') { hush(); throw new AppError('التسجيل ما اشتغلش. جرب تاني.'); } }
}
async function record() {
  if (rec || starting) return;
  if (inCall()) throw new AppError('انت في مكالمة. سجل بعد ما تخلصها.');
  if (ui.files.length >= MAX_FILES) throw new AppError(`أقصى عدد ${MAX_FILES} ملفات في المرة.`);
  const place = ui.job; hush(); stopVoice(); starting = true;
  try {
    const r = await recordVoice(f => {
      clearInterval(rec?.tick); rec = null;
      if (f && store.me) { if (ui.job === place) ui.files.push(f); else { if (!drafts.has(place)) drafts.set(place, { draft: '', files: [] }); drafts.get(place).files.push(f); } }
      if (store.me) render();
    });
    if (ui.job !== place || !store.me) return r.cancel();
    rec = { ...r, place, tick: setInterval(() => { const el = document.getElementById('rec-time'); if (el) el.textContent = mmss((Date.now() - rec.at) / 1000); }, 500) }; render();
  } finally { starting = false; }
}

// ---------------------------------------------------------------- المكالمات: اختار واحد أو كذا حد ورن
const callsKey = () => `gendy-academy-calls-${store.me.id}`;
const missedCount = () => store.data.calls.filter(c => missed(c) && c.at > (localStorage.getItem(callsKey()) || '')).length;
function callState(c) {
  if (missed(c)) return ['bad', 'فاتتك'];
  if (!c.ended_at && Date.now() - new Date(c.at) < 72e5) return ['ok', 'شغالة'];
  if (c.declined.includes(store.me.id)) return ['', 'رفضتها'];
  return c.joined.length ? ['', 'تمت'] : ['', c.declined.length ? 'مش فاضي' : 'محدش رد'];
}
function callsView() {
  const team = store.data.profiles.filter(p => p.active && p.id !== store.me.id), on = team.filter(p => ui.ring.has(p.id)), all = team.length > 1 && on.length === team.length;
  if (store.data.calls[0] && !document.hidden) localStorage.setItem(callsKey(), store.data.calls[0].at);
  return h`<header class="head"><div><h1>المكالمات</h1><p>اختار واحد أو كذا حد، ورن عليهم</p></div></header>
    <section class="panel"><div class="ring-pick">${team.map(p => h`<button data-act="ring-pick" data-id="${p.id}" aria-pressed="${String(ui.ring.has(p.id))}">${face(p)}<span>${p.full_name}<span class="sub">${p.duty || ROLE[p.role]}</span></span>${ui.ring.has(p.id) && icon('check')}</button>`)}</div>
      <div class="actions"><button class="btn primary big" data-act="ring" ${!on.length && h`disabled`}>${icon('phone')}مكالمة صوت</button><button class="btn big" data-act="ring" data-video="1" ${!on.length && h`disabled`}>${icon('video')}مكالمة فيديو</button>${team.length > 1 && h`<button class="btn big" data-act="ring-all">${all ? 'إلغاء الاختيار' : 'اختيار الكل'}</button>`}</div></section>
    <section class="panel"><h2>آخر المكالمات</h2>${store.data.calls.length ? h`<ul class="jobs">${store.data.calls.map(c => { const [k, t] = callState(c), who = [c.caller, ...c.people].filter(x => x !== store.me.id && ix.who[x]?.active);
      return h`<li><div class="job"><span><b>${callNames(c)}</b><span class="sub">${c.caller === store.me.id ? 'انت رنيت' : `${name(c.caller)} رن`}، ${c.video ? 'فيديو' : 'صوت'}، ${when(c.at)}</span></span><span class="state ${k}">${t}</span>${k === 'ok' ? h`<button class="btn" data-act="call-back" data-id="${c.id}">ادخل</button>` : who.length > 0 && h`<button class="icon-btn" data-act="call" data-who="${who.join()}" ${c.video && h`data-video="1"`} aria-label="رن تاني على ${callNames(c)}">${icon(c.video ? 'video' : 'phone')}</button>`}</div></li>`; })}</ul>` : h`<p class="empty">لسه مفيش مكالمات.</p>`}</section>`;
}

// كل شغلانة ليها مسودة لوحدها، فالكلام ما يتبعتش في المكان الغلط
const drafts = new Map();
function enterJob(id) {
  if (ui.job === id) return;
  rec?.stop(); hush();
  if (ui.job) drafts.set(ui.job, { draft: ui.edit ? '' : ui.draft, files: ui.files, reply: ui.reply });
  const was = drafts.get(id) || { draft: '', files: [] };
  if (toldAt) { toldAt = 0; store.typing(false, ui.job); }
  Object.assign(ui, { job: id, draft: was.draft, files: was.files, reply: was.reply || '', edit: '' });
  if (id && (jobOf(id) || id.startsWith('chat:'))) store.openJob(id).then(() => { if (ui.job === id && store.me) { const t = document.getElementById('talk'), end = !t || t.scrollHeight - t.scrollTop - t.clientHeight < 80; render(); if (end) toEnd(); } }, () => {}); else store.open = undefined;
}

// روابط الصور مؤقتة، فبتتجاب من السيرفر وتتحط في مكانها من غير إعادة رسم
const asked = new Set();
async function loadPictures() {
  const need = [...store.data.messages, ...ui.arch.rows].filter(m => (ui.job ? placeOf(m) === ui.job : !m.task) && m.file && kindOf(m.file.type) === 'image' && !store.url(m.file.path) && !asked.has(m.file.path)).map(m => m.file.path);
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
  const body = ui.draft.trim(), files = ui.files, place = ui.job;
  if (ui.edit) return fixMessage(ui.edit, body);
  if (!body && !files.length) return;
  const reply = ui.reply, peer = place.startsWith('chat:') && place !== 'chat:all' ? place.slice(5) : null; hush();
  ui.draft = ''; ui.files = []; ui.reply = ''; tellTyping();
  const here = () => { if (ui.job === place) return ui; if (!drafts.has(place)) drafts.set(place, { draft: '', files: [] }); return drafts.get(place); };
  // الرسالة بتظهر فوراً، ولو ما وصلتش بترجع في الخانة. الكلام بيروح مع أول ملف
  const rows = (files.length ? files : [null]).map((f, i) => ({ id: 'wait-' + crypto.randomUUID(), author: store.me.id, task: place.startsWith('chat:') ? null : place, peer, reply: i ? null : reply || null, body: i ? '' : body, at: new Date().toISOString(), sending: true, f, file: f && { ...f, blob: null, path: '', local: kindOf(f.type) === 'image' ? URL.createObjectURL(f.blob) : '' } }));
  ui.sending.push(...rows); render(); toEnd();
  while (rows.length) {
    const r = rows[0];
    try {
      const saved = await store.sendMessage(r.body, r.f, place, r.reply);
      if (!store.me) return;
      if (store.trial) { if (!store.data.messages.includes(saved)) store.data.messages.push(saved); } else store.keep(saved);
      rows.shift(); ui.sending = ui.sending.filter(x => x !== r); render();
      if (r.file?.local) setTimeout(() => URL.revokeObjectURL(r.file.local), 30000);
    } catch (e) {
      ui.sending = ui.sending.filter(x => !rows.includes(x));
      const box = here();
      if (r.body) box.draft = box.draft ? `${r.body}\n${box.draft}` : r.body;
      box.reply ||= r.reply || ''; box.files = [...rows.map(x => x.f).filter(Boolean), ...box.files]; if (store.me) render();
      throw e;
    }
  }
}
async function fixMessage(id, body) {
  const m = message(id); if (!m) { ui.edit = ''; render(); throw new AppError('الرسالة دي اتمسحت.'); }
  if (!body) throw new AppError('الرسالة فاضية. لو عايز تشيلها امسحها.');
  if (body !== m.body) Object.assign(m, await store.editMessage(id, body));
  ui.edit = ''; ui.draft = ''; render(); document.getElementById('draft')?.focus();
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
  tasks: { t: 'يوم الشغل', i: 'tool', v: dayView }, live: { t: 'المتابعة', i: 'gauge', v: liveView, lead: true }, dashboard: { n: 'متابعة الطلبة', v: dashboardView, lead: true, in: 'live' }, today: { t: 'الأكاديمية', n: 'كشف الحصة', i: 'users', v: todayView },
  students: { n: 'الطلبة', v: studentsView, in: 'today' }, garage: { t: 'الجراج', i: 'car', v: garageView }, money: { t: 'الإدارة', n: 'الحسابات', i: 'wallet', v: moneyView, lead: true }, courses: { n: 'الكورسات', v: coursesView, lead: true, in: 'money' }, carmoney: { n: 'حسابات العربيات', v: carMoneyView, lead: true, in: 'money' }, expenses: { n: 'المصاريف', v: expensesView, lead: true, in: 'money' },
  team: { n: 'الفريق', v: teamView, lead: true, in: 'money' }, log: { n: 'السجل', v: logView, lead: true, in: 'money' },
  parts: { n: 'المخزن', v: partsView, in: 'garage' }, bookings: { n: 'المواعيد', v: bookingsView, in: 'garage', extra: 'bookings' }, tools: { n: 'العدد', v: toolsView, in: 'garage', extra: 'tools' }, files: { n: 'ملفات العربيات', v: filesView, lead: true, in: 'garage' }, times: { n: 'وقت كل عطل', v: timesView, lead: true, in: 'garage' }, student: { v: studentView, in: 'today' }, calls: { n: 'المكالمات', v: callsView }, alerts: { n: 'الإشعارات', v: alertsView }, inbox: { n: 'ردود الشغل', v: inboxView, in: 'chat' }, chat: { n: 'الشات', v: id => chatView(id, chatTabs('chat'), ui.sending) }, enrolls: { n: 'اشتراك جديد', v: () => enrollView(classTabs('enrolls'), trialTag), in: 'today', extra: 'enrolls' }, archive: { n: 'الأرشيف', v: archiveView, in: 'tasks' }, account: { v: accountView },
};
const allowed = r => (!r.lead || isLead()) && (!r.extra || extra(r.extra));
let shown = '';
function render() {
  setTimeout(drawVoice);
  if (!store.me) { shown = ''; app.innerHTML = loginView(); return; }
  if (store.me.must_change) { shown = ''; app.innerHTML = firstPasswordView(); return; }
  index();
  let [, key, id] = location.hash.split('/');
  if (key === 'archive' && !id && lastTalk) return location.replace(`#/${lastTalk}`);
  if (key === 'chat' && id && !isChat(`chat:${id}`)) id = undefined;
  if (!ROUTES[key] || !allowed(ROUTES[key])) [key, id] = ['tasks'];
  const at = key + (id || ''), same = at === shown, f = document.activeElement;
  const keep = same && f?.id && app.contains(f) ? { id: f.id, pos: f.type === 'search' || f.id === 'draft' ? f.selectionStart : null } : null;
  const nav = Object.entries(ROUTES).filter(([, r]) => r.t && allowed(r));
  const cur = ROUTES[key].in || key;
  const jobOpen = key === 'tasks' && jobOf(id) ? id : ''; const talkOpen = key === 'chat' && id ? `chat:${id}` : ''; enterJob(jobOpen || talkOpen); markSeen(jobOpen); if (key === 'tasks') markJobsSeen();
  if (key === 'alerts') { if (!same) ui.since = alertsSeen(); if (!document.hidden) localStorage.setItem(alertsKey(), Date.now()); }
  const bells = key === 'alerts' ? 0 : (since => alertsOf().filter(x => x.at > since).length)(alertsSeen()), seen = reads(), letters = store.data.tasks.filter(t => newReply(t, seen)).length + chatNews();
  const top = (k, i, t, n, more) => h`<a class="icon-btn ring-link" href="#/${k}" aria-label="${t}${n > 0 ? `، ${n} ${more}` : ''}" title="${t}" ${cur === k && h`aria-current="page"`}>${icon(i)}${n > 0 && h`<span class="news" aria-hidden="true">${n > 99 ? 99 : n}</span>`}</a>`;
  const news = { tasks: [waiting(), 'حاجات مستنياك في يوم الشغل'] }, talk = document.getElementById('talk'), up = same && talk && talk.scrollHeight - talk.scrollTop - talk.clientHeight > 80 ? talk.scrollTop : null;
  app.innerHTML = h`<div class="shell">
    <header class="top">
      <div class="who"><a class="me" href="#/account" aria-label="حسابي، ${store.me.full_name}" title="${store.me.full_name}" ${key === 'account' && h`aria-current="page"`}>${store.me.avatar ? face(store.me) : icon('user')}<span>${store.me.full_name}</span></a>
      ${top('alerts', 'bell', 'الإشعارات', bells, 'جديد')}${top('chat', 'chat', 'الشات', letters, 'رسايل جديدة')}${top('calls', 'phone', 'المكالمات', missedCount(), 'مكالمات فاتتك')}</div>
      <nav aria-label="الأقسام">${nav.map(([k, r]) => h`<a href="#/${k}" ${k === cur && h`aria-current="page"`}>${icon(r.i)}<span>${r.t}</span>${news[k]?.[0] > 0 && h`<span class="news">${news[k][0]}<span class="vh"> ${news[k][1]}</span></span>`}</a>`)}</nav>
      <a class="brand" href="#/">${LOGO}</a></header>
    <main id="main" tabindex="-1">${needsUpdate && updateView()}${oldApp() && !talkOpen && appBar()}${ROUTES[key].v(id)}${store.trial && h`<p class="trial">نسخة تجريبية: الأسامي وهمية والتسجيل محفوظ على الجهاز ده بس.</p>`}</main></div>`;
  document.title = `${talkOpen ? chatName(talkOpen) : key === 'student' ? ix.st[id]?.name || 'الطلبة' : jobOpen ? jobOf(id).title : key === 'garage' && carOf(id) ? carName(carOf(id)) : ROUTES[key].n || ROUTES[key].t || 'حسابي'}، أكاديمية الجندي`;
  if (keep) { const el = document.getElementById(keep.id); el?.focus({ preventScroll: true }); if (keep.pos != null) el?.setSelectionRange(keep.pos, keep.pos); }
  const box = document.getElementById('talk'); if (box) { box.scrollTop = up ?? box.scrollHeight; loadPictures(); }
  app.classList.toggle('talking', !!talkOpen); app.classList.toggle('in-chat', key === 'chat');
  if (!same) { if (shown) document.getElementById('main').focus({ preventScroll: true }); scrollTo(0, 0); }
  shown = at; setTimeout(() => markChats(ui.job));
  watchSpots(key === 'live' && isLead()); if (key === 'live') { showSpots(); if (!same) loadSpots(); }
  if (!same && key === 'archive') dig();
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

const kindField = v => choose('نوع الطالب', 'kind', Object.entries(KINDS).map(([k, t]) => [k, `${t}، ${k === 'uni' ? '8 محاضرات' : '16 محاضرة'}`]), v);
function studentDialog(s) {
  const options = trainers().filter(t => t.active || t.id === s?.trainer_id), start = s?.start_date || today();
  let warned = '';
  dialog({
    title: s ? 'تعديل بيانات الطالب' : 'إضافة طالب للمتابعة', ok: s ? 'حفظ التعديل' : 'إضافة الطالب',
    body: h`${field('اسم الطالب', 'name', { value: s?.name, attrs: 'required maxlength="120" autocomplete="off"' })}
      ${field('رقم التليفون', 'phone', { value: s?.phone, type: 'tel', attrs: 'required inputmode="tel" autocomplete="off" dir="ltr"' })}
      ${kindField(s && (s.kind || 'normal'))}
      ${people('مع أنهي مدرب؟', 'trainer_id', options, s ? s.trainer_id || '' : store.me.role === 'trainer' ? store.me.id : '', 'من غير مدرب')}
      ${quick(s ? 'بدأ إمتى؟' : 'هيبدأ إمتى؟', 'start_date', s ? [[start, fullDate(start)]] : [0, 1].map(n => addDays(today(), n)).map(x => [x, dayText(x)]), start, 'يوم تاني', field('تاريخ البداية', 'start_date', { value: start, type: 'date', hint: 'مواعيد الحصص وتاريخ النهاية بيتحسبوا من هنا.' }))}
      ${!s && field('حضر كام محاضرة قبل كده؟', 'came', { type: 'number', attrs: 'min="0" max="16" inputmode="numeric" placeholder="0"', hint: 'لو لسه هيبدأ سيبها فاضية. ولو بدأ قبل كده، المحاضرات هتتسجل حضور وتقدر تعدلها من صفحته.' })}
      ${s && choose('الحالة', 'status', Object.entries(STATUS), s.status)}
      ${moreFields(s?.notes, 'ملاحظات، اختياري', area('ملاحظات', 'notes', s?.notes || '', 2000))}`,
    async submit(v) {
      const { came: typed, ...rest } = v, came = Math.floor(+(typed || 0)), row = { ...rest, name: v.name.trim().replace(/\s+/g, ' '), phone: cleanPhone(v.phone), trainer_id: v.trainer_id || null, notes: v.notes.trim() };
      if (row.name.length < 3) return { field: 'name', text: 'اكتب اسم الطالب.' };
      if (!/^\+?\d{8,15}$/.test(row.phone)) return { field: 'phone', text: 'الرقم مش مظبوط. مثال: 01012345678' };
      if (!/^\d{4}-\d\d-\d\d$/.test(row.start_date)) return { field: 'start_date', text: 'اختار تاريخ البداية.' };
      if (!row.kind) throw new AppError('اختار نوع الطالب، عشان عدد المحاضرات يتحسب صح.');
      if (s && isUni(row) && Object.keys(ix.marks[s.id] || {}).some(k => !slotsOf(row).includes(+k))) throw new AppError('الطالب ده متسجل له حصص أكتر من الـ 8 محاضرات، فمش هينفع يبقى جامعي.');
      const twin = store.data.students.find(x => x.id !== s?.id && x.phone === row.phone);
      if (twin && warned !== row.phone) { warned = row.phone; return { field: 'phone', text: `الرقم ده متسجل باسم ${twin.name}. لو طالب تاني فعلاً، دوس حفظ مرة كمان.` }; }
      // حضر قبل كده: لو تاريخ البداية ما يكفيش عدد المحاضرات، بنرجع بيه لأول محاضرة حضرها
      let past = [];
      if (!s && typed) {
        const most = isUni(row) ? 8 : 16, gone = () => slotsOf(row).filter(k => slotDate(row, k) >= row.start_date && slotDate(row, k) < today());
        if (!(came >= 0 && came <= most)) return { field: 'came', text: `اكتب رقم من 0 لـ ${most}.` };
        if (gone().length < came) { let d = today(); for (let i = 0; i < came; i++) d = prevSession(d); if (!isUni(row) && came === 16 && toDate(d).getDay() === 2) d = prevSession(d); row.start_date = d; }
        past = gone().slice(0, came);
      }
      const saved = s ? await store.editStudent(s.id, row) : await store.addStudent(row);
      if (past.length) try { await store.saveMarks(past.map(slot => ({ student_id: saved.id, slot, status: 'present', held_on: slotDate(row, slot), note: '' }))); } catch { toast('الطالب اتضاف، بس المحاضرات القديمة ما اتسجلتش. سجلها من صفحته.', { bad: true }); past = null; }
      await store.reload();
      if (s) render(); else location.hash = `#/student/${saved.id}`;
      if (past) toast(s ? 'التعديل اتحفظ' : past.length ? `${row.name} اتضاف، ومتسجل له ${sessionsCount(past.length)}` : `${row.name} اتضاف`);
    },
  });
}

function pinDialog(s, slot) {
  const m = ix.marks[s.id]?.[slot], d = slotDate(s, slot);
  dialog({
    title: `${isUni(s) ? `محاضرة ${lectureNo(s, slot)}` : `الأسبوع ${WEEKS[slot >> 1]}`}، ${fullDate(d)}`, ok: 'حفظ الحصة',
    body: h`<fieldset class="field"><legend>الحضور</legend><div class="choices">${Object.entries(MARK).map(([k, t]) => h`<label class="${k}"><input type="radio" name="status" value="${k}" ${m?.status === k && h`checked`}><span>${icon(GLYPH[k])}${t}</span></label>`)}</div></fieldset>
      ${quick('اتعملت إمتى؟', 'held_on', [[d, 'في ميعادها']], m?.held_on || d, 'اتعوضت يوم تاني', field('اتعملت يوم', 'held_on', { value: m?.held_on || d, type: 'date', attrs: `max="${today()}"` }))}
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
      ${choose('الدور', 'role', [['trainer', 'مدرب'], ['supervisor', 'مشرف، بيشوف ويسجل كل حاجة']], 'trainer')}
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
  const head = ['الاسم', 'النوع', 'التليفون', 'البداية', 'النهاية', 'المدرب', 'الحالة', 'حضر', 'غاب', 'بعذر', 'من غير تسجيل', 'مراحل متقنة', 'من', ...Array.from({ length: SLOTS }, (_, i) => `أسبوع ${(i >> 1) + 1} ${i % 2 ? 'ثلاثاء' : 'سبت'}`), 'ملاحظات'];
  const rows = store.data.students.map(s => { const x = ix.sum[s.id]; return [s.name, KINDS[s.kind] || KINDS.normal, `${s.phone}\u200e`, s.start_date, endDate(s), name(s.trainer_id), STATUS[s.status], x.present, x.absent, x.excused, x.missing, x.mastered, LEAVES.length, ...x.states.map(k => MARK[k] || ''), s.notes]; });
  download(`طلبة أكاديمية الجندي ${today()}.csv`, [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'));
}

const message = id => [...store.data.messages, ...ui.arch.rows].find(m => m.id === id);
const ACTIONS = {
  trial: d => { store.enter(d.role); location.hash = '#/'; render(); },
  async logout() { await stopPlace().catch(() => {}); await dropDevice(); watchSpots(false); spots = []; hangUp(); rec?.cancel(); hush(); await store.logout(); Object.assign(ui, fresh()); drafts.clear(); told.clear(); location.hash = ''; render(); },
  mark: d => { const s = ix.st[d.id], slot = +d.slot; return setMark(s, slot, ix.marks[s.id]?.[slot]?.status === d.status ? null : { status: d.status }); },
  level: d => setLevel(ix.st[d.id], d.stage, +d.level),
  pin: d => pinDialog(ix.st[d.id], +d.slot),
  date: d => { ui.date = d.to; render(); }, watching: () => { ui.show = 'watch'; location.hash = '#/students'; }, mine: d => { ui.mine = d.v === 'true'; render(); }, show: d => { ui.show = d.v; ui.q = ''; render(); },
  add: () => studentDialog(), edit: d => studentDialog(ix.st[d.id]), print: () => window.ElgendyPhone ? window.ElgendyPhone.post('print\n\n') : print(), export: exportSheet, 'add-trainer': trainerDialog,
  async finish(d) { await store.editStudent(d.id, { status: 'done' }); await store.reload(); render(); toast(`${ix.st[d.id].name} أنهى التدريب`); },
  async receive(d) { const at = new Date().toISOString(); for (const id of d.ids.split(',')) await store.saveTask(id, { seen_at: at }); await store.reload(); render(); toast('تمام، الإدارة عرفت إنك استلمت'); },
  job: d => jobDialog(d.id && jobOf(d.id), { who: d.who, car: d.car, title: d.car && `إصلاح ${carName(carOf(d.car))}` }), 'finish-job': d => finishDialog(jobOf(d.id)), ask: d => askDialog(d.id && jobOf(d.id)), resume: d => setJob(d.id, { status: 'todo' }, 'رجعت في شغل النهارده'),
  async 'start-job'(d) { const t = jobOf(d.id); await store.saveTask(t.id, { status: 'doing' }); await store.reload(); render(); toast(`بدأت ${t.title}`, { undo: () => setJob(t.id, { status: 'todo' }, 'رجعت زي ما كانت', false) }); },
  'place-precise': () => window.ElgendyPhone.post('precise\n\n'), 'new-app'() { window.ElgendyPhone.post('update\n\n'); toast('التحديث بينزل. التطبيق هيقفل لحظة، افتحه تاني بعدها'); }, 'push-again'() { startedAt = Date.now(); askDevice('new'); render(); },
  'ring-allow': () => window.ElgendyPhone.post('awake\n\n'), 'ring-auto': () => window.ElgendyPhone.post('autostart\n\n'), 'ring-done'() { localStorage.setItem(AUTO, '1'); render(); },
  async 'place-on'() { if (!canShare()) return; localStorage.setItem(placeKey(), '1'); startPlace(); render(); }, async 'place-off'() { await stopPlace(); render(); toast('مكانك مش ظاهر لحد دلوقتي'); },
  'see-place'(d) { const p = spots.find(s => s.who === d.id); if (p) { goTo(p); showSpots(); } }, 'all-places'() { fitAll(); showSpots(); },
  async 'clock-in'() { await store.clock(true); await store.reload(); render(); toast('حضورك اتسجل'); setTimeout(askPlace, 400); },
  'clock-out': () => dialog({ title: 'تسجيل الانصراف؟', ok: 'انصراف', body: h`<p>الوقت هيتسجل دلوقتي.${store.data.tasks.some(t => isMine(t) && t.status === 'doing') && ' والشغلانة اللي مفتوحة معاك هترجع في الدور لحد ما ترجع تبدأها.'}</p>`, async submit() { await store.clock(false); endPlace(); await store.reload(); render(); toast('انصرافك اتسجل'); } }),
  extra: async d => { const on = !extra(d.k); await store.setExtra(d.k, on); await store.reload(); render(); toast(on ? `${EXTRA[d.k][0]} اتفتحت للكل` : `${EXTRA[d.k][0]} اتقفلت`); },
  booking: d => bookingDialog(store.data.bookings.find(b => b.id === d.id)), 'booking-came': d => carDialog(null, store.data.bookings.find(b => b.id === d.id)), 'booking-missed': d => bookingMissed(d.id), quote: d => quoteDialog(carOf(d.id)), tool: d => toolDialog(store.data.tools.find(x => x.id === d.id)),
  followed: d => followDialog(carOf(d.id)), 'car-ready': d => carReady(d.id), 'car-link': d => carLink(d.id),
  'new-part': () => partDialog(), part: d => partHistory(partOf(d.id)), 'take-part': d => moveDialog(partOf(d.id), -1), 'stock-part': d => moveDialog(partOf(d.id), 1), 'use-part': d => moveDialog(null, -1, d.job),
  ...CHAT_ACTIONS, ...ENROLL_ACTIONS, ...MONEY_ACTIONS, ...FILE_ACTIONS, 'drop-ask': d => setJob(d.id, { status: 'done', report: 'الطلب اتلغى' }, 'الطلب اتلغى', false), unreply: () => { if (ui.edit) ui.draft = ''; ui.reply = ui.edit = ''; render(); document.getElementById('draft')?.focus(); },
  'got-answer': d => setJob(d.id, { status: 'done', report: `رد الإدارة: ${jobOf(d.id).answer}` }, 'اتقفل الطلب'), answer: d => answer(d.id, d.v), 'answer-text': d => answerDialog(jobOf(d.id)), notice: noticeDialog,
  'update-app': () => { setTimeout(() => { ui.updating = true; render(); }, 300); },
  async ack(d) { await store.ackNotice(d.id); store.data.acks.push({ message: d.id, who: store.me.id }); render(); }, roll: d => { ui.date = d.day; },
  car: d => carDialog(d.id && carOf(d.id)), 'car-out': d => carOut(d.id), 'car-make': d => { ui.make = d.id; ui.oldCars = false; render(); document.getElementById(`mk-${d.id}`)?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, 'old-cars': () => { ui.oldCars = true; render(); },
  'car-remove'(d) { const c = carOf(d.id); dialog({ title: `مسح ملف ${carName(c)}؟`, ok: 'مسح الملف', danger: true, body: h`<p>بيانات العربية والأعطال والإصلاحات هتتمسح نهائي. شغل الفريق اللي كان عليها هيفضل موجود${store.data.carFiles.some(f => f.car === c.id) && '، وملفاتها الأصلية والمتعدلة هتفضل في قسم الملفات'}.</p>`, async submit() { await store.deleteCar(c.id); await store.reload(); location.hash = '#/garage'; toast('ملف العربية اتمسح'); } }); },
  expense: d => expenseDialog(store.data.expenses.find(e => e.id === d.id)), month: d => { ui.month = moveMonth(ui.month, +d.by); render(); }, 'export-spend': exportSpend, duty: d => dutyDialog(ix.who[d.id]),
  attach: () => pickFiles('', true).then(addFiles), unpick: d => { hush(); ui.files.splice(+d.i, 1); render(); }, view: d => viewFile(message(d.id)), 'save-file': d => saveFile(message(d.id)),
  rec: record, 'rec-done': () => rec?.stop(), 'rec-drop': () => rec?.cancel(), listen: d => listen(d.id),
  'ring-pick': d => { ui.ring.has(d.id) ? ui.ring.delete(d.id) : ui.ring.add(d.id); render(); }, 'ring-all': () => { const team = store.data.profiles.filter(p => p.active && p.id !== store.me.id); ui.ring = new Set(team.every(p => ui.ring.has(p.id)) ? [] : team.map(p => p.id)); render(); },
  ring: d => { hush(); return call([...ui.ring].filter(id => ix.who[id]?.active), !!d.video); }, call: d => { hush(); return call(d.who.split(','), !!d.video); }, 'call-back': d => rejoin(store.data.calls.find(c => c.id === d.id)),
  'try-notify': tryNotify, sound: () => { setSound(!soundOn()); render(); toast(soundOn() ? 'التنبيه بالكلام اشتغل' : 'التنبيه بالكلام اتقفل'); },
  async 'try-voice'() { const ids = store.data.profiles.filter(p => p.id !== store.me.id).map(p => `call-${p.id}`); if (!await tryVoice([`job-${store.me.id}`, ...ids])) throw new AppError('التسجيلات لسه مش موجودة، أو النت مقطوع.'); },
  async notify() { await askNotify(); render(); }, photo: changePhoto, async 'no-photo'() { await store.setAvatar(''); await store.reload(); render(); toast('الصورة اتشالت'); },
  unsay: d => dialog({ title: 'مسح الرسالة؟', ok: 'مسح', danger: true, body: h`<p>${message(d.id)?.peer ? 'هتتمسح من عندكم انتو الاتنين' : 'هتتمسح من عند الفريق كله'} ومش هترجع.</p>`, async submit() { await store.deleteMessage(message(d.id)); store.data.messages = store.data.messages.filter(m => m.id !== d.id); render(); } }),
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
  forgot: () => dialog({ title: 'نسيت كلمة السر', ok: 'ابعت الطلب', body: h`<p>هيوصل طلب للإدارة، وهيبعتولك كلمة سر مؤقتة تدخل بيها وتختار واحدة جديدة.</p>${field('اسم الدخول', 'username', { value: document.getElementById('f-username')?.value.trim() || '', attrs: 'required maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr"' })}`,
    async submit(v) { if (!v.username.trim()) return { field: 'username', text: 'اكتب اسم الدخول.' }; await store.forgot(v.username); toast('الطلب اتبعت. لو الاسم مظبوط الإدارة هترد عليك.'); } }),
  password: () => dialog({ title: 'تغيير كلمة السر', ok: 'حفظ كلمة السر', body: passwordFields(), async submit(v) { const bad = passwordProblem(v); if (bad) return bad; await store.changePassword(v.password); toast('كلمة السر اتغيرت'); } }),
};
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  try { await ACTIONS[b.dataset.act](b.dataset); } catch (ex) { toast(ex.message, { bad: true }); }
});
app.addEventListener('keydown', e => { if (e.target.id === 'draft' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); e.target.form.requestSubmit(); } });
app.addEventListener('contextmenu', e => { const m = e.target.closest('.chat-page .msg'), b = m?.querySelector('.more-btn'); if (b && !e.target.closest('a, img') && !String(getSelection())) { e.preventDefault(); b.click(); } });
app.addEventListener('paste', e => { const list = [...e.clipboardData.files]; if (e.target.id === 'draft' && list.length) { e.preventDefault(); addFiles(list).catch(ex => toast(ex.message, { bad: true })); } });
app.addEventListener('input', e => { const vo = e.target.closest('.voice'); if (vo && vo.dataset.voice === playing) player.currentTime = +e.target.value; if (e.target.id === 'draft') { ui.draft = e.target.value; tellTyping(); } if (e.target.id === 'chatq') search(e.target.value); if (e.target.id === 'arch-find') dig({ find: e.target.value }); if (e.target.id === 'carq') { ui.car = e.target.value; document.getElementById('cars').innerHTML = carsList(); } if (e.target.id === 'fileq') { ui.file = e.target.value; document.getElementById('files').innerHTML = filesList(); } if (e.target.id === 'partq') { ui.part = e.target.value; document.getElementById('parts').innerHTML = partsList(); } if (e.target.id === 'q') { ui.q = e.target.value; document.getElementById('list').innerHTML = studentsList(); } });
app.addEventListener('change', e => { if (e.target.id === 'arch-who') dig({ who: e.target.value }); if (e.target.id === 'arch-day') dig({ day: e.target.value }); if (e.target.id === 'by') { ui.trainer = e.target.value; render(); } if (e.target.id === 'by-kind') { ui.sort = e.target.value; render(); } });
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
setupSpeak({ busy: () => onPhone() || !!rec || starting || !player.paused });
setupFiles({ ui, garageTabs, name, when, carName, carOf, isAdmin, render: () => render() });
setupMoney({ ui, tabs, manageTabs, monthStep, monthName, moveMonth, money, hero, name, carName, carOf, jobOf, quick, choose, select, moreFields, dayText, shortDate, digits, cell, render: () => render() });
setupChat({ face, fileView, render: () => render(), place: () => ui.job.startsWith('chat:') ? ui.job : '', typers: place => [...typers].filter(([, t]) => t.task === place).map(([id]) => id), composer: p => composer(p, 'الرسالة', 'اكتب رسالة'), unsay: id => ACTIONS.unsay({ id }), live: id => isLead() && ix.who[id]?.active && ix.who[id].role !== 'admin' ? liveOf(ix.who[id]) : null,
  toJob: m => { const text = m.body.trim().replace(/\s+/g, ' '), long = text.length > 120; jobDialog(null, { keep: true, title: long ? '' : text, notes: long ? m.body : '', who: ix.who[m.author]?.role === 'trainer' ? m.author : '' }); },
  reply: m => { ui.edit = ''; ui.reply = m.id; render(); document.getElementById('draft')?.focus(); }, edit: m => { ui.reply = ''; ui.edit = m.id; ui.draft = m.body; render(); const el = document.getElementById('draft'); el?.focus(); el?.setSelectionRange(m.body.length, m.body.length); } });
setupEnroll({ kindField: () => kindField(), render: () => render(), name, when, people, quick, moreFields, dayText, on: () => extra('enrolls'), active: id => !!ix.who[id]?.active });
setupCalls({ face, changed: () => refreshSoon() });
let pending;
async function refresh() {
  if (!store.me) return;
  try { await store.reload(); announce(); lateCheck(); render(); syncCalls(); morning(); } catch { /* الشبكة مقطوعة: الشاشة تفضل زي ما هي */ }
}
// والصفحة متصغرة المتصفح بيأخر التوقيت، فبنحدث على طول
const refreshSoon = () => { clearTimeout(pending); if (document.hidden) refresh(); else pending = setTimeout(refresh, 600); };
// رسالة أو علامة قراية: الشاشة بتترسم من غير تحميل
let touch;
const touched = table => { clearTimeout(touch); const go = () => { if (!store.me) return; if (table === 'messages' || !document.getElementById('talk')) announce(); render(); }; if (document.hidden) go(); else touch = setTimeout(go, 60); };
// متصل: البرنامج قدامه. ولو راح لبرنامج تاني بنستنى دقيقة قبل ما نقول إنه خرج
let away;
function presence() { clearTimeout(away); if (!store.me || store.me.must_change) return; if (!document.hidden && document.hasFocus()) store.here(true).catch(() => {}); else away = setTimeout(() => store.here(false).catch(() => {}), document.hidden ? 5000 : 60000); }
for (const e of ['focus', 'blur']) addEventListener(e, () => { presence(); if (e === 'focus' && store.me) markChats(ui.job); });
document.addEventListener('visibilitychange', presence);
addEventListener('pagehide', () => { store.here(false).catch(() => {}); }); addEventListener('pageshow', e => e.persisted && presence());
setInterval(() => store.stillHere?.(), 120000);
// تطبيق الأندرويد من نسخة 5: الموبايل بيسجل نفسه عشان الرسالة والرنة يوصلوا وهو مقفول
let device = '';
const askDevice = (fresh = '') => { if (window.ElgendyPhone?.version() >= 5 && store.saveDevice && store.me) window.ElgendyPhone.post(`device\n${store.me.id}\n${fresh}`); };
window.elgendyDevice = async (token, key, secret) => { if (!store.me || !store.saveDevice) return; device = token; try { if (await store.saveDevice(token, key, secret) === false) askDevice('new'); } catch { /* مع أول فتح تاني */ } };
async function dropDevice() { if (!(window.ElgendyPhone?.version() >= 5)) return; window.ElgendyPhone.post('device\n\n'); if (device) await store.dropDevice(device).catch(() => {}); device = ''; }
addEventListener('push', refreshSoon);
function start() { startedAt = Date.now(); askDevice(); checkApp(); if (canShare() && localStorage.getItem(placeKey())) startPlace(); store.watch(refreshSoon, onTyping, touched, on => { setOnline(on); drawStatus(); })?.catch(() => {}); presence(); render(); announce(); lateCheck(); dailyReport(); syncCalls(); morning(); }
setInterval(() => { dailyReport(); lateCheck(); if (store.me) { remind(!!myShift()); morning(); } }, 60000);
setInterval(loadSpots, 15000);
// لو واقف مكانه، بنأكد إنه لسه مشارك كل دقيقة طول ما البرنامج مفتوح قدامه
setInterval(() => {
  if (placeWatch == null) return;
  if (document.hidden && offHours()) return void stopPlace().catch(() => {}).finally(render);
  // القراية سكتت: بنطلبها من الموبايل من جديد
  if (phonePlace() && Date.now() - Math.max(lastSpot?.at || 0, askedAt) > 45000) { askedAt = Date.now(); window.ElgendyPhone.post('place\n1\n'); }
  if (Date.now() - placeAt > 25000 && (phonePlace() ? Date.now() - lastSpot?.at < 10000 : !document.hidden)) sendPlace(true);
}, 15000);
setInterval(() => { for (const el of document.querySelectorAll('[data-since]')) el.textContent = ageText(el.dataset.since); }, 20000);

// الموقع اتحدث والصفحة مفتوحة: بتتجدد لوحدها لما محدش يكون شغال عليها
let site, stale = false;
const busy = () => inCall() || rec || ui.draft || ui.files.length || document.querySelector('dialog[open]') || (document.hasFocus() && !document.hidden);
async function checkSite() {
  if (!stale) try { const r = await fetch('version.txt', { cache: 'no-store' }); if (!r.ok) return; const v = await r.text(); site ??= v; stale = v !== site; } catch { return; }
  if (stale && !busy()) location.reload();
}
checkSite(); setInterval(checkSite, 300000); setInterval(checkApp, 1800000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshSoon());

try { await store.init(); store.me ? start() : render(); } catch (e) {
  app.innerHTML = h`<div class="boot"><p>${e.message}</p><button class="btn primary" id="retry">إعادة المحاولة</button></div>`;
  document.getElementById('retry').onclick = () => location.reload();
}
navigator.serviceWorker?.addEventListener('message', e => { if (/^(calls|archive|live|parts|alerts|inbox|garage|enrolls|(tasks|chat)(\/[\w-]+)?)$/.test(e.data?.open)) location.hash = `#/${e.data.open}`; });
if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
