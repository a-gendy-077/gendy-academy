// طبقة البيانات: نفس الدوال للقاعدة الحقيقية وللنسخة التجريبية
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { LEAVES, SLOTS, slotDate, addDays, today } from './plan.js';

export class AppError extends Error {}
const MESSAGES = {
  taken: 'اسم الدخول ده مستخدم قبل كده، اختار اسم تاني.',
  invalid: 'فيه بيانات ناقصة أو مش مظبوطة.',
  admin_only: 'الأمر ده للـ CEO بس.',
  login: 'الجلسة انتهت، سجل دخول تاني.',
};
const OFFLINE = 'مفيش اتصال بالإنترنت. اتأكد من الشبكة وجرب تاني.';
const fail = e => {
  if (e instanceof AppError) throw e;
  throw new AppError(!navigator.onLine || /fetch|network/i.test(e?.message || '') ? OFFLINE : 'التعديل ما اتحفظش. جرب تاني، ولو اتكررت بلغ الأدمن.');
};

const empty = () => ({ profiles: [], students: [], attendance: [], stages: [], activity: [], messages: [], tasks: [], expenses: [] });

// ---------------------------------------------------------------- القاعدة الحقيقية
class CloudStore {
  trial = false;
  links = new Map(); // روابط مؤقتة لصور الشات
  data = empty();
  me = null;

