// طبقة البيانات: نفس الدوال للقاعدة الحقيقية وللنسخة التجريبية
import * as config from './config.js';
import { LEAVES, SLOTS, slotDate, addDays, today } from './plan.js';

export class AppError extends Error {}
const MESSAGES = {
  taken: 'اسم الدخول ده مستخدم قبل كده، اختار اسم تاني.',
  full: 'مساحة الملفات المجانية قربت تخلص. امسحوا ملفات قديمة أو بلغوا المدير.',
  invalid: 'فيه بيانات ناقصة أو مش مظبوطة.',
  admin_only: 'الأمر ده للـ CEO بس.',
  login: 'الجلسة انتهت، سجل دخول تاني.',
};
const OFFLINE = 'مفيش اتصال بالإنترنت. اتأكد من الشبكة وجرب تاني.';
// الملفات الجديدة على R2 لو متفعل، والقديمة بتتفتح من مكانها على Supabase
const R2 = config.FILES === 'r2', onR2 = path => path.startsWith('r2/');
const SHORT = 'الموجود في المخزن أقل من كده.';
const fail = e => {
  if (e instanceof AppError) throw e;
  throw new AppError(!navigator.onLine || /fetch|network/i.test(e?.message || '') ? OFFLINE : 'التعديل ما اتحفظش. جرب تاني، ولو اتكررت بلغ الأدمن.');
};

const empty = () => ({ profiles: [], students: [], attendance: [], stages: [], activity: [], messages: [], acks: [], cars: [], calls: [], tasks: [], expenses: [], shifts: [], parts: [], moves: [], extras: [], bookings: [], quotes: [], tools: [], marks: [], seen: [], enrolls: [], codes: [], resets: [], income: [], carFiles: [] });
const PAGE = 100, talkRow = place => place?.startsWith('chat:') ? { peer: place === 'chat:all' ? null : place.slice(5) } : { task: place };

