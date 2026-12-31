import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../scripts/build_dist.mjs";
import { judge, targetUrl } from "../scripts/check_locked.mjs";
function site(vars, skip = []) {
  const d = mkdtempSync(join(tmpdir(), "vw-")); mkdirSync(join(d, "library")); writeFileSync(join(d, "wrangler.json"), JSON.stringify({ vars }));
  for (const f of ["index.html", "index_v2.html", "library/index.html", "l_proto.html", "hikkoshi.html", "apple-touch-icon.png", "README.md", "l_btn.js", "beta.html"]) if (!skip.includes(f)) writeFileSync(join(d, f), "data " + f);
  return d;
}
const list = (d) => readdirSync(join(d, "dist"), { recursive: true }).map((x) => x.replace(/\\/g, "/")).filter((x) => x.includes(".")).sort();
const SET = { TEAM_DOMAIN: "https://t", POLICY_AUD: "a" }, quiet = () => {};
test("設定が空の間は、中身を載せない", () => { for (const v of [{}, { TEAM_DOMAIN: "https://t", POLICY_AUD: "" }]) { const d = site(v); assert.equal(build(d, quiet).locked, true); assert.deepEqual(list(d), ["empty.txt"]); } });
test("載せるのは一覧のファイルだけ。圧縮は元に戻り、毎回同じ", () => {
  const d = site(SET); build(d, quiet);
  assert.deepEqual(list(d), ["apple-touch-icon.png", "hikkoshi.html", "index.html.gz", "index_v2.html.gz", "l_proto.html", "library/index.html"]);
  const one = readFileSync(join(d, "dist/index.html.gz")); assert.equal(gunzipSync(one).toString(), "data index.html"); build(d, quiet); assert.deepEqual(readFileSync(join(d, "dist/index.html.gz")), one);
});
test("統合ページが無ければ失敗、ほかは飛ばす", () => { assert.throws(() => build(site(SET, ["index.html"]), quiet)); assert.equal(build(site(SET, ["library/index.html"]), quiet).files.length, 5); });
test("届けたあとの判定", () => {
  const L = "https://t.cloudflareaccess.com/cdn-cgi/access/login/x";
  assert.equal(judge(302, L, true), ""); assert.equal(judge(403, "", false), "");
  for (const a of [[200, "", false], [200, "", true], [304, "", true], [404, "", true], [403, "", true], [302, "https://evil.example/", true], [302, "https://cloudflareaccess.com.evil.example/", true], [302, "/library/", true]]) assert.notEqual(judge(...a), "", JSON.stringify(a));
});
test("届け先の URL を読む", () => { const f = join(mkdtempSync(join(tmpdir(), "vw-")), "o"); writeFileSync(f, '{"type":"wrangler-session"}\n{"type":"deploy","targets":["https://summary-viewer.x.workers.dev"]}\n'); assert.equal(targetUrl(f), "https://summary-viewer.x.workers.dev"); assert.throws(() => targetUrl("/no/file")); });
