// أدوات الواجهة: قالب بيأمن أي نص مكتوب، أيقونات، نوافذ، تنبيهات

class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const enc = v => v == null || v === false || v === true ? ''
  : v instanceof Html ? v.s
  : Array.isArray(v) ? v.map(enc).join('')
  : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const h = (parts, ...vals) => new Html(parts.reduce((a, p, i) => a + p + (i < vals.length ? enc(vals[i]) : ''), ''));

const PATHS = {
  gauge: 'M4 18a9 9 0 1 1 16 0M12 14l4-5M12 14h.01',
  day: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  eye: 'M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ecu: 'M4 4h16v11H4zM7 15v5h10v-5M10.3 17.5V20M13.7 17.5V20M2 7.5h2M2 11.5h2M20 7.5h2M20 11.5h2M8 8h8M8 11h4',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7M18 14.5a6 6 0 0 1 4 5.5v1',
  badge: 'M5 4h14v16H5zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 17a4 4 0 0 1 8 0',
  log: 'M5 5h14M5 10h14M5 15h9M5 20h6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5', check: 'M5 12.5l4.5 4.5L19 7.5', checks: 'M2 12.5l4.5 4.5L16 7.5M11.5 16l1 1L22 7.5', down: 'M6 9l6 6 6-6', up: 'M9 7l-5 5 5 5M4 12h9a7 7 0 0 1 7 7', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', forward: 'M15 7l5 5-5 5M20 12h-9a7 7 0 0 0-7 7', x: 'M6 6l12 12M18 6L6 18', dash: 'M6 12h12',
  minus: 'M5 12h14', pin: 'M12 21c4.7-4.6 7-8.1 7-11a7 7 0 1 0-14 0c0 2.9 2.3 6.4 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', plus: 'M12 5v14M5 12h14', right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7',
  phone: 'M6 3h4l1.5 5L9 10a12 12 0 0 0 5 5l2-2.5 5 1.5v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z',
  chat: 'M4 20l1.3-4A8.5 8.5 0 1 1 8.5 19z', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  print: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z', sheet: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  car: 'M4 16v-4l2-6h12l2 6v4M4 12h16M4 16h16v3h-3v-3M4 16v3h3v-3M8 14h.01M16 14h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', mute: 'M9 9v2a3 3 0 0 0 5 2.2M15 10V6a3 3 0 0 0-5.8-1M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 3l16 18',
  video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3', novideo: 'M7 6h8v8M15 10l6-3v10l-3-1.5M14 18H3V6M3 3l18 18', hang: 'M3 14v-2c5-5 13-5 18 0v2a1 1 0 0 1-1.3 1l-3.2-1a1 1 0 0 1-.7-1v-2a12 12 0 0 0-7.6 0v2a1 1 0 0 1-.7 1l-3.2 1A1 1 0 0 1 3 14z', grow: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5', pause: 'M8 5v14M16 5v14',
  get: 'M12 4v11M7 10l5 5 5-5M5 20h14', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', bell: 'M6 16v-6a6 6 0 0 1 12 0v6l2 2H4zM10 21h4', ask: 'M9 9a3 3 0 1 1 4.2 2.7c-.8.4-1.2.9-1.2 1.8M12 17h.01', link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1', come: 'M14 4h5v16h-5M4 12h11M11 8l4 4-4 4', leave: 'M10 4H5v16h5M20 12H9M16 8l4 4-4 4',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',
  tool: 'M15 3a5 5 0 0 0-4.6 6.9L3 17.3 6.7 21l7.4-7.4A5 5 0 0 0 20.6 7L17 10.5 13.5 7z',
  wallet: 'M4 7h15v12H4zM4 7l11-3v3M19 11h-4a2 2 0 0 0 0 4h4', clip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7', file: 'M6 3h8l4 4v14H6zM14 3v4h4', folder: 'M3 6h6l2 3h10v10H3z', play: 'M8 5l11 7-11 7z', send: 'M20 4L3 11l7 3 3 7zM10 14l4-4', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};
export const icon = n => new Html(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`);

const toastBox = document.getElementById('toast');
let timer;
export function toast(text, { bad = false, undo } = {}) {
  clearTimeout(timer);
  toastBox.className = bad ? 'bad' : '';
  toastBox.innerHTML = h`<span>${text}</span>${undo && h`<button type="button">تراجع</button>`}`;
  if (undo) toastBox.querySelector('button').onclick = () => { hide(); undo(); };
  try { toastBox.hidePopover(); } catch {}
  toastBox.showPopover?.();
  toastBox.dataset.on = '1';
  timer = setTimeout(hide, bad ? 8000 : 5000);
}
function hide() { delete toastBox.dataset.on; try { toastBox.hidePopover(); } catch {} }

// نافذة: submit بترجع خطأ على الخانة {field, text} أو بترمي AppError، غير كده بتقفل
export function dialog({ title, body, ok, danger, submit, side, later }) {
  const d = document.createElement('dialog');
  if (side) d.className = 'side';
  d.innerHTML = h`<form novalidate>
    <header><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="إغلاق">${icon('x')}</button></header>
    <div class="dialog-body">${body}</div>
    <p class="form-error" role="alert" hidden></p>
    <footer>${ok && h`<button class="btn ${danger ? 'danger' : 'primary'}">${ok}</button>`}<button type="button" class="btn" data-close>${later || (ok ? 'إلغاء' : 'إغلاق')}</button></footer>
  </form>`;
  d.querySelector('h2').id = 'dt' + Date.now();
  d.setAttribute('aria-labelledby', d.querySelector('h2').id);
  const form = d.querySelector('form'), err = d.querySelector('.form-error');
  d.addEventListener('click', e => e.target.closest('[data-close]') && d.close());
  d.addEventListener('close', () => d.remove());
  if (submit && form.querySelector('.field')) d.classList.add('entry');
  // الاختيار السريع بيكتب القيمة في الخانة، و«غير كده» بيفتح الخانة نفسها. والزرارين بيزودوا العدد وينقصوه
  form.addEventListener('change', e => {
    const name = e.target.name?.endsWith('_q') && e.target.name.slice(0, -2); if (!name) return;
    const input = form.elements[name], other = e.target.value === '~'; form.querySelector(`[data-box="${name}"]`).hidden = !other;
    if (!other) input.value = e.target.value; else { if (input.type !== 'date') input.value = ''; input.focus(); }
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  form.addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (!b) return; const input = b.parentElement.querySelector('input'); input.value = Math.max(+input.min || 0, (parseInt(input.value) || 0) + +b.dataset.step); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!submit) return;
    const btn = form.querySelector('footer .btn');
    err.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
    form.querySelectorAll('.field-error').forEach(x => x.remove());
    btn.disabled = true;
    try {
      const bad = await submit(Object.fromEntries([...new FormData(form)].filter(([k]) => !k.endsWith('_q'))), form, e.submitter);
      if (!bad) return d.close();
      const input = form.elements[bad.field], box = input.closest('[data-box]'), more = input.closest('details');
      if (box) box.hidden = false; if (more) more.open = true;
      input.setAttribute('aria-invalid', 'true');
      const p = document.createElement('p');
      p.className = 'field-error'; p.id = 'err-' + bad.field; p.textContent = bad.text;
      input.setAttribute('aria-describedby', p.id);
      input.closest('.field').append(p); input.focus();
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
    } finally { btn.disabled = false; }
  });
  document.body.append(d);
  d.showModal();
  const one = form.querySelector('.dialog-body input, .dialog-body textarea');
  (one?.type === 'radio' && form.querySelector(`input[name="${one.name}"]:checked`) || one)?.focus();
  return d;
}

export const field = (label, name, { value = '', type = 'text', hint, attrs = '' } = {}) => h`<div class="field">
  <label for="f-${name}">${label}</label>
  <input id="f-${name}" name="${name}" type="${type}" value="${value}" ${new Html(attrs)}>
  ${hint && h`<p class="hint">${hint}</p>`}</div>`;
export const area = (label, name, value = '', max = 500) => h`<div class="field"><label for="f-${name}">${label}</label>
  <textarea id="f-${name}" name="${name}" rows="3" maxlength="${max}">${value}</textarea></div>`;
export const select = (label, name, options, value) => h`<div class="field"><label for="f-${name}">${label}</label>
  <select id="f-${name}" name="${name}">${options.map(([v, t]) => h`<option value="${v}" ${v === value && new Html('selected')}>${t}</option>`)}</select></div>`;

export const download = (name, text) => saveBlob(name, new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
export function saveBlob(name, blob) {
  if (window.ElgendyPhone) { const f = new FileReader(); f.onload = () => window.ElgendyPhone.post(`save\n${name}|${blob.type}\n${f.result.split(',')[1]}`); return f.readAsDataURL(blob); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
