import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, scanNavigations } from "../src/board.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { navigationOrigins, retargetScreens, setRoutes, valueAtPointer } from "../src/navigation.ts";

const nav = (route: string, presentation?: string): JsonObject => (presentation === undefined ? { type: "navigate", route } : { type: "navigate", route, presentation });
const home = (): Json => ({
  version: 1,
  body: {
    type: "column",
    onAppear: [{ type: "if", condition: "${state.first}", then: [nav("sale")] }],
    children: [
      { type: "button", props: { title: "セールを見る" }, onTap: [nav("sale")] },
      { type: "row", children: [{ type: "@component/banner", args: { title: "冬のセール" }, onTap: nav("sale") }] },
      { type: "button", props: { title: "カートへ" }, onTap: nav("cart", "sheet") },
    ],
  },
  actions: { openSale: [nav("sale")] },
});
const pointersTo = (document: Json, route: string) => scanNavigations(document).navigations.filter((n) => n.route === route).map((n) => n.path);

test("遷移の場所を、持っている部品とイベントにする（運営の人に見せる形）", () => {
  const document = home();
  const origins = navigationOrigins(document, pointersTo(document, "sale"));
  assert.deepEqual(
    origins.map((o) => [o.label, o.event, o.path]),
    [
      ["縦に並べる「セールを見る」", "表示されたとき", []],
      ["ボタン「セールを見る」", "タップ", [{ slot: "children", index: 0 }]],
      ["◆ バナー「冬のセール」", "タップ", [{ slot: "children", index: 1 }, { slot: "children", index: 0 }]],
      ["アクション openSale", "", null],
    ],
  );
});

test("同じ行き先の遷移をまとめて付け替える。ほかの行き先・出し方・キーはそのまま", () => {
  const document = home();
  const next = setRoutes(document, pointersTo(document, "sale"), "sale2");
  assert.ok(next !== null);
  assert.equal(pointersTo(next, "sale").length, 0);
  assert.equal(pointersTo(next, "sale2").length, 4);
  assert.deepEqual(valueAtPointer(next, "/body/children/2/onTap"), nav("cart", "sheet"));
  // 遷移でない所を指したら、何も変えずに断る。
  assert.equal(setRoutes(document, ["/body/children/0/props"], "x"), null);
  // 空なら元のまま。
  assert.deepEqual(setRoutes(document, [], "x"), document);
});

test("画面を消すときの付け替え：その画面へ移る遷移を持つ画面だけ返す", () => {
  const docs = new Map<string, Json | null>([
    ["home", home()],
    ["sale", { version: 1, body: { type: "button", props: { title: "戻る" }, onTap: nav("sale") } }],
    ["cart", { version: 1, body: { type: "text", props: { text: "カート" } } }],
    ["empty", null],
  ]);
  const changed = retargetScreens(docs, "sale", "home");
  assert.deepEqual([...changed.keys()], ["home"]);
  const graph = buildGraph([...docs].map(([name, document]) => ({ name, document: name === "home" ? changed.get("home")! : document })));
  assert.deepEqual(graph.edges.filter((e) => e.source === "home").map((e) => e.target).sort(), ["cart", "home"]);
  assert.equal(retargetScreens(docs, "sale", "sale").size, 0);
});

test("部品の定義の中の遷移は、画面でその部品を使っている所を指す", () => {
  const document: Json = {
    version: 1,
    components: { promo: { body: { type: "button", props: { title: "見る" }, onTap: [nav("sale")] } }, unused: { body: { type: "button", props: { title: "x" }, onTap: [nav("sale")] } } },
    body: { type: "column", children: [{ type: "text", props: { text: "上" } }, { type: "@component/promo" }] },
  };
  const origins = navigationOrigins(document, pointersTo(document, "sale"));
  assert.deepEqual(
    origins.map((o) => [o.label, o.event, o.path]),
    [
      ["◆ promo「見る」", "タップ", [{ slot: "children", index: 1 }]],
      ["◆ unused「x」（この画面では使っていない）", "タップ", null],
    ],
  );
});

test("部品の中の文字が式なら、使っている所の引数の文字で呼ぶ", () => {
  const document: Json = {
    version: 1,
    components: { cta: { args: { title: "" }, body: { type: "button", props: { title: "${args.title}" }, onTap: nav("sale") } } },
    body: { type: "column", children: [{ type: "@component/cta", args: { title: "セールへ" } }] },
  };
  assert.deepEqual(navigationOrigins(document, pointersTo(document, "sale")).map((o) => o.label), ["◆ cta「セールへ」"]);
});
