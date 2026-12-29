// نص الإشعار: نفس كلام الصفحة (docs/js/notify.js)، عشان لما البرنامج يصحى ما يكررهوش بصوت تاني
type Row = Record<string, any>;
export type Said = { kind: string; row: Row; name: (id: string) => string; task?: Row | null };
const one = (s: string) => s.replace(/\s+/g, " ").slice(0, 300);
const kindOf = (type = "") => /^(image|video|audio)\//.exec(type)?.[1] ?? "file";
const text = (m: Row) => m.body || (m.file?.d && "بعت رسالة صوتية") || { image: "بعت صورة", video: "بعت فيديو", audio: "بعت ملف صوت", file: "بعت ملف" }[kindOf(m.file?.type)];

// النوع، المكان اللي بيفتح، العنوان، النص، ومدة صلاحيته بالثواني
export function words({ kind, row, name, task }: Said, to: string): { say: string[]; ttl: number } | null {
  const DAY = 86400, note = (place: string, title: string, body: string) => ({ say: ["note", place, one(title), one(body)], ttl: DAY });
  switch (kind) {
    case "message":
      if (row.notice) return note("tasks", `إعلان من ${name(row.author)}`, row.body);
      if (row.task) return note(`tasks/${row.task}`, task?.title || "رد على شغلانة", `${name(row.author)}: ${text(row)}`);
      if (row.peer) return note(`chat/${row.author}`, name(row.author), text(row));
      return note("chat/all", "فريق الأكاديمية", `${name(row.author)}: ${text(row)}`);
    case "call": {
      const left = 45 - (Date.now() - +new Date(row.at)) / 1000;
      if (row.ended_at || left < 3 || row.joined.includes(to) || row.declined.includes(to)) return null;
      return { say: ["ring", row.id, `${name(row.caller)} بيرن عليك`, row.video ? "مكالمة فيديو" : "مكالمة صوت", String(Math.ceil(left))], ttl: Math.ceil(left) };
    }
    case "hush": {
      const lost = row.ended_at && !row.joined.includes(to) && !row.declined.includes(to);
      return { say: ["hush", row.id, lost ? `مكالمة فاتتك من ${name(row.caller)}` : "", row.video ? "فيديو" : "صوت"], ttl: lost ? DAY : 60 };
    }
    case "job": return row.status === "done" || row.assignee !== to ? null : note(`tasks/${row.id}`, "نزل لك شغل جديد", row.title);
    case "answer": return row.answer ? note(`tasks/${row.id}`, `رد ${name(row.answered_by)}: ${row.title}`, row.answer) : null;
    case "ask": return row.status === "blocked" ? note(`tasks/${row.id}`, `${name(row.assignee)} محتاج قرار`, row.question) : null;
    case "done": return row.status === "done" ? note(`tasks/${row.id}`, `${name(row.assignee)} خلص الشغل`, row.title) : null;
  }
  return null;
}
