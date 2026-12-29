// صفحة صاحب العربية: من غير حساب، وبتعرض نوع العربية وخطوتها بس
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { h, icon } from './ui.js';
import { fullDate } from './plan.js';

const box = document.getElementById('car');
const TITLE = ['عربيتك وصلت ومستنية دورها', 'شغالين على عربيتك دلوقتي', 'عربيتك جاهزة، تقدر تستلمها', 'عربيتك اتسلمت'];
const STEPS = ['وصلت الجراج', 'تحت الشغل', 'جاهزة للتسليم', 'اتسلمت'];
const api = (name, body) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
const rate = h`<form class="panel rate" id="rate"><h2>إيه رأيك في الشغل؟</h2><fieldset><legend class="vh">التقييم من 5</legend>${[5, 4, 3, 2, 1].map(n => h`<input type="radio" name="stars" id="s${n}" value="${n}" required><label for="s${n}">${icon('star')}<span class="vh">${n} من 5</span></label>`)}</fieldset>
  <div class="field"><label for="note">حابب تقول حاجة؟</label><textarea id="note" name="note" rows="3" maxlength="500"></textarea></div><p class="form-error" role="alert" hidden></p><button class="btn primary big">ابعت التقييم</button></form>`;
const pay = q => h`${Number(q.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه`;
const quote = q => q.agreed == null ? h`<form class="panel rate" id="quote" data-id="${q.id}"><h2>عرض السعر</h2><p class="price">${pay(q)}</p><p class="pre">${q.details}</p>
  <div class="field"><label for="note">حابب تقول حاجة؟</label><textarea id="note" name="note" rows="2" maxlength="500"></textarea></div><p class="form-error" role="alert" hidden></p><div class="actions"><button class="btn primary big" value="1">موافق على السعر</button><button class="btn big" value="0">مش موافق</button></div></form>`
  : h`<section class="panel"><h2>${q.agreed ? `انت وافقت على ${pay(q)}` : 'انت ما وافقتش على العرض'}</h2><p class="pre">${q.agreed ? q.details : 'الجراج وصله ردك وهيكلمك.'}</p></section>`;
const page = (title, text, extra) => h`<section class="hero"><div><h1>${title}</h1><p>${text}</p></div><img class="art" src="assets/art-car.svg" alt="" width="400" height="280"></section>${extra}`;
let drawn = '';
function draw(html) { html = String(html); if (html !== drawn) box.innerHTML = drawn = html; }

async function load() {
  const code = location.hash.slice(1);
  if (!/^[0-9a-f-]{36}$/i.test(code)) return draw(page('اللينك ده ناقص', 'افتحه تاني من الرسالة اللي وصلتك، أو كلم الجراج.'));
  let c, q;
  try {
    [c, q] = await Promise.all([api('track_car', { code }), api('track_quote', { code })]);
  } catch {
    if (!drawn) { draw(page('الحالة ما وصلتش', 'اتأكد من الإنترنت، والصفحة هتجرب تاني لوحدها.')); drawn = ''; }
    return;
  }
  if (!c) return draw(page('اللينك ده مش شغال', 'ممكن يكون وقف بعد تسليم العربية. كلم الجراج لو محتاج حاجة.'));
  const day = [c.received_on, '', '', c.delivered_on];
  draw(page(TITLE[c.step], [c.make, c.model, c.year].filter(Boolean).join(' '), h`${q && c.step < 3 && quote(q)}${c.step === 3 && (c.rating ? h`<p class="panel thanks">شكراً، تقييمك وصل للجراج.</p>` : rate)}<section class="panel"><ol class="steps">${STEPS.map((t, i) => h`<li class="${i < c.step || c.step === 3 ? 'done' : i === c.step ? 'now' : ''}" ${i === c.step && h`aria-current="step"`}><span class="num">${i < c.step || c.step === 3 ? icon('check') : i + 1}</span><span><b>${t}</b>${day[i] && h`<span class="sub">${fullDate(day[i])}</span>`}</span></li>`)}</ol></section><p class="sub">الصفحة بتتحدث لوحدها.</p>`));
}
box.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = f.querySelector('.form-error'), btn = f.querySelector('.btn'), v = new FormData(f);
  err.hidden = true;
  if (f.id === 'quote') {
    const all = f.querySelectorAll('.btn'), yes = e.submitter?.value === '1'; all.forEach(b => b.disabled = true);
    try { await api('answer_quote', { code: location.hash.slice(1), quote: f.dataset.id, yes, note: v.get('note') }); await load(); }
    catch { err.textContent = 'ردك ما اتبعتش. اتأكد من الإنترنت وجرب تاني.'; err.hidden = false; all.forEach(b => b.disabled = false); }
    return;
  }
  if (!v.get('stars')) { err.textContent = 'اختار من نجمة لخمسة.'; err.hidden = false; return; }
  btn.disabled = true;
  try { await api('rate_car', { code: location.hash.slice(1), stars: +v.get('stars'), note: v.get('note') }); await load(); }
  catch { err.textContent = 'التقييم ما اتبعتش. اتأكد من الإنترنت وجرب تاني.'; err.hidden = false; btn.disabled = false; }
});
load();
setInterval(() => document.hidden || load(), 60000);
addEventListener('hashchange', load);
document.addEventListener('visibilitychange', () => document.hidden || load());
