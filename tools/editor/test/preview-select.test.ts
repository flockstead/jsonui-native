import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, type ViteDevServer } from "vite";
import type { Json } from "../src/json.ts";
import { newNode } from "../src/tree.ts";
import { PART_GROUPS } from "../src/catalog.ts";

let server: ViteDevServer;
let ScreenPreview: ComponentType<{ document: Json; onSelect: () => void }>;

before(async () => {
  server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "silent", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: "custom" });
  ({ ScreenPreview } = (await server.ssrLoadModule("/src/ScreenPreview.tsx")) as { ScreenPreview: typeof ScreenPreview });
});
after(() => server.close());

/** 選ぶ印（data-path）の付いた部品のパス。 */
function selectable(body: Json): string[] {
  const html = renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body }, onSelect: () => undefined }));
  return [...html.matchAll(/data-path="([^"]*)"/g)].map((match) => (match[1] as string).replaceAll("&quot;", '"'));
}

test("row・column の template を項目の数だけ描き、選べるのは 1 つだけ", () => {
  const draw = (body: Json) => renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, state: { colors: ["赤", "青❤️"] }, body }, onSelect: () => undefined }));
  const template: Json = { type: "text", props: { text: "${index}:${item}" } };
  for (const props of [{ items: "${state.colors}" }, { items: "${state.colors}", wrap: true }] as Json[]) {
    for (const type of ["row", "column"]) {
      const body: Json = { type, props, template };
      const html = draw(body);
      assert.ok(html.includes("0:赤") && html.includes("1:青❤️"), html);
      assert.equal(selectable({ type, props: { items: ["赤", "青"] }, template }).filter((path) => path.includes("template")).length, 1);
    }
  }
  const empty = draw({ type: "row", props: { items: [] }, template });
  assert.ok(!empty.includes("0:"));
});

const first = JSON.stringify([{ slot: "children", index: 0 }]);

test("どの部品も、キャンバスで押して選べる（絵のいちばん外に選ぶ印が付く）", () => {
  const text: Json = { type: "text", props: { text: "抹茶 🍵" } };
  const types = PART_GROUPS.flatMap((group) => group.parts.map((part) => part.type));
  const nodes = [
    ...types.map(newNode),
    // 並べるものがある一覧（置いたばかりの、空の案内の枠とは別の描き方）。
    ...["list", "grid", "pager", "swipeCards"].map((type) => ({ type, props: { items: [1, 2] }, template: text })),
    { type: "list", props: { items: [1, 2], anchor: "bottom" }, template: text },
    { type: "list", props: { items: [1, 2], axis: "horizontal" }, template: text },
    ...["list", "swipeCards"].map((type) => ({ type, props: { items: [] }, template: text, empty: text })),
    { type: "image", props: { url: "${data.a.b}" } },
    { type: "image", props: { url: "" } },
    ...["rect", "circle"].flatMap((shape) => [{ type: "skeleton", props: { shape } }, { type: "progress", props: { shape, value: 0.5 } }]),
  ];
  const missing = (nodes as Json[]).filter((node) => !selectable({ type: "column", children: [node] }).includes(first)).map((node) => JSON.stringify(node).slice(0, 120));
  // panel は閉じている間は描かない（レイヤーから選ぶと開く）。
  assert.deepEqual(missing.filter((node) => !node.includes('"panel"')), []);
});
