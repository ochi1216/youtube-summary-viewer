// Cloudflare へ届けるファイルを dist/ に作る。載せるのは、下の一覧のファイルだけ。
// 本人確認の設定(wrangler.json の TEAM_DOMAIN と POLICY_AUD)が空の間は、中身を1つも載せない。
import { gzipSync } from "node:zlib";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const GZIP_FILES = ["index.html", "index_v2.html"];
export const PLAIN_FILES = ["library/index.html", "l_proto.html", "hikkoshi.html", "apple-touch-icon.png"];
const REQUIRED = new Set(["index.html", "index_v2.html"]);
const MIB = 1024 * 1024, WARN = 20 * MIB, LIMIT = 25 * MIB;

export function build(root, log = console.log) {
  const dist = join(root, "dist");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  const vars = JSON.parse(readFileSync(join(root, "wrangler.json"), "utf8")).vars || {};
  if (!vars.TEAM_DOMAIN || !vars.POLICY_AUD) {
    writeFileSync(join(dist, "empty.txt"), "not configured\n");
    log("本人確認の設定がまだ空なので、中身は載せません。");
    return { locked: true, files: [] };
  }
  const files = [];
  for (const f of [...GZIP_FILES, ...PLAIN_FILES]) {
    const src = join(root, f);
    if (!existsSync(src)) {
      if (REQUIRED.has(f)) throw new Error("必要なファイルがありません: " + f);
      log("::warning::ファイルが無いので飛ばします: " + f);
      continue;
    }
    const gz = GZIP_FILES.includes(f), out = join(dist, gz ? f + ".gz" : f);
    mkdirSync(dirname(out), { recursive: true });
    if (gz) writeFileSync(out, gzipSync(readFileSync(src), { level: 9 })); else copyFileSync(src, out);   // gzipSync は時刻を入れない
    const size = statSync(out).size;
    if (size > LIMIT) throw new Error(`1ファイルの上限(25MiB)を超えました: ${f} ${size}`);
    if (size > WARN) log(`::warning::上限(25MiB)が近づいています: ${f} ${(size / MIB).toFixed(1)}MiB`);
    log(`${f}: ${statSync(src).size} -> ${size} バイト`);
    files.push(f);
  }
  return { locked: false, files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) build(join(dirname(fileURLToPath(import.meta.url)), ".."));
