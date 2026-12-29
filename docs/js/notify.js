// إشعارات يوم الشغل: في برنامج ويندوز من الجهاز نفسه، وفي المتصفح بعد ما صاحب الحساب يوافق
import { store } from './store.js';
import { kindOf } from './media.js';
import { callNames, missed } from './calls.js';
import { speak } from './speak.js';
import { ALL, chatName, isChat, placeOf } from './chat.js';
import { WORK, addDays, fullDate, iso, today } from './plan.js';

const phone = window.ElgendyPhone; // تطبيق الأندرويد
const desktop = window.elgendyDesktop ? window.chrome?.webview : null;
const oldApp = !desktop && !!window.chrome?.webview; // برنامج ويندوز قبل ما الإشعارات تتضاف
// نسخة ويندوز من قبل التحديث التلقائي: محتاجة تتحدث باليد آخر مرة
export const needsUpdate = !!window.chrome?.webview && !window.elgendyVersion;
const browser = 'Notification' in window && 'serviceWorker' in navigator;
// old برنامج قديم، on شغالة، ask محتاجة موافقة، off مقفولة من المتصفح، none مش مدعومة
export const notifyState = () => desktop || phone ? 'on' : oldApp ? 'old' : !browser ? 'none' : { granted: 'on', denied: 'off' }[Notification.permission] || 'ask';
export const askNotify = () => Notification.requestPermission();

// برنامج ويندوز بيعرف يفتح تلات أماكن بس، فالشات بيعدي من على archive والصفحة بتكمل لحد المحادثة
export let lastTalk = '';
async function show(to, title, body) {
  if (to.startsWith('chat/')) { lastTalk = to; if (desktop) to = 'archive'; }
  if (phone) return phone.post([to, title, body].map(t => t.replace(/\s+/g, ' ')).join('\n'));
  if (desktop) return desktop.postMessage(`${window.elgendyDesktop === 2 && /^(calls|archive)/.test(to) ? to.split('/')[0] : 'tasks'}\n${title}\n${body.replace(/\s+/g, ' ')}`);
  if (notifyState() !== 'on') return;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(title, { body, tag: to, renotify: true, icon: 'assets/icon-192.png', lang: 'ar', dir: 'rtl', data: to });
}

// الرنة: برنامج ويندوز الجديد بيطلع قدامك، والقديم بيكتفي بالإشعار
export async function callAlert(title, body) {
  try {
    if (phone) return phone.post(title ? `call\n${title}\n${body}` : 'hush\n\n');
    if (desktop) { if (title) { if (!document.hasFocus()) desktop.postMessage(`tasks\n${title}\n${body}`); desktop.postMessage('call\n\n'); } return; }
    if (notifyState() !== 'on') return;
    const reg = await navigator.serviceWorker.ready;
    if (!title) return (await reg.getNotifications({ tag: 'call' })).forEach(n => n.close());
    if (!document.hasFocus()) await reg.showNotification(title, { body, tag: 'call', renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 300], icon: 'assets/icon-192.png', lang: 'ar', dir: 'rtl', data: 'calls' });
  } catch { /* الرنة نفسها شغالة */ }
}
export const tryNotify = () => show('tasks', 'الإشعارات شغالة', 'هيوصلك زي ده لما ينزل لك شغل أو ييجي رد أو إعلان.');

// نزلت له ولسه ما قالش «استلمت»
export const unreceived = t => !!store.me && t.assignee === store.me.id && t.created_by !== store.me.id && t.status === 'todo' && t.day <= today() && !t.seen_at && !t.started_at && !t.worked && !t.answer;
// تنبيه بالصوت كل 10 دقايق في وقت شغله، لحد ما يستلم
const AGAIN = 600000, againKey = () => `gendy-academy-again-${store.me.id}`;
export function remind(here) {
  const list = store.me.must_change ? [] : store.data.tasks.filter(unreceived), last = +localStorage.getItem(againKey());
  if (!list.length) return localStorage.removeItem(againKey());
  if (!last) return localStorage.setItem(againKey(), Date.now());
  if (!here || Date.now() - last < AGAIN) return;
  localStorage.setItem(againKey(), Date.now());
  speak([`job-${store.me.id}`]);
  show(list.length > 1 ? 'tasks' : `tasks/${list[0].id}`, list.length > 1 ? `${list.length} شغلانات لسه ما استلمتهاش` : 'شغل لسه ما استلمتوش', list.map(t => t.title).join('، ')).catch(() => {});
}

