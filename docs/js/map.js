// خريطة صغيرة من غير مكتبات: مربعات OpenStreetMap، وفوقها مكان كل مدرب. الشكل بيفضل زي ما سيبته لما الشاشة تتحدث
import { h, icon } from './ui.js';
const T = 256, at = { lat: 0, lng: 0, z: 15, free: false, fit: false, follow: null }, shown = new Map();
let run = 0;
const x = (lng, z) => (lng + 180) / 360 * T * 2 ** z, y = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T * 2 ** z; };
const lng = (px, z) => px / (T * 2 ** z) * 360 - 180, lat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (T * 2 ** z)))) * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function fitAll() { Object.assign(at, { free: false, fit: false, follow: null }); }
// اللي بندوس على اسمه الخريطة بتفضل ماشية معاه لحد ما نحركها بإيدينا
export function goTo(p) { Object.assign(at, { lat: p.lat, lng: p.lng, z: 17, free: true, follow: p.who }); }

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
// العلامة بتمشي للمكان الجديد بدل ما تنط
function glide(box, points) {
  const me = ++run, t0 = performance.now(), from = points.map(p => { const s = shown.get(p.who); return s && Math.abs(s.lat - p.lat) + Math.abs(s.lng - p.lng) < .02 ? { ...s } : p; });
  const moves = !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches && points.some((p, i) => from[i].lat !== p.lat || from[i].lng !== p.lng);
  const step = () => {
    if (me !== run || !box.isConnected) return;
    const k = moves ? Math.min(1, (performance.now() - t0) / 1500) : 1;
    points.forEach((p, i) => shown.set(p.who, k === 1 ? { lat: p.lat, lng: p.lng } : { lat: from[i].lat + (p.lat - from[i].lat) * k, lng: from[i].lng + (p.lng - from[i].lng) * k }));
    paint(box); if (k < 1) requestAnimationFrame(step);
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
    at.z = 16; while (at.z > 3 && (x(e, at.z) - x(o, at.z) > w - 150 || y(s, at.z) - y(n, at.z) > hh - 150)) at.z--;
    at.lng = (e + o) / 2; at.lat = lat((y(n, at.z) + y(s, at.z)) / 2, at.z);
  }
  const { z } = at, left = x(at.lng, z) - w / 2, top = y(at.lat, z) - hh / 2, max = 2 ** z, tiles = box.querySelector('.map-tiles'), old = new Map([...tiles.children].map(i => [i.dataset.k, i]));
  for (let i = Math.floor(left / T); i * T < left + w; i++) for (let j = Math.floor(top / T); j * T < top + hh; j++) {
    if (j < 0 || j >= max) continue;
    const k = `${z}/${(i % max + max) % max}/${j}`; let img = old.get(k); old.delete(k);
    if (!img) { img = new Image(T, T); img.alt = ''; img.draggable = false; img.dataset.k = k; img.referrerPolicy = 'strict-origin-when-cross-origin'; img.src = `https://tile.openstreetmap.org/${k}.png`; tiles.append(img); }
    img.style.transform = `translate(${Math.round(i * T - left)}px, ${Math.round(j * T - top)}px)`;
  }
  old.forEach(i => i.remove());
  const pins = box.querySelector('.map-pins').children, near = box.querySelector('.map-near').children;
  pts.forEach((p, i) => {
    const move = `translate(${Math.round(x(p.lng, z) - left)}px, ${Math.round(y(p.lat, z) - top)}px)`, r = p.accuracy / (156543 * Math.cos(p.lat * Math.PI / 180) / 2 ** z);
    pins[i].style.transform = move; near[i].hidden = !(r > 24); near[i].style.cssText = `transform:${move};width:${2 * r}px;height:${2 * r}px;margin:${-r}px`;
  });
}
