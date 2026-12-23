import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { addTarget, commonButtonLook, placeNew, touchesEdge, withOuterMargin } from "../src/placing.ts";

const EDGE = { horizontal: 16, vertical: 8 };
const drop = (index = 0, parent: { slot: string; index?: number }[] = []) => ({ parent, slot: "children", index });
const button = (props: JsonObject): JsonObject => ({ type: "button", props: { title: "押す", ...props } });
const screen = (...children: Json[]): Json => ({ body: { type: "column", children } });

test("余白の無い画面に置いた文字は、端から離す", () => {
  const placed = placeNew({ type: "column", children: [] }, drop(), "text", []);
  assert.deepEqual(placed?.root.children, [{ type: "text", props: { text: "テキスト", padding: EDGE } }]);
  assert.deepEqual(placed?.path, [{ slot: "children", index: 0 }]);
});

test("ボタンは外側に余白の箱を置き、中のボタンを選ぶ。親の寄せ方は守る", () => {
  const placed = placeNew({ type: "column", props: { alignment: "center" }, children: [] }, drop(), "button", []);
  assert.deepEqual(placed?.root.children, [{ type: "column", props: { width: "fill", alignment: "center", padding: EDGE }, children: [{ type: "button", props: { title: "ボタン" } }] }]);
  assert.deepEqual(placed?.path, [
    { slot: "children", index: 0 },
    { slot: "children", index: 0 },
  ]);
});

test("余白のある枠・横に並べる枠の中・端まで使う部品には付けない", () => {
  const padded = { type: "scroll", children: [{ type: "column", props: { padding: 16 }, children: [] }] };
  const inner = placeNew(padded, drop(0, [{ slot: "children", index: 0 }]), "button", []);
  assert.equal(inner?.path.length, 2);
  assert.equal(touchesEdge(padded, []), true);
  assert.equal(touchesEdge(padded, [{ slot: "children", index: 0 }]), false);
  assert.equal(touchesEdge({ type: "row", children: [] }, []), false);
  assert.equal(touchesEdge({ type: "scroll", props: { axis: "horizontal" }, children: [] }, []), false);
  assert.equal(touchesEdge({ type: "column", props: { padding: 0 }, children: [] }, []), true);
  const image = placeNew({ type: "column", children: [] }, drop(), "image", []);
  assert.equal((image?.root.children as JsonObject[])[0]?.type, "image");
});

test("ボタンの見た目は、ほかの画面でいちばん多いテーマの色のものにそろえる", () => {
  const main = { background: "@color/ink", color: "@color/onInk", cornerRadius: 10 };
  const cancel = button({ background: "@color/bg", border: { width: 1 } });
  const docs = [
    screen(button({ ...main, width: "fill", disabled: "${state.busy}" }), cancel, cancel, cancel),
    screen(button(main), button({ background: "#ff0000" }), button({ background: "#ff0000" }), button({ background: "#ff0000" })),
  ];
  assert.deepEqual(commonButtonLook(docs), main);
  const placed = placeNew({ type: "row", children: [] }, drop(), "button", docs);
  assert.deepEqual(placed?.root.children, [{ type: "button", props: { title: "ボタン", ...main } }]);
});

test("1 つしか無い・画面に写ったコンポーネントの定義にしか無い見た目は使わない", () => {
  const look = { background: "@color/ink" };
  assert.equal(commonButtonLook([screen(button(look)), null, "壊れた画面"]), null);
  const copied: Json = { components: { card: button(look) }, body: { type: "column" } };
  assert.equal(commonButtonLook([copied, copied, copied]), null);
  assert.equal(commonButtonLook([]), null);
});

test("外側の余白の箱は、幅いっぱい・出す条件を引き継ぐ", () => {
  assert.deepEqual(withOuterMargin({ type: "button", props: { width: "fill" }, visible: "${state.on}" }), {
    type: "column",
    props: { width: "fill", padding: EDGE },
    visible: "${state.on}",
    children: [{ type: "button", props: { width: "fill" } }],
  });
});

