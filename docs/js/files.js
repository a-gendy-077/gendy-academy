// ملفات العربيات: الأصلي قبل التعديل والمتعدل بعده. أي حد يرفع، والسيرفر ما بيوريهاش غير للمدير والمشرف
import { store, AppError } from './store.js';
import { h, icon, toast, dialog, saveBlob } from './ui.js';
import { MAX_FILES, pickFiles, rawFile, sizeText } from './media.js';
import { byMake, makeOf } from './makes.js';

let x; export const setupFiles = y => { x = y; };
const KINDS = { original: ['الملف الأصلي', 'قبل التعديل', 'الملفات الأصلية'], edited: ['الملف المتعدل', 'بعد التعديل', 'الملفات المتعدلة'] };
export const kindName = k => k === 'original' ? 'أصلي' : 'متعدل';
export const filesCount = n => n === 1 ? 'ملف' : n === 2 ? 'ملفين' : n > 10 ? `${n} ملف` : `${n} ملفات`;
const newest = (a, b) => b.created_at.localeCompare(a.created_at), carTitle = f => f.car && x.carOf(f.car) ? x.carName(x.carOf(f.car)) : f.car_name;

// الخانتين في نافذة العربية. الملف بيتبعت بعد ما العربية نفسها تتحفظ
export const fileSlots = () => h`<div class="pair slots">${Object.entries(KINDS).map(([k, [t, sub]]) => h`<div class="slot" role="group" aria-label="${t}، ${sub}"><b>${t}</b><span class="sub">${sub}</span><ul data-list="${k}"></ul><button type="button" class="btn" data-pick="${k}">${icon('clip')}اختيار ملف</button></div>`)}</div><p class="hint slots-hint">الملفات بتروح للمدير والمشرف بس، وبتتحفظ زي ما هي من غير أي تغيير.</p>`;
export function wireSlots(d) {
  const picked = { original: [], edited: [] }; let sending = false;
  const show = () => { for (const k in picked) d.querySelector(`[data-list="${k}"]`).innerHTML = h`${picked[k].map((f, i) => h`<li><span><bdi>${f.name}</bdi><span class="sub">${f.busy ? 'بيترفع دلوقتي' : h`<bdi>${sizeText(f.size)}</bdi>`}</span></span><button type="button" class="icon-btn" data-off="${k}" data-i="${i}" aria-label="شيل ${f.name}" ${sending && h`disabled`}>${icon('x')}</button></li>`)}`; for (const b of d.querySelectorAll('[data-pick]')) b.disabled = sending; };
  d.addEventListener('click', async e => {
    const off = e.target.closest('[data-off]'), pick = e.target.closest('[data-pick]');
    if (off) { picked[off.dataset.off].splice(+off.dataset.i, 1); show(); }
    if (pick) try { const k = pick.dataset.pick, list = (await pickFiles('', true)).map(rawFile); if (picked[k].length + list.length > MAX_FILES) throw new AppError(`أقصى عدد ${MAX_FILES} ملفات في المرة.`); picked[k].push(...list); show(); } catch (ex) { toast(ex.message, { bad: true }); }
  });
  return {
    count: () => picked.original.length + picked.edited.length,
    async send(car) {
      sending = true;
      try { for (const k in picked) while (picked[k].length) { const f = picked[k][0]; f.busy = true; show(); try { await store.addCarFile(car, k, f); } catch (ex) { f.busy = false; throw new AppError(`البيانات اتحفظت، بس الملف ${f.name} ما اترفعش. اتأكد من النت ودوس الزرار تاني. ${ex.message}`); } picked[k].shift(); } }
      finally { sending = false; show(); }
    },
  };
}

const row = (f, inCar) => h`<li><div class="job"><span><b><bdi>${f.name}</bdi></b>${!inCar && h`<span class="line">${f.car && x.carOf(f.car) ? h`<a href="#/garage/${f.car}">${carTitle(f)}</a>` : `${carTitle(f)}، ملفها اتمسح من الجراج`}</span>`}<span class="sub"><bdi>${sizeText(f.size)}</bdi>، ${x.name(f.created_by)}، ${x.when(f.created_at)}</span></span><div class="actions"><button class="btn" data-act="get-car-file" data-id="${f.id}" aria-label="تنزيل ${f.name}">${icon('sheet')}تنزيل</button>${x.isAdmin() && h`<button class="icon-btn" data-act="drop-car-file" data-id="${f.id}" aria-label="مسح ${f.name}">${icon('x')}</button>`}</div></div></li>`;

// في صفحة العربية
export const carFiles = c => h`<div class="cols">${Object.entries(KINDS).map(([k, [, , many]]) => { const list = store.data.carFiles.filter(f => f.car === c.id && f.kind === k).sort(newest);
  return h`<section class="panel"><h2>${many}</h2>${list.length ? h`<ul class="jobs">${list.map(f => row(f, true))}</ul>` : h`<p class="empty">${k === 'original' ? 'لسه مفيش ملف أصلي.' : 'لسه مفيش ملف متعدل.'}</p>`}<div class="actions"><button class="btn" data-act="add-car-file" data-kind="${k}" data-id="${c.id}">${icon('plus')}إضافة ملف</button></div></section>`; })}</div>`;

