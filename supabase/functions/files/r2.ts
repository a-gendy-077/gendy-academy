// رابط مؤقت لملف واحد وعملية واحدة على R2 (توقيع AWS Signature V4)، والمفتاح السري ما بيخرجش من السيرفر
export type Bucket = { endpoint: string; bucket: string; key: string; secret: string; region?: string };

const text = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", text.encode(s)));
async function hmac(key: Uint8Array | ArrayBuffer, s: string) {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, text.encode(s));
}
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

// headers: لازم الرفع يتبعت بيهم بالظبط، فالحجم والنوع ما يتغيروش بعد الموافقة
export async function signUrl(b: Bucket, method: string, path: string, seconds: number, headers: Record<string, string> = {}, now = new Date()) {
  const url = new URL(b.endpoint), region = b.region ?? "auto";
  const at = now.toISOString().replace(/[-:]|\.\d{3}/g, ""), scope = `${at.slice(0, 8)}/${region}/s3/aws4_request`;
  const all: Record<string, string> = { ...headers, host: url.host }, names = Object.keys(all).sort();
  const uri = [b.bucket, ...path.split("/")].filter(Boolean).map(enc).join("/");
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": `${b.key}/${scope}`, "X-Amz-Date": at,
    "X-Amz-Expires": String(seconds), "X-Amz-SignedHeaders": names.join(";"),
  }).map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join("&");
  const ask = [method, `/${uri}`, query, ...names.map((n) => `${n}:${all[n].trim()}`), "", names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  let k: ArrayBuffer | Uint8Array = text.encode("AWS4" + b.secret);
  for (const part of [at.slice(0, 8), region, "s3", "aws4_request"]) k = await hmac(k, part);
  const sign = hex(await hmac(k, ["AWS4-HMAC-SHA256", at, scope, await sha(ask)].join("\n")));
  return `${url.origin}/${uri}?${query}&X-Amz-Signature=${sign}`;
}
