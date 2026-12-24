import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { BUILTIN_TYPES } from "../src/catalog.ts";
import { createValidator } from "../src/validate.ts";
import {
  canInsert,
  dropTarget,
  isHorizontal,
  withDocumentFields,
  zoneOf,
  duplicateAt,
  extraOf,
  insertAt,
  MAX_TREE_DEPTH,
  moveNode,
  hasChildren,
  newNode,
  nodeAt,
  nudge,
  removeAt,
  rootOf,
  setExtra,
  setProps,
  treeRows,
  withRoot,
  type Path,
} from "../src/tree.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const text = (t: string): JsonObject => ({ type: "text", props: { text: t } });
const root = (): JsonObject => ({
  type: "column",
  props: { spacing: 8 },
  children: [text("a"), { type: "row", children: [text("b"), text("c")] }, text("d")],
});
const c = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const texts = (node: Json): string[] => treeRows(node).map((row) => row.label);

test("根: 画面ドキュメントは body、ノード単体はそのもの。読めない形は null。差し替えてもほかのキーの順は変わらない", () => {
  const doc: Json = { version: 1, body: text("x"), state: {} };
  assert.deepEqual(rootOf(doc), { node: text("x"), form: "document" });
  assert.deepEqual(rootOf(text("y")), { node: text("y"), form: "node" });
  for (const bad of [null, 1, [], {}, { body: 1 }, { body: {} }, { type: "" }]) assert.equal(rootOf(bad as Json), null, JSON.stringify(bad));
  assert.deepEqual(Object.keys(withRoot(doc, "document", text("z")) as JsonObject), ["version", "body", "state"]);
  assert.deepEqual(withRoot(text("y"), "node", text("z")), text("z"));
});

test("木の行: 上から順に、深さ・置き場所・短い中身。template などノード 1 つの置き場所も出す", () => {
  const rows = treeRows({ type: "list", props: { items: "${x}" }, template: text("t"), empty: { type: "column", id: "e" } });
  assert.deepEqual(
    rows.map((r) => [r.type, r.depth, r.slot, r.label]),
    [
      ["list", 0, null, ""],
      ["text", 1, "template", "t"],
      ["column", 1, "empty", "#e"],
    ],
  );
  assert.deepEqual(texts(root()), ["", "a", "", "b", "c", "d"]);
  assert.deepEqual(treeRows({ type: "column", children: [1, null, text("ok"), { type: "" }] } as Json).length, 2);
});

test("木の行: 入れ子の深さの上限（cap-1・cap・cap+1）。深すぎても落ちない", () => {
  const deep = (depth: number): Json => {
    let node: JsonObject = text("leaf");
    for (let i = 0; i < depth; i++) node = { type: "column", children: [node] };
    return node;
  };
  assert.equal(treeRows(deep(MAX_TREE_DEPTH - 1)).length, MAX_TREE_DEPTH);
  assert.equal(treeRows(deep(MAX_TREE_DEPTH)).length, MAX_TREE_DEPTH + 1);
  assert.equal(treeRows(deep(MAX_TREE_DEPTH + 1)).length, MAX_TREE_DEPTH + 1);
});

test("props と、それ以外のキーの差し替え: 元のキーの順を保ち、触っていない所は同じ値", () => {
  const before: JsonObject = { id: "x", type: "button", props: { title: "a" }, onTap: [], visible: true };
  const next = setProps({ type: "column", children: [before] }, c(0), { title: "b" });
  assert.ok(next);
  assert.deepEqual(nodeAt(next, c(0)), { id: "x", type: "button", props: { title: "b" }, onTap: [], visible: true });
  assert.deepEqual(Object.keys(nodeAt(next, c(0)) as JsonObject), ["id", "type", "props", "onTap", "visible"]);
  assert.deepEqual(extraOf(before as JsonObject & { type: string }), { id: "x", onTap: [], visible: true });
  const extra = setExtra({ type: "column", children: [before] }, c(0), { id: "y", data: {}, type: "nope", props: {} });
  assert.deepEqual(nodeAt(extra as Json, c(0)), { id: "y", type: "button", props: { title: "a" }, data: {} });
  // 子の置き場所は extra で消さない。
  const kept = setExtra({ type: "list", template: text("t"), key: "k" }, [], {});
  assert.deepEqual(kept, { type: "list", template: text("t") });
  assert.equal(setProps(root(), c(9), {}), null);
});

