// إدارة حسابات المدربين: بتشتغل على السيرفر وللأدمن بس.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: who } = await db.auth.getUser(token);
  if (!who?.user) return reply(401, { error: "login" });
  const { data: me } = await db.from("profiles").select("role, active").eq("id", who.user.id).maybeSingle();
  if (!me?.active || me.role !== "admin") return reply(403, { error: "admin_only" });

  const b = await req.json().catch(() => ({}));
  const goodPassword = typeof b.password === "string" && b.password.length >= 8 && b.password.length <= 72;

  if (b.action === "create") {
    const username = String(b.username ?? "").toLowerCase();
    const full_name = String(b.full_name ?? "").trim();
    const role = b.role === "supervisor" ? "supervisor" : "trainer"; // حساب أدمن جديد مش بيتعمل من هنا
    if (!/^[a-z0-9_]{3,20}$/.test(username) || full_name.length < 2 || !goodPassword) return reply(400, { error: "invalid" });
    const { data, error } = await db.auth.admin.createUser({
      email: `${username}@team.gendyecu.com`,
      password: b.password,
      email_confirm: true,
    });
    if (error) return reply(error.code === "email_exists" ? 409 : 400, { error: error.code === "email_exists" ? "taken" : "failed" });
    const { error: e2 } = await db.from("profiles").insert({ id: data.user.id, username, full_name, role });
    if (e2) {
      await db.auth.admin.deleteUser(data.user.id);
      return reply(400, { error: "failed" });
    }
    return reply(200, { ok: true });
  }

  // باقي الأوامر على مدرب موجود، والأدمن مش بيتعدل من هنا
  const { data: target } = await db.from("profiles").select("id, role").eq("id", String(b.id ?? "")).maybeSingle();
  if (!target || target.role === "admin") return reply(400, { error: "invalid" });

  if (b.action === "reset") {
    if (!goodPassword) return reply(400, { error: "invalid" });
    const { error } = await db.auth.admin.updateUserById(target.id, { password: b.password });
    if (error) return reply(400, { error: "failed" });
    await db.from("profiles").update({ must_change: true }).eq("id", target.id);
    return reply(200, { ok: true });
  }

  if (b.action === "active") {
    const active = b.active === true;
    const { error } = await db.from("profiles").update({ active }).eq("id", target.id);
    if (error) return reply(400, { error: "failed" });
    await db.auth.admin.updateUserById(target.id, { ban_duration: active ? "none" : "876000h" });
    return reply(200, { ok: true });
  }
  return reply(400, { error: "invalid" });
});
