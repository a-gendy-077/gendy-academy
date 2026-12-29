// مكالمات الصوت والفيديو: الصوت والصورة من جهاز لجهاز على طول، والسيرفر بيرن وبيوصلهم ببعض بس
import { store, AppError } from './store.js';
import { h, icon, toast } from './ui.js';
import { micOff } from './media.js';
import { callAlert } from './notify.js';
import { audio, clip, note, playClip, soundOn, stopVoice, wakeAudio } from './speak.js';

// STUN بيعرف كل جهاز عنوانه، ولو الشبكتين مش شايفين بعض السيرفر الوسيط (TURN) بيعدي الصوت بينهم، وهو متشفر
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
let ICE = STUN, iceUntil = 0, asking;
function relay() {
  if (Date.now() < iceUntil) return;
  asking ||= store.ice().then(list => { ICE = list?.length ? list : STUN; iceUntil = Date.now() + (list?.length ? 12 * 36e5 : 6e5); }, () => { iceUntil = Date.now() + 6e4; }).finally(() => { asking = null; });
  return Promise.race([asking, new Promise(r => setTimeout(r, 4000))]);
}
const RING = 45000, SOUND = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const CAMERA = { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 }, facingMode: 'user' };
let cur = null, ring = null, face = () => '', changed = () => {};
const seen = new Set(); // رنات اترد عليها أو سكتت على الجهاز ده
export const setupCalls = x => { ({ face, changed } = x); };
export const inCall = () => !!cur, onPhone = () => !!cur || !!ring;
const me = () => store.me?.id, person = id => store.data.profiles.find(p => p.id === id), name = id => person(id)?.full_name || 'حد من الفريق';
const everyone = row => [row.caller, ...row.people];
const others = row => everyone(row).filter(id => id !== me());
export const callNames = row => others(row).map(name).join(' و');
export const missed = c => c.caller !== me() && !c.joined.includes(me()) && !c.declined.includes(me()) && (!!c.ended_at || Date.now() - new Date(c.at) > 120000);

// ---------------------------------------------------------------- الرنة: نغمة هادية متعملة هنا، وبعدها اسم اللي بيرن
let loop, round = 0;
const TUNE = [[587, 0], [880, .17], [740, .34], [1175, .51], [880, .85], [1175, 1.02], [988, 1.19], [1480, 1.36]];
function sound(kind, who) {
  clearTimeout(loop); const mine = ++round; stopVoice();
  if (!kind) return;
  try { wakeAudio(); } catch { return; }
  // بين كل رنة والتانية بيقول مين اللي بيرن، لو جملته موجودة
  let words = null; if (who && soundOn()) clip(`call-${who}`).then(x => { words = x; });
  const play = async () => {
    if (mine !== round) return;
    if (audio.state === 'running') { if (kind === 'in') { TUNE.forEach(([hz, t]) => note(hz, t, 1.1, .16)); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([300, 150, 300]); } else [[440, 0], [554, .02]].forEach(([hz, t]) => note(hz, t, 1.3, .05)); }
    await new Promise(r => { loop = setTimeout(r, 2300); }); if (mine !== round) return;
    if (words && soundOn()) await playClip(words);
    if (mine === round) loop = setTimeout(play, 700);
  };
  play();
}
const blip = up => { try { wakeAudio(); [[up ? 587 : 880, 0], [up ? 880 : 587, .12]].forEach(([hz, t]) => note(hz, t, .4, .08)); } catch { /* من غير صوت */ } };

// ---------------------------------------------------------------- النافذة: واحدة للرنة والمكالمة، وبتتصغر على جنب
const box = document.createElement('dialog');
box.id = 'call'; box.setAttribute('closedby', 'none'); box.tabIndex = -1; box.autofocus = true; // التركيز على النافذة نفسها، فمسافة أو إنتر وانت بتكتب ما تردش بالغلط
 document.body.append(box);
