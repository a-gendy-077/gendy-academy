// القواعد: مين يرفع، ومين يفتح، ومين يمسح. مفصولة عن السيرفر عشان تتجرب محلياً
import { type Bucket, signUrl } from "./r2.ts";

export const MAX = 100 * 1048576; // أقصى حجم للملف الواحد
export type Person = { id: string; role: string; active: boolean };
export type Deps = {
  bucket: Bucket;
  cap: number;
  person(token: string): Promise<Person | null>;
  visible(token: string, paths: string[]): Promise<string[]>; // اللي صاحب الطلب يقدر يشوف رسالته
  used(paths: string[]): Promise<string[]>; // اللي لسه عليه رسالة عند أي حد
  reserve(path: string, who: string, size: number): Promise<boolean>;
  forget(paths: string[]): Promise<void>;
  fetch: typeof fetch;
};
export type Reply = [status: number, body: Record<string, unknown>];
const PATH = /^r2\/([0-9a-f-]{36})\/[0-9a-f-]{36}$/, TYPE = /^[\w.+-]+\/[\w.+-]+$/;

export async function handle(token: string, b: Record<string, unknown>, d: Deps): Promise<Reply> {
  const me = token ? await d.person(token) : null;
  if (!me) return [401, { error: "login" }];
  if (!me.active) return [403, { error: "login" }];

  if (b.action === "put") {
    const size = Number(b.size), type = String(b.type ?? "");
    if (!Number.isInteger(size) || size < 1 || type.length > 100 || !TYPE.test(type)) return [400, { error: "invalid" }];
    if (size > MAX) return [400, { error: "big" }];
    const path = `r2/${me.id}/${crypto.randomUUID()}`;
    if (!await d.reserve(path, me.id, size)) return [409, { error: "full" }];
    return [200, { path, url: await signUrl(d.bucket, "PUT", path, 900, { "content-length": String(size), "content-type": type }) }];
  }

  const paths = Array.isArray(b.paths) ? [...new Set(b.paths.map(String))] : [];
  if (!paths.length || paths.length > 500 || !paths.every((p) => PATH.test(p))) return [400, { error: "invalid" }];

  if (b.action === "get") {
    const ok = new Set(await d.visible(token, paths));
    return [200, { urls: await Promise.all(paths.filter((p) => ok.has(p)).map(async (path) => ({ path, url: await signUrl(d.bucket, "GET", path, 86400) }))) }];
  }
  if (b.action === "remove") {
    // الملف ما يتمسحش طول ما رسالته موجودة، وبعدها يمسحه صاحبه أو الإدارة
    const used = new Set(await d.used(paths));
    const go = paths.filter((p) => !used.has(p) && (me.role !== "trainer" || PATH.exec(p)![1] === me.id));
    const gone = (await Promise.all(go.map(async (p) => {
      const r = await d.fetch(await signUrl(d.bucket, "DELETE", p, 60), { method: "DELETE" }).catch(() => null);
      return r && (r.ok || r.status === 404) ? p : "";
    }))).filter(Boolean);
    if (gone.length) await d.forget(gone); // اللي ما اتمسحش يفضل محسوب من المساحة
    return [200, { removed: gone.length }];
  }
  return [400, { error: "invalid" }];
}
