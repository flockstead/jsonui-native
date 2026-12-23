// 取り込みの幾何の小さな関数の境目。変換コードのミューテーション（比較・演算子を 1 か所ずつ変える）で、HTML のテストが赤くならずに
// 生き残った変異を落とすためのもの。境目は cap-1・cap・cap+1 で見る。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { alignedColumns, bottomBarInset, bounds, columnsOf, crossAlign, emptyLayer, extent, gapOf, gridCells, invisible, justified, outside, splitRows, spread, verticalGaps, wrapLineAlign } from "../src/html-geometry.ts";
import type { SnapshotBox } from "../src/html-import.ts";

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 10, height: 10, style: {}, children: [], ...partial });

test("invisible: 大きさ 0 で切り取る枠・1px 四方の読み上げ用・大きさ 0 の部分木", () => {
  assert.equal(invisible(box({ width: 0, style: { "overflow-x": "hidden" } })), true);
  assert.equal(invisible(box({ width: 0, style: { "overflow-y": "hidden" } })), true, "片方が hidden なら書いていない方も切り取る");
  assert.equal(invisible(box({ width: 0, style: { "overflow-y": "clip" } })), false, "clip は相手を変えない");
  assert.equal(invisible(box({ width: 0, style: {} })), false, "切り取らない幅 0 の枠の子は見える");
  assert.equal(invisible(box({ height: 0, style: { "overflow-y": "scroll" } })), true);
  assert.equal(invisible(box({ width: 1, height: 1, style: { "overflow-x": "hidden" } })), true);
  assert.equal(invisible(box({ width: 1, height: 1, style: { "overflow-y": "clip" } })), true);
  assert.equal(invisible(box({ width: 2, height: 1, style: { "overflow-x": "hidden" } })), false);
  assert.equal(invisible(box({ width: 1, height: 2, style: { "overflow-x": "hidden" } })), false);
  assert.equal(invisible(box({ width: 1, height: 1, style: {} })), false);
  assert.equal(invisible(box({ width: 0, height: 0, children: [box({ width: 0, height: 0 })] })), true);
  assert.equal(invisible(box({ width: 0, height: 0, children: [box({ width: 5, height: 5 })] })), false);
  assert.equal(invisible(box({ width: 0, height: 5, children: [] })), false);
});

test("extent: 大きさのある箱を合わせ、flowOnly は absolute・fixed の子孫を数えない", () => {
  assert.equal(extent(box({ width: 0, height: 0 })), null);
  assert.deepEqual(extent(box({ width: 0, height: 4 })), r(0, 0, 0, 4));
  assert.deepEqual(extent(box({ width: 4, height: 0 })), r(0, 0, 4, 0));
  const parent = box({ x: 10, y: 20, width: 30, height: 40, children: [box({ x: 5, y: 50, width: 10, height: 20 }), box({ x: 30, y: 25, width: 20, height: 5 })] });
  assert.deepEqual(extent(parent), r(5, 20, 45, 50));
  const abs = box({ x: 10, y: 20, width: 30, height: 40, children: [box({ x: -100, y: -100, width: 10, height: 10, style: { position: "absolute" } }), box({ x: 0, y: 0, width: 1, height: 1, style: { position: "fixed" } })] });
  assert.deepEqual(extent(abs, true), r(10, 20, 30, 40));
  assert.deepEqual(extent(abs), r(-100, -100, 140, 160));
  // 自分が大きさ 0 なら、子の範囲だけ。
  assert.deepEqual(extent(box({ x: 0, y: 0, width: 0, height: 0, children: [box({ x: 3, y: 4, width: 5, height: 6 })] })), r(3, 4, 5, 6));
});

test("outside: 辺に触れるだけでも外、1px でも重なれば中", () => {
  const area = r(0, 0, 100, 100);
  assert.equal(outside(r(-10, 0, 10, 10), area), true);
  assert.equal(outside(r(-10, 0, 11, 10), area), false);
  assert.equal(outside(r(0, -10, 10, 10), area), true);
  assert.equal(outside(r(0, -10, 10, 11), area), false);
  assert.equal(outside(r(100, 0, 10, 10), area), true);
  assert.equal(outside(r(99, 0, 10, 10), area), false);
  assert.equal(outside(r(0, 100, 10, 10), area), true);
  assert.equal(outside(r(0, 99, 10, 10), area), false);
});

