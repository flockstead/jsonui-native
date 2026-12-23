// 部品の使い方（`@component/…`。仕様 1.6 節）は、アプリのカスタムコンポーネントではない。
// 書けるのは type・args・id・visible・sticky・transition・swipeActions・scrollEffect だけで、
// children・onTap を書くとスキーマに通らず、アプリは報告して読まない。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nearestDrop } from "../src/drop.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { addNavigation, tapTargets } from "../src/navigation.ts";
import { canInsert, dropTarget, insertAt, newNode, type Path } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")));
const text = (t: string): JsonObject => ({ type: "text", props: { text: t } });
const c = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
/** 部品 card を 1 つ使う画面（名前は日本語・絵文字でも同じ）。 */
const screen = (name = "card"): JsonObject => ({
  version: 1,
  components: { [name]: { body: text("カード ☕") } },
  body: { type: "column", children: [{ type: `@component/${name}` }] },
});
const withBody = (document: JsonObject, body: Json): JsonObject => ({ ...document, body });

test("部品の使い方には子を置けない: 中ではなく後ろが置き場所になる", () => {
  for (const name of ["card", "カード", "が❤️"]) {
    const document = screen(name);
    const body = document.body as JsonObject;
    assert.deepEqual(validate(document), [], "元の画面はスキーマに通る");
    assert.equal(canInsert(body, c(0), "children"), false, `${name}: 部品の使い方の children には入れられない`);
    // 行のまん中に落とす・部品の一覧を押す（App の onAdd は割合 0.5）は、中に入れられなければ後ろ。
    assert.deepEqual(dropTarget(body, c(0), 0.5), { parent: [], slot: "children", index: 1 }, name);
  }
});

test("部品の使い方を選んで部品の一覧を押しても、画面はスキーマに通る", () => {
  const document = screen();
  const body = document.body as JsonObject;
  // App の onAdd と同じ手順。
  const target = dropTarget(body, c(0), 0.5);
  assert.ok(target !== null);
  const placed = insertAt(body, target.parent, target.slot, target.index, newNode("text"));
  assert.ok(placed !== null);
  assert.deepEqual(validate(withBody(document, placed.root)), [], JSON.stringify(placed.root));
});

test("キャンバスで部品の使い方の上に落としても、その中には入れない", () => {
  const document = screen();
  const body = document.body as JsonObject;
  const boxes = [
    { path: c(), rect: { left: 0, top: 0, right: 200, bottom: 400 } },
    { path: c(0), rect: { left: 0, top: 0, right: 200, bottom: 100 } },
  ];
  // 部品の使い方のまん中（端から 8px より内側）に落とす。
  const found = nearestDrop(body, boxes, 100, 50);
  assert.ok(found !== null);
  assert.deepEqual(found.target.parent, [], "置き場所は部品の使い方の親（画面の column）");
  const placed = insertAt(body, found.target.parent, found.target.slot, found.target.index, newNode("text"));
  assert.ok(placed !== null);
  assert.deepEqual(validate(withBody(document, placed.root)), [], JSON.stringify(placed.root));
});

test("type を書いて足した @component/… は、子の置き場所を持たない（スキーマに通る）", () => {
  // 左の「アプリのコンポーネント」の欄は、組み込みに無い type をそのまま newNode に渡す。
  const document = screen();
  const body = document.body as JsonObject;
  const placed = insertAt(body, [], "children", 1, newNode("@component/card"));
  assert.ok(placed !== null);
  assert.deepEqual(validate(withBody(document, placed.root)), [], JSON.stringify(placed.root));
});

/** 部品の使い方・組み込みのボタン・アプリのカスタムコンポーネントが並ぶ画面。 */
const tappable = (): JsonObject =>
  withBody(screen(), {
    type: "column",
    children: [{ type: "@component/card" }, { type: "button", props: { title: "詳細へ" } }, { type: "productCard" }],
  });

test("部品の使い方は「押したら移る」の元の候補に出さない（onTap は書けない）", () => {
  const document = tappable();
  assert.deepEqual(validate(document), [], "元の画面はスキーマに通る");
  // 組み込みのボタンとアプリのカスタムコンポーネントだけが出る。
  assert.deepEqual(
    tapTargets(document).map((target) => target.type),
    ["button", "productCard"],
  );
});

test("部品の使い方の「＋」を行き先の画面へ落としても、onTap を書かない（足せないと返すか、スキーマに通る）", () => {
  // App の onLink・キャンバスで線を引いたときと同じ。
  const linked = addNavigation(tappable(), c(0), "detail", "push");
  if (linked !== null) assert.deepEqual(validate(linked), [], JSON.stringify(linked));
});
