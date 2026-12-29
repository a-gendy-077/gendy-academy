// اشتراك جديد (تجريبي): المدرب بيطلب كود لطالب دفع تمن الكورس، والإدارة بتديله الكود، والكورس بيتفعل لما يتكتب صح
import { store, AppError } from './store.js';
import { h, icon, toast, dialog, field, area } from './ui.js';
import { KINDS, addDays, cleanPhone, fullDate, today } from './plan.js';

let x; export const setupEnroll = y => { x = y; };
const lead = () => store.me.role !== 'trainer', one = id => store.data.enrolls.find(e => e.id === id), codeOf = id => store.data.codes.find(c => c.enroll === id);
export const waitingEnrolls = () => store.data.enrolls.filter(e => !e.done_at).sort((a, b) => a.created_at.localeCompare(b.created_at));
export const enrollNews = () => x.on() ? waitingEnrolls().filter(e => lead() || e.asked_by === store.me.id).length : 0;
const after = async text => { await store.reload(); x.render(); toast(text); };

export function enrollView(tabs, tag) {
  const wait = waitingEnrolls(), done = store.data.enrolls.filter(e => e.done_at).sort((a, b) => b.done_at.localeCompare(a.done_at)).slice(0, 20);
  return h`${tabs}<header class="head"><div><h1>اشتراك جديد ${tag}</h1><p>${lead() ? 'المدرب بيطلب الكود بعد ما الطالب يدفع، وانت بتديهوله' : 'الطالب دفع؟ اطلب كود من المدير أو المشرف، واكتبه هنا'}</p></div><button class="btn primary" data-act="enroll">${icon('plus')}طلب كود لطالب</button></header>
    <section class="panel"><h2>مستني التفعيل${wait.length > 0 && h` <span class="news">${wait.length}</span>`}</h2>${wait.length ? h`<ul class="jobs enrolls">${wait.map(e => { const c = codeOf(e.id), own = e.asked_by === store.me.id;
      return h`<li><div class="job"><span><b>${e.name}</b><span class="sub"><bdi>${e.phone}</bdi>، يبدأ ${fullDate(e.start_date)}، ${e.trainer_id ? x.name(e.trainer_id) : 'من غير مدرب'}</span><span class="sub">${KINDS[e.kind] || KINDS.normal}، ${e.kind === 'uni' ? '8 محاضرات' : '16 محاضرة'}</span><span class="sub">طلبه ${own ? 'انت' : x.name(e.asked_by)}، ${x.when(e.created_at)}</span>${e.notes && h`<span class="line pre">${e.notes}</span>`}</span><span class="state ok">دفع تمن الكورس</span></div>
        ${c && h`<div class="code"><span class="sub">كود التفعيل</span><bdi>${c.code}</bdi>${c.tries >= 5 && h`<span class="state bad">وقف بعد 5 محاولات غلط</span>`}</div>`}
        <div class="actions">${c && !own && x.active(e.asked_by) && c.tries < 5 && h`<button class="btn primary" data-act="send-code" data-id="${e.id}">${icon('chat')}ابعت الكود لـ ${x.name(e.asked_by)}</button>`}${(own || lead()) && h`<button class="btn ${own && !c && 'primary'}" data-act="use-code" data-id="${e.id}">كتابة الكود</button>`}${c && h`<button class="btn" data-act="new-code" data-id="${e.id}">كود جديد</button>`}${(own || lead()) && h`<button class="btn" data-act="drop-enroll" data-id="${e.id}">إلغاء الطلب</button>`}</div></li>`; })}</ul>` : h`<p class="empty">مفيش طلبات مستنية كود.</p>`}</section>
    ${done.length > 0 && h`<section class="panel after"><h2>اتفعلوا</h2><ul class="jobs">${done.map(e => { const s = store.data.students.find(r => r.id === e.student), row = h`<span><b>${e.name}</b><span class="sub">فعله ${x.name(e.done_by)}، ${x.when(e.done_at)}</span></span><span class="state ok">الكورس شغال</span>`; return h`<li>${s ? h`<a class="job" href="#/student/${s.id}">${row}</a>` : h`<div class="job">${row}</div>`}</li>`; })}</ul></section>`}`;
}
function askDialog() {
  const team = store.data.profiles.filter(p => p.role === 'trainer' && p.active); let warned = '';
  dialog({
    title: 'طلب كود لطالب جديد', ok: 'إرسال الطلب',
    body: h`${field('اسم الطالب', 'name', { attrs: 'required maxlength="120" autocomplete="off"' })}
      ${field('رقم التليفون', 'phone', { type: 'tel', attrs: 'required inputmode="tel" autocomplete="off" dir="ltr"' })}
      ${x.kindField()}
      ${x.people('مع أنهي مدرب؟', 'trainer_id', team, store.me.role === 'trainer' ? store.me.id : '', 'من غير مدرب')}
      ${x.quick('هيبدأ إمتى؟', 'start_date', [0, 1].map(n => addDays(today(), n)).map(d => [d, x.dayText(d)]), today(), 'يوم تاني', field('تاريخ البداية', 'start_date', { value: today(), type: 'date' }))}
      <label class="paid"><input type="checkbox" name="paid"><span>الطالب دفع تمن الكورس</span></label>
      ${x.moreFields(false, 'ملاحظات، اختياري', area('ملاحظات', 'notes', '', 2000))}<p class="hint">الطلب هيوصل للمدير والمشرف، والكورس يتفعل أول ما تكتب الكود اللي هيدوهولك. لو الطالب متضاف في المتابعة بنفس الاسم والرقم، التفعيل هيتربط بيه.</p>`,
    async submit(v) {
      if (!v.kind) throw new AppError('اختار نوع الطالب، عشان عدد المحاضرات يتحسب صح.');
      const row = { kind: v.kind, name: v.name.trim().replace(/\s+/g, ' '), phone: cleanPhone(v.phone), trainer_id: v.trainer_id || null, start_date: v.start_date, notes: v.notes.trim(), paid: !!v.paid };
      if (row.name.length < 3) return { field: 'name', text: 'اكتب اسم الطالب.' };
      if (!/^\+?\d{8,15}$/.test(row.phone)) return { field: 'phone', text: 'الرقم مش مظبوط. مثال: 01012345678' };
      if (!/^\d{4}-\d\d-\d\d$/.test(row.start_date)) return { field: 'start_date', text: 'اختار تاريخ البداية.' };
      if (waitingEnrolls().some(e => e.phone === row.phone)) return { field: 'phone', text: 'الرقم ده ليه طلب مستني كود فعلاً.' };
      const twin = store.data.students.find(s => s.phone === row.phone && s.name !== row.name);
      if (twin && warned !== row.phone) { warned = row.phone; return { field: 'phone', text: `الرقم ده متسجل باسم ${twin.name}. لو طالب تاني فعلاً، دوس إرسال مرة كمان.` }; }
      if (!row.paid) throw new AppError('الكود بيتطلب بعد ما الطالب يدفع. علم على «الطالب دفع تمن الكورس».');
      await store.saveRow('enrolls', null, row); location.hash = '#/enrolls'; await after('الطلب وصل للمدير والمشرف');
    },
  });
}
const useDialog = e => dialog({
  title: `تفعيل كورس ${e.name}`, ok: 'تفعيل الكورس', body: field('كود التفعيل', 'code', { hint: '6 أرقام بيديهالك المدير أو المشرف.', attrs: 'required maxlength="12" inputmode="numeric" autocomplete="off" dir="ltr"' }),
  async submit(v) {
    const code = v.code.replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632).replace(/\D/g, '');
    if (code.length !== 6) return { field: 'code', text: 'الكود 6 أرقام.' };
    const r = await store.activate(e.id, code);
    if (!r.student) return { field: 'code', text: r.left ? `الكود غلط. فاضل لك ${r.left === 1 ? 'محاولة واحدة' : r.left === 2 ? 'محاولتين' : `${r.left} محاولات`}.` : 'الكود وقف بعد 5 محاولات غلط. اطلب كود جديد من المدير أو المشرف.' };
    await store.reload(); location.hash = `#/student/${r.student}`; toast(`كورس ${e.name} اتفعل`);
  },
});
const find = id => { const e = one(id); if (!e || e.done_at) throw new AppError('الطلب ده اتفعل أو اتلغى.'); return e; };
export const ENROLL_ACTIONS = {
  enroll: askDialog, 'use-code': d => useDialog(find(d.id)),
  async 'send-code'(d) { const e = find(d.id); store.keep(await store.sendMessage(`كود تفعيل كورس ${e.name}: ${codeOf(e.id).code}`, null, `chat:${e.asked_by}`)); x.render(); toast(`الكود اتبعت لـ ${x.name(e.asked_by)} في الشات`); },
  async 'new-code'(d) { await store.renewCode(d.id); await after('الكود القديم وقف، والجديد ظهر'); },
  'drop-enroll': d => { const e = find(d.id); dialog({ title: `إلغاء طلب ${e.name}؟`, ok: 'إلغاء الطلب', danger: true, body: h`<p>الطلب والكود بتاعه هيتشالوا. ولو احتجته تاني هتعمل طلب جديد.</p>`, async submit() { await store.deleteRow('enrolls', e.id); await after('الطلب اتلغى'); } }); },
};
