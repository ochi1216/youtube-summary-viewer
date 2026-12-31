// 届けたあと、ログインなしで開いて、中身が出ないことを確かめる。1つでも出たら失敗にする。応答の本文は記録に出さない。
// 使い方: node scripts/check_locked.mjs <wrangler の出力ファイル または URL>
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const PATHS = ["/", "/index.html", "/index_v2.html", "/library", "/library/", "/library/index.html", "/l_proto.html", "/hikkoshi.html",
  "/apple-touch-icon.png", "/index.html.gz", "/index_v2.html.gz", "/empty.txt", "/no-such-page"];

/** 応答1つの判定。問題があれば理由の文字列、無ければ ""。needLogin: Access の設定が済んでいる(403ではなくログイン画面へ送られるはず)。 */
export function judge(status, location, needLogin) {
  if (status === 302 || status === 303 || status === 307) {
    let host = "";
    try { host = new URL(location).hostname; } catch (e) { /* 下で不正とする */ }
    return host.endsWith(".cloudflareaccess.com") ? "" : "ログイン画面ではない所へ送られました";
  }
  if (status === 403) return needLogin ? "ログイン画面へ送られませんでした(Access が外れている可能性)" : "";
  return "想定外の応答 " + status;
}

export function targetUrl(arg) {
  if (/^https?:\/\//.test(arg)) return arg.replace(/\/+$/, "");
  if (!existsSync(arg)) throw new Error("wrangler の出力ファイルがありません");
  for (const line of readFileSync(arg, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    const t = o.type === "deploy" && (o.targets || []).find((x) => /\.workers\.dev/.test(x));
    if (t) return (/^https?:\/\//.test(t) ? t : "https://" + t).replace(/\/+$/, "");
  }
  throw new Error("届け先の URL が分かりません");
}

async function once(base, needLogin) {
  const bad = [];
  await Promise.all(PATHS.map(async (p) => {
    try {
      const r = await fetch(base + p, { redirect: "manual", headers: { "User-Agent": "summary-viewer-check/1.0" }, signal: AbortSignal.timeout(15000) });
      const why = judge(r.status, r.headers.get("location") || "", needLogin);
      if (r.body) await r.body.cancel();
      if (why) bad.push(p + ": " + why);
    } catch (e) { bad.push(p + ": 開けませんでした"); }
  }));
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = targetUrl(process.argv[2] || "");
  const vars = JSON.parse(readFileSync(new URL("../wrangler.json", import.meta.url), "utf8")).vars;
  const needLogin = !!(vars.TEAM_DOMAIN && vars.POLICY_AUD);
  let bad = [];
  for (let i = 0; i < 4; i++) {                        // 反映に少し時間がかかるので、間を空けて4回まで
    if (i) await new Promise((r) => setTimeout(r, 8000));
    bad = await once(base, needLogin);
    if (!bad.length) break;
  }
  if (bad.length) { console.log("::error::ログインなしの確認に失敗しました"); bad.forEach((b) => console.log(b)); process.exit(1); }
  console.log(`OK: ログインなしでは、${PATHS.length} 個の URL のどれも中身が出ません(${needLogin ? "ログイン画面へ送られます" : "準備中のため403です"})`);
}