// الصبح في يوم شغل ولسه ما سجلش حضوره: إشعار واحد في اليوم الساعة 9 لو البرنامج مش قدامه
export function remindArrive(late) {
  const key = `gendy-academy-morning-${store.me.id}`; if (!late || document.hasFocus() || new Date().getHours() < WORK.from || localStorage.getItem(key) === today()) return;
  localStorage.setItem(key, today()); speak([]); show('tasks', 'أهلاً بك في يوم جديد', 'متنساش تسجل حضورك.').catch(() => {});
}

export const needsFollow = c => c.delivered_on && c.follow_on && c.follow_on <= today() && !c.followed_at;
export const isLow = p => p.qty <= p.low;

// المتأخر: عدى يومه، أو عدى آخر ميعاد، أو ميعاده فات بنص ساعة ولسه ما بدأش
export function lateBy(t, now = new Date()) {
  if (t.status === 'done' || t.status === 'blocked') return '';
  if (t.due && t.due < iso(now)) return 'due';
  if (t.day < iso(now)) return 'day';
  if (t.day > iso(now) || !t.hour || t.status === 'doing') return '';
  const [hh, mm] = t.hour.split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() >= hh * 60 + mm + 30 ? 'hour' : '';
}
// كل تأخير بيتبلغ عنه مرة واحدة: لصاحب الشغل وللإدارة. والمترحل بيستنى لحد 9 الصبح
export function lateCheck() {
  const me = store.me, now = new Date();
  if (!me || me.must_change) return;
  const key = `gendy-academy-late-${me.id}`, lead = me.role !== 'trainer';
  const list = store.data.tasks.filter(t => lead || t.assignee === me.id).map(t => [t, lateBy(t, now)]).filter(([, why]) => why && (why === 'hour' || now.getHours() >= 9)), tag = ([t, why]) => `${t.id} ${why} ${why === 'due' ? t.due : t.day}`;
  let was; try { was = JSON.parse(localStorage.getItem(key)); } catch { /* أول مرة */ }
  // قبل 9 بنسيب اللي اتبلغ عنه قبل كده زي ما هو
  const back = lead && now.getHours() >= 9 ? store.data.cars.filter(needsFollow) : [], mark = c => `${c.id} follow ${c.follow_on}`;
  const all = [...list.map(tag), ...back.map(mark)], kept = now.getHours() < 9 && was ? was.filter(x => !all.includes(x)) : [];
  localStorage.setItem(key, JSON.stringify([...all, ...kept]));
  const calls = was ? back.filter(c => !was.includes(mark(c))) : [], news = was ? list.filter(x => !was.includes(tag(x))) : [];
  if (calls.length) show('garage', 'ميعاد متابعة بعد الإصلاح', `كلموا صاحب ${calls.map(c => [c.make, c.model].join(' ').trim()).join('، و')} واطمنوا على العربية`).catch(() => {});
  if (!news.length) return;
  const who = t => store.data.profiles.find(p => p.id === t.assignee)?.full_name || 'لسه ما اتحددش لمين', [[t, why]] = news;
  if (news.length > 1) return show(lead ? 'live' : 'tasks', `${news.length} شغلانات متأخرة`, news.map(([x]) => x.title).join('، ')).catch(() => {});
  show(`tasks/${t.id}`, `متأخر: ${t.title}`, [lead && t.assignee !== me.id && who(t), { hour: 'ميعادها فات ولسه ما بدأتش', day: `مترحلة من ${fullDate(t.day)}`, due: `آخر ميعاد كان ${fullDate(t.due || t.day)}` }[why]].filter(Boolean).join('، ')).catch(() => {});
}

const text = m => m.body || (m.file.d && 'بعت رسالة صوتية') || { image: 'بعت صورة', video: 'بعت فيديو', audio: 'بعت ملف صوت', file: 'بعت ملف' }[kindOf(m.file.type)];
const latest = (list, key) => list.reduce((a, x) => x[key] && new Date(x[key]) > new Date(a || 0) ? x[key] : a, '');
const after = (at, was) => at && new Date(at) > new Date(was || 0);

