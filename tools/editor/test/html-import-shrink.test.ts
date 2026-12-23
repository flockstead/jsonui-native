// 空きの無い横並びで縮められた「…」の文字を、描いた幅でなく残りを取る幅にする（#841）。
// test/html/shrink.html を Chromium で描いた結果（shrink.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { shrunkBoxes } from "../src/html-shrink.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "shrink.snapshot.json"), "utf8")) as SnapshotBox;
const column = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;

test("著者名＋日付の行: 縮められた名前と、それを含む行を残りの幅にし、日付は中身なりのまま", () => {
  const by = column[0]!.children![0]!;
  const meta = by.children![1]!;
  assert.equal(meta.props!.width, "fill");
  const [name, date] = meta.children!;
  assert.equal(name!.props!.width, "fill");
  assert.equal(name!.props!.maxLines, 1);
  assert.equal(date!.props!.text, "2日前");
  assert.equal(date!.props!.width, undefined);
});

test("空きのある行・間を空けて寄せる行・縮められる子が 2 つの行は、今までどおり描いた幅", () => {
  assert.equal(column[1]!.children![0]!.props!.width, 48.28);
  assert.equal(column[2]!.children![0]!.props!.width, 176);
  assert.deepEqual(column[3]!.children!.map((c) => c.props!.width), [80, 80]);
});

test("縮められた子の集まり: 名前と、名前を 1 つだけ含む行と、その行を包むだけの枠", () => {
  const names = [...shrunkBoxes(snapshot)].map((b) => b.name);
  assert.deepEqual(names.sort(), ["div.by", "div.meta", "span.label", "span.name"]);
});

test("開閉の見出し: width: 100% で縮められた 1 行の文字は残りの幅にし、右端の印は中身なりのまま（間を空けて寄せる並びでも、中が埋まっていれば）", () => {
  const [label, mark] = column[4]!.children!;
  assert.equal(label!.props!.text, "ヘルプ");
  assert.equal(label!.props!.width, "fill");
  assert.equal(mark!.props!.width, undefined);
});

test("余白付きの札（字の幅＋左右の余白で描いた文字）と min-width: fit-content の文字は、縮められた子にしない", () => {
  const text = (x: number, width: number, textWidth: number, style: SnapshotBox["style"]): SnapshotBox => ({ tag: "span", name: "span.badge", kind: "text", x, y: 0, width, height: 19, style: { display: "block", "line-height": "15px", "font-size": "13px", ...style }, children: [], text: "Rewards", textWidth });
  const icon: SnapshotBox = { tag: "div", name: "div.icon", kind: "element", x: 80, y: 0, width: 10, height: 10, style: { display: "block" }, children: [] };
  const row = (badge: SnapshotBox): SnapshotBox => ({ tag: "div", name: "div.row", kind: "element", x: 0, y: 0, width: 90, height: 19, style: { display: "flex", "column-gap": "18px" }, children: [badge, icon] });
  // 字 45.67＋左右の余白 8 ずつ＝ 62：縮められていない。
  assert.equal(shrunkBoxes(row(text(0, 62, 45.67, { "padding-left": "8px", "padding-right": "8px" }))).size, 0);
  // 余白の無い 62 幅の文字は今までどおり縮められた子。中身なりより縮まない箱は除く。
  assert.equal(shrunkBoxes(row(text(0, 62, 45.67, {}))).size, 1);
  assert.equal(shrunkBoxes(row(text(0, 62, 45.67, { "min-width": "fit-content" }))).size, 0);
});