test("__proto__ のキーも、ほかのキーと同じに残す", () => {
  const odd = JSON.parse('{"type":"column","__proto__":{"x":1},"children":[{"type":"text"}]}') as JsonObject;
  const next = setProps(odd, c(0), { text: "t" });
  assert.equal(JSON.stringify(next), '{"type":"column","__proto__":{"x":1},"children":[{"type":"text","props":{"text":"t"}}]}');
});

test("挿入: 子を持てる所・空いているノード 1 つの置き場所だけ。位置は 0〜長さに丸める", () => {
  const r = root();
  const first = insertAt(r, [], "children", -5, text("x"));
  assert.deepEqual(first?.path, c(0));
  assert.deepEqual(texts(first?.root as Json).slice(1, 3), ["x", "a"]);
  const last = insertAt(r, [], "children", 99, text("x"));
  assert.deepEqual(last?.path, c(3));
  assert.equal(insertAt(r, c(0), "children", 0, text("x")), null, "text は子を持てない");
  assert.equal(canInsert({ type: "list", template: text("t") }, [], "template"), false);
  assert.equal(canInsert({ type: "list" }, [], "template"), true);
  assert.equal(canInsert({ type: "list" }, [], "children"), false);
  assert.equal(canInsert({ type: "myCard" }, [], "children"), true, "アプリのコンポーネントは子を持てる");
  assert.equal(canInsert({ type: "column", children: "x" } as Json, [], "children"), false, "読めない children は上書きしない");
  const empty = insertAt({ type: "column" }, [], "children", 0, text("x"));
  assert.deepEqual(empty?.root, { type: "column", children: [text("x")] });
  // 元の値は変えない。
  assert.deepEqual(r, root());
});

test("外す: 配列から抜くか、ノード 1 つの置き場所のキーを消す。根は外せない", () => {
  const removed = removeAt(root(), c(1, 0));
  assert.deepEqual(removed?.removed, text("b"));
  assert.deepEqual(texts(removed?.root as Json), ["", "a", "", "c", "d"]);
  assert.deepEqual(removeAt({ type: "list", template: text("t"), key: "k" }, [{ slot: "template" }])?.root, { type: "list", key: "k" });
  assert.equal(removeAt(root(), []), null);
  assert.equal(removeAt(root(), c(7)), null);
});

test("動かす: 同じ配列の前後・別の親へ・自分の中へは動かせない", () => {
  // 後ろへ（外す前の位置 3 = 最後の後ろ）。
  const back = moveNode(root(), c(0), [], "children", 3);
  assert.deepEqual(texts(back?.root as Json), ["", "", "b", "c", "d", "a"]);
  assert.deepEqual(back?.path, c(2));
  // 前へ。
  const front = moveNode(root(), c(2), [], "children", 0);
  assert.deepEqual(texts(front?.root as Json), ["", "d", "a", "", "b", "c"]);
  // 別の親（row）の中へ。row は外すと位置がずれない（前の兄弟を外さない）。
  const into = moveNode(root(), c(2), c(1), "children", 1);
  assert.deepEqual(texts(into?.root as Json), ["", "a", "", "b", "d", "c"]);
  assert.deepEqual(into?.path, c(1, 1));
  // 前の兄弟を外すと、行き先の親のパスがずれる。
  const shifted = moveNode(root(), c(0), c(1), "children", 0);
  assert.deepEqual(texts(shifted?.root as Json), ["", "", "a", "b", "c", "d"]);
  assert.deepEqual(shifted?.path, c(0, 0));
  // 自分の中・根・置けない所。
  assert.equal(moveNode(root(), c(1), c(1), "children", 0), null);
  assert.equal(moveNode(root(), [], c(1), "children", 0), null);
  assert.equal(moveNode(root(), c(1), c(0), "children", 0), null);
});

test("1 つ前・後ろへ・複製", () => {
  assert.deepEqual(texts(nudge(root(), c(0), 1)?.root as Json), ["", "", "b", "c", "a", "d"]);
  assert.deepEqual(nudge(root(), c(0), 1)?.path, c(1));
  assert.deepEqual(texts(nudge(root(), c(2), -1)?.root as Json), ["", "a", "d", "", "b", "c"]);
  assert.equal(nudge(root(), c(0), -1), null);
  assert.equal(nudge(root(), c(2), 1), null);
  const dup = duplicateAt(root(), c(1, 0));
  assert.deepEqual(texts(dup?.root as Json), ["", "a", "", "b", "b", "c", "d"]);
  assert.deepEqual(dup?.path, c(1, 1));
  assert.equal(duplicateAt(root(), []), null);
});

