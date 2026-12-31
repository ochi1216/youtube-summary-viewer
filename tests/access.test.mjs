import test from "node:test";
import assert from "node:assert/strict";
import { checkAccess, resetCertCache } from "../worker/access.js";
const TEAM = "https://t.cloudflareaccess.com", AUD = "aud1", ENV = { TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, ALLOW_EMAIL: "Me@Example.com" };
const NOW = 1767200000000, SEC = NOW / 1000, ALG = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const gen = () => crypto.subtle.generateKey({ ...ALG, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
const good = await gen(), bad = await gen();
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
async function token(claims = {}, head = {}, key = good) {
  const h = b64({ alg: "RS256", kid: "k1", ...head }), p = b64({ iss: TEAM, aud: [AUD], email: "me@example.com", exp: SEC + 100, nbf: SEC - 100, ...claims });
  return `${h}.${p}.${Buffer.from(await crypto.subtle.sign(ALG, key.privateKey, new TextEncoder().encode(h + "." + p))).toString("base64url")}`;
}
let calls = 0;
const jwk = { ...(await crypto.subtle.exportKey("jwk", good.publicKey)), kid: "k1" };
const fetchFn = async (u) => { calls++; assert.equal(u, TEAM + "/cdn-cgi/access/certs"); return Response.json({ keys: [jwk] }); };
const check = (t, env = ENV, opt = {}) => checkAccess(new Request("https://x/", { headers: t ? { "Cf-Access-Jwt-Assertion": t } : {} }), env, { fetchFn, now: NOW, ...opt });
test.beforeEach(() => { resetCertCache(); calls = 0; });

test("正しい印は通る(大文字小文字は区別しない)", async () => { assert.deepEqual(await check(await token()), { ok: true, email: "me@example.com" }); });
for (const k of ["TEAM_DOMAIN", "POLICY_AUD", "ALLOW_EMAIL"]) for (const v of ["", undefined, "  "])
  test(`設定 ${k} が ${JSON.stringify(v)} なら閉じる`, async () => { assert.deepEqual(await check(await token(), { ...ENV, [k]: v }), { ok: false, reason: "setup" }); assert.equal(calls, 0); });
const cases = {
  "印が無い": ["login", async () => ""], "形が違う": ["login", async () => "abc"], "中身が壊れている": ["token", async () => "a.b.c"],
  "別の鍵の署名": ["token", () => token({}, {}, bad)], "知らない鍵の番号": ["token", () => token({}, { kid: "zz" })],
  "alg none": ["token", async () => (await token({}, { alg: "none" }))], "alg HS256": ["token", () => token({}, { alg: "HS256" })],
  "別の宛先": ["token", () => token({ aud: ["other"] })], "宛先なし": ["token", () => token({ aud: undefined })], "別の発行元": ["token", () => token({ iss: "https://evil.cloudflareaccess.com" })],
  "期限切れ": ["expired", () => token({ exp: SEC - 60 })], "期限なし": ["expired", () => token({ exp: undefined })], "まだ使えない": ["token", () => token({ nbf: SEC + 600 })],
  "別の人": ["email", () => token({ email: "other@example.com" })], "メールなし": ["email", () => token({ email: undefined })], "メールが配列": ["email", () => token({ email: ["me@example.com"] })]
};
for (const [name, [reason, make]] of Object.entries(cases)) test("断る: " + name, async () => { assert.deepEqual(await check(await make()), { ok: false, reason }); });
test("中身を書き換えた印は断る", async () => { const t = (await token({ email: "other@example.com" })).split("."); t[1] = b64({ iss: TEAM, aud: [AUD], email: "me@example.com", exp: SEC + 100 }); assert.equal((await check(t.join("."))).ok, false); });
test("鍵を取れないときは断る", async () => { assert.equal((await check(await token(), ENV, { fetchFn: async () => { throw new Error("x"); } })).ok, false); assert.equal((await check(await token(), ENV, { fetchFn: async () => new Response("", { status: 500 }) })).ok, false); });
test("鍵は使い回し、知らない番号でも取り直しは1分に1回まで", async () => {
  await check(await token()); await check(await token()); assert.equal(calls, 1);
  const z = await token({}, { kid: "zz" }); await check(z); await check(z); assert.equal(calls, 1);
  await check(z, ENV, { now: NOW + 61000 }); assert.equal(calls, 2);
});
