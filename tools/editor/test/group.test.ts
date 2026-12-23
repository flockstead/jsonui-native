import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { canWrap, removeNodes, unwrapNode, wrapDirection, wrapNodes, wrapRootInScroll } from "../src/group.ts";
import { createValidator } from "../src/validate.ts";
import type { Path } from "../src/tree.ts";

const t = (text: string): JsonObject => ({ type: "text", props: { text } });
const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const body = (): JsonObject => ({ type: "column", props: { spacing: 12 }, children: [t("見出し"), t("a"), t("b ❤️"), t("が"), t("c")] });
const validate = createValidator(JSON.parse(readFileSync(new URL("../../../schema/jsonui.schema.json", import.meta.url), "utf8")) as Json);

test("並んだ部品を横に並べるで包む（間が空いていても、先頭の位置に元の順で）", () => {
  const result = wrapNodes(body(), [at(3), at(1), at(2)], "row");
  assert.ok(result !== null);
  assert.deepEqual(result.path, at(1));
  assert.deepEqual(result.root.children, [t("見出し"), { type: "row", props: { spacing: 8 }, children: [t("a"), t("b ❤️"), t("が")] }, t("c")]);
  const gapped = wrapNodes(body(), [at(4), at(1)], "column");
  assert.ok(gapped !== null);
  assert.deepEqual(gapped.root.children, [t("見出し"), { type: "column", props: { spacing: 8 }, children: [t("a"), t("c")] }, t("b ❤️"), t("が")]);
  assert.deepEqual(validate({ version: 1, body: gapped.root }), []);
});

test("1 つなら、根やノード 1 つの置き場所でも包める", () => {
  const root = wrapNodes(body(), [[]], "column");
  assert.ok(root !== null);
  assert.equal(root.root.type, "column");
  assert.deepEqual(root.root.children, [body()]);
  const list = { type: "list", props: { items: "${items}" }, template: t("行") };
  const wrapped = wrapNodes(list, [[{ slot: "template" }]], "row");
  assert.deepEqual(wrapped?.root.template, { type: "row", props: { spacing: 8 }, children: [t("行")] });
});

test("親の違う部品・親と子・空・無いパスは包めない（同じパスは 1 つとみなす）", () => {
  const nested: JsonObject = { type: "column", children: [t("a"), { type: "row", children: [t("b")] }] };
  assert.equal(canWrap(nested, [at(0), at(1, 0)]), false);
  assert.equal(canWrap(nested, [at(1), at(1, 0)]), false);
  assert.equal(canWrap(nested, []), false);
  assert.equal(canWrap(nested, [at(5)]), false);
  assert.equal(canWrap(nested, [at(0), at(0)]), true);
  assert.equal(wrapNodes(nested, [at(0), at(0)], "row")?.root.children?.toString(), wrapNodes(nested, [at(0)], "row")?.root.children?.toString());
});

test("並べる枠を外すと、中の部品が枠のあった所に並ぶ", () => {
  const wrapped = wrapNodes(body(), [at(1), at(2)], "row");
  assert.ok(wrapped !== null);
  const result = unwrapNode(wrapped.root, wrapped.path);
  assert.ok(result !== null);
  assert.deepEqual(result.root, body());
  assert.deepEqual(result.paths, [at(1), at(2)]);
});

test("根・ノード 1 つの置き場所の枠は、中が 1 つのときだけ外せる。部品・カスタムは外せない", () => {
  assert.equal(unwrapNode(body(), []), null);
  assert.deepEqual(unwrapNode({ type: "row", children: [t("だけ")] }, [])?.root, t("だけ"));
  assert.equal(unwrapNode({ type: "row", children: [] }, []), null);
  assert.equal(unwrapNode(body(), at(1)), null);
  assert.equal(unwrapNode({ type: "column", children: [{ type: "productCard", children: [t("x")] }] }, at(0)), null);
  // 空の枠は外すと消える。
  assert.deepEqual(unwrapNode({ type: "column", children: [t("a"), { type: "row", children: [] }] }, at(1))?.root.children, [t("a")]);
});

test("Shift+A の向きは、縦の中なら横、横の中なら縦、それ以外は縦", () => {
  assert.equal(wrapDirection(body(), [at(1), at(2)]), "row");
  assert.equal(wrapDirection({ type: "row", children: [t("a"), t("b")] }, [at(0)]), "column");
  assert.equal(wrapDirection({ type: "stack", children: [t("a")] }, [at(0)]), "column");
  assert.equal(wrapDirection(body(), [[]]), "column");
  assert.equal(wrapDirection(body(), []), "column");
});

