import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { EDGE, nearestDrop, type PartBox } from "../src/drop.ts";
import type { Path } from "../src/tree.ts";

const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const t = (text: string): JsonObject => ({ type: "text", props: { text } });
const r = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
// 画面（0,0〜300,600）: column [ 見出し(0-40), row(50-90)[ a(0-100), b(110-200) ], text(100-140) ]。下は空き。
const root: JsonObject = { type: "column", children: [t("見出し ❤️"), { type: "row", children: [t("a"), t("が")] }, t("c")] };
const boxes: PartBox[] = [
  { path: [], rect: r(0, 0, 300, 600) },
  { path: at(0), rect: r(0, 0, 300, 40) },
  { path: at(1), rect: r(0, 50, 300, 90) },
  { path: at(1, 0), rect: r(0, 50, 100, 90) },
  { path: at(1, 1), rect: r(110, 50, 200, 90) },
  { path: at(2), rect: r(0, 100, 300, 140) },
];

test("画面の下の空いた所に落とすと、根の最後に入れる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 500), { target: { parent: [], slot: "children", index: 3 }, hint: { path: at(2), edge: "bottom" } });
});

test("部品の上の半分なら前、下の半分なら後ろ（真ん中でも入れられる）", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 10)?.target, { parent: [], slot: "children", index: 0 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 30)?.target, { parent: [], slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 45)?.hint, { path: at(1), edge: "top" });
});

test("横に並べる枠の中は左右で決め、隙間・右の空きにも落とせる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 20, 70)?.target, { parent: at(1), slot: "children", index: 0 });
  assert.deepEqual(nearestDrop(root, boxes, 105, 70)?.target, { parent: at(1), slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 260, 70), { target: { parent: at(1), slot: "children", index: 2 }, hint: { path: at(1, 1), edge: "right" } });
});

test("入れ子の枠の縁（EDGE まで）は外の枠に入れる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 50 + EDGE - 1)?.target, { parent: [], slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 50 + EDGE + 1)?.target.parent, at(1));
});

test("動かしている部品の中には入れない、空の枠は中に", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 70, at(1))?.target, { parent: [], slot: "children", index: 2 });
  const empty: JsonObject = { type: "column", children: [{ type: "row", children: [] }] };
  const emptyBoxes: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 40) }];
  assert.deepEqual(nearestDrop(empty, emptyBoxes, 150, 20), { target: { parent: at(0), slot: "children", index: 0 }, hint: { path: at(0), edge: "inside" } });
  // 根が子を持てない（text だけの画面）なら置けない。
  assert.equal(nearestDrop(t("だけ"), [{ path: [], rect: r(0, 0, 300, 600) }], 10, 10), null);
});

test("重ねる枠は最後に足す", () => {
  const stack: JsonObject = { type: "stack", children: [t("下"), t("上")] };
  const stackBoxes: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 600) }, { path: at(1), rect: r(0, 0, 100, 40) }];
  assert.deepEqual(nearestDrop(stack, stackBoxes, 10, 10)?.target, { parent: [], slot: "children", index: 2 });
});

test("新しい画面（スクロールの中に縦の枠 1 つ）の下の空いた所に落とすと、枠の中の最後に入れる", () => {
  const page = (props: JsonObject, extra: JsonObject = {}, more: JsonObject[] = []): JsonObject => ({ type: "scroll", children: [{ type: "column", props, children: [t("見出し"), t("本文🎍")], ...extra }, ...more] });
  const rects: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 100) }, { path: at(0, 0), rect: r(0, 0, 300, 40) }, { path: at(0, 1), rect: r(0, 50, 300, 90) }];
  const plain = { spacing: 12, padding: { bottom: 24 }, width: "fill" };
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 400), { target: { parent: at(0), slot: "children", index: 2 }, hint: { path: at(0, 1), edge: "bottom" } });
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 3)?.target, { parent: at(0), slot: "children", index: 0 });
  // 色や動きの付いた枠・ほかにも並ぶ物がある・その枠を動かしているときは、枠の外。
  assert.deepEqual(nearestDrop(page({ ...plain, background: "#fff" }), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain, { onTap: [] }), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain, {}, [t("後")]), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 400, at(0))?.target.parent, []);
});
