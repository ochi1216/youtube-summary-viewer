import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../hikkoshi.html", import.meta.url), "utf8");
const H = new Function(/<script id="core">([\s\S]*?)<\/script>/.exec(html)[1] + "\nreturn Hikkoshi;")();

class Store {
  constructor(o = {}, max = Infinity) { this.m = new Map(Object.entries(o)); this.max = max; }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i]; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { let n = String(v).length; for (const [a, b] of this.m) if (a !== k) n += b.length; if (n > this.max) { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; } this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  dump() { return Object.fromEntries([...this.m].sort()); }
}
const J = JSON.stringify;
const read = (o) => J({ v: 2, read: o });
const move = async (a, b, sec) => H.apply(b, await H.unpack(await H.pack(H.survey(a), sec, "old", 1)));

test("空の新しい場所へ、そのまま写る。番号と送信待ちとキーは写らない", async () => {
  const a = new Store({ summaryManagerReadV2: read({ "v:a": 5 }), ymBetaRate: "1.8", kyoto_lib_kept_books: J(["1", "2"]), gemini_api_key: "K", ytLabelKey: "P",
    summaryManagerStorageId: "X", ytFeedbackQueue: J([{ a: 1 }]), other: "z" });
  const sv = H.survey(a);
  assert.deepEqual(sv.waiting, [{ k: "ytFeedbackQueue", n: 1 }]); assert.deepEqual(sv.unknown, ["other"]);
  const text = await H.pack(sv, false, "old", 1);
  assert.ok(!text.includes('"K"') && !text.includes('"P"'));
  const b = new Store(); await move(a, b);
  assert.deepEqual(Object.keys(b.dump()).sort(), [H.BACKUP, "kyoto_lib_kept_books", "summaryManagerReadV2", "ymBetaRate"].sort());
});
test("キーは、頼んだときだけ写る。控えには入らない", async () => {
  const b = new Store({ gemini_api_key: "OLD" }); await move(new Store({ gemini_api_key: "K", ytLabelKey: "P" }), b, true);
  assert.equal(b.getItem("gemini_api_key"), "K"); assert.equal(b.getItem("ytLabelKey"), "P"); assert.ok(!b.getItem(H.BACKUP).includes("OLD"));
  assert.equal(H.wipe(b), 2); assert.equal(b.getItem("gemini_api_key"), null);
});
test("既読は両方を合わせ、時刻は古いほう", () => {
  assert.deepEqual(JSON.parse(H.mergeOne("summaryManagerReadV2", read({ x: 9, y: 2 }), read({ x: 3, z: 4 }))), { v: 2, read: { x: 3, y: 2, z: 4 } });
});
test("旧画面の状態: 既読は合わせ、設定とチェックは写してきたほうを優先", () => {
  const r = JSON.parse(H.mergeOne("summaryManagerState",
    J({ sort: "a", listenAuto: true, checkedFiles: { f1: true, f2: true }, readHistory: { p: true } }),
    J({ sort: "b", checkedFiles: { f1: false }, readHistory: { q: true }, dashRead: { d: true } })));
  assert.deepEqual(r, { sort: "b", listenAuto: true, checkedFiles: { f1: false, f2: true }, manualCheckedFiles: {}, readHistory: { p: true, q: true }, dashRead: { d: true } });
});
test("記録・一覧・読みの登録の合わせ方", () => {
  assert.deepEqual(JSON.parse(H.mergeOne("ymBetaKeeps", J({ a: { t: 1 }, b: { t: 9 } }), J({ a: { t: 5 }, b: { t: 2 }, c: { t: 3 } }))), { a: { t: 5 }, b: { t: 9 }, c: { t: 3 } });
  assert.deepEqual(JSON.parse(H.mergeOne("kyoto_lib_kept_books", J(["2", "3"]), J(["1", "2"]))), ["1", "2", "3"]);
  assert.deepEqual(JSON.parse(H.mergeOne("ytTtsDictLocal", J([{ w: "x", r: "new", t: 9 }]), J([{ w: "x", r: "old", t: 1 }, { w: "y", r: "", t: 2 }]))), [{ w: "x", r: "new", t: 9 }, { w: "y", r: "", t: 2 }]);
});
test("2回取り込んでも変わらない", async () => {
  const a = new Store({ summaryManagerReadV2: read({ x: 1 }), kyoto_lib_kept_books: J(["1"]), ytChannelLevelLocal: J([{ k: "c", c: "n", d: "up" }]) }), b = new Store({ summaryManagerReadV2: read({ y: 1 }) });
  await move(a, b); const one = b.dump(); await move(a, b); const two = b.dump(); delete one[H.BACKUP]; delete two[H.BACKUP]; assert.deepEqual(two, one);
});
test("途中で切れた・変わった・別の文字は、断る", async () => {
  const t = await H.pack(H.survey(new Store({ summaryManagerReadV2: read({ x: 1 }) })), false, "old", 1);
  await assert.rejects(H.unpack(t.slice(0, -3)), /切れて/); await assert.rejects(H.unpack(t.replace('x', 'z')), /変わって/);
  await assert.rejects(H.unpack("こんにちは")); await assert.rejects(H.unpack("")); assert.ok(await H.unpack("\n " + t + "\n"));
});
test("壊れた値は写さず、一覧に出す。移す先が壊れていれば、写してきた値にする", () => {
  assert.deepEqual(H.survey(new Store({ summaryManagerReadV2: "{", summaryManagerState: "[]" })).broken, ["summaryManagerReadV2", "summaryManagerState"]);
  assert.equal(H.mergeOne("summaryManagerReadV2", "{こわれ", read({ x: 1 })), read({ x: 1 }));
});
test("保存が一杯なら、全部元のまま", async () => {
  const big = {}; for (let i = 0; i < 200; i++) big["k" + i] = i;
  const start = { summaryManagerReadV2: read({ y: 1 }), ymBetaRate: "2", gemini_api_key: "OLD" }, b = new Store(start, 900);
  await assert.rejects(move(new Store({ summaryManagerReadV2: read(big), ymBetaRate: "1", gemini_api_key: "NEW" }), b, true), /元に戻しました/);
  assert.deepEqual(b.dump(), new Store(start).dump());
});
test("取り込む前に戻せる", async () => {
  const start = { summaryManagerReadV2: read({ y: 1 }) }, b = new Store(start);
  await move(new Store({ summaryManagerReadV2: read({ x: 1 }), ymBetaRate: "1" }), b); assert.equal(H.undo(b), true); assert.deepEqual(b.dump(), start); assert.equal(H.undo(b), false);
});
test("1MB を超えるデータ", async () => {
  const o = {}; for (let i = 0; i < 40000; i++) o["summary_S_20261231_" + i + ".html_3"] = 1767000000000;
  const a = new Store({ summaryManagerReadV2: read(o) }), b = new Store(); const t = await H.pack(H.survey(a), false, "old", 1);
  assert.ok(t.length > 1e6); const r = H.apply(b, await H.unpack(t)); assert.equal(r[0].now, 40000);
});