test("spread・justified: 子の間が CSS の間隔より 4px を超えて広いか、端から端が中身の幅に 4px を超えて届かないか", () => {
  // 左から 0〜10、20〜30（間 10）。gap 6 なら 10 > 6 + 4 は偽、gap 5 なら真。
  const boxes = [r(20, 0, 10, 10), r(0, 0, 10, 10)];
  assert.equal(spread(boxes, 6), false);
  assert.equal(spread(boxes, 5), true);
  assert.equal(spread([r(0, 0, 10, 10)], 0), false);
  assert.equal(justified([], 100, 0), false);
  // 端から端は 30。中身 34 なら 4 で届いたとみなし、35 なら空きがある。
  assert.equal(justified(boxes, 34, 6), false);
  assert.equal(justified(boxes, 35, 6), true);
  assert.equal(justified(boxes, 30, 5), true, "子の間が広ければ空きを配った形");
});

test("columnsOf: 1px までの重なりは隣、それより重なれば同じ列（上から順）", () => {
  const a = { box: r(0, 0, 50, 100), id: "a" };
  const b1 = { box: r(50, 60, 50, 40), id: "b1" };
  const b0 = { box: r(49, 0, 51, 40), id: "b0" };
  // a の右端 50。b0 は 49 から（1px の重なり）なので別の列、b1 は 50 から。b0 と b1 は左右に重なるので同じ列で、上から b0・b1。
  assert.deepEqual(columnsOf([b1, a, b0]).map((c) => c.map((k) => k.id)), [["a"], ["b0", "b1"]]);
  const c = { box: r(48.9, 0, 10, 10), id: "c" };
  assert.deepEqual(columnsOf([a, c]).map((col) => col.map((k) => k.id)), [["a", "c"]]);
  // 同じ列に入った幅の広い子は、列の右端を広げる（後ろの子もその列に入る）。
  const wide = { box: r(10, 50, 100, 10), id: "wide" };
  const after = { box: r(105, 0, 10, 10), id: "after" };
  assert.deepEqual(columnsOf([a, wide, after]).map((col) => col.map((k) => k.id)), [["a", "after", "wide"]]);
});

test("emptyLayer: 子も塗り・線・影も無い column・row・stack だけ", () => {
  assert.equal(emptyLayer(null), false);
  assert.equal(emptyLayer("column"), false);
  assert.equal(emptyLayer({ type: "text" }), false);
  for (const type of ["column", "row", "stack"]) assert.equal(emptyLayer({ type }), true, type);
  assert.equal(emptyLayer({ type: "column", children: [] }), true);
  assert.equal(emptyLayer({ type: "column", children: [{ type: "text" }] }), false);
  for (const key of ["background", "border", "shadow", "material", "gradient"]) {
    assert.equal(emptyLayer({ type: "stack", props: { [key]: "x" } }), false, key);
    assert.equal(emptyLayer({ type: "stack", props: { [key]: null } }), true, `${key}: null`);
  }
  assert.equal(emptyLayer({ type: "stack", props: { padding: 8 } }), true);
});

test("gapOf: いちばん多いすき間、同じ数なら小さい方、負は 0、1 つ以下は 0", () => {
  assert.equal(gapOf([], "x"), 0);
  assert.equal(gapOf([r(0, 0, 10, 10)], "x"), 0);
  assert.equal(gapOf([r(0, 0, 10, 10), r(18, 0, 10, 10), r(36, 0, 10, 10), r(60, 0, 10, 10)], "x"), 8);
  assert.equal(gapOf([r(0, 0, 10, 10), r(22, 0, 10, 10), r(40, 0, 10, 10)], "x"), 8, "12 と 8 が 1 回ずつなら小さい方");
  assert.equal(gapOf([r(0, 0, 10, 10), r(0, 14, 10, 10)], "y"), 4);
  assert.equal(gapOf([r(0, 0, 10, 10), r(5, 0, 10, 10)], "x"), 0);
});

test("alignedColumns: 2 行以上・2 列以上で、左端と幅の差が 1.5px 未満", () => {
  const row = (dx = 0, dw = 0) => [r(0 + dx, 0, 50 + dw, 10), r(60, 0, 50, 10)];
  assert.equal(alignedColumns([]), false);
  assert.equal(alignedColumns([row()]), false);
  assert.equal(alignedColumns([[r(0, 0, 10, 10)], [r(0, 0, 10, 10)]]), false);
  assert.equal(alignedColumns([row(), row(1.4)]), true);
  assert.equal(alignedColumns([row(), row(1.5)]), false);
  assert.equal(alignedColumns([row(), row(0, 1.4)]), true);
  assert.equal(alignedColumns([row(), row(0, 1.5)]), false);
  assert.equal(alignedColumns([row(), [r(0, 0, 50, 10)]]), false);
});