box.addEventListener('cancel', e => { e.preventDefault(); if (cur) mode(true); });
function mode(mini) {
  if (!box.isConnected) document.body.append(box);
  const m = document.activeElement; box.classList.toggle('mini', mini);
  if (box.open) box.close();
  if (mini) box.show(); else { box.showModal(); box.focus(); } if (mini) m?.focus?.({ preventScroll: true });
  for (const v of box.querySelectorAll('video')) v.play().catch(() => {});
}
const hide = () => { if (box.open) box.close(); box.innerHTML = ''; box.className = ''; };
box.addEventListener('click', async e => {
  const b = e.target.closest('[data-do]');
  if (!b) return;
  try { await DO[b.dataset.do](b); } catch (ex) { toast(ex.message, { bad: true }); }
});
const DO = {
  yes: () => pick(ring.video && 'video'), voice: () => pick(false), no: () => { const { id } = ring; quiet(); return store.answerCall(id, false); },
  mic: () => { cur.mic = !cur.mic; cur.sound.enabled = cur.mic; tell('state'); draw(); }, cam: camera, mini: () => mode(true), full: () => mode(false), end: () => leave(),
};

// ---------------------------------------------------------------- اللي بيرن عليا
export function syncCalls() {
  if (!store.me) return;
  const rows = store.data.calls || [];
  if (cur) {
    const row = rows.find(c => c.id === cur.row.id);
    if (row) { const was = cur.row.joined.length; cur.row = row; if (!was && row.joined.length && cur.calling && !cur.since) { sound(); patience(cur, 40000); } if (row.ended_at) return leave(cur.peers.size || cur.since ? 'المكالمة خلصت' : cur.row.declined.length ? `${callNames(row)} مش فاضي دلوقتي` : 'المكالمة خلصت'); draw(); }
  }
  const live = rows.find(c => !c.ended_at && c.people.includes(me()) && !c.joined.includes(me()) && !c.declined.includes(me()) && !seen.has(c.id) && Date.now() - new Date(c.at) < 120000);
  if (ring && live?.id !== ring.id) { const was = rows.find(c => c.id === ring.id); quiet(); if (was && missed(was)) toast(`مكالمة فاتتك من ${name(was.caller)}`); }
  if (!live || ring) return;
  if (cur) { seen.add(live.id); toast(`${name(live.caller)} بيرن عليك وانت في مكالمة`); return; }
  ring = live;
  const more = live.people.filter(id => id !== me());
  box.className = 'ringing';
  box.innerHTML = h`<div class="ring-face">${face(person(live.caller))}</div><h2>${name(live.caller)}</h2><p>${live.video ? 'مكالمة فيديو' : 'مكالمة صوت'}${more.length > 0 && ` مع ${more.map(name).join(' و')}`}</p>
    <div class="call-bar"><button class="call-btn go" data-do="yes">${icon(live.video ? 'video' : 'phone')}<span>رد</span></button>${live.video && h`<button class="call-btn" data-do="voice">${icon('phone')}<span>صوت بس</span></button>`}<button class="call-btn stop" data-do="no">${icon('hang')}<span>رفض</span></button></div>`;
  relay(); mode(false); sound('in', live.caller); callAlert(`${name(live.caller)} بيرن عليك`, live.video ? 'مكالمة فيديو' : 'مكالمة صوت');
  ring.timer = setTimeout(quiet, RING);
}
function quiet() { if (!ring) return; clearTimeout(ring.timer); seen.add(ring.id); ring = null; sound(); callAlert(); if (!cur) hide(); }
async function pick(video) {
  const row = ring; quiet();
  const media = await open(video).catch(async e => { seen.delete(row.id); syncCalls(); throw e; });
  try { await Promise.all([store.answerCall(row.id, true), relay()]); } catch (e) { media.stop(); throw e; }
  enter(row, media);
}
// ارجع لمكالمة لسه شغالة
export async function rejoin(row) { if (cur) return mode(false); const media = await open(row.video); await relay(); if (row.caller !== me()) try { await store.answerCall(row.id, true); } catch (e) { media.stop(); throw e; } seen.add(row.id); enter(row, media); }
export async function call(people, video) {
  if (cur) { mode(false); throw new AppError('انت في مكالمة دلوقتي. اقفلها الأول.'); }
  if (!people.length) throw new AppError('اختار هترن على مين.');
  const ready = relay(), media = await open(video); await ready;
  let row; try { row = await store.startCall(people, video); } catch (e) { media.stop(); throw e; }
  enter(row, media, true);
}

