// الشات: جروب الفريق كله، ومحادثة خاصة لكل واحد. خانة الكتابة والملفات من app.js زي ردود الشغل
import { store, AppError } from './store.js';
import { h, icon, toast, dialog } from './ui.js';
import { kindOf } from './media.js';
import { fullDate, iso, shortDate, today } from './plan.js';

let x; export const setupChat = y => { x = y; };
export const ALL = 'chat:all', SIGNS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const me = () => store.me.id, key = place => place.slice(5), person = place => place === ALL ? null : store.data.profiles.find(p => p.id === key(place));
export const placeOf = m => m.task || (m.notice ? '' : m.peer ? `chat:${m.author === me() ? m.peer : m.author}` : ALL);
export const chatName = place => place === ALL ? 'فريق الأكاديمية' : person(place)?.full_name || 'حساب اتشال';
export const isChat = place => place === ALL || (place.startsWith('chat:') && place !== `chat:${me()}` && !!person(place));
const rows = place => store.data.messages.filter(m => placeOf(m) === place);
const at = v => +new Date(v || 0), clock = v => new Date(v).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const short = v => iso(new Date(v)) === today() ? clock(v) : shortDate(iso(new Date(v)));
const brief = m => m.body || (m.file?.d ? 'رسالة صوتية' : { image: 'صورة', video: 'فيديو', audio: 'ملف صوت', file: m.file?.name }[kindOf(m.file?.type || '')]);

// ---------------------------------------------------------------- وصلت واتقرت
const mark = (who, chat) => store.data.marks.find(r => r.who === who && r.chat === chat);
const readAt = place => at(mark(me(), key(place))?.read_at || store.me.created_at);
const unread = (place, from = readAt(place)) => rows(place).filter(m => m.author !== me() && at(m.at) > from).length;
const places = () => [ALL, ...store.data.profiles.filter(p => p.id !== me() && (p.active || rows(`chat:${p.id}`).length)).map(p => `chat:${p.id}`)];
export const chatNews = () => places().reduce((n, p) => n + unread(p), 0);
const audience = m => m.peer ? [m.peer] : store.data.profiles.filter(p => p.active && p.id !== m.author && at(p.created_at) <= at(m.at)).map(p => p.id);
const states = m => audience(m).map(who => { const r = mark(who, m.peer ? m.author : 'all'); return { who, read: at(r?.read_at) >= at(m.at), got: Math.max(at(r?.got_at), at(r?.read_at)) >= at(m.at) }; });
function ticks(m) {
  if (m.author !== me() || m.sending) return '';
  const s = states(m), k = s.length && s.every(r => r.read) ? 'read' : s.length && s.every(r => r.got) ? 'got' : 'sent';
  return h`<span class="ticks ${k}" role="img" aria-label="${{ read: 'اتقرت', got: 'وصلت', sent: 'اتبعتت' }[k]}" title="${{ read: 'اتقرت', got: 'وصلت', sent: 'اتبعتت' }[k]}">${icon(k === 'sent' ? 'check' : 'checks')}</span>`;
}
// كل محادثة بتتعلم مرة واحدة على آخر رسالة وصلت، والقراية والشاشة مفتوحة قدامه بس
export function markChats(place) {
  if (!store.me || store.trial) return;
  const seen = !document.hidden && document.hasFocus();
  let fresh = false;
  for (const p of places()) {
    const last = rows(p).findLast(m => m.author !== me()); if (!last) continue;
    const r = mark(me(), key(p)), read = seen && p === place && at(last.at) > at(r?.read_at);
    if (!read && at(last.at) <= Math.max(at(r?.got_at), at(r?.read_at))) continue;
    const row = r || { who: me(), chat: key(p) }; if (!r) store.data.marks.push(row);
    const was = { got_at: row.got_at, read_at: row.read_at }; row.got_at = last.at; if (read) { row.read_at = last.at; fresh = true; } else if (!r) row.read_at = store.me.created_at;
    store.markChat(key(p), last.at, read).catch(() => Object.assign(row, was));
  }
  if (fresh) x.render();
}

