// 配信の部品の束の部品を、画面の枠でほかの画面と同じ道具で直す（src/component-edit.ts の library、#757）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { canViewComponent, componentViewArgs, libraryEdit, realDocs, viewDocs } from "../src/component-edit.ts";
import type { Json, JsonObject } from "../src/json.ts";
import type { Docs } from "../src/workspace.ts";

const card = { args: { title: "商品" }, body: { type: "column", children: [{ type: "text", props: { text: "${args.title}" } }] } };
const shop = { version: 1, components: { card } } as Json;
const home = { version: 1, body: { type: "column", children: [{ type: "@component/card", args: { title: "シャツ" } }] } } as Json;
const real: Docs = new Map([["home", home], ["cart", { version: 1, body: { type: "column" } } as Json]]);
const libraries: Docs = new Map([["shop", shop]]);
const editing = { screen: "home", name: "card", library: "shop" };

test("束の部品の写しを、使っている画面の枠に見せる（引数の既定値を見本に持つ）。画面・束・部品が無ければ見せない", () => {
  const view = viewDocs(real, editing, libraries).get("home") as JsonObject;
  assert.deepEqual(view.body, card.body);
  assert.deepEqual(componentViewArgs(view), { title: "商品" });
  assert.equal(viewDocs(real, editing, libraries).get("cart"), real.get("cart"));
  assert.equal(canViewComponent(real, editing, libraries), true);
  assert.equal(canViewComponent(real, editing, new Map()), false);
  assert.equal(canViewComponent(real, { ...editing, name: "badge" }, libraries), false);
  assert.equal(canViewComponent(real, { ...editing, screen: "gone" }, libraries), false);
  // 束が無ければ本物のまま（画面の components を見に行かない）。
  assert.equal(viewDocs(real, editing, new Map()), real);
});

test("写しの変更は束に書き戻し（写しの body は束に入れない）、画面は変えない", () => {
  const view = viewDocs(real, editing, libraries);
  const edited = { ...(view.get("home") as JsonObject), body: { type: "column", children: [{ type: "text", props: { text: "${args.title}!" } }] } };
  const next = new Map(view).set("home", edited);
  const edit = libraryEdit(next, editing, libraries);
  assert.deepEqual(edit, {
    library: "shop",
    document: { version: 1, components: { card: { args: { title: "商品" }, body: edited.body } } },
  });
  assert.equal(realDocs(real, next, editing), real);
  // ほかの画面の変更（枠をまたいで落とした）はそのまま本物に入る。
  const cart = { version: 1, body: { type: "column", children: [{ type: "spacer" }] } } as Json;
  const both = realDocs(real, new Map(next).set("cart", cart), editing);
  assert.equal(both.get("home"), home);
  assert.equal(both.get("cart"), cart);
});

test("束に書き戻さない: 束を直していない・写しが変わらない・ルートを部品の中身に置けないものにした", () => {
  const view = viewDocs(real, editing, libraries);
  assert.equal(libraryEdit(view, editing, libraries), null);
  assert.equal(libraryEdit(view, { screen: "home", name: "card" }, libraries), null);
  assert.equal(libraryEdit(view, null, libraries), null);
  const bad = new Map(view).set("home", { ...(view.get("home") as JsonObject), body: { type: "column", visible: false } });
  assert.equal(libraryEdit(bad, editing, libraries), null);
});
