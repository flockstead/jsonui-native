// 画面の中の文字を探す・まとめて置き換える（text-search.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { findText, replacedText, replaceText } from "../src/text-search.ts";

const page = (...children: Json[]): Json => ({ version: 1, navigation: { title: "冬のセール" }, body: { type: "column", children } });
const text = (value: string, extra: { [key: string]: Json } = {}): Json => ({ type: "text", props: { text: value, ...extra } });

test("題・文字・ボタン・コンポーネントに渡す文字を、画面の順に見つけ、部品の場所を返す", () => {
  const docs = new Map<string, Json | null>([
    ["a", page(text("冬のセール開催中❄️"), { type: "image", props: { url: "https://example.com/冬のセール.png" } }, { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "冬のセール" }] })],
    ["b", { version: 1, body: { type: "column", children: [{ type: "@component/banner", args: { title: "冬のｾｰﾙ" } }] } }],
    ["c", null],
  ]);
  assert.deepEqual(findText(docs, "冬のセール"), [
    { screen: "a", text: "冬のセール", path: null },
    { screen: "a", text: "冬のセール開催中❄️", path: [{ slot: "children", index: 0 }] },
    { screen: "b", text: "冬のｾｰﾙ", path: [{ slot: "children", index: 0 }] },
  ]);
  assert.deepEqual(findText(docs, " 　"), []);
});

test("置き換えるのは書いたとおりの文字だけ。URL・画面の名前・式の中は変えない", () => {
  const before = page(text("冬のセール、冬のセール"), text("${state.冬のセール} 冬のセール"), { type: "image", props: { url: "冬のセール.png" } }, { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "冬のセール" }] });
  const same: Json = { version: 1, body: text("関係ない") };
  const { docs, count } = replaceText([["a", before], ["b", same], ["c", null]], "冬のセール", "春$&のセール🌸");
  assert.equal(count, 3);
  assert.deepEqual([...docs.keys()], ["a"]);
  const after = docs.get("a") as { navigation: Json; body: { children: Json[] } };
  assert.deepEqual(after.navigation, { title: "春$&のセール🌸" });
  assert.deepEqual(after.body.children.slice(0, 2), [text("春$&のセール🌸、春$&のセール🌸"), text("${state.冬のセール} 春$&のセール🌸")]);
  assert.deepEqual(after.body.children.slice(2), (before as { body: { children: Json[] } }).body.children.slice(2));
  assert.deepEqual((before as { navigation: Json }).navigation, { title: "冬のセール" });
});

test("場合によって変わる文字は、その文字だけを置き換える", () => {
  const { docs, count } = replaceText([["a", { version: 1, body: text("${state.on ? '冬のセール中' : '準備中'}") }]], "冬", "春");
  assert.equal(count, 1);
  assert.deepEqual(docs.get("a"), { version: 1, body: text("${state.on ? '春のセール中' : '準備中'}") });
});

test("置き換えの端：NFD・エスケープ・閉じていない式・空", () => {
  assert.equal(replacedText("か\u3099くせい", "がく", "学"), "学せい");
  assert.equal(replacedText("$${a} 冬", "冬", "春"), "$${a} 春");
  // 「$」が次の式とくっついて、式が文字に変わらない。
  assert.equal(replacedText("合計 ¥${item.price}", "¥", "$"), "合計 ${'$'}${item.price}");
  assert.equal(replacedText("合計 ¥", "¥", "$"), "合計 $");
  assert.equal(replacedText("冬 ${a", "冬", "春"), null);
  assert.equal(replacedText("冬", "", "春"), null);
  assert.equal(replacedText("夏", "冬", "春"), null);
  assert.equal(replacedText("冬の", "冬", ""), "の");
});

test("アプリの処理に渡す値と、出し分けの条件に使う文字は置き換えない。式は「…」で見せ、中身には当てない", () => {
  const custom = (label: string): Json => ({ type: "button", props: { title: "冬" }, onTap: [{ type: "custom", name: "send", args: { label } }] });
  const row: Json = { type: "list", props: { items: [{ title: "冬" }] }, template: text("${item.title == '冬' ? 'A' : item.title}") };
  const used = (title: string): Json => ({ type: "@component/banner", args: { title } });
  const { docs, count } = replaceText([["a", page(custom("冬"), used("冬物"))], ["b", { version: 1, body: { type: "column", children: [row] } }]], "冬", "春");
  assert.equal(count, 3);
  assert.deepEqual([...docs.keys()], ["a"]);
  assert.deepEqual((docs.get("a") as { body: { children: Json[] } }).body.children, [{ ...(custom("冬") as object), props: { title: "春" } }, used("春物")]);
  const price = new Map<string, Json>([["a", { version: 1, body: text("合計 ${item.price} 円") }]]);
  assert.deepEqual(findText(price, "price"), []);
  assert.equal(findText(price, "合計")[0]?.text, "合計 … 円");
});