// ---------------------------------------------------------------- المايك والكاميرا
let opening = false;
async function open(video) {
  if (opening) throw new AppError('استنى المكالمة تفتح.');
  opening = true;
  const slow = setTimeout(() => toast(video ? 'بيفتح المايك والكاميرا' : 'بيفتح المايك'), 500);
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new AppError('المتصفح ده مش بيدعم المكالمات. افتح البرنامج من كروم أو إيدج.');
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: SOUND }); } catch (e) { throw micOff(e); }
    let picture = null;
    if (video) try { [picture] = (await navigator.mediaDevices.getUserMedia({ video: CAMERA })).getVideoTracks(); } catch (e) { toast(micOff(e, true).message, { bad: true }); }
    const [track] = s.getAudioTracks();
    return { track, picture, stop() { track.stop(); picture?.stop(); } };
  } finally { opening = false; clearTimeout(slow); }
}
async function camera() {
  if (cur.cam) { cur.cam.stop(); cur.cam = null; }
  else {
    const mine = cur; let t;
    try { [t] = (await navigator.mediaDevices.getUserMedia({ video: CAMERA })).getVideoTracks(); } catch (e) { throw micOff(e, true); }
    if (cur !== mine) return t.stop();
    cur.cam = t;
  }
  for (const p of cur.peers.values()) p.pc.getTransceivers().find(x => x.receiver.track.kind === 'video')?.sender.replaceTrack(cur.cam);
  selfView(); tell('state'); draw();
}

