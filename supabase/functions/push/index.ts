// القاعدة بتنادي الدالة دي برقم طلب، وهي بتقرا السطر وتبعت الإشعار لأجهزة أصحابه. كل طلب بيتنفذ مرة واحدة
import { createClient } from "npm:@supabase/supabase-js@2";
import { audience, badge, deliver } from "./webpush.ts";
import { words } from "./words.ts";

const done = (status: number) => new Response(null, { status });
const TABLE: Record<string, string> = { message: "messages", call: "calls", hush: "calls", job: "tasks", answer: "tasks", ask: "tasks", done: "tasks" };

Deno.serve(async (req) => {
  const { id } = await req.json().catch(() => ({}));
  const secret = Deno.env.get("PUSH_KEY");
  if (req.method !== "POST" || !/^[0-9a-f-]{36}$/.test(id ?? "")) return done(400);
  if (!secret) return done(503);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: job } = await db.from("pushes").update({ sent_at: new Date().toISOString() }).eq("id", id).is("sent_at", null).select().maybeSingle();
  if (!job || !TABLE[job.kind]) return done(204);

  const [{ data: row }, { data: people }, { data: devices }] = await Promise.all([
    db.from(TABLE[job.kind]).select("*").eq("id", job.row_id).maybeSingle(),
    db.from("profiles").select("id, full_name, active"),
    db.from("devices").select("token, who, p256dh, auth").in("who", job.who).eq("dead", false),
  ]);
  if (!row || !people || !devices?.length) return done(204); // اتمسحت قبل ما تتبعت
  const { data: task } = job.kind === "message" && row.task ? await db.from("tasks").select("title").eq("id", row.task).maybeSingle() : { data: null };
  const name = (who: string) => people.find((p) => p.id === who)?.full_name ?? "الفريق";
  const pass = await badge(JSON.parse(secret), audience, "https://elgendy-center.gendy-academy.workers.dev/");

  await Promise.all(devices.filter((d) => people.some((p) => p.id === d.who && p.active)).map(async (d) => {
    const x = words({ kind: job.kind, row, name, task }, d.who);
    if (!x) return;
    // صاحب الجهاز مع الإشعار، فلو حد تاني دخل على الموبايل ما يظهرش له
    if (!await deliver(d, JSON.stringify([d.who, ...x.say]), x.ttl, pass)) await db.from("devices").update({ dead: true }).eq("token", d.token);
  }));
  return done(204);
});
