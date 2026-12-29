// منهج التطبيق العملي ومواعيد الحصص، زي ورق الأكاديمية بالظبط

export const PLAN = [
  { title: 'الهارد وير', items: [
    { id: 'hw1', t: 'التعرف على جميع العناصر الإلكترونية داخل الكنترول', sub: 'الوظيفة والشكل وطريقة القياس' },
    { id: 'hw2', t: 'التعامل مع المخططات الكهربائية للكنترول' },
    { id: 'hw3', t: 'تحديد جميع الدوائر الداخلية بالكنترول' },
    { t: 'التعامل مع كنترولات من شركات مختلفة', of: [
      ['hw4-bosch', 'BOSCH & KEFICO'], ['hw4-denso', 'DENSO'], ['hw4-mitsubishi', 'MITSUBISHI'],
      ['hw4-hitachi', 'HITACHI'], ['hw4-siemens', 'SIEMENS & CONTINENTAL']] },
    { t: 'اختبار الكنترول على الطاولة باور أون', of: [
      ['hw5-power', 'دائرة الباور'], ['hw5-can', 'دائرة الكان باص'], ['hw5-kline', 'دائرة KLINE'],
      ['hw5-inj', 'دائرة الرشاشات'], ['hw5-coil', 'دائرة المباين'], ['hw5-pump', 'دائرة طلمبة البنزين'],
      ['hw5-fan', 'دائرة مراوح التبريد'], ['hw5-sensors', 'دوائر الحساسات المختلفة']] },
    { id: 'hw6', t: 'التعرف على فكرة عمل جهاز اختبار الكنترول على الطاولة' },
    { id: 'hw7', t: 'إزالة القطع الإلكترونية التالفة وإعادة التركيب', sub: 'اللحام' },
  ] },
  { title: 'السوفت وير', items: [
    { id: 'sw1', t: 'التعرف على الأيسيهات القابلة للبرمجة داخل الكنترول' },
    { t: 'المبرمجات اللازمة لقراءة وكتابة كنترول المحرك', of: [
      ['sw2-flex', 'مبرمجة FLEX'], ['sw2-pcmflash', 'مبرمجة PCMFLASH'], ['sw2-ktag', 'مبرمجة KTAG'],
      ['sw2-dc706', 'مبرمجة DC 706'], ['sw2-trasdata', 'مبرمجة TRASDATA']] },
    { t: 'المبرمجات اللازمة للعدادات والإيرباج', of: [
      ['sw3-cg100', 'مبرمجة CG100'], ['sw3-cg70', 'مبرمجة CG70'], ['sw3-iprog', 'مبرمجة IPROG']] },
    { t: 'التعامل مع برامج التعديل الأوتوماتيك', of: [
      ['sw4-immo', 'IMMO OFF'], ['sw4-srs', 'SRS CLEAR CRASH'], ['sw4-odo', 'ODO CORRECTION'], ['sw4-hexcmp', 'HEXCMP']] },
  ] },
  { title: 'التطبيق النهائي', items: [
    { id: 'fin1', t: 'عمل إيمو أوف كامل على كنترول' },
    { id: 'fin2', t: 'اختبار الكنترول والتأكد من عمله بالكامل على جهاز الاختبار' },
  ] },
];

export const LEAVES = PLAN.flatMap(s => s.items.flatMap(i =>
  i.of ? i.of.map(([id, t]) => ({ id, t, group: i.t, section: s.title })) : [{ id: i.id, t: i.t, section: s.title }]));
export const LEAF = Object.fromEntries(LEAVES.map(l => [l.id, l]));

export const WEEKS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن'];
export const SLOTS = 16;