// القسم نفسه: فولدر لكل ماركة، وجوه كل فولدر الأصلي والمتعدل. والبحث من بره بيدور في كل الفولدرات
const makeText = f => x.carOf(f.car)?.make || f.make, folders = () => byMake(store.data.carFiles, makeText);
const carsCount = n => n === 1 ? 'عربية واحدة' : n === 2 ? 'عربيتين' : n > 10 ? `${n} عربية` : `${n} عربيات`;
export function filesList(folder = x.ui.folder) {
  const q = x.ui.file.trim().toLowerCase(), all = folders(), hit = f => !q || [f.name, carTitle(f), makeOf(makeText(f)).name, x.carOf(f.car)?.vin || ''].some(t => t.toLowerCase().includes(q));
  if (!folder && !q) return all.length ? h`<ul class="folders">${all.map(m => { const n = k => m.rows.filter(f => f.kind === k).length; return h`<li><a href="#/files/${m.key}">${icon('folder')}<span><b>${m.name}</b><span class="sub">${carsCount(new Set(m.rows.map(f => f.car || f.car_name)).size)}</span></span><span class="kinds"><span>أصلي <b>${n('original')}</b></span><span>متعدل <b>${n('edited')}</b></span></span></a></li>`; })}</ul>` : h`<div class="empty big"><p>لسه مفيش ملفات. ضيفها وانت بتسجل العربية أو من صفحتها في الجراج، وهتتقسم لوحدها بالماركة.</p></div>`;
  const rows = (folder ? all.find(m => m.key === folder)?.rows || [] : store.data.carFiles).filter(hit);
  return h`<div class="cols">${Object.entries(KINDS).map(([k, [, , many]]) => { const list = rows.filter(f => f.kind === k).sort(newest);
    return h`<section class="panel"><h2>${many}${list.length > 0 && h`<span class="sub"> ${list.length}</span>`}</h2>${list.length ? h`<ul class="jobs">${list.map(f => row(f))}</ul>` : h`<p class="empty">${q ? `مفيش ملفات هنا فيها «${x.ui.file.trim()}».` : k === 'original' ? 'لسه مفيش ملفات أصلية.' : 'لسه مفيش ملفات متعدلة.'}</p>`}</section>`; })}</div>`;
}
export function filesView(folder = '') {
  if (x.ui.folder !== folder) { x.ui.folder = folder; x.ui.file = ''; }
  const m = folder && folders().find(r => r.key === folder);
  return h`${x.garageTabs('files')}${folder && h`<a class="back" href="#/files">${icon('right')}كل الماركات</a>`}<header class="head"><div><h1>${folder ? m ? `ملفات ${m.name}` : 'الفولدر فاضي' : 'ملفات العربيات'}</h1><p>${folder ? 'الملف قبل التعديل وبعده لكل عربية من الماركة دي' : 'فولدر لكل ماركة، وجواه الملف قبل التعديل وبعده. بيظهروا للمدير والمشرف بس'}</p></div>
    <div class="bar-tools wide-tools"><label class="search">${icon('search')}<span class="vh">بحث في الملفات</span><input id="fileq" type="search" value="${x.ui.file}" placeholder="اسم الملف أو العربية أو رقم الشاسيه"></label></div></header><div id="files">${filesList()}</div>`;
}

const fileOf = id => store.data.carFiles.find(f => f.id === id);
export const FILE_ACTIONS = {
  async 'get-car-file'(d) { const f = fileOf(d.id); toast('الملف بينزل'); saveBlob(f.name, await store.getCarFile(f.path)); },
  async 'add-car-file'(d) {
    const list = (await pickFiles('', true)).map(rawFile); if (!list.length) return;
    if (list.length > MAX_FILES) throw new AppError(`أقصى عدد ${MAX_FILES} ملفات في المرة.`);
    toast(`${filesCount(list.length)} بيترفع`);
    try { for (const f of list) await store.addCarFile(d.id, d.kind, f); } finally { await store.reload(); x.render(); }
    toast(list.length === 1 ? 'الملف اتحفظ' : 'الملفات اتحفظت');
  },
  'drop-car-file'(d) { const f = fileOf(d.id); dialog({ title: 'مسح الملف؟', ok: 'مسح الملف', danger: true, body: h`<p>الملف ال${kindName(f.kind)} «<bdi>${f.name}</bdi>» بتاع ${carTitle(f)} هيتمسح نهائي ومش هينفع يرجع.</p>`, async submit() { await store.deleteCarFile(f); await store.reload(); x.render(); toast('الملف اتمسح'); } }); },
};