test("bounds・verticalGaps", () => {
  assert.deepEqual(bounds([r(10, 20, 5, 5), r(0, 30, 40, 10)]), r(0, 20, 40, 20));
  assert.deepEqual(verticalGaps([r(0, 0, 10, 10), r(0, 14.4, 10, 10), r(0, 20, 10, 10)]), [4, 0]);
  assert.deepEqual(verticalGaps([r(0, 0, 10, 10)]), []);
});

test("bottomBarInset: 下の端から 1.5px 以内まで届き、上の端が下半分、幅が半分以上の帯の高さ", () => {
  const vp = { width: 400, height: 800 };
  assert.equal(bottomBarInset([], vp), 0);
  assert.equal(bottomBarInset([r(0, 740, 400, 60)], vp), 60);
  assert.equal(bottomBarInset([r(0, 738.5, 400, 60)], vp), 62, "1.5px 上で止まる帯は、下のすき間も足す");
  assert.equal(bottomBarInset([r(0, 738.4, 400, 60)], vp), 0, "1.5px を超えて上で止まる帯は数えない");
  assert.equal(bottomBarInset([r(0, 400, 400, 400)], vp), 400, "上の端がちょうど真ん中");
  assert.equal(bottomBarInset([r(0, 399, 400, 401)], vp), 0);
  assert.equal(bottomBarInset([r(0, 740, 200, 60)], vp), 60, "幅がちょうど半分");
  assert.equal(bottomBarInset([r(0, 740, 199, 60)], vp), 0);
  assert.equal(bottomBarInset([r(0, 760, 400, 60)], vp), 60, "下へはみ出した帯");
  assert.equal(bottomBarInset([r(0, 740, 400, 60), r(0, 700, 400, 100)], vp), 100, "いちばん高いもの");
  assert.equal(bottomBarInset([r(0, 800, 400, 0)], vp), 0);
  assert.equal(bottomBarInset([r(0, 740, 0, 60)], vp), 0);
  assert.equal(bottomBarInset([r(0, 740, 400, 60)], { width: 400, height: 0 }), 0);
});

test("crossAlign: padding と枠線の内側で測り、差 1.5px 未満をそろったとみなす", () => {
  // 中身の上端 112（100 + padding 10 + 線 2）、高さ 100（135 - 10 - 20 - 2 - 3）。
  const parent = box({ y: 100, x: 50, width: 235, height: 135, style: { "padding-top": "10px", "padding-bottom": "20px", "border-top-width": "2px", "border-bottom-width": "3px", "border-top-style": "solid", "border-bottom-style": "solid", "padding-left": "10px", "padding-right": "20px", "border-left-width": "2px", "border-right-width": "3px", "border-left-style": "solid", "border-right-style": "solid" } });
  const at = (y: number, h = 20) => [r(0, y, 10, h)];
  assert.equal(crossAlign([], parent, "y"), "MIN");
  assert.equal(crossAlign(at(112), parent, "y"), "MIN");
  assert.equal(crossAlign(at(152), parent, "y"), "CENTER");
  assert.equal(crossAlign(at(153.4), parent, "y"), "CENTER");
  assert.equal(crossAlign(at(153.5), parent, "y"), "MIN");
  assert.equal(crossAlign(at(192), parent, "y"), "MAX");
  assert.equal(crossAlign(at(190.6), parent, "y"), "MAX");
  assert.equal(crossAlign(at(190.5), parent, "y"), "MIN");
  assert.equal(crossAlign(at(113.4), parent, "y"), "MIN");
  // 交差軸いっぱい（中身の高さより 1.5px 未満だけ低い）の子は揃えに関わらない。
  assert.equal(crossAlign([r(0, 112, 10, 98.5), ...at(192)], parent, "y"), "MAX");
  assert.equal(crossAlign([r(0, 112, 10, 98.4), ...at(192)], parent, "y"), "MIN");
  assert.equal(crossAlign([r(0, 112, 10, 100)], parent, "y"), "MIN");
  // 横: 中身の左端 62（50 + 10 + 2）、幅 200（235 - 10 - 20 - 2 - 3）。
  assert.equal(crossAlign([r(152, 0, 20, 10)], parent, "x"), "CENTER");
  assert.equal(crossAlign([r(242, 0, 20, 10)], parent, "x"), "MAX");
  assert.equal(crossAlign([r(62, 0, 20, 10)], parent, "x"), "MIN");
});

