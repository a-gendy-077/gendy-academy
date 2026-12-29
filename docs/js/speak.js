// أصوات التنبيهات: نغمة قصيرة وبعدها جملة متسجلة بصوت بني آدم. التسجيلات في مخزن الفريق الخاص، لأن فيها أسامي
import { store } from './store.js';

export let audio;
export const wakeAudio = () => { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume().catch(() => {}); };
for (const e of ['pointerdown', 'keydown']) addEventListener(e, wakeAudio, { capture: true });
export function note(hz, at, long, loud) {
  for (const [k, g] of [[1, 1], [2, .28], [4, .1]]) {
    const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + at;
    o.frequency.value = hz * k; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(loud * g, t + .008); v.gain.exponentialRampToValueAtTime(.0001, t + long / k);
    o.connect(v).connect(audio.destination); o.start(t); o.stop(t + long);
  }
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let busy = () => false, now = null, line = Promise.resolve();
export const setupSpeak = x => { ({ busy } = x); };

// القفل على الجهاز ده بس، ورنة المكالمة نفسها مالهاش دعوة بيه
const KEY = 'gendy-academy-quiet';
export const soundOn = () => localStorage.getItem(KEY) !== '1';
export function setSound(on) { if (on) localStorage.removeItem(KEY); else { localStorage.setItem(KEY, '1'); stopVoice(); } }

// الجملة بتتحمل مرة واحدة. ولو مش موجودة بنسأل عليها تاني بعد شوية
const clips = new Map();
export function clip(key) {
  if (!clips.has(key)) clips.set(key, store.voice(key).then(async b => b && audio.decodeAudioData(await b.arrayBuffer())).catch(() => null).then(b => { if (!b) setTimeout(() => clips.delete(key), 600000); return b; }));
  return clips.get(key);
}
export const stopVoice = () => { try { now?.stop(); } catch { /* خلصت لوحدها */ } };
export const playClip = buffer => new Promise(done => {
  if (audio.state !== 'running') return done();
  const s = audio.createBufferSource(); s.buffer = buffer; s.connect(audio.destination);
  s.onended = () => { if (now === s) now = null; done(); }; stopVoice(); now = s; s.start();
});
// المتصفح مش بيسمح بالصوت قبل أول ضغطة في الصفحة
async function ready() { try { wakeAudio(); } catch { return false; } for (let i = 0; i < 10 && audio.state !== 'running'; i++) await wait(50); return audio.state === 'running'; }

// نغمة، وبعدها جملتين بالكتير. ولو البرنامج مفتوح في كذا صفحة، واحدة بس بتتكلم
export function speak(keys) {
  if (!soundOn() || busy()) return;
  const what = keys.join() || 'ding', last = (localStorage.getItem(`gendy-academy-said-${store.me.id}`) || '').split(' ');
  if (last[0] === what && Date.now() - last[1] < 5000) return;
  localStorage.setItem(`gendy-academy-said-${store.me.id}`, `${what} ${Date.now()}`);
  line = line.then(async () => {
    if (!await ready() || busy()) return;
    note(880, 0, .7, .1); note(1175, .14, .9, .1); await wait(650);
    for (const k of keys.slice(0, 2)) { const b = await clip(k); if (b && soundOn() && !busy()) await playClip(b); }
  }).catch(() => {});
}
// للتجربة من صفحة الحساب: أول جملة موجودة من دول
export async function tryVoice(keys) {
  if (!await ready()) return false;
  for (const k of keys) { const b = await clip(k); if (b) { playClip(b); return true; } }
  return false;
}