test("見た目以外（data・visible・イベント）を持つ枠は外さない", () => {
  const frame = (extra: JsonObject): JsonObject => ({ type: "row", ...extra, children: [t("a")] });
  const extras: JsonObject[] = [{ visible: "${shown}" }, { data: { items: { source: "x" } } }, { onAppear: [] }];
  for (const extra of extras) {
    const root: JsonObject = { type: "column", children: [frame(extra)] };
    assert.equal(unwrapNode(root, at(0)), null, JSON.stringify(extra));
  }
  // id と props だけなら外せる。
  assert.ok(unwrapNode({ type: "column", children: [frame({ id: "r", props: { spacing: 4 } })] }, at(0)) !== null);
});

test("根の枠は、中が部品 1 つのときだけ外す（部品でないものを根にしない）", () => {
  assert.equal(unwrapNode({ type: "row", children: [{ foo: 1 }] }, []), null);
  assert.equal(unwrapNode({ type: "row", children: ["x"] }, []), null);
  assert.equal(unwrapNode({ type: "row", children: [] }, []), null);
  assert.deepEqual(unwrapNode({ type: "row", children: [t("か\u3099")] }, [])?.root, t("か\u3099"));
});

test("ノード 1 つの置き場所（list の template）の部品も包める", () => {
  const root: JsonObject = { type: "list", props: { items: "${items}" }, template: t("行") };
  const path: Path = [{ slot: "template" }];
  const result = wrapNodes(root, [path], "row");
  assert.ok(result !== null);
  assert.deepEqual(result.root.template, { type: "row", props: { spacing: 8 }, children: [t("行")] });
  assert.deepEqual(result.path, path);
});

test("Shift+A の向き: 縦の scroll の中は横、横の scroll・row の中は縦", () => {
  const vertical: JsonObject = { type: "scroll", children: [t("a"), t("b")] };
  const horizontal: JsonObject = { type: "scroll", props: { axis: "horizontal" }, children: [t("a"), t("b")] };
  const row: JsonObject = { type: "row", children: [t("a"), t("b")] };
  const stack: JsonObject = { type: "stack", children: [t("a"), t("b")] };
  assert.equal(wrapDirection(vertical, [at(0)]), "row");
  assert.equal(wrapDirection(horizontal, [at(0)]), "column");
  assert.equal(wrapDirection(row, [at(0)]), "column");
  assert.equal(wrapDirection(stack, [at(0)]), "column");
  assert.equal(wrapDirection(body(), []), "column");
});

test("選んだ部品をまとめて消す（中にあるものは外側と一緒に、後ろから）", () => {
  const root: JsonObject = { type: "column", children: [t("a"), { type: "row", children: [t("b"), t("c")] }, t("d"), t("e")] };
  const removed = removeNodes(root, [at(0), at(1, 0), at(1), at(3)]);
  assert.deepEqual(removed?.children, [t("d")]);
  assert.equal(removeNodes(root, []), null);
  assert.equal(removeNodes(root, [[]]), null);
  assert.equal(removeNodes(root, [at(9)]), null);
  assert.deepEqual(validate({ version: 1, body: removed as Json }), []);
});

test("画面の根を縦の scroll で包む（高さ fill の根の塗りは外へ移し、根は中身の高さ・幅 fill）", () => {
  const root: JsonObject = { type: "column", props: { spacing: 12, padding: 16, height: "fill", background: "@color/background", ignoresSafeArea: "bottom" }, children: [t("設定 ❤️"), t("が")] };
  const wrapped = wrapRootInScroll(root);
  assert.deepEqual(wrapped, {
    type: "scroll",
    props: { width: "fill", height: "fill", background: "@color/background", ignoresSafeArea: "bottom" },
    children: [{ type: "column", props: { spacing: 12, padding: 16, width: "fill" }, children: [t("設定 ❤️"), t("が")] }],
  });
  assert.deepEqual(validate({ version: 1, body: wrapped }), []);
  // 元の根は変えない。
  assert.equal((root.props as JsonObject).height, "fill");
});

test("高さを決めた根は、塗りも高さも根に残し、幅の指定も変えない", () => {
  const root: JsonObject = { type: "stack", props: { width: 200, height: 900, background: "#ff0000" }, children: [] };
  assert.deepEqual(wrapRootInScroll(root), { type: "scroll", props: { width: "fill", height: "fill" }, children: [root] });
});

test("props の無い根も包み、縦の scroll・自分でスクロールする一覧の根は包まない（横の scroll は包む）", () => {
  assert.deepEqual(wrapRootInScroll({ type: "text" }), { type: "scroll", props: { width: "fill", height: "fill" }, children: [{ type: "text", props: { width: "fill" } }] });
  assert.equal(wrapRootInScroll({ type: "scroll", props: {}, children: [] }), null);
  assert.equal(wrapRootInScroll({ type: "scroll", children: [] }), null);
  assert.notEqual(wrapRootInScroll({ type: "scroll", props: { axis: "horizontal" }, children: [] }), null);
  for (const type of ["list", "grid", "pager"]) assert.equal(wrapRootInScroll({ type, props: { items: "${state.items}" } }), null, type);
  assert.equal(wrapRootInScroll(null), null);
  assert.equal(wrapRootInScroll([]), null);
});