test("新しい部品: 組み込みのどれを置いても、スキーマの必須を満たす", () => {
  const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "sdui.schema.json"), "utf8")) as Json);
  for (const type of BUILTIN_TYPES) assert.deepEqual(validate({ version: 1, body: newNode(type) }), [], type);
  assert.deepEqual(validate({ version: 1, body: newNode("productCard") }), []);
});

test("新しい部品: 並べる部品は空の children を持つ", () => {
  assert.deepEqual(newNode("column"), { type: "column", children: [] });
  assert.deepEqual(newNode("text"), { type: "text", props: { text: "テキスト" } });
  assert.deepEqual(newNode("toggle"), { type: "toggle", props: { bind: "form.toggle" } });
  // panel は開いているかの置き場所を持ち、子を入れられる（仕様 13 節）。
  assert.deepEqual(newNode("panel"), { type: "panel", props: { bind: "ui.panel" }, children: [] });
  assert.equal(hasChildren("panel"), true);
});

/** 共有の見本（スキーマのサンプル・旧形式・道具の期待値・パースの表の境界の形）。 */
function sharedDocuments(): Array<[string, Json]> {
  const result: Array<[string, Json]> = [];
  for (const dir of ["schema/samples/documents", "schema/samples/compat/v1"]) {
    for (const name of readdirSync(join(repo, dir)).filter((n) => n.endsWith(".json")).sort()) {
      result.push([`${dir}/${name}`, JSON.parse(readFileSync(join(repo, dir, name), "utf8")) as Json]);
    }
  }
  const table = JSON.parse(readFileSync(join(repo, "schema/samples/parse/documents.json"), "utf8")) as { cases: Array<{ name: string; input: Json }> };
  for (const c of table.cases) result.push([`parse/${c.name}`, c.input]);
  return result;
}

test("共有の見本: 木を作っても落ちず、全部のノードのパスで読め、props を同じ値で書き直しても JSON は変わらない", () => {
  let count = 0;
  for (const [name, document] of sharedDocuments()) {
    const found = rootOf(document);
    if (found === null) continue;
    count += 1;
    for (const row of treeRows(found.node)) {
      const node = nodeAt(found.node, row.path);
      assert.ok(node, `${name} ${JSON.stringify(row.path)}`);
      if (Object.hasOwn(node, "props") && typeof node.props === "object" && node.props !== null && !Array.isArray(node.props)) {
        const same = setProps(found.node, row.path, node.props as JsonObject);
        assert.equal(JSON.stringify(withRoot(document, found.form, same as JsonObject)), JSON.stringify(document), name);
      }
      const extra = setExtra(found.node, row.path, extraOf(node));
      assert.equal(JSON.stringify(withRoot(document, found.form, extra as JsonObject)), JSON.stringify(document), `${name} extra`);
    }
  }
  assert.ok(count > 10, String(count));
});

