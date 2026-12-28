// إشعارات الرسايل والمهام: في برنامج ويندوز من الجهاز نفسه، وفي المتصفح بعد ما صاحب الحساب يوافق
import { store } from './store.js';
import { kindOf } from './media.js';

const desktop = window.elgendyDesktop ? window.chrome?.webview : null;
const browser = 'Notification' in window && 'serviceWorker' in navigator;
// on شغالة، ask محتاجة موافقة، off مقفولة من المتصفح، none مش مدعومة
export const notifyState = () => desktop ? 'on' : !browser ? 'none' : { granted: 'on', denied: 'off' }[Notification.permission] || 'ask';
export const askNotify = () => Notification.requestPermission();

async function show(to, title, body) {
  if (desktop) return desktop.postMessage(`${to}\n${title}\n${body}`);
  if (notifyState() !== 'on') return;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(title, { body, tag: to, renotify: true, icon: 'assets/icon-192.png', lang: 'ar', dir: 'rtl', data: to });
}

const LABEL = { image: 'بعت صورة', video: 'بعت فيديو', audio: 'بعت ملف صوت', file: 'بعت ملف' };
const text = m => m.body || `${LABEL[kindOf(m.file.type)]}`;

// بيقارن بآخر حاجة اتبلغ عنها على الجهاز ده، فاللي وصل والبرنامج مقفول بيظهر أول ما يفتح
export function announce() {
  const me = store.me;
  if (!me || me.must_change) return;
  const key = `gendy-academy-told-${me.id}`, { messages, tasks, profiles } = store.data;
  const mine = tasks.filter(t => t.assignee === me.id);
  let told; try { told = JSON.parse(localStorage.getItem(key)); } catch { /* أول مرة */ }
  localStorage.setItem(key, JSON.stringify({ at: messages.at(-1)?.at || told?.at || '', tasks: mine.map(t => t.id) }));
  if (!told) return;
  const name = id => profiles.find(p => p.id === id)?.full_name || 'الفريق';
  const fresh = messages.filter(m => m.author !== me.id && m.at > told.at);
  const reading = document.hasFocus() && location.hash.startsWith('#/chat');
  if (fresh.length && !reading) {
    const last = fresh.at(-1);
    show('chat', fresh.length > 1 ? `${fresh.length} رسايل جديدة` : name(last.author), fresh.length > 1 ? `${name(last.author)}: ${text(last)}` : text(last)).catch(() => {});
  }
  const jobs = mine.filter(t => t.status !== 'done' && t.created_by !== me.id && !told.tasks.includes(t.id));
  if (jobs.length) show('tasks', jobs.length > 1 ? `${jobs.length} مهام جديدة ليك` : 'مهمة جديدة ليك', jobs.map(t => t.title).join('، ')).catch(() => {});
}