test("splitRows: 同じ高さは左から、許す重なり（低い方の高さの 2 割、1.5〜4px）ちょうどは別の行、下へ伸びた子は行の下端を広げる", () => {
  const ids = (rows: Array<Array<{ id: string }>>) => rows.map((row) => row.map((k) => k.id));
  const k = (id: string, x: number, y: number, h: number) => ({ id, box: r(x, y, 10, h) });
  assert.deepEqual(ids(splitRows([k("b", 20, 0, 10), k("a", 0, 0, 10)])), [["a", "b"]]);
  // 高さ 10 なら許しは 2px。上の行の下端 10 から 2px 上（y 8）は別の行、8.1 より上なら同じ行。
  assert.deepEqual(ids(splitRows([k("a", 0, 0, 10), k("b", 0, 8, 10)])), [["a"], ["b"]]);
  assert.deepEqual(ids(splitRows([k("a", 0, 0, 10), k("b", 0, 7.9, 10)])), [["a", "b"]]);
  // 同じ行の背の高い子が下端を 40 に広げるので、y 30 の子も同じ行。
  assert.deepEqual(ids(splitRows([k("a", 0, 0, 10), k("tall", 20, 1, 39), k("c", 40, 30, 10)])), [["a", "tall", "c"]]);
  // 低い子が後から来ても下端を縮めない。
  assert.deepEqual(ids(splitRows([k("tall", 0, 0, 40), k("short", 20, 1, 5), k("c", 40, 30, 10)])), [["tall", "short", "c"]]);
});

test("gridCells: 右の端から 1.5px 以内まで届くセルだけ残りを取る", () => {
  const cell = (right: number) => ({ box: r(0, 0, right, 10), node: { type: "FRAME", name: "c" } as FigmaNode });
  const cells = [cell(98.5), cell(98.4)];
  gridCells(cells, 100);
  assert.deepEqual(cells.map((c) => [c.node.layoutSizingHorizontal, c.node.width]), [["FILL", undefined], ["FIXED", 98.4]]);
});

test("crossAlign: 描いた箱で揃わなければ margin の外側の箱で比べ直す（margin-left の付いた真ん中寄せの項目）", () => {
  // 中身の左端 0、幅 390。真ん中 195。
  const parent = box({ x: 0, width: 390, height: 80, style: { display: "flex", "flex-direction": "column", "align-items": "center" } });
  const item = (x: number, width: number, marginLeft: string) => box({ x, width, height: 20, style: { "margin-left": marginLeft } });
  // margin-left 8px・12px：描いた箱の真ん中は 199・201 で、margin の外側の箱の真ん中が 195。
  const items = [item(156, 86, "8px"), item(124, 154, "12px")];
  assert.equal(crossAlign(items, parent, "x"), "CENTER");
  // margin を含めても揃わなければ先頭。
  assert.equal(crossAlign([item(156, 86, "8px"), item(130, 154, "12px")], parent, "x"), "MIN");
  // 負の margin（親の余白へのはみ出し）は数えない。
  assert.equal(crossAlign([item(148, 86, "-8px")], parent, "x"), "MIN");
  // 描いた箱で揃っていれば margin は見ない（auto の margin は読み取りでは使った px で、含めると幅いっぱいになる）。
  assert.equal(crossAlign([item(145, 100, "145px")], parent, "x"), "CENTER");
  // 揃いを測るのは margin の付いた箱だけ（ただの Rect は今までどおり）。
  assert.equal(crossAlign([r(156, 0, 86, 20)], parent, "x"), "MIN");
});

test("wrapLineAlign: 項目みなに margin-left を付けた真ん中寄せの折り返しの行は、margin を含めた範囲で真ん中と読む", () => {
  // 中身 15〜375（真ん中 195）。margin-left 10 の 3 つの項目が 55〜335 に並ぶ（描いた箱は 65〜335 で真ん中が 5 ずれる）。
  const parent = box({ width: 390, style: { display: "flex", "flex-wrap": "wrap", "justify-content": "center", "padding-left": "15px", "padding-right": "15px" } });
  const item = (x: number, width: number, margin = "10px") => box({ x, width, style: { "margin-left": margin } });
  assert.equal(wrapLineAlign([item(65, 93), item(168, 98), item(276, 59)], parent), "CENTER");
  // margin の無い同じ位置の項目は真ん中に合わない（先頭）。
  assert.equal(wrapLineAlign([item(65, 93, "0px"), item(168, 98, "0px"), item(276, 59, "0px")], parent), "MIN");
});
