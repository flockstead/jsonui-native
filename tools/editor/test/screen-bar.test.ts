import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { barOf, duplicateActionIds, newBarAction, withActionField, withBarActions, withBarChoice, withBarTitle } from "../src/screen-bar.ts";

const screen = (extra: JsonObject = {}): JsonObject => ({ version: 1, ...extra, body: { type: "column" } });

test("書いていない・null の navigation は既定値で読む", () => {
  const defaults = { title: "", bar: "visible", back: "auto", barStyle: "automatic", appearance: "system", actions: [] };
  assert.deepEqual(barOf(screen()), defaults);
  assert.deepEqual(barOf(screen({ navigation: null })), defaults);
  assert.deepEqual(barOf(screen({ navigation: {} })), defaults);
});

test("書いてある値を読む（読めない選びは既定値、数のタイトルは文字にする）", () => {
  const read = barOf(screen({ navigation: { title: "注文の確認 🧾", bar: "hidden", back: "hidden", barStyle: "scrollEdge", appearance: "dark", actions: [{ id: "share", label: "共有" }] } }));
  assert.deepEqual(read, { title: "注文の確認 🧾", bar: "hidden", back: "hidden", barStyle: "scrollEdge", appearance: "dark", actions: [{ id: "share", label: "共有" }] });
  assert.equal(barOf(screen({ navigation: { bar: "Hidden" } }))?.bar, "visible");
  assert.equal(barOf(screen({ navigation: { title: 3 } }))?.title, "3");
});

test("読めない形なら null（ここでは変えない）", () => {
  assert.equal(barOf(null), null);
  assert.equal(barOf([]), null);
  assert.equal(barOf(screen({ navigation: "home" })), null);
  assert.equal(barOf(screen({ navigation: { actions: { id: "a" } } })), null);
});

test("タイトルを書くと body の前に navigation を足し、空にすると navigation ごと消す", () => {
  const titled = withBarTitle(screen(), "${state.name} さんのページ");
  assert.deepEqual(Object.keys(titled), ["version", "navigation", "body"]);
  assert.deepEqual(titled.navigation, { title: "${state.name} さんのページ" });
  const cleared = withBarTitle(titled, "");
  assert.deepEqual(cleared, screen());
});

test("既定値の選びは書かない。ほかのキーは順も値も残す", () => {
  assert.deepEqual(withBarChoice(screen(), "bar", "visible"), screen());
  const hidden = withBarChoice(screen({ navigation: { title: "a", actions: [{ id: "x", label: "x" }] } }), "back", "hidden");
  assert.deepEqual(Object.keys(hidden.navigation as JsonObject), ["title", "actions", "back"]);
  const back = withBarChoice(hidden, "back", "auto");
  assert.deepEqual(back.navigation, { title: "a", actions: [{ id: "x", label: "x" }] });
  // 並びに無い値は書かない。
  assert.equal(withBarChoice(hidden, "appearance", "sepia"), hidden);
});

test("navigation が body より後ろにあっても位置を変えない", () => {
  const doc: JsonObject = { body: { type: "column" }, navigation: { title: "a" } };
  assert.deepEqual(Object.keys(withBarChoice(doc, "bar", "hidden")), ["body", "navigation"]);
});

test("右のボタンを足す・外す（空になったら actions を消す）", () => {
  const first = newBarAction([]);
  assert.deepEqual(first, { id: "action1", label: "ボタン" });
  const added = withBarActions(screen(), [first]);
  assert.deepEqual(added.navigation, { actions: [first] });
  assert.deepEqual(newBarAction([first, { id: "action3", label: "x" }, "壊れた値"]).id, "action2");
  assert.deepEqual(withBarActions(added, []), screen());
});

test("ボタンのキーを書く（icon は空で消す、id・label は空でも残す）", () => {
  const action = { id: "share", label: "共有", icon: "share" };
  assert.deepEqual(withActionField(action, "icon", ""), { id: "share", label: "共有" });
  assert.deepEqual(withActionField(action, "label", ""), { id: "share", label: "", icon: "share" });
  assert.deepEqual(withActionField(action, "icon", "heart.fill"), { id: "share", label: "共有", icon: "heart.fill" });
  assert.equal(withActionField("x", "label", "a"), null);
});

test("重なった id を見つける", () => {
  assert.deepEqual(duplicateActionIds([{ id: "a" }, { id: "b" }, { id: "a" }, 3]), ["a"]);
  assert.deepEqual(duplicateActionIds([]), []);
});
