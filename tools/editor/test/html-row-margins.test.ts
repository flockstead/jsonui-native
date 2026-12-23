// 横並びの 1 つの子にだけ付いた margin のすき間（html-row-margins.ts）。
// test/html/row-margin.html を Chromium で描いた結果（row-margin.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { dropFilledGaps, marginGaps } from "../src/html-row-margins.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "row-margin.snapshot.json"), "utf8")) as SnapshotBox;
type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const [bar, price] = ((htmlToDocument(snapshot).document.body as unknown as Out).children?.[0]?.children ?? []) as Out[];

test("中身の右の端まで届く横並びの大きな margin（ヘッダーの検索ボタンの右）は、残りを取る空きにする", () => {
  assert.equal(bar?.props?.width, 314);
  assert.deepEqual(bar?.children?.map((c) => c.type), ["column", "stack", "column", "column"]);
  assert.deepEqual(bar?.children?.[1]?.props, { width: "fill" });
});

test("端まで届かない横並びの margin（打ち消し線の値段の右の 8px）は、幅の決まった空きにする", () => {
  assert.deepEqual(price?.children?.map((c) => c.type), ["text", "stack", "text", "text", "text"]);
  assert.deepEqual(price?.children?.[1]?.props, { width: 8 });
});

test("marginGaps: margin で説明できるすき間だけ、間隔を超える分を返す", () => {
  const box = (x: number, width: number, style: SnapshotBox["style"] = {}): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x, y: 0, width, height: 10, style, children: [] });
  // margin の無い広いすき間（揃えで配った空き）は 0。margin-left と margin-right の和で説明できれば返す。2px 以下は 0。
  assert.deepEqual(marginGaps([{ box: box(0, 10) }, { box: box(50, 10) }], 0), [0]);
  assert.deepEqual(marginGaps([{ box: box(0, 10, { "margin-right": "20px" }) }, { box: box(40, 10, { "margin-left": "10px" }) }], 0), [30]);
  assert.deepEqual(marginGaps([{ box: box(0, 10, { "margin-right": "24px" }) }, { box: box(38, 10) }], 4), [24]);
  assert.deepEqual(marginGaps([{ box: box(0, 10, { "margin-right": "2px" }) }, { box: box(12, 10) }], 0), [0]);
  // 負の margin は数えない。まとめた列（style の無い箱）も 0。
  assert.deepEqual(marginGaps([{ box: box(0, 10, { "margin-right": "-5px" }) }, { box: box(30, 10) }], 0), [0]);
  assert.deepEqual(marginGaps([{ box: { x: 0, width: 10 } }, { box: box(30, 10) }], 0), [0]);
});

test("dropFilledGaps: ほかに残りを取る子があれば残りを取るすき間を外し、幅の決まったすき間は残す", () => {
  const fillGap: FigmaNode = { type: "FRAME", name: "すき間", width: 10, height: 0, layoutSizingHorizontal: "FILL" };
  const fixedGap: FigmaNode = { type: "FRAME", name: "すき間", width: 8, height: 0, layoutSizingHorizontal: "FIXED" };
  const text: FigmaNode = { type: "FRAME", name: "文字", width: 100, height: 10, layoutSizingHorizontal: "FILL" };
  const arrow: FigmaNode = { type: "FRAME", name: "矢印", width: 20, height: 20 };
  const row: FigmaNode = { type: "FRAME", name: "行", width: 300, height: 20, layoutMode: "HORIZONTAL", children: [fixedGap, text, fillGap, arrow] };
  dropFilledGaps(row, new Set([fillGap, fixedGap]));
  assert.deepEqual(row.children, [fixedGap, text, arrow]);
  const alone: FigmaNode = { type: "FRAME", name: "行", width: 300, height: 20, layoutMode: "HORIZONTAL", children: [arrow, fillGap, arrow] };
  dropFilledGaps(alone, new Set([fillGap]));
  assert.equal(alone.children?.length, 3);
});
