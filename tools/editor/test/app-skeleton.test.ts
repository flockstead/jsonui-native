import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  addTab,
  BAR_COLORS,
  barColor,
  MAX_TABS,
  moveTab,
  newApp,
  nextTabId,
  removeTab,
  renameTab,
  setAppAppearance,
  setBarColor,
  setInitialTab,
  setTabField,
  tabId,
  tabsOf,
} from "../src/app-skeleton.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createAppValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json;
const validate = createAppValidator(schema);

function app(count: number): JsonObject {
  return { version: 1, tabs: Array.from({ length: count }, (_, i) => ({ id: `t${i}`, label: `タブ ${i}`, route: `screen-${i}` })) };
}

const ids = (value: JsonObject) => tabsOf(value).map(tabId);

test("アプリの骨格: 新しく作った形も、見本の骨格も、スキーマに通る", () => {
  assert.deepEqual(validate(newApp("home")), []);
  const samples = join(repo, "tools", "editor", "samples");
  const files = readdirSync(samples).filter((name) => name.endsWith(".app.json"));
  assert.ok(files.length > 0);
  for (const name of files) assert.deepEqual(validate(JSON.parse(readFileSync(join(samples, name), "utf8")) as Json), [], name);
  // タブが無い・6 つ（上限 + 1）は通らない。
  assert.notDeepEqual(validate({ tabs: [] }), []);
  assert.notDeepEqual(validate(app(MAX_TABS + 1)), []);
  assert.deepEqual(validate(app(MAX_TABS)), []);
});

test("アプリの骨格: タブを足すのは上限まで。足した id は重ならない", () => {
  let value = app(MAX_TABS - 2);
  value = addTab(value, "home") as JsonObject;
  assert.equal(tabId(tabsOf(value).at(-1)), "tab");
  value = addTab(value, "home") as JsonObject;
  assert.equal(tabId(tabsOf(value).at(-1)), "tab2");
  assert.equal(tabsOf(value).length, MAX_TABS);
  assert.equal(addTab(value, "home"), null);
  assert.deepEqual(validate(value), []);
  assert.equal(nextTabId({ tabs: [{ id: "tab" }, { id: "tab3" }] }), "tab2");
});

test("アプリの骨格: 最後の 1 つは消せず、最初に選ぶタブを消したら initialTab も消す", () => {
  assert.equal(removeTab(app(1), 0), null);
  assert.equal(removeTab(app(2), 2), null);
  const value = setInitialTab(app(3), "t1");
  const removed = removeTab(value, 1) as JsonObject;
  assert.deepEqual(ids(removed), ["t0", "t2"]);
  assert.equal(Object.hasOwn(removed, "initialTab"), false);
  assert.equal((removeTab(value, 0) as JsonObject).initialTab, "t1");
  // 元の値は変えない。
  assert.equal(tabsOf(value).length, 3);
});

test("アプリの骨格: 動かす・id を変える（重なる id は断り、initialTab も追う）", () => {
  assert.deepEqual(ids(moveTab(app(3), 0, 2)), ["t1", "t2", "t0"]);
  assert.deepEqual(ids(moveTab(app(3), 2, 0)), ["t2", "t0", "t1"]);
  const same = app(3);
  assert.equal(moveTab(same, 0, 3), same);
  const value = setInitialTab(app(2), "t0");
  assert.equal(renameTab(value, 0, "t1"), null);
  assert.equal(renameTab(value, 0, ""), null);
  const renamed = renameTab(value, 0, "ホーム🏠") as JsonObject;
  assert.deepEqual(ids(renamed), ["ホーム🏠", "t1"]);
  assert.equal(renamed.initialTab, "ホーム🏠");
  assert.deepEqual(validate(renamed), []);
});

test("アプリの骨格: タブの欄。空の icon・badge は消し、label・route は空でも書く", () => {
  let value = setTabField(app(1), 0, "icon", "bell");
  value = setTabField(value, 0, "badge", "${env.unread}");
  assert.deepEqual(tabsOf(value)[0], { id: "t0", label: "タブ 0", route: "screen-0", icon: "bell", badge: "${env.unread}" });
  value = setTabField(value, 0, "icon", "");
  value = setTabField(value, 0, "badge", undefined);
  value = setTabField(value, 0, "label", "が ❤️");
  assert.deepEqual(tabsOf(value)[0], { id: "t0", label: "が ❤️", route: "screen-0" });
  assert.deepEqual(validate(value), []);
  assert.deepEqual(tabsOf(setTabField(value, 0, "route", ""))[0], { id: "t0", label: "が ❤️", route: "" });
  assert.notDeepEqual(validate(setTabField(value, 0, "route", "")), []);
  assert.equal(setTabField(value, 5, "label", "x"), value);
});

test("アプリの骨格: バーの色。空にしたキーを消し、何も残らなければバーごと消す", () => {
  let value = setBarColor(app(1), "tabBar", "tint", "#0F1419");
  value = setBarColor(value, "tabBar", "background", "@color/background");
  assert.equal(barColor(value, "tabBar", "tint"), "#0F1419");
  assert.deepEqual(validate(value), []);
  value = setBarColor(value, "tabBar", "tint", null);
  assert.deepEqual(value.tabBar, { background: "@color/background" });
  value = setBarColor(value, "tabBar", "background", "");
  assert.equal(Object.hasOwn(value, "tabBar"), false);
  assert.equal(barColor(value, "navigationBar", "background"), null);
});

test("アプリの骨格: 上のバーはボタンと題の色も書ける（#1621）", () => {
  assert.deepEqual(BAR_COLORS.navigationBar, ["background", "tint", "title"]);
  let value = setBarColor(app(1), "navigationBar", "tint", "#C8873A");
  value = setBarColor(value, "navigationBar", "title", "@color/text");
  assert.deepEqual(value.navigationBar, { tint: "#C8873A", title: "@color/text" });
  assert.deepEqual(validate(value), []);
  assert.notDeepEqual(validate(setBarColor(value, "navigationBar", "title", "紺")), []);
});

test("アプリの骨格: 見た目と最初に選ぶタブは null でキーを消す", () => {
  const value = setAppAppearance(setInitialTab(app(2), "t1"), "dark");
  assert.equal(value.appearance, "dark");
  assert.deepEqual(validate(value), []);
  const cleared = setAppAppearance(setInitialTab(value, null), null);
  assert.equal(Object.hasOwn(cleared, "appearance"), false);
  assert.equal(Object.hasOwn(cleared, "initialTab"), false);
});