// ---------------------------------------------------------------- جوه المكالمة
function enter(row, media, calling) {
  cur = { row, run: crypto.randomUUID(), sound: media.track, cam: media.picture, mic: true, peers: new Map(), since: 0, calling };
  const mine = cur;
  box.className = '';
  box.innerHTML = h`<div class="call-top"><strong></strong><span class="sub"></span><button class="icon-btn" data-do="mini" aria-label="تصغير المكالمة">${icon('dash')}</button><button class="icon-btn" data-do="full" aria-label="تكبير المكالمة">${icon('grow')}</button></div>
    <div class="tiles"></div><div class="tile self"><video muted playsinline autoplay></video><span>انت</span></div>
    <div class="call-bar"><button class="call-btn" data-do="mic"></button><button class="call-btn" data-do="cam"></button><button class="call-btn stop" data-do="end">${icon('hang')}<span>إنهاء</span></button></div>`;
  selfView(); mode(false); draw(); if (calling) sound('out');
  cur.tick = setInterval(draw, 1000); window.ElgendyPhone?.post('talk\n1\n');
  // النت بتاع الموبايل ممكن يضيع رسالة، فبنعيد السلام لحد ما الصوت يوصل
  cur.again = setInterval(() => { if (others(cur.row).some(id => cur.row.joined.includes(id) || id === cur.row.caller ? !cur.peers.get(id)?.ok : false)) tell('hi'); }, 3000);
  patience(mine, calling ? RING : 40000);
  cur.wire = store.callWire(row.id, m => { if (cur === mine) hear(m); }, () => { if (cur === mine) tell('hi'); });
  changed();
}
// بيستنى الرد، ومن أول ما حد يرد بيبدأ مهلة جديدة للتوصيل
function patience(c, ms) { clearTimeout(c.wait); c.wait = setTimeout(() => { if (cur === c && !c.since) leave(c.calling && !c.row.joined.length ? 'محدش رد' : 'رد، بس الصوت ما وصلش بين الشبكتين. جربوا على نفس الواي فاي.'); }, ms); }
const tell = (type, more = {}) => cur?.wire?.send({ type, from: me(), run: cur.run, on: { mic: cur.mic, cam: !!cur.cam }, ...more });
function hear(m) {
  if (!m || m.from === me() || (m.to && m.to !== me()) || !others(cur.row).includes(m.from)) return;
  let p = cur.peers.get(m.from);
  if (m.type === 'bye') { if (p?.run === m.run) { drop(p); blip(false); alone(); } return; }
  if (p && p.run !== m.run) { if (m.type !== 'hi' && m.type !== 'offer') return; drop(p); p = null; }
  if (m.type === 'hi') {
    if (p) { if (!p.ok && p.pc.signalingState === 'have-local-offer' && Date.now() - p.sent > 2500) { p.sent = Date.now(); tell('offer', { to: p.id, sdp: p.pc.localDescription.sdp }); } return; }
    // واحد بس من الاتنين بيبدأ التوصيل عشان ما يتخبطوش
    if (me() < m.from) { p = peer(m); chain(p, async () => { await p.pc.setLocalDescription(await p.pc.createOffer()); p.sent = Date.now(); tell('offer', { to: p.id, sdp: p.pc.localDescription.sdp }); }); } else if (!m.to) tell('hi', { to: m.from });
    return;
  }
  if (m.type === 'offer' && !p) p = peer(m, true);
  if (!p) return;
  p.on = m.on; draw();
  if (m.type === 'offer') chain(p, async () => {
    const id = m.sdp.match(/a=ice-ufrag:(\S+)/)?.[1]; // نفس العرض وصل تاني يبقى ردنا هو اللي ضاع
    if (p.offer === id && p.pc.localDescription?.type === 'answer') return tell('answer', { to: p.id, sdp: p.pc.localDescription.sdp });
    p.offer = id;
    await p.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
    for (const t of p.pc.getTransceivers()) { t.direction = 'sendrecv'; await t.sender.replaceTrack(t.receiver.track.kind === 'audio' ? cur.sound : cur.cam); }
    await p.pc.setLocalDescription(await p.pc.createAnswer()); tell('answer', { to: p.id, sdp: p.pc.localDescription.sdp }); await flush(p);
  });
  if (m.type === 'answer') chain(p, async () => { await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); await flush(p); });
  if (m.type === 'ice') chain(p, async () => { p.ice.push(...m.list); if (p.pc.remoteDescription) await flush(p); });
}
const chain = (p, f) => { p.line = p.line.then(() => p.gone ? null : f()).catch(() => {}); };
async function flush(p) { for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c).catch(() => {}); }
function peer(m, answering) {
  const pc = new RTCPeerConnection({ iceServers: ICE }), stream = new MediaStream(), voice = new Audio(), el = document.createElement('div'), p = { id: m.from, run: m.run, on: m.on, pc, el, ice: [], sent: 0, line: Promise.resolve() };
  el.className = 'tile'; el.innerHTML = h`<video playsinline autoplay></video><div class="ring-face">${face(person(p.id))}</div><span></span>`;
  const v = el.querySelector('video'); v.muted = true; v.srcObject = stream; voice.srcObject = new MediaStream(); p.voice = voice; // الصوت لوحده، عشان الكاميرا المقفولة ما تحبسوش
  if (!answering) { pc.addTransceiver(cur.sound, { direction: 'sendrecv' }); pc.addTransceiver(cur.cam || 'video', { direction: 'sendrecv' }); }
  pc.ontrack = e => { const x = e.track.kind === 'audio' ? voice : v; x.srcObject.addTrack(e.track); x.play().catch(() => {}); };
  let list = [];
  pc.onicecandidate = e => { if (!e.candidate) return; if (!list.length) setTimeout(() => { if (cur && !p.gone) tell('ice', { to: p.id, list }); list = []; }, 120); list.push(e.candidate.toJSON()); };
  pc.onconnectionstatechange = () => {
    if (p.gone) return;
    const s = pc.connectionState; clearTimeout(p.lost);
    if (s === 'connected') { if (!cur.since) { cur.since = Date.now(); clearTimeout(cur.wait); sound(); } if (!p.ok) blip(true); p.ok = true; }
    if (s === 'failed' && !answering) chain(p, async () => { await pc.setLocalDescription(await pc.createOffer({ iceRestart: true })); tell('offer', { to: p.id, sdp: pc.localDescription.sdp }); });
    if (s === 'failed' || s === 'disconnected') p.lost = setTimeout(() => { if (!p.gone) { drop(p); alone(); } }, 20000);
    draw();
  };
  cur.peers.set(p.id, p); box.querySelector('.tiles').append(el); draw();
  return p;
}
function drop(p) { p.gone = true; clearTimeout(p.lost); p.pc.close(); p.voice.srcObject = null; p.el.remove(); cur?.peers.delete(p.id); draw(); }
function alone() { if (cur && !cur.peers.size && cur.since) leave('المكالمة خلصت'); }
function selfView() { const v = box.querySelector('.self video'); if (v) v.srcObject = cur.cam ? new MediaStream([cur.cam]) : null; }
const clock = ms => { const s = Math.floor(ms / 1000); return `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, 0)}:${String(s % 60).padStart(2, 0)}`; };
const put = (el, html) => { html = String(html); if (el && el.was !== html) { el.innerHTML = html; el.was = html; } };
function draw() {
  if (!cur || !box.querySelector('.tiles')) return;
  const { row, peers } = cur, away = row.people.filter(id => id !== me() && !peers.has(id) && !row.joined.includes(id) && !row.declined.includes(id));
  put(box.querySelector('.call-top strong'), h`${callNames(row)}`);
  put(box.querySelector('.call-top .sub'), cur.since ? h`<bdi>${clock(Date.now() - cur.since)}</bdi>${away.length > 0 && others(row).length > 1 && `، لسه ما دخلش ${away.map(name).join(' و')}`}` : h`${cur.calling ? row.joined.length ? 'بيوصل' : 'بيرن' : 'بيوصل'}`);
  box.classList.toggle('waiting', !peers.size);
  let w = box.querySelector('.tiles > .wait');
  if (!peers.size && !w) { w = document.createElement('div'); w.className = 'wait'; w.innerHTML = h`${others(row).map(id => h`<div class="ring-face">${face(person(id))}</div>`)}`; box.querySelector('.tiles').append(w); } else if (peers.size) w?.remove();
  for (const p of peers.values()) {
    const bad = ['failed', 'disconnected'].includes(p.pc.connectionState);
    p.el.classList.toggle('no-cam', !p.on?.cam || !p.ok); put(p.el.querySelector(':scope > span'), h`${name(p.id)}${!p.on?.mic && h` ${icon('mute')}<i class="vh">المايك مقفول</i>`}${bad && '، النت ضعيف'}${!p.ok && !bad && '، بيوصل'}`);
  }
  box.querySelector('.tiles').dataset.n = peers.size; box.querySelector('.self').hidden = !cur.cam;
  const mic = box.querySelector('[data-do=mic]'), cam = box.querySelector('[data-do=cam]');
  put(mic, h`${icon(cur.mic ? 'mic' : 'mute')}<span>${cur.mic ? 'كتم المايك' : 'فتح المايك'}</span>`); mic.classList.toggle('off', !cur.mic);
  put(cam, h`${icon(cur.cam ? 'video' : 'novideo')}<span>${cur.cam ? 'قفل الكاميرا' : 'فتح الكاميرا'}</span>`); cam.classList.toggle('off', !cur.cam);
}
function leave(why) {
  if (!cur) return;
  const c = cur, last = c.peers.size <= 1 || others(c.row).length === 1;
  tell('bye'); clearInterval(c.tick); clearInterval(c.again); clearTimeout(c.wait); sound();
  for (const p of [...c.peers.values()]) drop(p);
  cur = null; window.ElgendyPhone?.post('talk\n0\n'); c.sound.stop(); c.cam?.stop(); seen.add(c.row.id); hide(); blip(false);
  setTimeout(() => c.wire.close(), 400);
  if (why) toast(why);
  if (last && !c.row.ended_at) store.endCall(c.row.id).catch(() => {}).finally(changed); else changed();
}
export const hangUp = () => { quiet(); leave(); };
addEventListener('pagehide', () => { if (cur) leave(); });
