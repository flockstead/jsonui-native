// 配信の部品の束を見本の描画に渡す表（src/component-library.ts）と、`@component/名前` を探す表（componentTable）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeLibraries } from "../src/component-library.ts";
import { componentTable, expandForPreview } from "../src/components.ts";

const card = { args: { title: "無題" }, body: { type: "text", props: { text: "${args.title}" } } };
const badge = { body: { type: "text", props: { text: "NEW" } } };

test("mergeLibraries: 束を名前の順に見て、同じ部品の名前は先の束を使い、重なりを返す。components の無い束は飛ばす", () => {
  const merged = mergeLibraries([
    { name: "shop", document: { version: 1, components: { card: { body: { type: "spacer" } }, badge } } },
    { name: "base", document: { version: 1, components: { card } } },
    { name: "broken", document: { version: 1, components: [] } },
    { name: "empty", document: null },
  ]);
  assert.deepEqual(merged.table, { card, badge });
  assert.deepEqual(merged.duplicates, ["card（base・shop）"]);
  assert.deepEqual([...merged.owners], [["card", "base"], ["badge", "shop"]]);
  assert.deepEqual(mergeLibraries([]), { table: {}, owners: new Map(), duplicates: [] });
});

test("componentTable: 画面の部品を先に、無ければ束の部品。束の部品で描ける", () => {
  const screen = { card: badge };
  const library = { card, badge };
  assert.equal(componentTable(screen, library, "card"), screen);
  assert.equal(componentTable(screen, library, "badge"), library);
  assert.equal(componentTable(screen, library, null), screen);
  const expanded = expandForPreview(componentTable({}, library, "card"), { type: "@component/card", args: { title: "シャツ" } }, {}, []);
  assert.deepEqual(expanded?.body, { type: "text", props: { text: "${args.title}" } });
  assert.deepEqual(expanded?.scope.args, { title: "シャツ" });
});