  async init() {
    await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = () => no(new AppError(OFFLINE));
      document.head.append(s);
    });
    this.db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { realtime: { worker: true, workerUrl: 'js/heartbeat.js' } });
    const { data } = await this.db.auth.getSession();
    if (data.session) await this.#enter(data.session.user.id);
  }

  async login(username, password) {
    const { data, error } = await this.db.auth.signInWithPassword({ email: `${username.trim().toLowerCase()}@team.gendyecu.com`, password });
    if (error) {
      if (error.code === 'invalid_credentials' || error.status === 400) throw new AppError('اسم الدخول أو كلمة السر غلط.');
      if (error.code === 'user_banned') throw new AppError('الحساب ده موقوف. كلم الأدمن.');
      if (error.status === 429) throw new AppError('محاولات كتير ورا بعض. استنى دقيقة وجرب تاني.');
      fail(error);
    }
    await this.#enter(data.user.id);
  }

  async #enter(uid) {
    const { data, error } = await this.db.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (error) fail(error);
    if (!data) { await this.db.auth.signOut({ scope: 'local' }); throw new AppError('الحساب ده موقوف. كلم الأدمن.'); }
    this.me = data;
    await this.reload();
  }

  async logout() {
    this.channel && this.db.removeChannel(this.channel);
    this.typingChannel && this.db.removeChannel(this.typingChannel);
    this.channel = this.typingChannel = null; this.links.clear();
    await this.db.auth.signOut({ scope: 'local' });
    this.me = null; this.data = empty();
  }

  // القاعدة بترجع ألف سطر في المرة بالكتير، فبنكمل لحد الآخر
  async #all(table, ...order) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let q = this.db.from(table).select('*');
      for (const c of order) q = q.order(c);
      const { data, error } = await q.range(from, from + 999);
      if (error) fail(error);
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }

  async reload() {
    const [profiles, students, attendance, stages, messages, tasks, expenses, activity] = await Promise.all([
      this.#all('profiles', 'created_at', 'id'), this.#all('students', 'created_at', 'id'),
      this.#all('attendance', 'student_id', 'slot'), this.#all('stages', 'student_id', 'stage'),
      this.db.from('messages').select('*').order('at', { ascending: false }).limit(300).then(r => r.error ? fail(r.error) : r.data.reverse()),
      this.#all('tasks', 'created_at', 'id'), this.me.role !== 'trainer' ? this.#all('expenses', 'spent_on', 'id') : [],
      this.me.role !== 'trainer'
        ? this.db.from('activity').select('*').order('id', { ascending: false }).limit(300).then(r => r.error ? fail(r.error) : r.data)
        : [],
    ]);
    this.data = { profiles, students, attendance, stages, activity, messages, tasks, expenses };
    this.me = profiles.find(p => p.id === this.me.id) || this.me;
  }

  // أي مدرب يسجل حاجة، الشاشات التانية بتتحدث لوحدها
  async watch(changed, typing) {
    this.channel = this.db.channel('academy');
    for (const table of ['profiles', 'students', 'attendance', 'stages', 'messages', 'tasks', 'expenses'])
      this.channel.on('postgres_changes', { event: '*', schema: 'public', table }, changed);
    // بعد أي انقطاع بنقرا من جديد عشان مفيش حاجة تفوت
    this.channel.subscribe(s => s === 'SUBSCRIBED' && changed());
    // قناة خاصة: السيرفر بيدخل الفريق بس
    await this.db.realtime.setAuth();
    if (!this.me) return;
    this.typingChannel = this.db.channel('typing', { config: { private: true } });
    this.typingChannel.on('broadcast', { event: 'typing' }, ({ payload }) => typing(payload?.who, payload?.on)).subscribe(s => { this.canType = s === 'SUBSCRIBED'; });
  }

  async #run(q) { const { data, error } = await q; if (error) fail(error); return data; }
  addStudent(s) { return this.#run(this.db.from('students').insert(s).select().single()); }
  editStudent(id, s) { return this.#run(this.db.from('students').update(s).eq('id', id).select().single()); }
  deleteStudent(id) { return this.#run(this.db.from('students').delete().eq('id', id).select().single()); }
  saveMark(m) { return this.#run(this.db.from('attendance').upsert(m).select().single()); }
  clearMark(student_id, slot) { return this.#run(this.db.from('attendance').delete().match({ student_id, slot })); }
  saveStage(m) { return this.#run(this.db.from('stages').upsert(m).select().single()); }
  clearStage(student_id, stage) { return this.#run(this.db.from('stages').delete().match({ student_id, stage })); }

  typing(on) { if (this.canType) this.typingChannel.send({ type: 'broadcast', event: 'typing', payload: { who: this.me.id, on } }); }
  setAvatar(what) { return this.#run(this.db.rpc('set_avatar', { what })); }
  async sendMessage(body, f) {
    if (!f) return this.#run(this.db.from('messages').insert({ body }).select().single());
    const box = this.db.storage.from('chat'), path = `${this.me.id}/${crypto.randomUUID()}`;
    const { error } = await box.upload(path, f.blob, { contentType: f.type });
    if (error) { if (/exceeded|too large/i.test(error.message)) throw new AppError(`${f.name} أكبر من المسموح.`); fail(error); }
    try { return await this.#run(this.db.from('messages').insert({ body, file: { path, name: f.name, type: f.type, size: f.size, w: f.w, h: f.h } }).select().single()); }
    catch (e) { await box.remove([path]).catch(() => {}); throw e; }
  }
  async deleteMessage(m) {
    await this.#run(this.db.from('messages').delete().eq('id', m.id));
    if (m.file) await this.db.storage.from('chat').remove([m.file.path]);
  }
  url(path) { const l = this.links.get(path); return l && l.until > Date.now() ? l.url : ''; }
  async loadUrls(paths) {
    const { data, error } = await this.db.storage.from('chat').createSignedUrls(paths, 86400);
    if (error) fail(error);
    for (const d of data) if (d.signedUrl) this.links.set(d.path, { url: d.signedUrl, until: Date.now() + 72e6 });
  }
  async getFile(path) { const { data, error } = await this.db.storage.from('chat').download(path); if (error) fail(error); return data; }

  saveExpense(id, e) { const t = this.db.from('expenses'); return this.#run((id ? t.update(e).eq('id', id) : t.insert(e)).select().single()); }
  deleteExpense(id) { return this.#run(this.db.from('expenses').delete().eq('id', id).select().single()); }
  saveTask(id, x) { const t = this.db.from('tasks'); return this.#run((id ? t.update(x).eq('id', id) : t.insert(x)).select().single()); }
  deleteTask(id) { return this.#run(this.db.from('tasks').delete().eq('id', id).select().single()); }
  setDuty(who, what) { return this.#run(this.db.rpc('set_duty', { who, what })); }

  async #team(body) {
    const { error } = await this.db.functions.invoke('team', { body });
    if (!error) return;
    const code = await error.context?.json?.().then(j => j.error, () => null);
    throw MESSAGES[code] ? new AppError(MESSAGES[code]) : (() => { try { fail(error); } catch (e) { return e; } })();
  }
  addTrainer(t) { return this.#team({ action: 'create', ...t }); }
  resetPassword(id, password) { return this.#team({ action: 'reset', id, password }); }
  setActive(id, active) { return this.#team({ action: 'active', id, active }); }

  async changePassword(password) {
    const { error } = await this.db.auth.updateUser({ password });
    if (error) {
      if (error.code === 'same_password') throw new AppError('دي نفس كلمة السر القديمة، اكتب واحدة جديدة.');
      if (error.code === 'weak_password') throw new AppError('كلمة السر ضعيفة، اختار واحدة أطول.');
      fail(error);
    }
    await this.#run(this.db.rpc('password_changed'));
  }
}

// ---------------------------------------------------------------- النسخة التجريبية: على الجهاز ده بس
const KEY = 'gendy-academy-trial-2';
class TrialStore {
  trial = true;
  blobs = new Map();
  data = empty();
  me = null;

  async init() {
    try { this.data = { ...seed(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { this.data = seed(); }
    const uid = sessionStorage.getItem(KEY);
    this.me = this.data.profiles.find(p => p.id === uid) || null;
  }
  enter(role) {
    this.me = this.data.profiles.find(p => p.role === role && p.active);
    if (!this.me) throw new AppError('كل المدربين موقوفين. ادخل كـ CEO وفعل حساب.');
    sessionStorage.setItem(KEY, this.me.id);
  }
  async logout() { sessionStorage.removeItem(KEY); this.me = null; }
  async reload() {}
  watch() {}
  #save() { localStorage.setItem(KEY, JSON.stringify(this.data)); }
  #log(sid, kind, detail) {
    const s = this.data.students.find(x => x.id === sid);
    this.data.activity.unshift({ id: Date.now() + Math.random(), at: new Date().toISOString(), actor: this.me.id, student_id: sid, student_name: s?.name || '', kind, detail });
    this.data.activity.length = Math.min(this.data.activity.length, 300);
    this.#save();
  }
  #note(title, kind, detail) { this.#log(null, kind, detail); this.data.activity[0].student_name = title; this.#save(); }
  #put(table, id, x) {
    const list = this.data[table], row = list.find(r => r.id === id);
    if (row) return Object.assign(row, x);
    const made = { id: crypto.randomUUID(), created_by: this.me.id, created_at: new Date().toISOString(), ...x };
    list.push(made); return made;
  }
  async saveExpense(id, e) {
    const was = this.data.expenses.find(x => x.id === id)?.amount, row = this.#put('expenses', id, e);
    this.#note(row.title, id ? 'expense_edit' : 'expense_add', { amount: row.amount, was });
    return row;
  }
  async deleteExpense(id) { const e = this.data.expenses.find(x => x.id === id); this.data.expenses = this.data.expenses.filter(x => x !== e); this.#note(e.title, 'expense_delete', { amount: e.amount }); }
  async saveTask(id, x) {
    const row = this.#put('tasks', id, x);
    row.done_at = row.status === 'done' ? row.done_at || new Date().toISOString() : null;
    if (!id || x.status) this.#note(row.title, id ? 'task_status' : 'task_add', { status: row.status, assignee: row.assignee }); else this.#save();
    return row;
  }
  async deleteTask(id) { const t = this.data.tasks.find(x => x.id === id); this.data.tasks = this.data.tasks.filter(x => x !== t); this.#note(t.title, 'task_delete', {}); }
  async setDuty(who, what) { this.data.profiles.find(p => p.id === who).duty = what; this.#save(); }
  #stamp(m) { return { ...m, marked_by: this.me.id, marked_at: new Date().toISOString() }; }

  async addStudent(s) {
    const row = { id: crypto.randomUUID(), status: 'active', notes: '', created_at: new Date().toISOString(), ...s };
    this.data.students.push(row); this.#log(row.id, 'student_add', { status: row.status });
    return row;
  }
  async editStudent(id, s) {
    const row = Object.assign(this.data.students.find(x => x.id === id), s);
    this.#log(id, 'student_edit', { status: row.status });
    return row;
  }
  async deleteStudent(id) {
    this.#log(id, 'student_delete', {});
    this.data.students = this.data.students.filter(x => x.id !== id);
    this.data.attendance = this.data.attendance.filter(x => x.student_id !== id);
    this.data.stages = this.data.stages.filter(x => x.student_id !== id);
    this.#save();
  }
  async saveMark(m) { this.#log(m.student_id, 'attendance', { slot: m.slot, status: m.status }); return this.#stamp(m); }
  async clearMark(id, slot) { this.#log(id, 'attendance', { slot, status: null }); }
  async saveStage(m) { this.#log(m.student_id, 'stage', { stage: m.stage, level: m.level }); return this.#stamp(m); }
  async clearStage(id, stage) { this.#log(id, 'stage', { stage, level: 0 }); }
  typing() {}
  async setAvatar(what) { this.me.avatar = what; this.#save(); }
  url(path) { return this.blobs.get(path)?.url || ''; }
  async loadUrls() {}
  async getFile(path) { const b = this.blobs.get(path); if (!b) throw new AppError('ملفات النسخة التجريبية بتتمسح لما تقفل الصفحة.'); return b.blob; }
  async sendMessage(body, f) {
    const m = { id: crypto.randomUUID(), author: this.me.id, body, at: new Date().toISOString(), file: null };
    if (f) { const { blob, ...file } = f; m.file = { ...file, path: m.id }; this.blobs.set(m.id, { blob, url: URL.createObjectURL(blob) }); }
    this.data.messages.push(m); this.#save();
    return m;
  }
  async deleteMessage(m) { this.data.messages = this.data.messages.filter(x => x.id !== m.id); this.#save(); }
  async addTrainer({ username, full_name, role = 'trainer' }) {
    if (this.data.profiles.some(p => p.username === username)) throw new AppError(MESSAGES.taken);
    this.data.profiles.push({ id: crypto.randomUUID(), username, full_name, role, active: true, must_change: false, created_at: new Date().toISOString() });
    this.#save();
  }
  async resetPassword() {}
  async setActive(id, active) { this.data.profiles.find(p => p.id === id).active = active; this.#save(); }
  async changePassword() {}
}

// بيانات وهمية للتجربة: الأسامي والأرقام مش لطلبة حقيقيين
function seed() {
  const now = today(), at = d => new Date(d + 'T15:00:00').toISOString();
  const d = empty();
  d.profiles = [
    ['admin', 'مدير الأكاديمية', 'admin'], ['trainer1', 'المدرب الأول', 'trainer'],
    ['trainer2', 'المدرب الثاني', 'trainer'], ['trainer3', 'المدرب الثالث', 'trainer'], ['super', 'مشرف الأكاديمية', 'supervisor'],
  ].map(([username, full_name, role], i) => ({ id: 'p' + i, username, full_name, role, active: true, must_change: false, created_at: at(addDays(now, -90)) }));
  // الاسم، بدأ من كام يوم، المدرب، المراحل اللي أتقنها، الحصص اللي غابها، حصص من غير تسجيل
  const rows = [
    ['كريم سامح فؤاد', 40, 1, 21, [4], 0], ['يوسف عادل منصور', 33, 1, 9, [3], 0], ['مروان هشام زكي', 26, 2, 13, [], 1],
    ['زياد طارق حلمي', 22, 2, 8, ['last', 'last2'], 0], ['عمر شريف نجيب', 54, 3, 31, [2, 9], 0], ['حازم وائل صبري', 12, 3, 5, [], 0],
    ['أدهم رامي لطفي', 5, 1, 2, [], 0], ['سيف نادر كمال', 61, 2, 27, [6], 0], ['باسم فتحي عوض', 95, 3, 33, [5], 0, 'done'],
  ];
  rows.forEach(([name, ago, tr, mastered, away, blank, status = 'active'], i) => {
    const s = { id: 's' + i, name, phone: '0100000000' + i, start_date: addDays(now, -ago), trainer_id: 'p' + tr, status, notes: '', created_at: at(addDays(now, -ago)) };
    d.students.push(s);
    const past = [];
    for (let k = 0; k < SLOTS; k++) { const x = slotDate(s, k); if (x >= s.start_date && x < now) past.push(k); }
    past.forEach((k, j) => {
      const fromEnd = past.length - 1 - j;
      if (fromEnd < blank) return;
      const gone = away.includes(k) || (away.includes('last') && fromEnd === 0) || (away.includes('last2') && fromEnd === 1);
      const status_ = gone ? 'absent' : i === 2 && j === 2 ? 'excused' : 'present';
      d.attendance.push({ student_id: s.id, slot: k, status: status_, held_on: slotDate(s, k), note: status_ === 'excused' ? 'بلغ قبلها بيوم' : '', marked_by: s.trainer_id, marked_at: at(slotDate(s, k)) });
      if (fromEnd < 2) d.activity.push({ id: i * 100 + k, at: at(slotDate(s, k)), actor: s.trainer_id, student_id: s.id, student_name: name, kind: 'attendance', detail: { slot: k, status: status_ } });
    });
    LEAVES.slice(0, mastered + (status === 'done' ? 0 : 1)).forEach((l, j) =>
      d.stages.push({ student_id: s.id, stage: l.id, level: j < mastered ? 2 : 1, marked_by: s.trainer_id, marked_at: at(addDays(s.start_date, Math.floor(j / Math.max(mastered, 1) * Math.min(ago - 1, 52)))) }));
  });
  d.messages = [['p0', 'أهلاً بيكم في شات الفريق.', -2], ['p1', 'سيف خلص الـ 8 أسابيع وباقي له 6 مراحل، محتاج حصتين زيادة.', -1], ['p4', 'تمام، هنرتبهم له الأسبوع الجاي.', -1]].map(([author, body, ago], i) => ({ id: 'm' + i, author, body, at: new Date(new Date(addDays(now, ago) + 'T15:00:00').getTime() + i * 6e5).toISOString() }));
  [[1, 'صيانة الكنترولات'], [2, 'صيانة السيارات']].forEach(([i, duty]) => { d.profiles[i].duty = duty; });
  d.tasks = [
    ['إصلاح كنترول مش بيشحن', 'ecu', 'BOSCH ME7.9.7', 1, 1, 'doing', ''], ['فحص عربية بتقطع في المشي', 'car', 'هيونداي النترا 2017', 2, -1, 'todo', ''],
    ['تجهيز كنترولات للتدريب', 'training', '', 3, 4, 'todo', ''], ['برمجة كنترول بديل', 'ecu', 'SIEMENS SIM2K', 1, -4, 'done', 'اتبرمج واتجرب على الطاولة وشغال.'],
    ['مراجعة عدة الورشة', 'other', '', 4, 2, 'todo', ''],
  ].map(([title, kind, subject, who, due, status, report], i) => ({ id: 't' + i, title, kind, subject, notes: '', assignee: 'p' + who, due: addDays(now, due), status, report, created_by: 'p0', created_at: at(addDays(now, -6 + i)), done_at: status === 'done' ? at(addDays(now, -4)) : null }));
  const first = now.slice(0, 8) + '01';
  d.expenses = [['إيجار المقر', 6000, 'rent', first], ['فاتورة الكهربا', 850, 'bills', first], ['مكواة لحام', 1450, 'tools', now], ['مكثفات وترانزستورات', 620, 'parts', now], ['إيجار المقر', 6000, 'rent', addDays(first, -20)], ['إعلان على فيسبوك', 1200, 'ads', addDays(first, -12)]]
    .map(([title, amount, category, spent_on], i) => ({ id: 'e' + i, title, amount, category, spent_on, note: '', created_by: i % 2 ? 'p4' : 'p0', created_at: at(spent_on) }));
  d.activity.sort((a, b) => b.at.localeCompare(a.at));
  return d;
}

export const store = SUPABASE_URL ? new CloudStore() : new TrialStore();
