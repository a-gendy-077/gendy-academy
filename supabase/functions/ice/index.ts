// بيدي أجهزة الفريق عنوان سيرفر وسيط مؤقت، عشان المكالمة توصل لو كل واحد على شبكة مختلفة
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const id = Deno.env.get("TURN_KEY_ID"), key = Deno.env.get("TURN_KEY_TOKEN");
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
  if (!data?.user) return reply(401, { error: "login" });
  const { data: me } = await db.from("profiles").select("active").eq("id", data.user.id).maybeSingle();
  if (!me?.active) return reply(403, { error: "member_only" });
  if (!id || !key) return reply(200, { iceServers: [] }); // لسه ما اتفعلش
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ ttl: 86400 }),
  });
  if (!r.ok) { console.error("turn", r.status); return reply(502, { error: "turn" }); }
  return reply(200, { iceServers: (await r.json()).iceServers });
});
