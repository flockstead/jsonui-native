import assert from "node:assert/strict";
import { test } from "node:test";
import { screenTitle } from "../src/component-labels.ts";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { removeUnit } from "../src/margin-box.ts";
import { addTarget, placeNew } from "../src/placing.ts";
import { nodeAt, type Drop } from "../src/tree.ts";
import { blankScreen } from "../src/workspace.ts";

const HEADER = "template:scrollHeader";
const body = (title: string): Json => (blankScreen(title) as JsonObject).body as Json;
const place = (root: Json, type: string, path = [] as Parameters<typeof addTarget>[1]) => placeNew(root, addTarget(root, path) as NonNullable<Drop>, type, []);
const scrolls = (value: Json, depth = 0): number => {
  if (Array.isArray(value)) return Math.max(0, ...value.map((child) => scrolls(child, depth)));
  if (!isObject(value)) return depth;
  return Math.max(depth, ...Object.values(value).map((child) => scrolls(child as Json, value.type === "scroll" ? depth + 1 : depth)));
};

test("隠れるヘッダーを足すと、今の画面が本文になり、見出しはヘッダーの題へ移る", () => {
  const before = place(body("春のセール 🌸"), "image")?.root as Json;
  const placed = place(before, HEADER);
  const root = placed?.root as Json;
  assert.equal(scrolls(root), 1);
  assert.deepEqual(placed?.path, [{ slot: "children", index: 1 }]);
  const text = JSON.stringify(root);
  assert.equal(text.split("春のセール 🌸").length, 2);
  assert.ok(!text.includes("本文"));
  // 画面の呼び名も、ヘッダーの題のまま（本文の初めの文字にしない）。
  assert.equal(screenTitle({ version: 1, body: place(root, "text")?.root as Json }), "春のセール 🌸");
  // 中身は書き換えず、上の余白だけの枠で包む。
  const inset = nodeAt(root, [{ slot: "children", index: 0 }, { slot: "children", index: 0 }]);
  assert.deepEqual(inset?.props, { width: "fill", padding: { top: 96 } });
  assert.deepEqual((inset?.children as JsonObject[])[0]?.props, { spacing: 12, padding: { bottom: 24 }, width: "fill" });
  // 続けて足した部品は、ヘッダーの上でなく本文に入り、端から離れる。
  const next = place(root, "button");
  assert.deepEqual(next?.path.slice(0, 3), [0, 0, 0].map((index) => ({ slot: "children", index })));
  assert.equal(next?.path.length, 5);
  // 2 つ目は置かない。
  assert.equal(place(root, HEADER), null);
});

test("読み込みの中身・下に動かない帯のある画面でも、本文のスクロールだけを包む", () => {
  const page = body("x");
  const loading: Json = { type: "async", source: "a", content: page };
  assert.deepEqual(place(loading, HEADER)?.path, [{ slot: "content" }, { slot: "children", index: 1 }]);
  const fixed: Json = { type: "column", props: { height: "fill" }, children: [page, { type: "button", props: { title: "買う" } }] };
  const root = place(fixed, HEADER)?.root;
  assert.deepEqual((root?.children as JsonObject[]).map((child) => child.type), ["stack", "button"]);
});

test("付けられない画面には置かない", () => {
  const text = (extra: JsonObject = {}): JsonObject => ({ type: "text", props: { text: "a" }, ...extra });
  assert.equal(place({ type: "column", children: [] }, HEADER)?.root.type, "column");
  const refused: Json[] = [
    { type: "list", props: { items: [] }, template: { type: "text" } },
    { type: "scroll", children: [text(), text({ sticky: true })] },
    { type: "column", children: [text(), { type: "scroll", props: { height: "fill" }, children: [text()] }] },
    { type: "column", children: [{ type: "scroll", props: { height: 160 }, children: [text()] }, text()] },
    { type: "scroll", props: { scrollState: "home" }, children: [text()] },
  ];
  for (const root of refused) assert.equal(placeNew(root, { parent: [], slot: "children", index: 0 }, HEADER, []), null);
});

test("ヘッダーは、潜った中身が透けないように画面の地の色で塗る", () => {
  const colored: Json = { type: "scroll", props: { background: "@color/bg", alignment: "center" }, children: [{ type: "text", props: { text: "a" } }] };
  const root = place(colored, HEADER)?.root as JsonObject;
  assert.equal((root.props as JsonObject).background, "@color/bg");
  assert.equal(((root.children as JsonObject[])[1]?.props as JsonObject).background, "${state.headerScroll.scrolled ? '@color/bg' : '#00000000'}");
  assert.equal((nodeAt(root, [{ slot: "children", index: 0 }, { slot: "children", index: 0 }])?.props as JsonObject).alignment, "center");
  // 新しい画面には地の色が無いので、ほかの画面の色にする。
  const other = placeNew(body("x"), { parent: [], slot: "children", index: 0 }, HEADER, [{ version: 1, body: colored }, null])?.root as JsonObject;
  assert.match(JSON.stringify(other), /'@color\/bg'/);
});

test("ヘッダーを消すと、足す前の画面に戻る", () => {
  const rich: Json = { type: "scroll", id: "s", props: { background: "#fff", height: "fill" }, children: [{ type: "column", props: { padding: { top: 24, horizontal: 16 } }, children: [{ type: "text", id: "top", props: { text: "冬 ❄️", fontSize: 32, color: "#f00" } }] }] };
  for (const before of [place(body("春のセール 🌸"), "button")?.root as Json, rich, { type: "scroll", children: [{ type: "image" }, { type: "divider" }] } as Json, { type: "async", source: "a", content: rich } as Json]) {
    const placed = place(before, HEADER) as { root: Json; path: NonNullable<Drop>["parent"] };
    assert.deepEqual(removeUnit(placed.root, placed.path)?.root, before);
  }
});

test("人が作った、スクロールに部品を重ねた画面は、消しても呼び名でもヘッダー扱いしない", () => {
  const own: Json = { type: "stack", props: { background: "#FFF7EE" }, children: [{ type: "scroll", props: { scrollState: "home", height: "fill" }, children: [{ type: "text", props: { text: "春のセール" } }] }, { type: "column", children: [{ type: "text", props: { text: "カートを見る" } }] }] };
  assert.equal(screenTitle({ version: 1, body: own }), "春のセール");
  const removed = removeUnit(own, [{ slot: "children", index: 1 }])?.root;
  assert.equal(removed?.type, "stack");
  assert.deepEqual(removed?.props, { background: "#FFF7EE" });
});