// ---- تواريخ: نصوص YYYY-MM-DD بتوقيت الجهاز
const two = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const dayName = s => DAYS[toDate(s).getDay()];
export const shortDate = s => { const d = toDate(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const fullDate = s => `${dayName(s)} ${shortDate(s)}`;
export const numDate = s => { const d = toDate(s); return `${d.getDate()}/${d.getMonth() + 1}`; };

export const isSession = s => [2, 6].includes(toDate(s).getDay());
export const prevSession = s => { do s = addDays(s, -1); while (!isSession(s)); return s; };
export const nextSession = s => { do s = addDays(s, 1); while (!isSession(s)); return s; };

// الأسبوع بيبدأ السبت: حصة زوجية = سبت، فردية = ثلاثاء
export const slotDate = (st, slot) => {
  const back = (toDate(st.start_date).getDay() + 1) % 7;
  return addDays(st.start_date, -back + (slot >> 1) * 7 + (slot % 2 ? 3 : 0));
};
// الجامعي 8 محاضرات من أول حصة بعد بدايته، والباقي 16
export const KINDS = { uni: 'طالب جامعي', normal: 'طالب عادي', eng: 'مهندس', tech: 'فني' };
export const isUni = st => st.kind === 'uni';
const firstSlot = st => { const back = (toDate(st.start_date).getDay() + 1) % 7; return back === 0 ? 0 : back <= 3 ? 1 : 2; };
export const slotsOf = st => isUni(st) ? Array.from({ length: 8 }, (_, i) => firstSlot(st) + i) : Array.from({ length: SLOTS }, (_, i) => i);
export const lectureNo = (st, slot) => slot - firstSlot(st) + 1;
export const slotOn = (st, date) => {
  for (const i of slotsOf(st)) if (slotDate(st, i) === date) return date >= st.start_date ? i : -1;
  return -1;
};
export const endDate = st => slotDate(st, slotsOf(st).at(-1));

// حالة كل حصة: present / absent / excused / na (قبل البداية) / missing (فاتت من غير تسجيل) / today / next
export const slotState = (st, slot, marks, now = today()) => {
  const m = marks?.[slot];
  if (m) return m.status;
  const d = slotDate(st, slot);
  if (d < st.start_date || !slotsOf(st).includes(slot)) return 'na';
  return d < now ? 'missing' : d === now ? 'today' : 'next';
};

export const plural = (n, one, two_, few, many) =>
  n === 0 ? `مفيش ${few}` : n === 1 ? one : n === 2 ? two_ : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;
export const sessionsCount = n => plural(n, 'حصة واحدة', 'حصتين', 'حصص', 'حصة');
export const studentsCount = n => plural(n, 'طالب واحد', 'طالبين', 'طلاب', 'طالب');

// ملخص الطالب: بيتحسب مرة واحدة ويستخدم في كل الشاشات
export function summarize(st, marks = {}, levels = {}, now = today()) {
  const states = Array.from({ length: SLOTS }, (_, i) => slotState(st, i, marks, now));
  const n = k => states.filter(s => s === k).length;
  const present = n('present'), absent = n('absent'), excused = n('excused'), missing = n('missing');
  const expected = SLOTS - n('na');
  const passed = states.filter((s, i) => s !== 'na' && slotDate(st, i) < now).length;
  const mastered = LEAVES.filter(l => levels[l.id]?.level === 2).length;
  const nextStage = LEAVES.find(l => levels[l.id]?.level !== 2) || null;
  const rate = present + absent ? Math.round(present / (present + absent) * 100) : null;

  const alerts = [];
  if (st.status === 'active') {
    const last = states.filter(s => s === 'present' || s === 'absent' || s === 'excused').slice(-2);
    const ended = endDate(st) < now;
    if (last.length === 2 && last.every(s => s === 'absent')) alerts.push({ bad: true, t: 'غاب آخر حصتين' });
    if (ended) alerts.push({ bad: true, t: nextStage ? `الـ 8 ${isUni(st) ? 'محاضرات' : 'أسابيع'} خلصت وباقي له ${LEAVES.length - mastered} من المراحل` : 'خلص المدة والمراحل، جاهز لإنهاء التدريب' });
    else if (!isUni(st) && passed >= 4 && passed / expected - mastered / LEAVES.length > 0.25)
      alerts.push({ t: `متأخر في المراحل: أتقن ${mastered} من ${LEAVES.length} وعدى عليه ${sessionsCount(passed)}` });
    if (missing) alerts.push({ t: `${sessionsCount(missing)} من غير تسجيل حضور` });
  }
  return { states, present, absent, excused, missing, expected, passed, mastered, nextStage, rate, alerts };
}

// 01012345678 تبقى 201012345678 لرابط واتساب
export const intlPhone = p => p.replace(/^\+/, '').replace(/^00/, '').replace(/^0(?=1\d{9}$)/, '20');
export const cleanPhone = p => p.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s()-]/g, '');

// مواعيد الشغل: من السبت للأربعاء، من 9 الصبح لـ 5 مساءً
export const WORK = { from: 9, to: 17, days: [6, 0, 1, 2, 3] };
export const isWorkday = (d = new Date()) => WORK.days.includes(d.getDay());
