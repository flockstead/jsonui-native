import assert from "node:assert/strict";
import { test } from "node:test";
import { revealShift } from "../src/board.ts";
import { nearestDrop } from "../src/drop.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { duplicateUnit, isMarginBox, nudgeUnit, removeUnit, unitPath } from "../src/margin-box.ts";
import { addTarget, withOuterMargin } from "../src/placing.ts";
import { editSelection } from "../src/shortcuts.ts";
import { dropPart } from "../src/workspace.ts";

const button = (title: string): JsonObject => ({ type: "button", props: { title } });
const boxed = (title: string) => withOuterMargin(button(title), { horizontal: 16, vertical: 8 }, { width: "fill" });
const text: JsonObject = { type: "text", props: { text: "a" } };
const at = (...indices: number[]) => indices.map((index) => ({ slot: "children", index }));
const root = (...children: JsonObject[]): JsonObject & { type: string } => ({ type: "column", children });

test("余白だけの箱は、ボタンか入力欄が 1 つだけのもの。ふつうの枠は含めない", () => {
  assert.equal(isMarginBox(boxed("a")), true);
  assert.equal(isMarginBox({ ...boxed("a"), children: [button("a"), button("b")] }), false);
  assert.equal(isMarginBox({ ...boxed("a"), children: [text] }), false);
  assert.equal(isMarginBox({ ...boxed("a"), props: { padding: { horizontal: 16 }, background: "#fff" } }), false);
  assert.deepEqual(unitPath(root(text), at(0)), at(0));
  // 根が箱なら、箱ごとは動かせない。
  assert.deepEqual(unitPath(boxed("a"), at(0)), at(0));
});

test("消すと余白の箱も消える（いくつも選んでいても）", () => {
  const start = root(text, boxed("a"), boxed("b"));
  assert.deepEqual(removeUnit(start, at(1, 0)), { root: root(text, boxed("b")), path: [] });
  const one = editSelection(start, { kind: "part", screen: "s", path: at(1, 0) }, "remove");
  assert.deepEqual(one, { kind: "changed", root: root(text, boxed("b")), selection: { kind: "screen", screen: "s" } });
  const both = editSelection(start, { kind: "part", screen: "s", path: at(1, 0), others: [at(2, 0)] }, "remove");
  assert.deepEqual(both?.kind === "changed" ? both.root : null, root(text));
});

test("前後へ動かす・複製するのも箱ごと。中のボタンを選んだままにする", () => {
  const start = root(boxed("a"), boxed("b"));
  assert.deepEqual(nudgeUnit(start, at(1, 0), -1), { root: root(boxed("b"), boxed("a")), path: at(0, 0) });
  assert.equal(nudgeUnit(start, at(1, 0), 1), null);
  assert.deepEqual(duplicateUnit(start, at(0, 0)), { root: root(boxed("a"), boxed("a"), boxed("b")), path: at(1, 0) });
});

test("ドラッグで動かすのも箱ごと（同じ画面・別の画面）", () => {
  const doc = (...children: JsonObject[]): Json => ({ body: root(...children) });
  const docs = new Map<string, Json | null>([
    ["a", doc(boxed("x"), text)],
    ["b", doc(text)],
  ]);
  const same = dropPart(docs, { kind: "move", screen: "a", path: at(0, 0) }, "a", { parent: [], slot: "children", index: 2 });
  assert.deepEqual(same?.docs.get("a"), doc(text, boxed("x")));
  assert.deepEqual(same?.path, at(1, 0));
  const other = dropPart(docs, { kind: "move", screen: "a", path: at(0, 0) }, "b", { parent: [], slot: "children", index: 1 });
  assert.deepEqual(other?.docs.get("a"), doc(text));
  assert.deepEqual(other?.docs.get("b"), doc(text, boxed("x")));
});

test("箱を選んで足す・ボタンの上で放すと、箱の後ろに置く", () => {
  const start = root(boxed("a"), text);
  assert.deepEqual(addTarget(start, at(0)), { parent: [], slot: "children", index: 1 });
  const rect = (top: number, bottom: number) => ({ left: 0, right: 300, top, bottom });
  const found = nearestDrop(start, [{ path: [], rect: rect(0, 200) }, { path: at(0), rect: rect(0, 60) }, { path: at(0, 0), rect: rect(8, 52) }, { path: at(1), rect: rect(60, 80) }], 100, 40);
  assert.deepEqual(found?.target, { parent: [], slot: "children", index: 1 });
});

test("revealShift: 見えていれば動かさず、隠れていれば真ん中へ、切れている部品は枠の端まで", () => {
  const view = { left: 0, right: 800, top: 0, bottom: 910 };
  const frame = { left: 200, right: 600, top: 100, bottom: 1500 };
  const part = (top: number, bottom: number) => ({ left: 200, right: 600, top, bottom });
  assert.deepEqual(revealShift(view, frame, part(100, 200)), { dx: 0, dy: 0 });
  assert.deepEqual(revealShift(view, frame, part(700, 800)), { dx: 0, dy: 0 });
  // 道具の帯の下（800 より下）は見えていない。
  assert.deepEqual(revealShift(view, frame, part(720, 820)), { dx: 0, dy: -370 });
  assert.deepEqual(revealShift(view, frame, part(3000, 3100)), { dx: 0, dy: -1100 });
  assert.deepEqual(revealShift(view, frame, part(-200, 1400)), { dx: 0, dy: -100 });
});