// ---------------------------------------------------------------- متصل دلوقتي وآخر ظهور
let online = new Set();
export function setOnline(next) { const t = new Date().toISOString(); for (const id of online) if (!next.has(id)) { const r = store.data.seen.find(s => s.who === id); if (r) r.at = t; else store.data.seen.push({ who: id, at: t }); } online = next; }
const onNow = () => { const team = store.data.profiles.filter(p => p.active); return [team.filter(p => p.id === me() || online.has(p.id)).length, team.length]; };
function status(place) {
  if (place === ALL) { const [on, all_] = onNow(); return on > 1 ? `${on} متصلين دلوقتي من ${all_}` : `انت بس متصل دلوقتي من ${all_}`; }
  if (!person(place)?.active) return 'الحساب ده موقوف';
  if (online.has(key(place))) return 'متصل دلوقتي';
  const s = store.data.seen.find(r => r.who === key(place)), d = s && iso(new Date(s.at));
  return s ? `آخر ظهور ${d === today() ? 'النهارده' : shortDate(d)} ${clock(s.at)}` : 'لسه ما فتحش الشات';
}

// ---------------------------------------------------------------- الشاشة: القايمة يمين والمحادثة جنبها، وعلى الموبايل واحدة واحدة
let find = '', hits = [], from = { place: '', at: 0 }, timer;
const groupFace = h`<span class="face gmark"><i></i></span>`, face = place => place === ALL ? groupFace : x.face(person(place));
const nameOf = id => store.data.profiles.find(p => p.id === id)?.full_name || 'حساب اتشال';
const first = id => id === me() ? 'انت' : nameOf(id);
function list(cur) {
  const q = find.trim().toLowerCase(), all = places().filter(p => !q || chatName(p).toLowerCase().includes(q)).map(p => ({ p, last: rows(p).at(-1), n: unread(p) })).sort((a, b) => at(b.last?.at) - at(a.last?.at) || (b.p === ALL) - (a.p === ALL));
  return h`${all.map(({ p, last, n }) => h`<a class="job chat-row" href="#/chat/${key(p)}" ${p === cur && h`aria-current="true"`}><span class="face-box">${face(p)}${p === ALL ? h`<i class="on many" title="${status(ALL)}">${onNow()[0]}<span class="vh"> متصلين دلوقتي</span></i>` : online.has(key(p)) && h`<i class="on" title="متصل دلوقتي"></i>`}</span><span><b>${chatName(p)}</b><span class="line ${typingLine(p) && 'typing-now'}">${typingLine(p) ? (p === ALL ? typingLine(p) : 'بيكتب الآن') : last ? h`${ticks(last)}${(p === ALL || last.author === me()) && `${first(last.author)}: `}${brief(last)}` : p === ALL ? 'اكتب للفريق كله' : 'ابدأ محادثة'}</span></span><span class="chat-end">${last && h`<time class="sub">${short(last.at)}</time>`}${n > 0 && h`<span class="news">${n > 99 ? 99 : n}<span class="vh"> رسايل جديدة</span></span>`}</span></a>`)}
    ${q && hits.length > 0 && h`<h3>في الرسايل</h3>${hits.map(m => h`<button class="job chat-row" data-act="hit" data-id="${m.id}"><span><b>${chatName(placeOf(m))}</b><span class="line">${first(m.author)}: ${brief(m)}</span></span><time class="sub">${short(m.at)}</time></button>`)}`}
    ${q && !all.length && !hits.length && h`<p class="empty">مفيش حد ولا رسالة بالكلمة دي.</p>`}`;
}
const drawList = () => { const el = document.getElementById('chats'); if (el) el.innerHTML = list(x.place()); };
export function search(v) {
  find = v; clearTimeout(timer); if (v.trim().length < 2) hits = []; drawList();
  if (v.trim().length > 1) timer = setTimeout(async () => { try { const got = await store.findTalk(v); if (find === v) { hits = got; drawList(); } } catch (e) { toast(e.message, { bad: true }); } }, 350);
}
const linked = text => String(text).split(/(https?:\/\/[^\s<>"]+)/).map((t, i) => i % 2 ? h`<a href="${t}" target="_blank" rel="noopener noreferrer">${t}</a>` : t);
function quoted(m) {
  if (!m.reply) return '';
  const o = store.data.messages.find(r => r.id === m.reply);
  return h`<button class="quoted" data-act="jump" data-id="${m.reply}"><b>${o ? first(o.author) : 'رد على رسالة'}</b><span>${o ? brief(o) : 'دوس عشان تشوفها'}</span></button>`;
}
function bubble(m, near, place) {
  const mine = m.author === me(), who = store.data.profiles.find(p => p.id === m.author), signs = Object.entries(m.signs || {});
  return h`<li class="msg ${mine && 'mine'} ${near && 'near'}" id="m-${m.id}">${place === ALL && !mine && !near && h`<b>${x.face(who)}<span>${nameOf(m.author)}</span></b>`}${quoted(m)}${m.file && x.fileView(m)}${m.body && h`<p>${linked(m.body)}</p>`}
    <span class="sub">${m.sending ? 'بيتبعت' : h`<time>${clock(m.at)}</time>${m.edited_at && h`<span>اتعدلت</span>`}${ticks(m)}<button class="more-btn" data-act="msg-menu" data-id="${m.id}" aria-label="خيارات الرسالة">${icon('down')}</button>`}</span>
    ${signs.length > 0 && h`<button class="signs-row" data-act="msg-signs" data-id="${m.id}" aria-label="التفاعلات">${[...new Set(signs.map(([, s]) => s))].map(s => h`<span>${s}</span>`)}${signs.length > 1 && h`<bdi>${signs.length}</bdi>`}</button>`}</li>`;
}
function talk(place, sending) {
  const all = [...rows(place), ...sending.filter(m => placeOf(m) === place)], call = place === ALL ? store.data.profiles.filter(p => p.active && p.id !== me()).map(p => p.id) : [key(place)], on = place === ALL || person(place)?.active;
  // خط الجديد بيبان لو فتح ولقى رسايل، أو وصلت وهو مش قدام الشاشة. وأول ما يرد بيختفي
  if (from.place !== place || (!from.new && !document.hasFocus())) from = { place, at: readAt(place), new: unread(place) > 0 };
  if (from.new && at(all.findLast(m => m.author === me())?.at) > from.at) from.new = false;
  let day = '', by = '', split = !from.new; const saw = seenBy(all, place);
  return h`<div class="talk-head"><a class="icon-btn chat-back" href="#/chat" aria-label="كل المحادثات">${icon('right')}</a><span class="face-box">${face(place)}</span><div><h2>${chatName(place)}</h2><span class="sub ${typingLine(place) && 'typing-now'}" id="chat-status">${typingLine(place) || status(place)}</span></div>
      ${on && call.length > 0 && h`<button class="icon-btn" data-act="call" data-who="${call.join()}" aria-label="مكالمة صوت مع ${chatName(place)}">${icon('phone')}</button><button class="icon-btn" data-act="call" data-who="${call.join()}" data-video="1" aria-label="مكالمة فيديو مع ${chatName(place)}">${icon('video')}</button>`}</div>
    ${working(place)}<ol id="talk" tabindex="0" aria-label="الرسايل">${store.hasOlder() && h`<li class="day-mark"><button class="btn" data-act="older">رسايل أقدم</button></li>`}${all.length ? all.map(m => {
      const d = iso(new Date(m.at)), fresh = d !== day, start = !split && m.author !== me() && at(m.at) > from.at, near = !fresh && !start && by === m.author; day = d; by = m.author; if (start) split = true;
      return h`${fresh && h`<li class="day-mark"><span>${d === today() ? 'النهارده' : fullDate(d)}</span></li>`}${start && h`<li class="day-mark new-mark"><span>رسايل جديدة</span></li>`}${bubble(m, near, place)}${seenRow(m, saw.get(m.id))}`;
    }) : h`<li class="empty">${place === ALL ? 'اكتب أول رسالة للفريق كله.' : h`الكلام هنا بينك وبين ${chatName(place)} بس، ومحدش تاني في الفريق بيشوفه.`}</li>`}<li id="typing" class="typing-row" aria-live="polite">${typingRow(place)}</li></ol>
    ${on ? h`${ready()}${x.composer(place)}` : h`<p class="empty">الحساب موقوف، فمش هينفع تبعت له.</p>`}`;
}
export function chatView(id, tabs, sending) {
  const place = id && isChat(`chat:${id}`) ? `chat:${id}` : '';
  return h`<div class="chat-page ${place && 'open'}"><section class="panel chat-list">${tabs}<label class="search">${icon('search')}<span class="vh">بحث</span><input id="chatq" type="search" value="${find}" placeholder="ابحث عن حد أو رسالة" autocomplete="off"></label><div id="chats">${list(place)}</div></section>
    <section class="panel chat" aria-label="${place ? chatName(place) : 'المحادثة'}">${place ? talk(place, sending) : h`<div class="empty pick-chat">${icon('chat')}<p>اختار الجروب أو أي حد من الفريق وابدأ الكلام.</p></div>`}</section></div>`;
}
// الجمل اللي بتتكرر في شغل المركز: الدوسة بتكتبها، والإرسال بإيده
const READY = { trainer: ['استلمت', 'بدأت في الشغل', 'خلصت، تعالى راجع', 'محتاج قطعة غيار', 'محتاج رأيك'], lead: ['تمام، كمل', 'ابعتلي صورة', 'وصلت لفين؟', 'هتخلص إمتى؟', 'كلمني لما تفضى'] };
const ready = () => h`<div class="ready" role="group" aria-label="ردود جاهزة">${READY[store.me.role === 'trainer' ? 'trainer' : 'lead'].map(t => h`<button type="button" data-act="ready" data-text="${t}">${t}</button>`)}</div>`;
// قدام الإدارة: الشخص ده شغال على إيه دلوقتي
function working(place) {
  const l = place !== ALL && x.live(key(place)); if (!l) return '';
  const t = l.on || l.stop[0] || l.next[0];
  return h`<div class="working"><span class="state ${l.state[0]}">${l.state[1]}</span>${t ? h`<a href="#/tasks/${t.id}">${l.on ? '' : l.stop[0] ? 'مستني قرارك: ' : 'اللي عليه: '}${t.title}</a>` : h`<span class="sub">مفيش شغل عليه دلوقتي</span>`}</div>`;
}
export const drawStatus = () => { const el = document.getElementById('chat-status'); if (el && x.place()) { const t = typingLine(x.place()); el.textContent = t || status(x.place()); el.classList.toggle('typing-now', !!t); } drawList(); };

// ---------------------------------------------------------------- خيارات الرسالة
const get = id => { const m = store.data.messages.find(r => r.id === id); if (!m) throw new AppError('الرسالة دي اتمسحت.'); return m; };
async function react(m, sign) {
  const was = m.signs || {}, mine = { ...was }; if (!sign || was[me()] === sign) { sign = ''; delete mine[me()]; } else mine[me()] = sign;
  m.signs = mine; x.render();
  try { await store.react(m.id, sign); } catch (e) { m.signs = was; x.render(); throw e; }
}
async function forward(m) {
  const to = places().filter(p => p === ALL || person(p).active);
  dialog({
    title: 'تحويل الرسالة', ok: 'تحويل', body: h`<fieldset class="field"><legend>لمين؟</legend><div class="opts people-opts chat-to">${to.map(p => h`<label class="opt"><input type="checkbox" name="to" value="${p}"><span>${face(p)}<b>${chatName(p)}</b></span></label>`)}</div></fieldset>`,
    async submit(v, form) {
      const list = new FormData(form).getAll('to'); if (!list.length) throw new AppError('اختار واحد على الأقل.');
      const f = m.file && { ...m.file, blob: await store.getFile(m.file.path) };
      for (const p of list) { store.keep(await store.sendMessage(m.body, f, p)); form.querySelector(`[value="${p}"]`).checked = false; }
      x.render(); toast(list.length > 1 ? 'الرسالة اتحولت ليهم' : `الرسالة اتحولت لـ ${chatName(list[0])}`);
    },
  });
}
// صورة صغيرة لكل واحد، ولو ما حطش صورة بيظهر أول حرف من اسمه ومن لقبه
const nick = id => nameOf(id).replace(/^المهندس\s+/, '');
const letters = id => { const w = nick(id).split(/\s+/), end = w.at(-1).replace(/^ال(?=..)/, ''); return w.length > 1 ? `${w[0][0]} ${end[0]}` : w[0][0]; };
const mini = id => { const p = store.data.profiles.find(r => r.id === id); return p?.avatar ? h`<img class="mini-face" src="${p.avatar}" width="192" height="192" alt="${nick(id)}" title="${nick(id)}">` : h`<span class="mini-face" role="img" aria-label="${nick(id)}" title="${nick(id)}">${letters(id)}</span>`; };
// زي ماسنجر: صورة كل واحد بتقف تحت آخر رسالة شافها، وبتنزل معاه أول ما يشوف اللي بعدها
function seenBy(all, place) {
  const at_ = new Map(), team = place === ALL ? store.data.profiles.filter(p => p.active && p.id !== me()).map(p => p.id) : [key(place)];
  for (const who of team) {
    const read = at(mark(who, place === ALL ? 'all' : me())?.read_at), m = all.findLast(r => !r.sending && (r.author === who || at(r.at) <= read));
    if (m && m.author !== who) at_.set(m.id, [...(at_.get(m.id) || []), who]);
  }
  return at_;
}
const seenRow = (m, who) => who ? h`<li class="seen-row ${m.author === me() && 'mine'}"><button data-act="who-saw" data-id="${m.id}" aria-label="شافها ${who.map(nick).join(' و')}">${who.map(mini)}</button></li>` : '';
// زي واتساب: صورة اللي بيكتب وجنبها فقاعة بتتحرك
const typingLine = place => { const n = x.typers(place); return n.length > 2 ? `${n.length} بيكتبوا الآن` : n.length ? `${n.map(nick).join(' و')} ${n.length > 1 ? 'بيكتبوا' : 'بيكتب'} الآن` : ''; };
export const typingRow = place => { const n = x.typers(place); return n.length ? h`<span class="mini-faces">${n.map(mini)}</span><span class="type-bubble"><span>${typingLine(place)}</span><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></span>` : ''; };
const whoSaw = m => dialog({ title: 'مين شافها', body: h`<ul class="plain saw">${states(m).map(r => h`<li><span class="with-face">${x.face(store.data.profiles.find(p => p.id === r.who))}<b>${first(r.who)}</b></span><span class="state ${r.read ? 'ok' : ''}">${r.read ? 'شافها' : r.got ? 'وصلته' : 'لسه ما وصلتوش'}</span></li>`)}</ul>` });
function menu(m) {
  const mine = m.author === me(), group = !m.peer, acts = [
    ['up', 'رد', () => x.reply(m)], m.body && ['copy', 'نسخ الكلام', async () => { try { await navigator.clipboard.writeText(m.body); } catch { throw new AppError('النسخ مش مسموح هنا.'); } toast('الكلام اتنسخ'); }],
    ['forward', 'تحويل لحد تاني', () => forward(m)], store.me.role !== 'trainer' && m.body.trim().length > 1 && ['tool', 'اعملها أمر شغل', () => x.toJob(m)], mine && m.body && Date.now() - at(m.at) < 15 * 6e4 && ['edit', 'تعديل', () => x.edit(m)],
    group && ['eye', 'مين شافها', () => whoSaw(m)], (mine || (group && store.me.role === 'admin')) && ['x', 'مسح من عند الكل', () => x.unsay(m.id), 'bad'],
  ].filter(Boolean);
  const d = dialog({ title: 'الرسالة', body: h`<div class="sign-pick" role="group" aria-label="التفاعل">${SIGNS.map(s => h`<button type="button" data-sign="${s}" aria-pressed="${String(m.signs?.[me()] === s)}">${s}</button>`)}</div><ul class="menu">${acts.map(([i, t, , k], n) => h`<li><button type="button" data-n="${n}" class="${k}">${icon(i)}${t}</button></li>`)}</ul>` });
  d.classList.add('sheet');
  d.addEventListener('click', async e => {
    const b = e.target.closest('[data-sign],[data-n]'); if (!b) return; d.close();
    try { await (b.dataset.sign ? react(m, b.dataset.sign) : acts[+b.dataset.n][2]()); } catch (ex) { toast(ex.message, { bad: true }); }
  });
}
// بتوصل للرسالة حتى لو قديمة: بتجيب صفحة ورا صفحة لحد ما تلاقيها
async function jump(place, id) {
  if (x.place() !== place) { location.hash = `#/chat/${key(place)}`; x.render(); }
  for (let i = 0; i < 10 && !store.data.messages.some(m => m.id === id); i++) if (!await store.older()) break;
  x.render(); const el = document.getElementById(`m-${id}`);
  if (!el) throw new AppError('الرسالة دي اتمسحت.');
  el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => document.getElementById(`m-${id}`)?.classList.remove('flash'), 1600);
}
export const CHAT_ACTIONS = {
  ready(d) { const t = document.getElementById('draft'); t.value = d.text; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); },
  'msg-menu': d => menu(get(d.id)), 'who-saw': d => whoSaw(get(d.id)), jump: d => jump(x.place(), d.id),
  async hit(d) { const m = hits.find(r => r.id === d.id); if (m) { const p = placeOf(m); find = ''; hits = []; await jump(p, m.id); } },
  'msg-signs': d => dialog({ title: 'التفاعلات', body: h`<ul class="plain saw">${Object.entries(get(d.id).signs).map(([id, s]) => h`<li><span>${first(id)}</span><span>${s}</span></li>`)}</ul>` }),
  async older() { const t = document.getElementById('talk'), left = t.scrollHeight - t.scrollTop; await store.older(); x.render(); const n = document.getElementById('talk'); if (n) n.scrollTop = n.scrollHeight - left; },
};
