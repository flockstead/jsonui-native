import assert from "node:assert/strict";
import { test } from "node:test";
import { argField, switchOn, switchValue } from "../src/arg-fields.ts";
import type { Json } from "../src/json.ts";

const kind = (name: string, fallback?: Json, value?: Json, more: { definition?: Json; route?: boolean } = {}) => argField(name, { fallback, value, route: false, ...more }).kind;

test("引数の欄は、行き先・色・スイッチ・選択肢・文字のどれか", () => {
  assert.equal(kind("route", "", undefined, { route: true }), "screen");
  assert.equal(kind("colorFrom", "#0F2A44"), "color");
  assert.equal(kind("textColor", null), "color");
  assert.equal(kind("accent", "@color/ink"), "color");
  assert.equal(kind("showMore", true), "switch");
  assert.equal(kind("showMore", false, true), "switch");
  assert.equal(kind("onSale", null), "switch");
  assert.equal(kind("sort", null), "choice");
  assert.equal(kind("intent", null, "complementary"), "choice");
  for (const [name, fallback] of [["title", ""], ["count", 10], ["tag", null], ["colorful", ""], ["見出し", "赤"], ["constructor", null]] as const) assert.equal(kind(name, fallback), "text", name);
});

test("書いてある値をその欄で表せなければ、文字の欄のまま", () => {
  for (const name of ["route", "onSale", "sort"]) assert.equal(kind(name, null, "${args.x}", { route: name === "route" }), "text", name);
  assert.equal(kind("route", "", 3, { route: true }), "text");
  assert.equal(kind("onSale", null, "yes"), "text");
  assert.equal(kind("showMore", true, "no"), "text");
  assert.equal(kind("color", 5), "text");
  assert.equal(kind("color", "red"), "text");
  // 色の欄は式も書けるので、式を打っても欄が替わらない。
  assert.equal(kind("colorFrom", "#000000", "${"), "color");
  assert.equal(kind("color", null, "${args.x}"), "color");
  // 色に見えるだけの文字・式の既定値・色でない言葉（商品の色の名前など）は文字のまま。
  assert.equal(kind("title", "こんにちは ${name}"), "text");
  assert.equal(kind("orderNo", "#1024"), "text");
  assert.equal(kind("color", "", "ネイビー"), "text");
  // 既定値があるのに null・空を渡している所は、書いていない所と見分ける。
  assert.equal(kind("route", "home", null, { route: true }), "text");
  assert.equal(kind("route", "home", "", { route: true }), "text");
  assert.equal(kind("sort", "new", null), "text");
  assert.equal(kind("route", "", null, { route: true }), "screen");
  // 読めない色が書いてあっても、色の欄で直せる。
  assert.equal(kind("colorFrom", "#000000", "赤"), "color");
});

test("並べる順の言葉が違うコンポーネントでは、選択肢を出さない", () => {
  assert.equal(kind("sort", "popular"), "text");
  assert.equal(kind("sort", null, undefined, { definition: { body: { visible: "${args.sort == 'new' || args.sort != 'best'}" } } }), "choice");
  assert.equal(kind("sort", null, undefined, { definition: { body: { children: [{ visible: "${args.sort == 'popular'}" }] } } }), "text");
  assert.equal(kind("sort", null, undefined, { definition: { body: { visible: "${'popular' == args.sort}" } } }), "text");
  assert.equal(kind("sort", null, undefined, { definition: { body: { visible: "${args.sorted == 'x' || state.args.sort == 'y'}" } } }), "choice");
});

test("スイッチは、既定値と同じなら書かない", () => {
  assert.deepEqual([switchOn(undefined, true), switchOn(false, true), switchOn(null, true), switchOn(undefined, null), switchOn(true, null)], [true, false, false, false, true]);
  assert.deepEqual([switchValue(true, true), switchValue(false, true), switchValue(true, null), switchValue(false, null), switchValue(false, undefined)], [undefined, false, true, undefined, undefined]);
});