// بيقارن بآخر حاجة اتبلغ عنها على الجهاز ده، فاللي وصل والبرنامج مقفول بيظهر أول ما يفتح
export function announce() {
  const me = store.me;
  if (!me || me.must_change) return;
  const key = `gendy-academy-told-${me.id}`, { messages, tasks, profiles } = store.data, lost = store.data.calls.filter(missed), lead = me.role !== 'trainer';
  const mine = tasks.filter(t => t.assignee === me.id), asks = lead ? tasks.filter(t => t.status === 'blocked' && t.assignee !== me.id) : [];
  const quoted = lead && store.data.extras.find(x => x.name === 'quotes')?.enabled ? store.data.quotes.filter(q => q.replied_at) : [];
  const ended = lead ? tasks.filter(t => t.status === 'done' && t.assignee && t.assignee !== me.id) : [];
  const rated = lead ? store.data.cars.filter(c => c.rated_at) : [], lows = lead ? store.data.parts.filter(isLow) : [];
  const forgot = lead ? store.data.resets.filter(r => !r.done_at && r.who !== me.id) : [];
  const asked = lead && store.data.extras.find(x => x.name === 'enrolls')?.enabled ? store.data.enrolls.filter(e => !e.done_at && e.asked_by !== me.id) : [];
  let was; try { was = JSON.parse(localStorage.getItem(key)); } catch { /* أول مرة */ }
  const keep = (list, k, old) => { const now = latest(list, k); return after(now, old) ? now : old || ''; };
  localStorage.setItem(key, JSON.stringify({ at: keep(messages, 'at', was?.at), tasks: mine.map(t => t.id), answered: keep(mine, 'answered_at', was?.answered), asked: keep(asks, 'asked_at', was?.asked), low: lows.map(p => p.id), rated: keep(rated, 'rated_at', was?.rated), quoted: keep(quoted, 'replied_at', was?.quoted), ended: keep(ended, 'done_at', was?.ended), enroll: keep(asked, 'created_at', was?.enroll), reset: keep(forgot, 'at', was?.reset), rang: keep(lost, 'at', was?.rang) }));
  if (!was) return;
  const name = id => profiles.find(p => p.id === id)?.full_name || 'الفريق', job = id => tasks.find(t => t.id === id);
  const looking = id => document.hasFocus() && location.hash === (id?.startsWith('chat:') ? `#/chat/${id.slice(5)}` : `#/tasks/${id}`);
  // صور النتيجة اللي بتتبعت مع «خلصت» مش محتاجة إشعار لوحدها
  const proof = m => { const t = job(m.task); return !m.body && t?.status === 'done' && Math.abs(new Date(m.at) - new Date(t.done_at)) < 120000; };
  const fresh = messages.filter(m => m.author !== me.id && after(m.at, was.at) && !looking(placeOf(m)) && !proof(m));
  const added = mine.filter(t => t.status !== 'done' && t.created_by !== me.id && !was.tasks.includes(t.id));
  const news = [
    ...lost.filter(c => after(c.at, was.rang)).map(c => ['calls', `مكالمة فاتتك من ${name(c.caller)}`, `${c.video ? 'فيديو' : 'صوت'}${c.people.length > 1 ? `، مع ${callNames(c)}` : ''}`]),
    ...asks.filter(t => after(t.asked_at, was.asked)).map(t => [`tasks/${t.id}`, `${name(t.assignee)} محتاج قرار`, t.question, `ask-${t.assignee}`]),
    ...ended.filter(t => 'ended' in was && after(t.done_at, was.ended) && !looking(t.id)).map(t => [`tasks/${t.id}`, `${name(t.assignee)} خلص الشغل`, t.title, `done-${t.assignee}`]),
    ...mine.filter(t => t.answered_by !== me.id && t.answer && after(t.answered_at, was.answered)).map(t => [`tasks/${t.id}`, `رد ${name(t.answered_by)}: ${t.title}`, t.answer, 'answer']),
    ...(added.length ? [[added.length === 1 ? `tasks/${added[0].id}` : 'tasks', added.length > 1 ? `نزل لك شغل جديد، ${added.length}` : added[0].day > today() ? `شغل ليك يوم ${fullDate(added[0].day)}` : 'نزل لك شغل جديد', added.map(t => t.title).join('، '), `job-${me.id}`]] : []),
    ...rated.filter(c => 'rated' in was && after(c.rated_at, was.rated)).map(c => ['alerts', `تقييم ${c.rating} من 5: ${[c.make, c.model].join(' ').trim()}`, c.rating_note || 'صاحب العربية قيم الشغل']),
    ...quoted.filter(q => 'quoted' in was && after(q.replied_at, was.quoted)).map(q => { const c = store.data.cars.find(x => x.id === q.car); return ['alerts', `${q.agreed ? 'وافق' : 'ما وافقش'} على عرض السعر: ${[c?.make, c?.model].join(' ').trim()}`, q.reply_note || `المبلغ ${Number(q.amount)} جنيه`, q.agreed && 'agreed']; }),
    ...lows.filter(p => was.low && !was.low.includes(p.id)).map(p => ['parts', p.qty ? `قرب يخلص من المخزن: ${p.name}` : `خلص من المخزن: ${p.name}`, p.qty ? `فاضل ${p.qty}` : 'محتاج يتجاب']),
    ...fresh.filter(m => m.notice).map(m => ['tasks', `إعلان من ${name(m.author)}`, m.body, 'notice']),
    ...[...new Set(fresh.filter(m => m.task).map(m => m.task))].map(id => { const own = fresh.filter(m => m.task === id), m = own.at(-1); return [`tasks/${id}`, job(id)?.title || 'رد على شغلانة', `${name(m.author)}: ${text(m)}${own.length > 1 ? ` (${own.length} ردود)` : ''}`]; }),
    ...[...new Set(fresh.filter(m => !m.notice && !m.task).map(placeOf))].filter(isChat).map(p => { const own = fresh.filter(m => !m.notice && placeOf(m) === p), m = own.at(-1); return [p.replace(':', '/'), chatName(p), `${p === ALL ? `${name(m.author)}: ` : ''}${text(m)}${own.length > 1 ? ` (${own.length} رسايل)` : ''}`]; }),
    ...forgot.filter(r => 'reset' in was && after(r.at, was.reset)).map(r => ['alerts', `${name(r.who)} نسي كلمة السر`, 'محتاج كلمة سر جديدة']),
    ...asked.filter(e => 'enroll' in was && after(e.created_at, was.enroll)).map(e => ['enrolls', `${name(e.asked_by)} محتاج كود تفعيل`, `${e.name}، دفع تمن الكورس`]),
  ];
  if (added.length) localStorage.setItem(againKey(), Date.now());
  if (news.length) speak([...new Set(news.map(x => x[3]).filter(Boolean))]);
  // كل حاجة بإشعار، ولو اتجمعت كتير بتبقى واحد
  if (news.length > 3) show('tasks', `${news.length} حاجات جديدة في يوم الشغل`, news.map(x => x[1]).join('، ')).catch(() => {});
  else for (const [to, title, body] of news) show(to, title, body).catch(() => {});
}

// تقرير اليوم للمدير الساعة 9 بالليل، ولو البرنامج كان مقفول بيوصل أول ما يفتح
const REPORT_HOUR = 21;
export function dailyReport() {
  const me = store.me;
  if (me?.role !== 'admin' || me.must_change) return;
  const key = `gendy-academy-report-${me.id}`, day = new Date().getHours() >= REPORT_HOUR ? today() : addDays(today(), -1), was = localStorage.getItem(key);
  if (was === day) return;
  localStorage.setItem(key, day);
  if (!was) return;
  const doneOn = t => iso(new Date(t.done_at)), list = store.data.tasks.filter(t => t.status === 'done' ? doneOn(t) === day || (t.day <= day && doneOn(t) > day) : t.day <= day);
  if (!list.length) return;
  const done = list.filter(t => t.status === 'done' && doneOn(t) <= day).length, stop = list.filter(t => t.status === 'blocked').length;
  show(`tasks/${day}`, day === today() ? 'تقرير النهارده' : 'تقرير امبارح', `خلص ${done} من ${list.length}${stop ? `، و${stop} مستني قرارك` : done < list.length ? '، والباقي اترحل' : ''}`).catch(() => {});
}
