import assert from "node:assert/strict";
import { test } from "node:test";
import { componentView, componentViewArgs, firstUseArgs, realDocs, viewDocs, viewedComponent, writeBackComponent } from "../src/component-edit.ts";
import type { Json, JsonObject } from "../src/json.ts";
import type { Docs } from "../src/workspace.ts";

const t = (text: string): JsonObject => ({ type: "text", props: { text } });

const screen = (): JsonObject => ({
  version: 1,
  navigation: { title: "メニュー" },
  state: { n: 1 },
  components: {
    row: { args: { title: "無題 ☕" }, body: { type: "row", children: [t("${args.title}")] } },
    other: { body: t("ほか") },
  },
  body: { type: "column", children: [{ type: "@component/row", args: { title: "カフェラテ" } }] },
});

test("写し: body を部品の body にし、ほかのキーは残し、引数の既定値を見本に持つ", () => {
  const real = screen();
  const view = componentView(real, "row");
  assert.ok(view !== null);
  assert.deepEqual(view.body, { type: "row", children: [t("${args.title}")] });
  assert.deepEqual(view.navigation, { title: "メニュー" });
  assert.deepEqual(view.state, { n: 1 });
  assert.deepEqual(componentViewArgs(view), { title: "無題 ☕" });
  assert.equal(componentViewArgs(real), undefined);
  // 本物は変えない。
  assert.deepEqual(real, screen());
});

test("写しを作れない: 無い部品・body がノードでない・継承したプロパティの名前・ドキュメントでない", () => {
  const real = screen();
  assert.equal(componentView(real, "nope"), null);
  assert.equal(componentView(real, "constructor"), null);
  assert.equal(componentView({ components: { x: { body: 3 } }, body: t("") }, "x"), null);
  assert.equal(componentView(null, "row"), null);
  assert.equal(componentView([] as Json, "row"), null);
});

test("書き戻し: 写しの body は部品の body に入り、画面の body・navigation・キーの順は本物のまま", () => {
  const real = screen();
  const view = componentView(real, "row");
  assert.ok(view !== null);
  const edited: JsonObject = { ...view, state: { n: 2 }, body: { type: "row", children: [t("${args.title}"), t("が❤️")] } };
  const written = writeBackComponent(real, "row", edited) as JsonObject;
  assert.deepEqual(Object.keys(written), Object.keys(real));
  assert.deepEqual(written.body, real.body);
  assert.deepEqual(written.navigation, { title: "メニュー" });
  assert.deepEqual(written.state, { n: 2 });
  assert.deepEqual(written.components, {
    row: { args: { title: "無題 ☕" }, body: { type: "row", children: [t("${args.title}"), t("が❤️")] } },
    other: { body: t("ほか") },
  });
});

test("書き戻し: 中で増やした部品は残し、写しで直した navigation を使う", () => {
  const real = screen();
  delete real.navigation;
  const view = componentView(real, "row");
  assert.ok(view !== null);
  const edited: JsonObject = { ...view, components: { ...(view.components as JsonObject), label: { body: t("${args.title}") } }, body: { type: "@component/label" } };
  const written = writeBackComponent(real, "row", edited) as JsonObject;
  assert.equal(Object.hasOwn(written, "navigation"), false);
  assert.deepEqual(Object.keys(written.components as JsonObject), ["row", "other", "label"]);
  assert.deepEqual((written.components as JsonObject).row, { args: { title: "無題 ☕" }, body: { type: "@component/label" } });
  // 写しで画面の欄から書いた navigation は残す。
  const titled = writeBackComponent(real, "row", { ...view, navigation: { title: "新しい" } }) as JsonObject;
  assert.deepEqual(titled.navigation, { title: "新しい" });
});

test("表: 直している画面だけを写しにし、戻すと本物になる。変わらなければ本物の値のまま", () => {
  const real: Docs = new Map<string, Json | null>([
    ["menu", screen()],
    ["cart", { body: t("カート") }],
  ]);
  assert.equal(viewDocs(real, null), real);
  assert.equal(viewDocs(real, { screen: "menu", name: "nope" }), real);
  const editing = { screen: "menu", name: "row" };
  const view = viewDocs(real, editing);
  assert.equal(view.get("cart"), real.get("cart"));
  assert.deepEqual((view.get("menu") as JsonObject).body, { type: "row", children: [t("${args.title}")] });
  // 何も変えずに戻すと、本物の値そのもの。
  assert.equal(realDocs(real, view, editing).get("menu"), real.get("menu"));
  // 写しを変えて戻すと、部品の body だけが変わる。
  const changed = new Map(view);
  changed.set("menu", { ...(view.get("menu") as JsonObject), body: t("中身") });
  const back = realDocs(real, changed, editing).get("menu") as JsonObject;
  assert.deepEqual(back.body, (real.get("menu") as JsonObject).body);
  assert.deepEqual(((back.components as JsonObject).row as JsonObject).body, t("中身"));
  // 直していなければ、表をそのまま使う。
  assert.equal(realDocs(real, changed, null), changed);
  // 何も変えずに戻すと、表も本物そのもの（保存・取り消しの段を増やさない）。
  assert.equal(realDocs(real, view, editing), real);
  // 部品が消えていれば、本物の表のまま。
  assert.equal(realDocs(real, view, { screen: "menu", name: "nope" }), real);
});

test("写しの見本: 使っている所の値を既定値に重ね、式の値は呼び名の目印にする。宣言に無い引数は入れない", () => {
  const args = (sample: JsonObject) => componentViewArgs(componentView(screen(), "row", sample));
  assert.deepEqual(args({ title: "抹茶ラテ🍵", other: 1 }), { title: "抹茶ラテ🍵" });
  assert.deepEqual(args({ title: "${data.item.value.title}" }), { title: "‹見出し›" });
  assert.deepEqual(args({}), { title: "無題 ☕" });
  assert.equal(viewedComponent(componentView(screen(), "row")), "row");
  assert.equal(viewedComponent(screen()), null);
});

test("初めに使う所の引数: 開いた画面を先に見て、無ければほかの画面、どこにも無ければ空", () => {
  const use = (title: string): JsonObject => ({ body: { type: "column", children: [{ type: "@component/row", args: { title } }] } });
  const docs: Docs = new Map<string, Json | null>([["a", use("あ")], ["b", use("い")], ["c", { body: t("c") }], ["d", null]]);
  assert.deepEqual(firstUseArgs("row", "b", docs), { title: "い" });
  assert.deepEqual(firstUseArgs("row", "c", docs), { title: "あ" });
  assert.deepEqual(firstUseArgs("nope", "a", docs), {});
});
