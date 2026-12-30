// خريطة صغيرة من غير مكتبات: مربعات OpenStreetMap، وفوقها مكان كل مدرب. الشكل بيفضل زي ما سيبته لما الشاشة تتحدث
import { h, icon } from './ui.js';
const T = 256, at = { lat: 0, lng: 0, z: 15, free: false, fit: false, follow: null }, shown = new Map(), trip = new Map();
let run = 0;
const x = (lng, z) => (lng + 180) / 360 * T * 2 ** z, y = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T * 2 ** z; };
const lng = (px, z) => px / (T * 2 ** z) * 360 - 180, lat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (T * 2 ** z)))) * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function fitAll() { Object.assign(at, { free: false, fit: false, follow: null }); }
// اللي بندوس على اسمه الخريطة بتفضل ماشية معاه لحد ما نحركها بإيدينا
export function goTo(p) { Object.assign(at, { lat: p.lat, lng: p.lng, z: 18, free: true, follow: p.who }); }

export function drawMap(box, points, pin) {
  if (!box.firstChild) {
    box.innerHTML = h`<div class="map-tiles"></div><div class="map-near"></div><div class="map-pins"></div><div class="map-zoom"><button type="button" class="icon-btn" data-z="1" aria-label="قرب">${icon('plus')}</button><button type="button" class="icon-btn" data-z="-1" aria-label="بعد">${icon('minus')}</button></div><a class="map-by" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" dir="ltr">© OpenStreetMap</a>`;
    let drag = null;
    box.addEventListener('pointerdown', e => { if (e.target.closest('button, a')) return; drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', e => { if (!drag) return; const cx = x(at.lng, at.z) - (e.clientX - drag.x), cy = y(at.lat, at.z) - (e.clientY - drag.y); at.lng = lng(cx, at.z); at.lat = clamp(lat(cy, at.z), -85, 85); at.free = true; at.follow = null; drag = { x: e.clientX, y: e.clientY }; paint(box); });
    for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => drag = null);
    box.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b) { at.z = clamp(at.z + +b.dataset.z, 3, 19); at.free = true; paint(box); } });
    new ResizeObserver(() => paint(box)).observe(box);
  }
  const html = String(h`${points.map(p => h`<div class="map-pin ${p.old && 'old'}">${pin(p)}</div>`)}`), pins = box.querySelector('.map-pins');
  if (box.html !== html) { pins.innerHTML = html; box.html = html; box.querySelector('.map-near').innerHTML = points.map(() => '<i></i>').join(''); }
  box.points = points; glide(box, points);
}
// العلامة بتمشي من غير وقفات: كل نقطة بتاخد في الطريق أكتر شوية من الوقت اللي بين النقطتين، وكل مدرب لوحده
function glide(box, points) {
  const me = ++run, t0 = performance.now(), still = document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const p of points) {
    const s = shown.get(p.who), old = trip.get(p.who);
    if (s && old && old.to.lat === p.lat && old.to.lng === p.lng) continue;
    const jump = still || !s || Math.abs(s.lat - p.lat) + Math.abs(s.lng - p.lng) > .02;
    const since = t0 - (old?.at ?? -1e9), gap = since < 5000 ? (old.gap || 1000) * .7 + since * .3 : 1000; // متوسط الوقت بين النقط، عشان نقطة بدري شوية ما تسرعش العلامة وتوقفها
    trip.set(p.who, { gap, from: jump ? p : { ...s }, to: { lat: p.lat, lng: p.lng }, at: t0, ms: jump ? 0 : clamp(gap * 1.5, 700, 3500) });
  }
  const step = () => {
    if (me !== run || !box.isConnected) return;
    let more = false; const now = performance.now();
    for (const p of points) { const { from, to, at: t, ms } = trip.get(p.who), k = ms ? clamp((now - t) / ms, 0, 1) : 1; if (k < 1) more = true; shown.set(p.who, k === 1 ? to : { lat: from.lat + (to.lat - from.lat) * k, lng: from.lng + (to.lng - from.lng) * k }); }
    paint(box); if (more) requestAnimationFrame(step);
  };
  step();
}
function paint(box) {
  const w = box.clientWidth, hh = box.clientHeight, pts = box.points?.map(p => ({ ...p, ...shown.get(p.who) })); if (!w || !pts?.length) return;
  const led = at.follow && pts.find(p => p.who === at.follow); if (led) { at.lat = led.lat; at.lng = led.lng; }
  // بنظبط الخريطة من جديد بس لما حد يقرب يخرج منها، عشان ما تتهزش مع كل خطوة
  const inside = p => Math.abs(x(p.lng, at.z) - x(at.lng, at.z)) < w / 2 - 45 && Math.abs(y(p.lat, at.z) - y(at.lat, at.z)) < hh / 2 - 45;
  if (!at.free && (at.fit !== pts.length || !pts.every(inside))) {
    at.fit = pts.length;
    const la = pts.map(p => p.lat), ln = pts.map(p => p.lng), [n, s, e, o] = [Math.max(...la), Math.min(...la), Math.max(...ln), Math.min(...ln)];
    at.z = 17; while (at.z > 3 && (x(e, at.z) - x(o, at.z) > w - 150 || y(s, at.z) - y(n, at.z) > hh - 150)) at.z--;
    at.lng = (e + o) / 2; at.lat = lat((y(n, at.z) + y(s, at.z)) / 2, at.z);
  }
  // المربعات ثابتة جنب بعضها، والطبقة كلها هي اللي بتتحرك، فالحركة ناعمة من غير فواصل
  const { z } = at, left = x(at.lng, z) - w / 2, top = y(at.lat, z) - hh / 2, max = 2 ** z, tiles = box.querySelector('.map-tiles'), ox = Math.floor(left / T), oy = Math.floor(top / T), old = new Map([...tiles.children].map(i => [i.dataset.k, i]));
  for (let i = Math.floor(left / T); i * T < left + w; i++) for (let j = Math.floor(top / T); j * T < top + hh; j++) {
    if (j < 0 || j >= max) continue;
    const k = `${z}/${(i % max + max) % max}/${j}`; let img = old.get(k); old.delete(k);
    if (!img) { img = new Image(T, T); img.alt = ''; img.draggable = false; img.dataset.k = k; img.referrerPolicy = 'strict-origin-when-cross-origin'; img.src = `https://tile.openstreetmap.org/${k}.png`; tiles.append(img); }
    img.style.transform = `translate(${(i - ox) * T}px, ${(j - oy) * T}px)`;
  }
  old.forEach(i => i.remove());
  tiles.style.transform = `translate(${ox * T - left}px, ${oy * T - top}px)`;
  const pins = box.querySelector('.map-pins').children, near = box.querySelector('.map-near').children;
  pts.forEach((p, i) => {
    const move = `translate(${(x(p.lng, z) - left).toFixed(2)}px, ${(y(p.lat, z) - top).toFixed(2)}px)`, r = p.accuracy / (156543 * Math.cos(p.lat * Math.PI / 180) / 2 ** z);
    pins[i].style.transform = move; near[i].hidden = !(r > 24); near[i].style.cssText = `transform:${move};width:${2 * r}px;height:${2 * r}px;margin:${-r}px`;
  });
}