test("落とす場所: 始めの 3 割は前、7 割までは中（置けなければ後ろ）、その先は後ろ。境界の前後", () => {
  const r = root();
  // c(1) は row（子を持てる）。
  assert.deepEqual(dropTarget(r, c(1), 0.29), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(dropTarget(r, c(1), 0.3), { parent: c(1), slot: "children", index: 2 });
  assert.deepEqual(dropTarget(r, c(1), 0.7), { parent: c(1), slot: "children", index: 2 });
  assert.deepEqual(dropTarget(r, c(1), 0.71), { parent: [], slot: "children", index: 2 });
  // text は子を持てないので、0.3 からは後ろ。
  assert.deepEqual(dropTarget(r, c(0), 0.3), { parent: [], slot: "children", index: 1 });
  // 根には兄弟が無いので、どこに落としても中。
  assert.deepEqual(dropTarget(r, [], 0), { parent: [], slot: "children", index: 3 });
  assert.deepEqual(dropTarget(r, [], 1), { parent: [], slot: "children", index: 3 });
  // template の text には前後が無く、中にも置けない。
  assert.equal(dropTarget({ type: "list", template: text("t") }, [{ slot: "template" }], 0.5), null);
  assert.equal(dropTarget(r, c(9), 0.5), null);
  assert.equal(zoneOf(dropTarget(r, c(1), 0.5), c(1), 0.5), "inside");
  assert.equal(zoneOf(dropTarget(r, c(1), 0.1), c(1), 0.1), "before");
  assert.equal(zoneOf(dropTarget(r, c(1), 0.9), c(1), 0.9), "after");
  assert.equal(zoneOf(null, c(1), 0.5), null);
});

test("横に並ぶか: row と横の scroll の子だけ", () => {
  assert.equal(isHorizontal(root(), c(1, 0)), true);
  assert.equal(isHorizontal(root(), c(0)), false);
  assert.equal(isHorizontal(root(), []), false);
  assert.equal(isHorizontal({ type: "scroll", props: { axis: "horizontal" }, children: [text("a")] }, c(0)), true);
  assert.equal(isHorizontal({ type: "scroll", children: [text("a")] }, c(0)), false);
});

test("ドキュメントの欄: body の位置と残るキーの順を保ち、新しいキーは後ろ。body は欄から変えない", () => {
  const doc = JSON.parse('{"version":1,"body":{"type":"text"},"__proto__":{"a":1},"state":{}}') as JsonObject;
  const next = withDocumentFields(doc, JSON.parse('{"state":{"x":1},"__proto__":{"a":2},"data":{},"body":1}') as JsonObject);
  assert.equal(JSON.stringify(next), '{"body":{"type":"text"},"__proto__":{"a":2},"state":{"x":1},"data":{}}');
  assert.equal(withDocumentFields([] as Json, {}), null);
});

test("読めない子・置き場所の値は、その他のキーに出して直せる", () => {
  const odd = { type: "column", children: [1, text("a")], id: "x" } as unknown as JsonObject & { type: string };
  assert.deepEqual(extraOf(odd), { children: [1, text("a")], id: "x" });
  assert.deepEqual(setExtra(odd, [], { children: [text("b")], id: "x" }), { type: "column", children: [text("b")], id: "x" });
  assert.deepEqual(extraOf({ type: "list", template: 1 } as unknown as JsonObject & { type: string }), { template: 1 });
  assert.deepEqual(extraOf({ type: "column", children: "x" } as unknown as JsonObject & { type: string }), { children: "x" });
  // 読める形は木で編集するので出さない。
  assert.deepEqual(extraOf({ type: "list", template: text("t"), empty: null }), {});
});

test("部品の一覧は組み込みのコンポーネントを 1 つずつ全部持ち、探せる", async () => {
  const { BUILTIN_TYPES, PART_GROUPS, partInfo, searchParts } = await import("../src/catalog.ts");
  const listed = PART_GROUPS.flatMap((group) => group.parts.map((part) => part.type));
  assert.deepEqual([...listed].sort(), [...BUILTIN_TYPES].sort());
  assert.equal(partInfo("button")?.label, "ボタン");
  assert.equal(partInfo("productCard"), null);
  assert.deepEqual(searchParts("ボタン").map((p) => p.type), ["button"]);
  assert.deepEqual(searchParts("BUTTON").map((p) => p.type), ["button"]);
  assert.ok(searchParts("横").some((p) => p.type === "row"));
  assert.equal(searchParts("").length, listed.length);
  assert.equal(searchParts("  ").length, listed.length);
  assert.deepEqual(searchParts("存在しない言葉"), []);
});

test("部品を探すときは、NFD・半角カナ・全角英字でも見つかり、印は部品ごとに違う", async () => {
  const { PART_GROUPS, searchParts } = await import("../src/catalog.ts");
  assert.deepEqual(searchParts("ボタン").map((p) => p.type), ["button"]);
  assert.deepEqual(searchParts("ﾎﾞﾀﾝ").map((p) => p.type), ["button"]);
  assert.deepEqual(searchParts("ＢＵＴＴＯＮ").map((p) => p.type), ["button"]);
  assert.deepEqual(searchParts("❤️"), []);
  const icons = PART_GROUPS.flatMap((g) => g.parts.map((p) => p.icon));
  assert.equal(new Set(icons).size, icons.length);
});

test("template を繰り返す row・column は、template を木に出し、子は置けない", () => {
  const row = { type: "row", props: { items: [1] }, template: text("t") };
  assert.deepEqual(treeRows(row).map((r) => r.slot), [null, "template"]);
  assert.equal(canInsert(row, [], "children"), false);
  assert.equal(canInsert({ type: "row" }, [], "children"), true);
  assert.equal(canInsert({ type: "row" }, [], "template"), false);
});
