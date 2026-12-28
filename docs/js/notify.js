// إشعارات يوم الشغل: في برنامج ويندوز من الجهاز نفسه، وفي المتصفح بعد ما صاحب الحساب يوافق
import { store } from './store.js';
import { kindOf } from './media.js';
import { callNames, missed } from './calls.js';
import { addDays, fullDate, iso, today } from './plan.js';

const desktop = window.elgendyDesktop ? window.chrome?.webview : null;
const oldApp = !desktop && !!window.chrome?.webview; // برنامج ويندوز قبل ما الإشعارات تتضاف
// نسخة ويندوز من قبل التحديث التلقائي: محتاجة تتحدث باليد آخر مرة
export const needsUpdate = !!window.chrome?.webview && !window.elgendyVersion;
const browser = 'Notification' in window && 'serviceWorker' in navigator;
// old برنامج قديم، on شغالة، ask محتاجة موافقة، off مقفولة من المتصفح، none مش مدعومة
export const notifyState = () => desktop ? 'on' : oldApp ? 'old' : !browser ? 'none' : { granted: 'on', denied: 'off' }[Notification.permission] || 'ask';
export const askNotify = () => Notification.requestPermission();

async function show(to, title, body) {
  if (desktop) return desktop.postMessage(`${window.elgendyDesktop === 2 ? to.split('/')[0] : 'tasks'}\n${title}\n${body.replace(/\s+/g, ' ')}`);
  if (notifyState() !== 'on') return;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(title, { body, tag: to, renotify: true, icon: 'assets/icon-192.png', lang: 'ar', dir: 'rtl', data: to });
}

// الرنة: برنامج ويندوز الجديد بيطلع قدامك، والقديم بيكتفي بالإشعار
export async function callAlert(title, body) {
  try {
    if (desktop) { if (title) { if (!document.hasFocus()) desktop.postMessage(`tasks\n${title}\n${body}`); desktop.postMessage('call\n\n'); } return; }
    if (notifyState() !== 'on') return;
    const reg = await navigator.serviceWorker.ready;
    if (!title) return (await reg.getNotifications({ tag: 'call' })).forEach(n => n.close());
    if (!document.hasFocus()) await reg.showNotification(title, { body, tag: 'call', renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 300], icon: 'assets/icon-192.png', lang: 'ar', dir: 'rtl', data: 'calls' });
  } catch { /* الرنة نفسها شغالة */ }
}
export const tryNotify = () => show('tasks', 'الإشعارات شغالة', 'هيوصلك زي ده لما ينزل لك شغل أو ييجي رد أو إعلان.');

const text = m => m.body || (m.file.d && 'بعت رسالة صوتية') || { image: 'بعت صورة', video: 'بعت فيديو', audio: 'بعت ملف صوت', file: 'بعت ملف' }[kindOf(m.file.type)];
const latest = (list, key) => list.reduce((a, x) => x[key] && new Date(x[key]) > new Date(a || 0) ? x[key] : a, '');
const after = (at, was) => at && new Date(at) > new Date(was || 0);

// بيقارن بآخر حاجة اتبلغ عنها على الجهاز ده، فاللي وصل والبرنامج مقفول بيظهر أول ما يفتح
export function announce() {
  const me = store.me;
  if (!me || me.must_change) return;
  const key = `gendy-academy-told-${me.id}`, { messages, tasks, profiles } = store.data, lost = store.data.calls.filter(missed), lead = me.role !== 'trainer';
  const mine = tasks.filter(t => t.assignee === me.id), asks = lead ? tasks.filter(t => t.status === 'blocked' && t.assignee !== me.id) : [];
  let was; try { was = JSON.parse(localStorage.getItem(key)); } catch { /* أول مرة */ }
  const keep = (list, k, old) => { const now = latest(list, k); return after(now, old) ? now : old || ''; };
  localStorage.setItem(key, JSON.stringify({ at: keep(messages, 'at', was?.at), tasks: mine.map(t => t.id), answered: keep(mine, 'answered_at', was?.answered), asked: keep(asks, 'asked_at', was?.asked), rang: keep(lost, 'at', was?.rang) }));
  if (!was) return;
  const name = id => profiles.find(p => p.id === id)?.full_name || 'الفريق', job = id => tasks.find(t => t.id === id);
  const looking = id => document.hasFocus() && location.hash === `#/tasks/${id}`;
  // صور النتيجة اللي بتتبعت مع «خلصت» مش محتاجة إشعار لوحدها
  const proof = m => { const t = job(m.task); return !m.body && t?.status === 'done' && Math.abs(new Date(m.at) - new Date(t.done_at)) < 120000; };
  const fresh = messages.filter(m => m.author !== me.id && after(m.at, was.at) && !looking(m.task) && !proof(m));
  const added = mine.filter(t => t.status !== 'done' && t.created_by !== me.id && !was.tasks.includes(t.id));
  const news = [
    ...lost.filter(c => after(c.at, was.rang)).map(c => ['calls', `مكالمة فاتتك من ${name(c.caller)}`, `${c.video ? 'فيديو' : 'صوت'}${c.people.length > 1 ? `، مع ${callNames(c)}` : ''}`]),
    ...asks.filter(t => after(t.asked_at, was.asked)).map(t => [`tasks/${t.id}`, `${name(t.assignee)} محتاج قرار`, t.question]),
    ...mine.filter(t => t.answered_by !== me.id && t.answer && after(t.answered_at, was.answered)).map(t => [`tasks/${t.id}`, `رد ${name(t.answered_by)}: ${t.title}`, t.answer]),
    ...(added.length ? [[added.length === 1 ? `tasks/${added[0].id}` : 'tasks', added.length > 1 ? `نزل لك شغل جديد، ${added.length}` : added[0].day > today() ? `شغل ليك يوم ${fullDate(added[0].day)}` : 'نزل لك شغل جديد', added.map(t => t.title).join('، ')]] : []),
    ...fresh.filter(m => m.notice).map(m => ['tasks', `إعلان من ${name(m.author)}`, m.body]),
    ...[...new Set(fresh.filter(m => !m.notice).map(m => m.task))].map(id => { const own = fresh.filter(m => !m.notice && m.task === id), m = own.at(-1); return [id ? `tasks/${id}` : 'archive', job(id)?.title || 'رسالة من نسخة قديمة', `${name(m.author)}: ${text(m)}${own.length > 1 ? ` (${own.length} ردود)` : ''}`]; }),
  ];
  // كل حاجة بإشعار، ولو اتجمعت كتير بتبقى واحد
  if (news.length > 3) show('tasks', `${news.length} حاجات جديدة في يوم الشغل`, news.map(x => x[1]).join('، ')).catch(() => {});
  else for (const x of news) show(...x).catch(() => {});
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
