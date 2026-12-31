// Cloudflare Access の署名(Cf-Access-Jwt-Assertion)を確かめる。依存なし。
// 1つでも欠けたら { ok: false }。設定が空のときも必ず ok: false にする(開けっ放しにしない)。
// 静的ファイル付きの Worker には ctx.access が渡らないので、見出しの署名を自分で確かめる。

const CERT_TTL_MS = 60 * 60 * 1000;      // 公開鍵は約6週ごとに変わる。1時間ごとに取り直す
const CERT_RETRY_MS = 60 * 1000;         // 知らない鍵の番号が来ても、取り直すのは1分に1回まで
const SKEW_SEC = 30;                     // 時計のずれの許容

let certCache = { url: "", at: 0, keys: new Map() };

export function resetCertCache() { certCache = { url: "", at: 0, keys: new Map() }; }

function b64urlToBytes(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlToJson(s) { return JSON.parse(new TextDecoder().decode(b64urlToBytes(s))); }

async function loadCerts(url, fetchFn, now) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error("certs " + res.status);
  const body = await res.json();
  const keys = new Map();
  for (const jwk of (body && body.keys) || []) {
    if (!jwk || jwk.kty !== "RSA" || !jwk.kid) continue;
    keys.set(jwk.kid, await crypto.subtle.importKey(
      "jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  certCache = { url, at: now, keys };
}

async function findKey(kid, url, fetchFn, now) {
  const fresh = certCache.url === url && now - certCache.at < CERT_TTL_MS;
  if (fresh && certCache.keys.has(kid)) return certCache.keys.get(kid);
  if (!fresh || now - certCache.at >= CERT_RETRY_MS) await loadCerts(url, fetchFn, now);
  return certCache.keys.get(kid) || null;
}

/** 戻り値: { ok: true, email } | { ok: false, reason }。例外は出さない。 */
export async function checkAccess(request, env, opt) {
  const fetchFn = (opt && opt.fetchFn) || ((u) => fetch(u));
  const now = (opt && opt.now) || Date.now();
  const team = String((env && env.TEAM_DOMAIN) || "").trim().replace(/\/+$/, "");
  const aud = String((env && env.POLICY_AUD) || "").trim();
  const allow = String((env && env.ALLOW_EMAIL) || "").trim().toLowerCase();
  if (!team || !aud || !allow) return { ok: false, reason: "setup" };

  const token = request.headers.get("Cf-Access-Jwt-Assertion") || "";
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return { ok: false, reason: "login" };

  try {
    const head = b64urlToJson(parts[0]);
    if (!head || head.alg !== "RS256" || typeof head.kid !== "string") return { ok: false, reason: "token" };
    const key = await findKey(head.kid, team + "/cdn-cgi/access/certs", fetchFn, now);
    if (!key) return { ok: false, reason: "token" };
    const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), signed))) return { ok: false, reason: "token" };

    const p = b64urlToJson(parts[1]);
    const sec = Math.floor(now / 1000);
    const auds = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (p.iss !== team || !auds.includes(aud)) return { ok: false, reason: "token" };
    if (typeof p.exp !== "number" || p.exp + SKEW_SEC <= sec) return { ok: false, reason: "expired" };
    if (p.nbf !== undefined && (typeof p.nbf !== "number" || p.nbf - SKEW_SEC > sec)) return { ok: false, reason: "token" };
    if (typeof p.email !== "string" || p.email.trim().toLowerCase() !== allow) return { ok: false, reason: "email" };
    return { ok: true, email: allow };
  } catch (e) {
    return { ok: false, reason: "token" };
  }
}
