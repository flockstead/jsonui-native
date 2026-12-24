import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { phoneOf, scaledText, STANDARD_PHONE, textScaleOf, VIEWER_PHONES } from "../src/viewer-phone.ts";

test("先頭が標準で、名前は重ならない。知らない名前は標準", () => {
  assert.deepEqual([STANDARD_PHONE.width, STANDARD_PHONE.text], [390, 1]);
  assert.equal(new Set(VIEWER_PHONES.map((phone) => phone.key)).size, VIEWER_PHONES.length);
  assert.equal(phoneOf("small").width, 360);
  assert.equal(phoneOf("無い"), STANDARD_PHONE);
});

test("textScaling：無ければ外側のまま、fixed は 1、数は上限、system は外側の指定を消す", () => {
  assert.equal(textScaleOf(undefined, 1.35, 1.35), 1.35);
  assert.equal(textScaleOf("fixed", 1.35, 1.35), 1);
  assert.equal(textScaleOf("system", 1, 1.35), 1.35);
  assert.deepEqual([1.2, 1.35, 2].map((limit) => textScaleOf(limit, 1.35, 1.35)), [1.2, 1.35, 1.35]);
  for (const bad of [0.9, 11, "x", null, []]) assert.equal(textScaleOf(bad, 1.1, 1.35), 1.1);
});

test("文字の大きさ・行の高さ・文字の間隔・部分の大きさを倍にし、ほかと元の props は変えない", () => {
  const props: JsonObject = { text: "あ", fontSize: 20, lineHeight: 30, letterSpacing: -1, height: 40, spans: [{ text: "a", fontSize: 10 }, { text: "b" }, 1] };
  const before = JSON.stringify(props);
  assert.deepEqual(scaledText(props, 2), { text: "あ", fontSize: 40, lineHeight: 60, letterSpacing: -2, height: 40, spans: [{ text: "a", fontSize: 20 }, { text: "b" }, 1] });
  assert.equal(JSON.stringify(props), before);
  assert.equal(scaledText(props, 1), props);
  // 指定が無い・読めない大きさは、既定の 17 から。
  for (const fontSize of [undefined, null, 0, 1001, "x"]) assert.equal(scaledText(fontSize === undefined ? {} : { fontSize }, 2).fontSize, 34);
  assert.deepEqual(scaledText({ fontSize: 600, lineHeight: 600, letterSpacing: -60 }, 2), { fontSize: 1000, lineHeight: 1000, letterSpacing: -100 });
  assert.equal(scaledText({ lineHeight: null }, 2).lineHeight, null);
});
