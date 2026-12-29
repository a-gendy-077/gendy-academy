// تشفير الإشعار لجهاز واحد (RFC 8291) وتوقيعه بمفتاح السيرفر (RFC 8292): جوجل بتوصله من غير ما تقدر تقراه
const utf = new TextEncoder();
export const from64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
export const to64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const hkdf = async (salt: Uint8Array, key: Uint8Array, info: Uint8Array, bytes: number) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", key, "HKDF", false, ["deriveBits"]), bytes * 8));

export async function seal(text: string, p256dh: string, auth: string, test?: { pair: CryptoKeyPair; salt: Uint8Array }) {
  const theirs = from64(p256dh), pair = test?.pair ?? await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)), salt = test?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, CURVE, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(from64(auth), shared, join(utf.encode("WebPush: info\0"), theirs, ours), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, utf.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, ikm, utf.encode("Content-Encoding: nonce\0"), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(utf.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

// المفتاح السري JWK في أسرار الدالة، والعام هو اللي التطبيق مسجل بيه
export async function badge(jwk: JsonWebKey, audience: string, about: string) {
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (x: unknown) => to64(utf.encode(JSON.stringify(x)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: about })}`;
  const sign = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf.encode(head)));
  return `vapid t=${head}.${to64(sign)}, k=${to64(join(new Uint8Array([4]), from64(jwk.x!), from64(jwk.y!)))}`;
}

export type Device = { token: string; p256dh: string; auth: string };
const HOST = "https://fcm.googleapis.com";
// بيرجع false لو العنوان ده بطل خالص
export async function deliver(d: Device, text: string, ttl: number, pass: string): Promise<boolean> {
  const body = await seal(text, d.p256dh, d.auth);
  for (let i = 0; ; i++) {
    const r = await fetch(`${HOST}/fcm/send/${d.token}`, {
      method: "POST", body,
      headers: { Authorization: pass, TTL: String(ttl), Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" },
    }).catch(() => null);
    if (r?.ok) return true;
    if (r?.status === 404 || r?.status === 410) return false;
    console.error("fcm", r?.status, (await r?.text().catch(() => ""))?.slice(0, 200));
    if (i === 2 || (r && r.status < 500 && r.status !== 429)) return true;
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1)));
  }
}
export const audience = HOST;
