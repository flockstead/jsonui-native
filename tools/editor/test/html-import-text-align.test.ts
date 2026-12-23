// flex・grid でない枠の中の inline の行を text-align に合わせて寄せる（#854）。中央揃えの見出しの行が左に寄ると、
// 端末・プレビューで文字が左へずれる。test/html/text-align.html を Chromium で描いた結果（text-align.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { inlineAlign } from "../src/html-geometry.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "text-align.snapshot.json"), "utf8")) as SnapshotBox;
const column = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;
const kinds = (node: Node): string[] => (node.children ?? []).map((c) => c.type);

test("中央揃えの見出しは、折り返した行ごとに両側を spacer で空けて真ん中に置く", () => {
  const [first, second] = column[0]!.children!;
  assert.deepEqual(kinds(first!), ["spacer", "text", "text", "spacer"]);
  assert.deepEqual(kinds(second!), ["spacer", "text", "spacer"]);
});

test("右揃えの 1 行の並びは、前だけを空けて右に寄せる", () => {
  assert.deepEqual(kinds(column[1]!), ["spacer", "column", "column"]);
});

test("左揃えのままの行には spacer を足さない", () => {
  assert.deepEqual(kinds(column[3]!), ["column", "column"]);
});

const parent = (style: Record<string, string>): SnapshotBox => ({ tag: "p", name: "p", kind: "box", x: 0, y: 0, width: 300, height: 20, style, children: [] }) as unknown as SnapshotBox;

test("text-align が中央でも、行が描かれた位置が真ん中でなければ寄せない（描いた位置を正とする）", () => {
  assert.equal(inlineAlign([{ x: 100, y: 0, width: 100, height: 20 }], parent({ "text-align": "center" })), "CENTER");
  assert.equal(inlineAlign([{ x: 0, y: 0, width: 100, height: 20 }], parent({ "text-align": "center" })), "MIN");
  assert.equal(inlineAlign([{ x: 200, y: 0, width: 100, height: 20 }], parent({ "text-align": "right" })), "MAX");
});

test("flex・grid の枠と、中身の幅いっぱいの行は MIN（揃えは justify-content が決める・位置が変わらない）", () => {
  assert.equal(inlineAlign([{ x: 100, y: 0, width: 100, height: 20 }], parent({ "text-align": "center", display: "flex" })), "MIN");
  assert.equal(inlineAlign([{ x: 100, y: 0, width: 100, height: 20 }], parent({ "text-align": "center", display: "grid" })), "MIN");
  assert.equal(inlineAlign([{ x: 0, y: 0, width: 300, height: 20 }], parent({ "text-align": "center" })), "MIN");
  assert.equal(inlineAlign([], parent({ "text-align": "center" })), "MIN");
});

test("項目みなに margin-left を付けた中央揃えのリンクの並びは、margin を含めた行で真ん中を見る", () => {
  // 幅 300 の枠に、margin-left 20 の 2 つのリンク（中身 60 ずつ）。margin を含めた行 70..230 が真ん中（描いた箱 90..230 は右へ 10 ずれて見える）。
  const link = (x: number): SnapshotBox => ({ ...parent({ display: "inline-block", "margin-left": "20px" }), x, width: 60 }) as SnapshotBox;
  assert.equal(inlineAlign([link(90), link(170)], parent({ "text-align": "center" })), "CENTER");
  assert.equal(inlineAlign([link(20), link(100)], parent({ "text-align": "center" })), "MIN", "margin を含めて左に付いた並び");
});
