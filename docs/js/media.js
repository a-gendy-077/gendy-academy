// تجهيز الصور والملفات قبل ما تتبعت
import { AppError } from './store.js';
import * as config from './config.js';

export const MAX_MB = config.FILES === 'r2' ? 100 : 25, MAX_FILES = 10;
const SHOW = { image: /^image\/(jpeg|png|webp|gif)$/, video: /^video\/(mp4|webm|quicktime)$/, audio: /^audio\/(mpeg|mp4|ogg|wav|webm|aac|x-m4a)$/ };
export const kindOf = type => Object.keys(SHOW).find(k => SHOW[k].test(type)) || 'file';
export const sizeText = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export const pickFiles = (accept, multiple) => new Promise(ok => {
  const i = document.createElement('input');
  const end = list => { i.remove(); ok(list); };
  Object.assign(i, { type: 'file', accept, multiple, hidden: true, onchange: () => end([...i.files]), oncancel: () => end([]) });
  document.body.append(i); i.click();
});

// إعادة الرسم بتصغر الصورة وبتشيل بيانات المكان والكاميرا منها
async function redraw(file, max, square) {
  const b = await createImageBitmap(file), side = Math.min(b.width, b.height);
  const sw = square ? side : b.width, sh = square ? side : b.height, k = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  b.close();
  return c;
}

export async function prepareFile(file) {
  const name = (file.name || 'ملف').slice(-200);
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
    try {
      const c = await redraw(file, 1920), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
      if (blob) return { blob, name: name.replace(/\.\w+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size, w: c.width, h: c.height };
    } catch { /* صورة ما اتفتحتش: تتبعت زي ما هي كملف */ return check({ blob: file, name, type: 'application/octet-stream', size: file.size }); }
  }
  // أي نوع مش معروف بيتبعت كملف للتنزيل بس، ومش بيتفتح جوه البرنامج
  return check({ blob: file, name, type: kindOf(file.type) === 'file' ? 'application/octet-stream' : file.type, size: file.size });
}
// ملفات العربيات بتترفع زي ما هي بالظبط، حتى لو صورة
export const rawFile = file => check({ blob: file, name: (file.name || 'ملف').slice(-200), type: 'application/octet-stream', size: file.size });
// رسالة صوتية: بترجع التسجيل نفسه، stop بيخلصه وcancel بيرميه
export const micOff = (e, cam) => new AppError(e.name === 'NotFoundError' ? `مفيش ${cam ? 'كاميرا متوصلة' : 'مايك متوصل'} بالجهاز.` : e.name === 'NotReadableError' ? `${cam ? 'الكاميرا' : 'المايك'} شغال في برنامج تاني. اقفله وجرب تاني.` : `${cam ? 'الكاميرا مقفولة' : 'المايك مقفول'}. اسمح للبرنامج من إعدادات المتصفح أو ويندوز وجرب تاني.`);
export async function recordVoice(done) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new AppError('المتصفح ده مش بيسجل صوت.');
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { throw micOff(e); }
  const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x));
  const r = new MediaRecorder(s, { mimeType: type, audioBitsPerSecond: 48000 }), parts = [], at = Date.now(); let keep = true;
  const stop = () => { if (r.state !== 'inactive') r.stop(); }, limit = setTimeout(stop, 5 * 60000);
  r.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  r.onstop = () => { clearTimeout(limit); s.getTracks().forEach(t => t.stop()); const kind = r.mimeType.split(';')[0], blob = new Blob(parts, { type: kind }), d = Math.max(1, Math.round((Date.now() - at) / 1000)); done(keep && blob.size ? { blob, name: `رسالة صوتية.${kind.endsWith('mp4') ? 'm4a' : kind.split('/')[1]}`, type: kind, size: blob.size, d } : null); };
  r.start(1000);
  return { at, stop, cancel() { keep = false; stop(); } };
}
function check(f) {
  if (!f.size) throw new AppError(`الملف ${f.name} فاضي.`);
  if (f.size > MAX_MB * 1048576) throw new AppError(`${f.name} حجمه ${sizeText(f.size)}، وأقصى حجم ${MAX_MB} MB.`);
  return f;
}

export async function avatarFrom(file) {
  try { return (await redraw(file, 192, true)).toDataURL('image/jpeg', .85); } catch { throw new AppError('الصورة دي ما اتفتحتش. جرب صورة JPG أو PNG.'); }
}