test("続けて足した部品は、前の部品の余白の箱に入れず、その後ろに置く", () => {
  const first = placeNew({ type: "column", children: [] }, drop(), "button", []);
  assert.ok(first);
  assert.deepEqual(addTarget(first.root, first.path), drop(1));
  // ふつうの枠の中の部品は、その後ろのまま。
  const row: Json = { type: "column", children: [{ type: "column", props: { padding: 16, spacing: 8 }, children: [{ type: "text" }] }] };
  const inner = [{ slot: "children", index: 0 }];
  assert.deepEqual(addTarget(row, [...inner, { slot: "children", index: 0 }]), drop(1, inner));
});

test("左右に余白の無い枠は端に付くとみなし、スタイルのある枠は触らない", () => {
  const at = (props: JsonObject) => touchesEdge({ type: "column", props, children: [] }, []);
  assert.equal(at({ padding: { vertical: 16 } }), true);
  assert.equal(at({ padding: { top: 8, start: 0 } }), true);
  assert.equal(at({ padding: { end: 8 } }), false);
  assert.equal(at({ padding: "${state.p}" }), false);
  assert.equal(at({ style: "@style/page" }), false);
});

test("包んでも、貼り付き・払うボタンなど親が読むものは外側に残す", () => {
  const wrapped = withOuterMargin({ type: "text", props: { text: "見出し" }, sticky: true, swipeActions: [], onTap: [] });
  assert.equal(wrapped.sticky, true);
  assert.deepEqual(wrapped.swipeActions, []);
  assert.deepEqual(wrapped.children, [{ type: "text", props: { text: "見出し" }, onTap: [] }]);
});

test("画面を選んで足すときは、縦の scroll の中の column に入れる。余白・地のある column は画面の一部なので入れない", () => {
  const screen = (props: JsonObject, axis?: string): Json => ({ type: "scroll", props: axis === undefined ? {} : { axis }, children: [{ type: "column", props, children: [{ type: "text", props: { text: "見出し" } }] }] });
  assert.deepEqual(addTarget(screen({ spacing: 12, padding: { bottom: 24 } }), []), { parent: [{ slot: "children", index: 0 }], slot: "children", index: 1 });
  const parts: JsonObject[] = [{ padding: 16 }, { background: "#FFFFFF" }, { height: 200 }];
  for (const props of parts) assert.deepEqual(addTarget(screen(props), []), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(addTarget(screen({}, "horizontal"), []), { parent: [], slot: "children", index: 1 });
});

test("下に動かない帯のある画面では、画面を選んで足すとスクロールの中の最後に入る", () => {
  const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
  const scroll = (props: JsonObject): JsonObject => ({ type: "scroll", props, children: [{ type: "column", children: [text("a"), text("b")] }] });
  const root = (...scrolls: JsonObject[]): JsonObject => ({ type: "column", children: [...scrolls, { type: "row", children: [text("帯")] }] });
  const bottom = (count: number) => ({ parent: [], slot: "children", index: count });
  assert.deepEqual(addTarget(root(scroll({ height: "fill" })), []), { parent: [{ slot: "children", index: 0 }, { slot: "children", index: 0 }], slot: "children", index: 2 });
  assert.deepEqual(addTarget(root(scroll({})), []), bottom(2));
  assert.deepEqual(addTarget(root(scroll({ height: "fill", axis: "horizontal" })), []), bottom(2));
  assert.deepEqual(addTarget(root(scroll({ height: "fill" }), scroll({ height: "fill" })), []), bottom(3));
  assert.deepEqual(addTarget(root({ ...scroll({ height: "fill" }), visible: "${state.q == ''}" }), []), bottom(2));
  assert.deepEqual(addTarget(root(), []), bottom(1));
});
