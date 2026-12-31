// 統合ページを、本人だけに返す Worker。
// すべてのリクエストがここを通る(wrangler.json の run_worker_first: true)。本人確認を通らなければ、中身は一切返さない。
import { checkAccess } from "./access.js";

const HTML = "text/html; charset=utf-8";
// 返してよいものの一覧。ここに無いものは404(圧縮ファイルの直接の URL も含む)。gz: 圧縮済みのファイルをそのまま返す
const ROUTES = {
  "/": { file: "/index.html.gz", gz: true, type: HTML },
  "/index.html": { file: "/index.html.gz", gz: true, type: HTML },
  "/index_v2.html": { file: "/index_v2.html.gz", gz: true, type: HTML },
  "/library/": { file: "/library/index.html", type: HTML },
  "/library/index.html": { file: "/library/index.html", type: HTML },
  "/l_proto.html": { file: "/l_proto.html", type: HTML },
  "/hikkoshi.html": { file: "/hikkoshi.html", type: HTML },
  "/apple-touch-icon.png": { file: "/apple-touch-icon.png", type: "image/png" }
};
const REASONS = {
  setup: "このページは準備中です。",
  login: "ログインが必要です。ページを開き直してください。",
  expired: "ログインの期限が切れました。ページを開き直してください。",
  token: "ログインを確かめられませんでした。ページを開き直してください。",
  email: "このメールアドレスでは開けません。"
};
const COMMON = { "Cache-Control": "private, no-cache", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff" };

function plain(status, text) {
  return new Response(text + "\n", { status, headers: { ...COMMON, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}
function bareTag(t) { return t.trim().replace(/^W\//, ""); }
function sameTag(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  return ifNoneMatch.split(",").some((t) => bareTag(t) === bareTag(etag));
}

export default {
  async fetch(request, env) {
    const who = await checkAccess(request, env);
    if (!who.ok) return plain(403, REASONS[who.reason] || REASONS.token);
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "この操作はできません。");

    const url = new URL(request.url);
    if (url.pathname === "/library") return new Response(null, { status: 302, headers: { ...COMMON, Location: "/library/" } });
    const route = Object.hasOwn(ROUTES, url.pathname) ? ROUTES[url.pathname] : null;
    if (!route) return plain(404, "ページがありません。");

    const asset = await env.ASSETS.fetch(new Request(new URL(route.file, url.origin)));
    if (asset.status !== 200) { if (asset.body) await asset.body.cancel(); return plain(404, "ページがまだ届いていません。"); }

    const headers = new Headers({ ...COMMON, "Content-Type": route.type });
    const etag = asset.headers.get("ETag");
    if (etag) headers.set("ETag", etag);
    if (sameTag(request.headers.get("If-None-Match"), etag)) {
      if (asset.body) await asset.body.cancel();
      return new Response(null, { status: 304, headers });
    }
    if (!route.gz) return new Response(asset.body, { headers });
    headers.set("Content-Encoding", "gzip");
    return new Response(asset.body, { headers, encodeBody: "manual" });
  }
};
