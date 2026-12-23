import assert from "node:assert/strict";
import { test } from "node:test";
import { pathOf, placeName, resourceName, rowPlace, sourceParts, stepResource } from "../src/translate-view.ts";
import type { Json } from "../src/json.ts";
import { rowsOf, EMPTY_TABLE, type TranslateResource } from "../src/translate.ts";

const cart: TranslateResource = {
  base: "cart",
  kind: "screen",
  document: {
    navigation: { title: "カート ❤️" },
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "カート ❤️" } },
        { type: "button", props: { label: "注文する" } },
        { type: "promoBanner", args: { title: "か\u3099いこく" } },
      ],
    },
  },
};

test("場所の呼び名：部品の呼び名とキーの呼び名をつなぐ", () => {
  assert.equal(placeName(cart.document, "/navigation/title"), "上の帯の題");
  assert.equal(placeName(cart.document, "/body/children/1/props/label"), "ボタンの文字");
  assert.equal(placeName(cart.document, "/body/children/2/args/title"), "お知らせのバナーの題");
  assert.equal(placeName({ components: { storeHeader: { body: { label: "x" } } } }, "/components/storeHeader/body/label"), "店の頭（ロゴ・検索）の文字");
  assert.equal(placeName(cart.document, "/body/children/0/props/text"), "文");
  assert.equal(placeName({}, "/unknownKey"), "unknownKey");
});

test("同じ文が何か所にもあれば「ほか N か所」", () => {
  const rows = rowsOf(cart, EMPTY_TABLE);
  assert.equal(rowPlace(cart, rows.find((row) => row.source === "カート ❤️")!), "上の帯の題（ほか 1 か所）");
  assert.equal(rowPlace(cart, rows.find((row) => row.source === "注文する")!), "ボタンの文字");
});

test("JSON Pointer を場所に（~1・~0 と番号）", () => {
  assert.deepEqual(pathOf("/a~1b/0/c~0d/10"), ["a/b", 0, "c~d", 10]);
  assert.deepEqual(pathOf("/01"), ["01"]);
  assert.deepEqual(pathOf(""), []);
});

test("訳すものの呼び名は画面の題（無ければ名前）", () => {
  assert.equal(resourceName(cart), "カート ❤️");
  assert.equal(resourceName({ base: "x", kind: "screen", document: {} }), "x");
  assert.equal(resourceName({ base: "_app.main", kind: "app", document: {} }), "アプリ全体（タブなど）");
});

test("前・次へ送る（端で止まる）", () => {
  assert.equal(stepResource(["a", "b", "c"], "b", 1), "c");
  assert.equal(stepResource(["a", "b", "c"], "c", 1), null);
  assert.equal(stepResource(["a", "b", "c"], "a", -1), null);
  assert.equal(stepResource(["a"], null, 1), "a");
});

test("アクションの文言とボタンの題の呼び名", () => {
  const document: Json = { body: { type: "button", props: { title: "消す" }, onTap: [{ type: "alert", title: "消しますか？" }, { type: "toast", message: "消しました" }] } };
  assert.equal(placeName(document, "/body/props/title"), "ボタンの文字");
  assert.equal(placeName(document, "/body/onTap/0/title"), "確認の窓の題");
  assert.equal(placeName(document, "/body/onTap/1/message"), "短い知らせの文");
});

test("元の文を、文と差し込みに分ける（日本語・絵文字・閉じない差し込み）", () => {
  assert.deepEqual(sourceParts("あと ${formatCurrency(n, 'JPY')} で❤️無料"), [
    { text: "あと ", expression: false },
    { text: "${formatCurrency(n, 'JPY')}", expression: true },
    { text: " で❤️無料", expression: false },
  ]);
  assert.deepEqual(sourceParts("${a}${b}"), [{ text: "${a}", expression: true }, { text: "${b}", expression: true }]);
  assert.deepEqual(sourceParts("壊れた ${a"), [{ text: "壊れた ${a", expression: false }]);
  assert.deepEqual(sourceParts(""), []);
});
