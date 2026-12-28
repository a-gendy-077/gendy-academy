// ملفات الردود على R2: بتدي روابط مؤقتة للفريق بس، والمفاتيح محفوظة أسرار على السيرفر
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle } from "./handler.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!env("R2_ACCOUNT_ID") || !env("R2_BUCKET") || !env("R2_KEY") || !env("R2_SECRET")) return reply(503, { error: "off" });
  const url = env("SUPABASE_URL"), admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const onPaths = async (db: typeof admin, paths: string[]) => {
    const found: string[] = [];
    // على دفعات عشان طول الرابط
    for (let i = 0; i < paths.length; i += 50) {
      const rows = must(await db.from("messages").select("file").in("file->>path", paths.slice(i, i + 50)));
      found.push(...(rows ?? []).map((m) => (m.file as { path: string }).path));
    }
    return found;
  };
  try {
    const [status, body] = await handle((req.headers.get("Authorization") ?? "").replace("Bearer ", ""), await req.json().catch(() => ({})), {
      bucket: { endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`, bucket: env("R2_BUCKET"), key: env("R2_KEY"), secret: env("R2_SECRET") },
      cap: Number(env("R2_CAP_BYTES")) || 9e9, // أقل من الـ 10 جيجا المجانية
      async person(token) {
        const { data } = await admin.auth.getUser(token);
        return data?.user ? must(await admin.from("profiles").select("id, role, active").eq("id", data.user.id).maybeSingle()) : null;
      },
      // بصلاحية صاحب الطلب نفسه: قاعدة البيانات هي اللي بتقول يشوف إيه
      visible: (token, paths) => onPaths(createClient(url, env("SUPABASE_ANON_KEY"), { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } }), paths),
      used: (paths) => onPaths(admin, paths),
      async reserve(new_path, owner, bytes) { return must(await admin.rpc("reserve_file", { new_path, owner, bytes, cap: this.cap })) === true; },
      async forget(paths) { must(await admin.from("r2_files").delete().in("path", paths)); },
      fetch,
    });
    return reply(status, body);
  } catch (e) {
    console.error(e);
    return reply(500, { error: "failed" });
  }
});
