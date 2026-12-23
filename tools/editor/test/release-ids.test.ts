// 公開の前の検査のうち、画面のテストから指せない id（src/release-ids.ts、#1184）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkIds } from "../src/release-ids.ts";

const found = (document: unknown, library: unknown = null) => checkIds(document as Json, library as Json).map((i) => `${i.path} ${i.message}`);
const text = (id: string) => ({ type: "text", id, props: { text: "x" } });
const card = { body: { type: "column", children: [{ type: "button", id: "fav", props: { title: "保存" } }] } };

test("本文で同じ id を 2 回書いたら、どちらも指せない", () => {
  assert.deepEqual(found({ body: { type: "column", children: [text("t"), text("u"), text("t")] } }), [
    "/body/children/0 id t が画面に 2 個あり（バーのボタンも数える）、画面のテストから指せない",
    "/body/children/2 id t が画面に 2 個あり（バーのボタンも数える）、画面のテストから指せない",
  ]);
  assert.deepEqual(found({ body: { type: "column", children: [text("t"), text("u")] } }), []);
});

test("バーのボタンと本文の id の重なりも数える（名前の付いた検索欄も）", () => {
  const navigation = { actions: [{ id: "share", label: "共有", onTap: [] }], search: { bind: "q" } };
  assert.deepEqual(found({ navigation, body: { type: "column", children: [text("share"), text("navigation.search"), text("ok")] } }), [
    "/body/children/0 id share が画面に 2 個あり（バーのボタンも数える）、画面のテストから指せない",
    "/body/children/1 id navigation.search が画面に 2 個あり（バーのボタンも数える）、画面のテストから指せない",
  ]);
});

test("2 回使った部品の中は、使う側にどれも重ならない id があれば指せる。無い使う側の中は、外の使う側の場所で知らせる", () => {
  const uses = (...ids: Array<string | null>) => ({
    components: { card },
    body: { type: "column", children: ids.map((id) => (id === null ? { type: "@component/card" } : { type: "@component/card", id })) },
  });
  assert.deepEqual(found(uses("a", "b")), []);
  const message = "部品の中の id fav が画面に 3 個あり、画面のテストから指せない（部品を使う側に重ならない id を付けると「使う側の id/fav」で指せる）";
  assert.deepEqual(found(uses("a", null, null)), [`/body/children/1 ${message}`, `/body/children/2 ${message}`]);
  // 1 回だけなら、使う側に id が無くても指せる
  assert.deepEqual(found(uses(null)), []);
  // 部品の束の部品も展開する（束を渡さなければ、知らない部品として中を見ない）
  const fromLibrary = { body: { type: "column", children: [{ type: "@component/card" }, { type: "@component/card" }] } };
  assert.equal(found(fromLibrary, { components: { card } }).length, 2);
  assert.deepEqual(found(fromLibrary), []);
});

test("部品の中の部品・項目の中の部品も、つないだ名前で数える", () => {
  const components = {
    fav: { body: { type: "row", children: [{ type: "button", id: "fav-button", props: { title: "保存" } }] } },
    card: { body: { type: "column", children: [{ type: "@component/fav", id: "fav" }] } },
  };
  // 外の使う側に id があれば、中の部品の使う側に id が無くても "a/fav/fav-button" で指せる
  assert.deepEqual(found({ components, body: { type: "column", children: [{ type: "@component/card", id: "a" }, { type: "@component/card", id: "b" }] } }), []);
  // 項目の中の部品は項目の番号で分けるので、1 つの template は 1 回と数える
  assert.deepEqual(found({ components, state: { items: [1, 2] }, body: { type: "list", props: { items: "${state.items}" }, template: { type: "@component/card" } } }), []);
  // つないだ名前とそのままの id がぶつかれば、そちらも重なる
  const clash = { components, body: { type: "column", children: [{ type: "@component/card", id: "a" }, { type: "@component/card", id: "b" }, text("a/fav/fav-button")] } };
  assert.deepEqual(found(clash).map((s) => s.split(" ")[0]), ["/body/children/0", "/body/children/2"]);
});

test("読めない画面は見ない。公開の前の検査の組に入っている", () => {
  assert.deepEqual(found(null), []);
  assert.deepEqual(found({ body: 1 }), []);
  const issues = checkRelease([{ name: "home", document: { body: { type: "column", children: [text("t"), text("t")] } } as Json }]);
  assert.deepEqual(issues.filter((i) => i.kind === "id").map((i) => `${i.screen} ${i.path}`), ["home /body/children/0", "home /body/children/1"]);
});
