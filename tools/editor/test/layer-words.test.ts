import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { groupWords } from "../src/layer-words.ts";
import { newNode } from "../src/tree.ts";

const at = (...indexes: number[]) => indexes.map((index) => ({ slot: "children", index }));

test("同じ種類のまとまりが並ぶときだけ、中のはじめの文字を添える", () => {
  const faq = newNode("template:faq");
  assert.equal(groupWords(faq, at(1)), "返品はできますか？");
  assert.equal(groupWords(faq, at(1, 0)), null, "隣に同じ種類が無い");
  assert.equal(groupWords(faq, at(1, 1)), null, "まとまりでない");
  assert.equal(groupWords(faq, []), null);
  assert.equal(groupWords(newNode("template:steps"), at(1)), "カートに入れる", "番号は飛ばす");
});

test("文字の無いまとまり・画像の説明・式の文字", () => {
  const box = (props: JsonObject, type = "text"): Json => ({ type: "column", children: [{ type: "spacer" }, { type, props }] });
  const root: Json = { type: "column", children: [box({ text: " " }), box({ alt: "春の桜 🌸" }, "image"), box({ text: "${data.x.value.title}" }), box({ url: "https://example.com/a.png" }, "image")] };
  assert.equal(groupWords(root, at(0)), null);
  assert.equal(groupWords(root, at(1)), "春の桜 🌸");
  assert.doesNotMatch(groupWords(root, at(2)) ?? "", /\$\{/);
  assert.equal(groupWords(root, at(3)), null);
});

test("隣と同じ文字で始まるときは、違う文字を選ぶ", () => {
  const coupon = (code: string): Json => ({ type: "column", children: [{ type: "text", props: { text: "クーポンコード" } }, { type: "text", props: { text: code } }] });
  assert.equal(groupWords({ type: "column", children: [coupon("A10"), coupon("B20")] }, at(1)), "B20");
  assert.equal(groupWords({ type: "column", children: [coupon("A10"), coupon("A10")] }, at(1)), "クーポンコード");
});