function merge(a, b) {
  const all = new Map([...a, ...b].map(m => [m.id, m]));
  return [...all.values()].sort((x, y) => new Date(x.at) - new Date(y.at));
}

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
    this.db = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_KEY, { realtime: { worker: true, workerUrl: 'js/heartbeat.js' } });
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

  // نفس الرد لأي اسم، عشان محدش يعرف من هنا مين ليه حساب
  async forgot(username) { const { error } = await this.db.rpc('forgot_password', { login: username }); if (error) fail(error); }

  async #enter(uid) {
    const { data, error } = await this.db.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (error) fail(error);
    if (!data) { await this.db.auth.signOut({ scope: 'local' }); throw new AppError('الحساب ده موقوف. كلم الأدمن.'); }
    this.me = data;
    await this.reload();
  }

  async logout() {
    await this.here(false).catch(() => {}); this.isOn = undefined; this.live.clear(); this.gone.clear();
    this.channel && this.db.removeChannel(this.channel);
    this.typingChannel && this.db.removeChannel(this.typingChannel);
    this.channel = this.typingChannel = null; this.links.clear();
    await this.db.auth.signOut({ scope: 'local' });
    this.me = null; this.open = undefined; this.data = empty();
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
    const [profiles, students, attendance, stages, latest, notices, acks, cars, calls, tasks, shifts, parts, moves, extras, bookings, quotes, tools, enrolls, marks, seen, codes, resets, said, income, expenses, carFiles, activity, thread] = await Promise.all([
      this.#all('profiles', 'created_at', 'id'), this.#all('students', 'created_at', 'id'),
      this.#all('attendance', 'student_id', 'slot'), this.#all('stages', 'student_id', 'stage'),
      this.#latest(q => q, 300), this.#latest(q => q.eq('notice', true), 50),
      this.#all('notice_acks', 'message', 'who'), this.#all('cars', 'received_on', 'id'),
      this.#run(this.db.from('calls').select('*').order('at', { ascending: false }).limit(50)),
      this.#all('tasks', 'created_at', 'id'),
      this.#run(this.db.from('shifts').select('*').gte('in_at', new Date(Date.now() - 31 * 864e5).toISOString()).order('in_at').limit(1000)),
      this.#all('parts', 'name', 'id'), this.#all('part_moves', 'at', 'id'),
      this.#all('extras', 'name'), this.#all('bookings', 'day', 'id'), this.#all('quotes', 'created_at', 'id'), this.#all('tools', 'name', 'id'), this.#all('enrolls', 'created_at', 'id'), this.#all('chat_marks', 'who', 'chat'), this.#all('last_seen', 'who'), this.me.role !== 'trainer' ? this.#all('enroll_codes', 'enroll') : [], this.me.role !== 'trainer' ? this.#all('resets', 'at', 'id') : [], this.#latest(q => q.is('task', null).eq('notice', false), 300), this.me.role !== 'trainer' ? this.#all('income', 'day', 'id') : [], this.me.role !== 'trainer' ? this.#all('expenses', 'spent_on', 'id') : [], this.me.role !== 'trainer' ? this.#all('car_files', 'created_at', 'id') : [],
      this.me.role !== 'trainer'
        ? this.db.from('activity').select('*').order('id', { ascending: false }).limit(300).then(r => r.error ? fail(r.error) : r.data)
        : [],
      this.#thread(this.open),
    ]);
    this.data = { profiles, students, attendance, stages, activity, messages: this.#withLive(merge(merge(merge(latest, notices), said), thread)), acks, cars, calls, tasks, expenses, shifts, parts, moves, extras, bookings, quotes, tools, enrolls, marks, seen, codes, resets, income, carFiles };
    this.me = profiles.find(p => p.id === this.me.id) || this.me;
  }

  // open: الشغلانة المفتوحة دلوقتي، وردودها كلها بتتجاب
  #latest(where, n) { return this.#run(where(this.db.from('messages').select('*')).order('at', { ascending: false }).limit(n)); }
  #thread(place) {
    if (!place) return [];
    if (!place.startsWith('chat:')) return this.#latest(q => q.eq('task', place), 500);
    const me = this.me.id, x = place.slice(5), depth = this.depth;
    return this.#latest(q => { q = q.is('task', null).eq('notice', false); return x === 'all' ? q.is('peer', null) : q.or(`and(author.eq.${me},peer.eq.${x}),and(author.eq.${x},peer.eq.${me})`); }, depth).then(r => { if (this.open === place && this.depth === depth) this.full = r.length === depth; return r; });
  }
  // الأقدم بيتجاب صفحة ورا صفحة
  hasOlder() { return !!this.full && !!this.open?.startsWith('chat:'); }
  async older() { if (!this.hasOlder()) return false; this.depth += PAGE * 2; this.data.messages = merge(this.data.messages, await this.#thread(this.open)); return true; }
  findTalk(find) { const word = find.replace(/[%_*\\]/g, ' ').trim(); return this.#latest(q => q.is('task', null).eq('notice', false).ilike('body', `%${word}%`), 30); }
  // اللي وصل أو اتمسح والتحميل شغال ما يضيعش
  live = new Map(); gone = new Set();
  #withLive(list) { const old = Date.now() - 20000; for (const [id, r] of this.live) if (r.t < old) this.live.delete(id); return merge([...this.live.values()].map(r => r.m), list).filter(m => !this.gone.has(m.id)); }
  keep(m) { this.live.set(m.id, { m, t: Date.now() }); this.data.messages = merge(this.data.messages, [m]); }
  // الرسالة وعلامة القراية بييجوا مع التنبيه نفسه، فمش محتاجين نحمل كل حاجة من الأول
  #apply(table, p) {
    if (!p?.eventType) return false;
    if (table === 'messages') {
      if (p.eventType === 'DELETE') { this.gone.add(p.old.id); this.live.delete(p.old.id); this.data.messages = this.data.messages.filter(m => m.id !== p.old.id); }
      else if (p.eventType === 'INSERT') this.keep(p.new);
      else { const m = this.data.messages.find(r => r.id === p.new.id); if (m) Object.assign(m, p.new); }
      return true;
    }
    if (p.eventType === 'DELETE') return false;
    const r = this.data.marks.find(k => k.who === p.new.who && k.chat === p.new.chat); if (r) { if (r.who !== this.me.id) Object.assign(r, p.new); } else this.data.marks.push(p.new);
    return true;
  }
  markChat(place, upto, seen) { return this.#run(this.db.rpc('mark_chat', { place, upto, seen })); }
  stillHere() { if (this.me && this.isOn) this.db.rpc('here').then(() => {}, () => {}); }
  react(what, sign) { return this.#run(this.db.rpc('react', { what, sign })); }
  async editMessage(id, body) { const row = await this.#run(this.db.from('messages').update({ body }).eq('id', id).select().maybeSingle()); if (!row) throw new AppError('التعديل متاح في أول ربع ساعة بس.'); return row; }
  activate(what, given) { return this.#run(this.db.rpc('activate_course', { what, given })); }
  renewCode(what) { return this.#run(this.db.rpc('renew_code', { what })); }
  // متصل دلوقتي: بتتبعت لحظي، وآخر ظهور بيتسجل لما يقفل
  async here(on) {
    if (!this.me || this.isOn === on) return; this.isOn = on;
    if (this.canType) await (on ? this.typingChannel.track({ who: this.me.id }) : this.typingChannel.untrack());
    await this.db.rpc('here');
  }
  async openJob(task) {
    if (this.open !== task) { this.depth = PAGE; this.full = false; }
    this.open = task;
    const older = await this.#thread(task);
    this.data.messages = merge(this.data.messages, older);
  }
  // الأرشيف: كل الردود والإعلانات والكلام القديم، بالكلمة أو الشخص أو اليوم
  archive({ find, who, day }) {
    const word = find.replace(/[%_*\\]/g, ' ').trim();
    return this.#latest(q => {
      q = q.is('peer', null);
      if (word) q = q.ilike('body', `%${word}%`);
      if (who) q = q.eq('author', who);
      if (day) q = q.gte('at', new Date(day + 'T00:00').toISOString()).lt('at', new Date(addDays(day, 1) + 'T00:00').toISOString());
      return q;
    }, 200);
  }
  sendNotice(body) { return this.#run(this.db.from('messages').insert({ body, notice: true }).select().single()); }
  ackNotice(message) { return this.#run(this.db.from('notice_acks').upsert({ message }, { onConflict: 'message,who', ignoreDuplicates: true })); }
  async answerTask(id, answer) {
    const row = await this.#run(this.db.from('tasks').update({ answer }).eq('id', id).eq('status', 'blocked').select().maybeSingle());
    if (!row) throw new AppError('حد من الإدارة رد قبلك، أو الشغلانة اتغيرت.');
    return row;
  }
  saveCar(id, c) { const t = this.db.from('cars'); return this.#run((id ? t.update(c).eq('id', id) : t.insert(c)).select().single()); }
  // المواعيد وعروض السعر والعدد
  saveRow(table, id, x) { const t = this.db.from(table); return this.#run((id ? t.update(x).eq('id', id) : t.insert(x)).select().single()); }
  deleteRow(table, id) { return this.#run(this.db.from(table).delete().eq('id', id).select().single()); }
  setExtra(name, enabled) { return this.#run(this.db.from('extras').update({ enabled }).eq('name', name).select().single()); }
  // مكان المدرب بيتقري لوحده وشاشة المتابعة مفتوحة، من غير ما يحمل باقي البيانات
  places() { return this.#run(this.db.from('places').select('*')); }
  sharePlace(lat, lng, accuracy) { return this.#run(this.db.rpc('share_place', { lat, lng, accuracy })); }
  hidePlace() { return this.#run(this.db.rpc('hide_place')); }
  // كل حركة بتوصل لوحدها، وشاشة المتابعة مفتوحة بس
  watchPlaces(moved, ready) {
    let gone = false;
    const c = this.db.channel('places').on('postgres_changes', { event: '*', schema: 'public', table: 'places' }, p => { if (!gone) p.new?.who ? moved(p.new) : p.old?.who ? moved({ who: p.old.who, gone: true }) : ready(); }).subscribe(s => { if (!gone && s === 'SUBSCRIBED') ready(); });
    return () => { gone = true; this.db.removeChannel(c); };
  }
  clock(arrive) { return this.#run(this.db.rpc('clock', { arrive })); }
  shareCar(what, share) { return this.#run(this.db.rpc('share_car', { what, share })); }
  savePart(id, p) { const t = this.db.from('parts'); return this.#run((id ? t.update(p).eq('id', id) : t.insert(p)).select().single()); }
  deletePart(id) { return this.#run(this.db.from('parts').delete().eq('id', id).select().single()); }
  async movePart(what, by_qty, job = null) {
    const { data, error } = await this.db.rpc('move_part', { what, by_qty, job });
    if (/not enough/.test(error?.message)) throw new AppError(SHORT);
    if (error) fail(error);
    return data;
  }
  deleteCar(id) { return this.#run(this.db.from('cars').delete().eq('id', id).select().single()); }

  // أي مدرب يسجل حاجة، الشاشات التانية بتتحدث لوحدها
  async watch(changed, typing, touched, online) {
    this.channel = this.db.channel('academy');
    for (const table of ['profiles', 'students', 'attendance', 'stages', 'notice_acks', 'cars', 'calls', 'tasks', 'expenses', 'shifts', 'parts', 'part_moves', 'extras', 'bookings', 'quotes', 'tools', 'enrolls', 'resets', 'income', 'car_files'])
      this.channel.on('postgres_changes', { event: '*', schema: 'public', table }, changed);
    for (const table of ['messages', 'chat_marks']) this.channel.on('postgres_changes', { event: '*', schema: 'public', table }, p => this.#apply(table, p) ? touched(table) : changed());
    // بعد أي انقطاع بنقرا من جديد عشان مفيش حاجة تفوت
    this.channel.subscribe(s => s === 'SUBSCRIBED' && changed());
    // قناة خاصة: السيرفر بيدخل الفريق بس
    await this.db.realtime.setAuth();
    if (!this.me) return;
    this.typingChannel = this.db.channel('typing', { config: { private: true } });
    this.typingChannel.on('broadcast', { event: 'typing' }, ({ payload }) => typing(payload?.who, payload?.on, payload?.task))
      .on('presence', { event: 'sync' }, () => online(new Set(Object.values(this.typingChannel?.presenceState() || {}).flat().map(p => p.who))))
      .subscribe(s => { this.canType = s === 'SUBSCRIBED'; if (this.canType && this.isOn) this.typingChannel.track({ who: this.me.id }); });
  }

  async #run(q) { const { data, error } = await q; if (error) fail(error); return data; }
  addStudent(s) { return this.#run(this.db.from('students').insert(s).select().single()); }
  editStudent(id, s) { return this.#run(this.db.from('students').update(s).eq('id', id).select().single()); }
  deleteStudent(id) { return this.#run(this.db.from('students').delete().eq('id', id).select().single()); }
  saveMark(m) { return this.#run(this.db.from('attendance').upsert(m).select().single()); }
  saveMarks(list) { return this.#run(this.db.from('attendance').insert(list)); }
  clearMark(student_id, slot) { return this.#run(this.db.from('attendance').delete().match({ student_id, slot })); }
  saveStage(m) { return this.#run(this.db.from('stages').upsert(m).select().single()); }
  clearStage(student_id, stage) { return this.#run(this.db.from('stages').delete().match({ student_id, stage })); }

  async ice() { const { data, error } = await this.db.functions.invoke('ice', { body: {} }); if (error) throw error; return data?.iceServers; }
  startCall(people, video) { return this.#run(this.db.from('calls').insert({ people, video }).select().single()); }
  answerCall(what, yes) { return this.#run(this.db.rpc('answer_call', { what, yes })); }
  endCall(what) { return this.#run(this.db.rpc('end_call', { what })); }
  // قناة المكالمة: السيرفر ما بيدخلش عليها غير اللي في المكالمة
  callWire(id, hear, ready) {
    // لو القناة ما فتحتش من أول مرة (الموبايل لسه صاحي أو النت بيبدل) بنفتحها من جديد
    let c, gone = false, again;
    const open = async () => {
      await this.db.realtime.setAuth().catch(() => {}); if (gone) return;
      const own = c = this.db.channel(`call:${id}`, { config: { private: true } });
      own.on('broadcast', { event: 'call' }, ({ payload }) => hear(payload)).subscribe(s => {
        if (gone || own !== c) return;
        if (s === 'SUBSCRIBED') { clearTimeout(again); ready(); }
        else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(again); again = setTimeout(async () => { if (gone || own !== c) return; c = null; await this.db.removeChannel(own); open(); }, 1500); }
      });
    };
    open();
    return { send: payload => c?.send({ type: 'broadcast', event: 'call', payload }), close: () => { gone = true; clearTimeout(again); if (c) this.db.removeChannel(c); } };
  }

  typing(on, task) { if (this.canType) this.typingChannel.send({ type: 'broadcast', event: 'typing', payload: { who: this.me.id, on, task } }); }
  // عنوان الموبايل ده عند السيرفر، عشان الإشعار يوصل والتطبيق مقفول
  saveDevice(given, public_key, secret) { return this.#run(this.db.rpc('save_device', { given, public_key, secret })); }
  dropDevice(given) { return this.#run(this.db.rpc('drop_device', { given })); }
  setAvatar(what) { return this.#run(this.db.rpc('set_avatar', { what })); }
  async sendMessage(body, f, place, reply = null) {
    const to = { ...talkRow(place), ...(reply && { reply }) };
    if (!f) return this.#run(this.db.from('messages').insert({ body, ...to }).select().single());
    const path = await this.#upload(f);
    try { return await this.#run(this.db.from('messages').insert({ body, ...to, file: { path, name: f.name, type: f.type, size: f.size, w: f.w, h: f.h, d: f.d } }).select().single()); }
    catch (e) { await this.#removeFiles([path]).catch(() => {}); throw e; }
  }
  async #upload(f) {
    if (!R2) {
      const path = `${this.me.id}/${crypto.randomUUID()}`, { error } = await this.db.storage.from('chat').upload(path, f.blob, { contentType: f.type });
      if (error) { if (/exceeded|too large/i.test(error.message)) throw new AppError(`${f.name} أكبر من المسموح.`); fail(error); }
      return path;
    }
    const { path, url } = await this.#files({ action: 'put', size: f.size, type: f.type });
    try { const r = await fetch(url, { method: 'PUT', body: f.blob, headers: { 'Content-Type': f.type } }); if (!r.ok) throw new Error('upload ' + r.status); }
    catch (e) { await this.#removeFiles([path]).catch(() => {}); fail(e); }
    return path;
  }
  async #removeFiles(paths) {
    const r2 = paths.filter(onR2), old = paths.filter(p => !onR2(p));
    if (old.length) await this.db.storage.from('chat').remove(old);
    if (r2.length) await this.#files({ action: 'remove', paths: r2 });
  }
  async #files(body) {
    const { data, error } = await this.db.functions.invoke('files', { body });
    if (!error) return data;
    const code = await error.context?.json?.().then(j => j.error, () => null);
    if (code === 'big') throw new AppError('الملف أكبر من المسموح.');
    if (MESSAGES[code]) throw new AppError(MESSAGES[code]);
    fail(error);
  }
  async deleteMessage(m) {
    await this.#run(this.db.from('messages').delete().eq('id', m.id));
    if (m.file) await this.#removeFiles([m.file.path]).catch(() => {}); // الرسالة نفسها اتمسحت خلاص
  }
  url(path) { const l = this.links.get(path); return l && l.until > Date.now() ? l.url : ''; }
  async loadUrls(paths) {
    const r2 = paths.filter(onR2), old = paths.filter(p => !onR2(p)), keep = (path, url) => url && this.links.set(path, { url, until: Date.now() + 72e6 });
    await Promise.all([
      old.length && this.db.storage.from('chat').createSignedUrls(old, 86400).then(({ data, error }) => { if (error) fail(error); for (const d of data) keep(d.path, d.signedUrl); }),
      r2.length && this.#files({ action: 'get', paths: r2 }).then(({ urls }) => { for (const d of urls) keep(d.path, d.url); }),
    ]);
  }
  async getFile(path) {
    if (onR2(path)) {
      if (!this.url(path)) await this.loadUrls([path]);
      const url = this.url(path); if (!url) throw new AppError('الملف ده مش موجود.');
      try { const r = await fetch(url); if (!r.ok) throw new Error('download ' + r.status); return await r.blob(); } catch (e) { fail(e); }
    }
    const { data, error } = await this.db.storage.from('chat').download(path); if (error) fail(error); return data;
  }

  // ملفات العربيات: المدرب بيرفع من غير ما يقرا، فالصف ما بيرجعش
  async addCarFile(car, kind, f) {
    const path = `${this.me.id}/${crypto.randomUUID()}`, box = this.db.storage.from('cars'), { error } = await box.upload(path, f.blob, { contentType: f.type });
    if (error) { if (/exceeded|too large/i.test(error.message)) throw new AppError(`${f.name} أكبر من المسموح.`); fail(error); }
    try { await this.#run(this.db.from('car_files').insert({ car, kind, name: f.name, size: f.size, path })); } catch (e) { await box.remove([path]).catch(() => {}); throw e; }
  }
  async getCarFile(path) { const { data, error } = await this.db.storage.from('cars').download(path); if (error) fail(error); return data; }
  async deleteCarFile(f) { await this.deleteRow('car_files', f.id); await this.db.storage.from('cars').remove([f.path]); }

  // جملة متسجلة للتنبيهات، أو null لو مش موجودة
  async voice(key) { const { data, error } = await this.db.storage.from('voices').download(`${key}.mp3`); return error ? null : data; }
  saveExpense(id, e) { const t = this.db.from('expenses'); return this.#run((id ? t.update(e).eq('id', id) : t.insert(e)).select().single()); }
  // مبلغ الشغلانة: بيتبعت وما بيرجعش، والسيرفر بيتأكد إنها بتاعته
  jobPrice(job, price) { return this.#run(this.db.rpc('job_price', { job, price })); }
  deleteExpense(id) { return this.#run(this.db.from('expenses').delete().eq('id', id).select().single()); }
  saveTask(id, x) { const t = this.db.from('tasks'); return this.#run((id ? t.update(x).eq('id', id) : t.insert(x)).select().single()); }
  async deleteTask(id) {
    const files = (await this.#run(this.db.from('messages').select('file').eq('task', id).not('file', 'is', null))).map(m => m.file.path);
    await this.#run(this.db.from('tasks').delete().eq('id', id).select().single());
    if (files.length) await this.#removeFiles(files).catch(() => {});
  }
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
const KEY = 'gendy-academy-trial-3';
const secs = t => t.started_at ? Math.max(1, Math.round((Date.now() - new Date(t.started_at)) / 1000)) : 0;
const halt = t => Object.assign(t, { status: 'todo', worked: (t.worked || 0) + secs(t), started_at: null });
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
    const old = { ...this.data.tasks.find(t => t.id === id) }, now = new Date().toISOString();
    const row = this.#put('tasks', id, id ? x : { day: today(), hour: null, status: 'todo', subject: '', notes: '', report: '', question: '', answer: '', car: null, ...x });
    if (x.answer && x.answer !== old.answer) Object.assign(row, { answered_by: this.me.id, answered_at: now, status: 'todo' });
    if (row.status === 'blocked' && old.status !== 'blocked') Object.assign(row, { asked_at: now, answer: '', answered_by: null, answered_at: null });
    row.done_at = row.status === 'done' ? row.done_at || now : null;
    if (old.status === 'doing' && row.status !== 'doing') row.worked = (old.worked || 0) + secs(old);
    row.started_at = row.status !== 'doing' ? null : old.status === 'doing' ? old.started_at : now;
    if (row.status === 'doing') this.data.tasks.forEach(t => { if (t !== row && t.assignee === row.assignee && t.status === 'doing') halt(t); });
    if (!id || x.status) this.#note(row.title, id ? 'task_status' : 'task_add', { status: row.status, assignee: row.assignee }); else this.#save();
    return row;
  }
  async jobPrice(id, amount) { const t = this.data.tasks.find(x => x.id === id), r = this.data.income.find(x => x.task === id); this.#put('income', r?.id, r ? { amount } : { source: 'car', course: null, title: t.title, amount, car: t.car, task: id, day: today(), note: '' }); this.#note(t.title, r ? 'income_edit' : 'income_add', { amount, was: r?.amount }); }
  answerTask(id, answer) { return this.saveTask(id, { answer }); }
  async deleteTask(id) { const t = this.data.tasks.find(x => x.id === id); this.data.tasks = this.data.tasks.filter(x => x !== t); this.data.messages = this.data.messages.filter(m => m.task !== id); this.#note(t.title, 'task_delete', {}); }
  async saveCar(id, c) { const row = this.#put('cars', id, c); if (!row.delivered_on) row.follow_on = null; else if (c.delivered_on && !row.follow_on && c.delivered_on > addDays(today(), -30)) row.follow_on = addDays(row.delivered_on, 30); this.#note(`${row.make} ${row.model}`.trim(), id ? 'car_edit' : 'car_add', {}); return row; }
  async deleteCar(id) { const c = this.data.cars.find(x => x.id === id); this.data.cars = this.data.cars.filter(x => x !== c); [...this.data.tasks, ...this.data.carFiles].forEach(t => { if (t.car === id) t.car = null; }); this.#note(`${c.make} ${c.model}`.trim(), 'car_delete', {}); }
  async addCarFile(car, kind, f) { const c = this.data.cars.find(x => x.id === car), car_name = [c.make, c.model, c.year].filter(Boolean).join(' '), path = crypto.randomUUID(); this.blobs.set(path, f.blob); this.#put('carFiles', null, { car, car_name, make: c.make, kind, name: f.name, size: f.size, path }); this.#note(car_name, 'file_add', { name: f.name, kind }); }
  async getCarFile(path) { const b = this.blobs.get(path); if (!b) throw new AppError('ملفات التجربة بتتشال لما الصفحة تتقفل.'); return b; }
  async deleteCarFile(f) { this.data.carFiles = this.data.carFiles.filter(x => x !== f); this.blobs.delete(f.path); this.#note(f.car_name, 'file_delete', { name: f.name, kind: f.kind }); }
  async saveRow(table, id, x) { const row = this.#put(table, id, id ? x : { ...{ bookings: { status: 'open' }, quotes: { agreed: null, reply_note: '' } }[table], ...x }); this.#save(); return row; }
  async deleteRow(table, id) { this.data[table] = this.data[table].filter(r => r.id !== id); this.#save(); }
  async setExtra(name, enabled) { this.data.extras.find(x => x.name === name).enabled = enabled; this.#save(); }
  #spots = {};
  async places() { return Object.values(this.#spots); }
  async sharePlace(lat, lng, accuracy) { this.#spots[this.me.id] = { who: this.me.id, lat, lng, accuracy, at: new Date().toISOString() }; return true; }
  async hidePlace() { delete this.#spots[this.me.id]; }
  async clock(arrive) {
    const now = new Date().toISOString(), on = this.data.shifts.find(s => s.who === this.me.id && !s.out_at && !s.forgot);
    if (arrive && !on) this.data.shifts.push({ id: crypto.randomUUID(), who: this.me.id, in_at: now, out_at: null, forgot: false });
    if (!arrive) { if (on) on.out_at = now; this.data.tasks.forEach(t => { if (t.assignee === this.me.id && t.status === 'doing') halt(t); }); }
    this.#save();
  }
  async shareCar(id, share) { const c = this.data.cars.find(x => x.id === id); c.track = share ? c.track || crypto.randomUUID() : null; this.#save(); return c.track; }
  async savePart(id, p) { const row = this.#put('parts', id, p); if (!id && row.qty) this.data.moves.push({ id: crypto.randomUUID(), part: row.id, change: row.qty, who: this.me.id, task: null, at: new Date().toISOString() }); this.#save(); return row; }
  async deletePart(id) { this.data.parts = this.data.parts.filter(p => p.id !== id); this.data.moves = this.data.moves.filter(m => m.part !== id); this.#save(); }
  async movePart(id, n, job = null) {
    const p = this.data.parts.find(x => x.id === id);
    if (p.qty + n < 0) throw new AppError(SHORT);
    p.qty += n; this.data.moves.push({ id: crypto.randomUUID(), part: id, change: n, who: this.me.id, task: job, at: new Date().toISOString() }); this.#save(); return p.qty;
  }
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
  async saveMarks(list) { for (const m of list) this.data.attendance.push(this.#stamp(m)); this.#save(); }
  async clearMark(id, slot) { this.#log(id, 'attendance', { slot, status: null }); }
  async saveStage(m) { this.#log(m.student_id, 'stage', { stage: m.stage, level: m.level }); return this.#stamp(m); }
  async clearStage(id, stage) { this.#log(id, 'stage', { stage, level: 0 }); }
  typing() {}
  async here() {}
  hasOlder() { return false; }
  async older() { return false; }
  async markChat() {}
  async findTalk(find) { return this.data.messages.filter(m => !m.task && !m.notice && m.body.includes(find.trim())); }
  keep() {}
  async react(id, sign) { const m = this.data.messages.find(r => r.id === id); m.signs = { ...m.signs, [this.me.id]: sign }; if (!sign) delete m.signs[this.me.id]; this.#save(); }
  async editMessage(id, body) { const m = this.data.messages.find(r => r.id === id); Object.assign(m, { body, edited_at: new Date().toISOString() }); this.#save(); return m; }
  async activate() { throw new AppError('الاشتراكات محتاجة حسابات حقيقية، مش النسخة التجريبية.'); }
  async renewCode() {}
  async setAvatar(what) { this.me.avatar = what; this.#save(); }
  url(path) { return this.blobs.get(path)?.url || ''; }
  async loadUrls() {}
  async voice() { return null; }
  async getFile(path) { const b = this.blobs.get(path); if (!b) throw new AppError('ملفات النسخة التجريبية بتتمسح لما تقفل الصفحة.'); return b.blob; }
  async openJob(task) { this.open = task; }
  async archive() { return []; }
  async startCall() { throw new AppError('المكالمات محتاجة حسابات حقيقية، مش النسخة التجريبية.'); }
  async sendNotice(body) { const m = { id: crypto.randomUUID(), author: this.me.id, task: null, notice: true, body, at: new Date().toISOString(), file: null }; this.data.messages.push(m); this.#save(); return m; }
  async ackNotice(message) { this.data.acks.push({ message, who: this.me.id, at: new Date().toISOString() }); this.#save(); }
  async sendMessage(body, f, place, reply = null) {
    const m = { id: crypto.randomUUID(), author: this.me.id, task: null, ...talkRow(place), reply, signs: {}, notice: false, body, at: new Date().toISOString(), file: null };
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
  async forgot() {}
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
  d.messages = [['p0', 'أهلاً بيكم.', -4, null], ['p4', 'العربية بتقفل بعد دقيقتين، والبطارية سليمة.', -1, 't0'], ['p0', 'حصة السبت هتبدأ الساعة 5 بدل 4.', -1, null, true]]
    .map(([author, body, ago, task, notice = false], i) => ({ id: 'm' + i, author, body, task, notice, at: at(addDays(now, ago)), file: null }));
  d.cars = [['هيونداي', 'النترا', 2017, 'العربية بتقطع في المشي وبتقفل بعد دقيقتين', '', null, -2, null], ['كيا', 'سيراتو', 2015, 'لمبة الإيرباج منورة', 'مسح كود الحادثة وتغيير فيشة الكرسي', null, -9, -7]]
    .map(([make, model, year, faults, repairs, cost, inn, out], i) => ({ id: 'c' + i, make, model, year, vin: 'TEST000000000000' + i, phone: '0100000001' + i, faults, repairs, cost, received_on: addDays(now, inn), delivered_on: out == null ? null : addDays(now, out), created_by: 'p4', created_at: at(addDays(now, inn)) }));
  [[1, 'صيانة الكنترولات'], [2, 'صيانة السيارات']].forEach(([i, duty]) => { d.profiles[i].duty = duty; });
  d.tasks = [
    ['إصلاح كنترول مش بيشحن', 'ecu', 'BOSCH ME7.9.7', 1, 0, '11:00', 'todo', '', ''], ['فحص عربية بتقطع في المشي', 'car', '', 2, -1, null, 'todo', '', '', 'c0'],
    ['تجهيز كنترولات للتدريب', 'training', '', 3, 0, null, 'blocked', '', 'محتاج 3 كنترولات قديمة، السعر 900 جنيه'], ['برمجة كنترول بديل', 'ecu', 'SIEMENS SIM2K', 1, 0, null, 'done', 'اتبرمج واتجرب على الطاولة وشغال.', ''],
    ['مراجعة عدة الورشة', 'other', '', 4, 1, null, 'todo', '', ''],
  ].map(([title, kind, subject, who, day, hour, status, report, question, car = null], i) => ({ id: 't' + i, title, kind, subject, notes: '', assignee: 'p' + who, due: null, day: addDays(now, day), hour, status, report, question, answer: '', asked_at: question ? new Date().toISOString() : null, answered_by: null, answered_at: null, seen_at: null, car, created_by: 'p0', created_at: at(addDays(now, -6 + i)), done_at: status === 'done' ? new Date().toISOString() : null }));
  const first = now.slice(0, 8) + '01';
  d.expenses = [['إيجار المقر', 6000, 'rent', first], ['فاتورة الكهربا', 850, 'bills', first], ['مكواة لحام', 1450, 'tools', now], ['مكثفات وترانزستورات', 620, 'parts', now], ['إيجار المقر', 6000, 'rent', addDays(first, -20)], ['إعلان على فيسبوك', 1200, 'ads', addDays(first, -12)]]
    .map(([title, amount, category, spent_on], i) => ({ id: 'e' + i, title, amount, category, spent_on, note: '', created_by: i % 2 ? 'p4' : 'p0', created_at: at(spent_on) }));
  d.income = [['car', null, 'كيا سيراتو', 1800, 'c1', addDays(now, -7)], ['course', 'ecu', 'كريم سامح فؤاد', 4000, null, first], ['course', 'keys', 'مروان هشام زكي', 2500, null, now], ['car', null, 'برمجة كنترول بديل', 900, null, now]]
    .map(([source, course, title, amount, car, day], i) => ({ id: 'n' + i, source, course, title, amount, car, task: i === 3 ? 't3' : null, day, note: '', created_by: 'p4', created_at: at(day) }));
  d.extras = ['bookings', 'quotes', 'tools'].map(name => ({ name, enabled: true }));
  d.shifts = ['p1', 'p2'].map((who, i) => ({ id: 'h' + i, who, in_at: new Date(Date.now() - (3 - i) * 36e5).toISOString(), out_at: null, forgot: false }));
  d.parts = [['كنترول BOSCH ME7.9.7', 'ecu', 2, 1, 'دولاب 1'], ['مكثف 470 ميكرو', 'part', 3, 10, 'علبة 4'], ['قصدير لحام', 'supply', 0, 1, 'الترابيزة الكبيرة']].map(([name, kind, qty, low, place], i) => ({ id: 'q' + i, name, kind, qty, low, place, created_at: at(now) }));
  d.activity.sort((a, b) => b.at.localeCompare(a.at));
  return d;
}

export const store = config.SUPABASE_URL ? new CloudStore() : new TrialStore();
