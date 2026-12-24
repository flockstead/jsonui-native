// 公開の前の検査のうち、読み上げで名前の無い押せる部品（src/release-a11y.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkAccessibility } from "../src/release-a11y.ts";
import { checkRelease } from "../src/release-check.ts";

const found = (document: unknown, library: unknown = null) => checkAccessibility(document as Json, library as Json).map((i) => i.path);
const screen = (...children: unknown[]) => ({ body: { type: "column", children } });
const back = { type: "back" };

test("アイコンだけの押せる枠は知らせ、alt・accessibilityLabel を書けば通る", () => {
  assert.deepEqual(found(screen({ type: "icon", props: { name: "close" }, onTap: back })), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "icon", props: { name: "close", alt: "閉じる" }, onTap: back })), []);
  assert.deepEqual(found(screen({ type: "icon", props: { name: "close", accessibilityLabel: "閉じる" }, onTap: back })), []);
  // 空文字の alt・ラベルは名前にならない
  assert.deepEqual(found(screen({ type: "icon", props: { name: "close", alt: "" }, onTap: back })), ["/body/children/0"]);
  // 押せないアイコンは見ない（飾り）
  assert.deepEqual(found(screen({ type: "icon", props: { name: "star" } })), []);
});

test("押せる枠の中の文字・alt・ボタンの title を名前として数える（孫まで）", () => {
  const box = (...children: unknown[]) => screen({ type: "row", onTap: back, children: [{ type: "stack", children }] });
  assert.deepEqual(found(box({ type: "icon", props: { name: "x" } })), ["/body/children/0"]);
  assert.deepEqual(found(box({ type: "text", props: { text: "戻る" } })), []);
  assert.deepEqual(found(box({ type: "text", props: { text: 0 } })), []);
  assert.deepEqual(found(box({ type: "text", props: { text: "${state.label}" } })), []);
  assert.deepEqual(found(box({ type: "text", props: { text: "" } })), ["/body/children/0"]);
  assert.deepEqual(found(box({ type: "image", props: { url: "https://example.com/a.png", alt: "商品" } })), []);
  assert.deepEqual(found(box({ type: "image", props: { url: "https://example.com/a.png" } })), ["/body/children/0"]);
  // 隠した部分木の文字は読まない
  assert.deepEqual(found(box({ type: "text", props: { text: "戻る", accessibilityHidden: true } })), ["/body/children/0"]);
  // 入力・地図は自分の読み上げを持つ
  assert.deepEqual(found(box({ type: "map", props: {} })), []);
});

test("button は title が無ければ知らせる。onLongPress・menu だけの枠も押せる", () => {
  assert.deepEqual(found(screen({ type: "button", props: { title: "保存" }, onTap: back })), []);
  assert.deepEqual(found(screen({ type: "button", props: {}, onTap: back })), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "stack", onLongPress: back, children: [] })), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "icon", props: { name: "more" }, menu: [{ label: "削除", onTap: back }] })), ["/body/children/0"]);
  // 空の列の onTap は押せない枠と同じ
  assert.deepEqual(found(screen({ type: "icon", props: { name: "x" }, onTap: [] })), []);
});

test("隠した押せる枠は知らせない。名前の無い枠の中の名前の無い枠は 1 回だけ言う", () => {
  assert.deepEqual(found(screen({ type: "icon", props: { name: "x", accessibilityHidden: true }, onTap: back })), []);
  const nested = screen({ type: "row", onTap: back, children: [{ type: "icon", props: { name: "x" }, onTap: back }] });
  assert.deepEqual(found(nested), ["/body/children/0"]);
});

test("押せない部品（scroll・list）の onTap は見ない。list の template の中は見る", () => {
  assert.deepEqual(found(screen({ type: "scroll", onTap: back, children: [] })), []);
  const list = { type: "list", props: { items: "${state.items}" }, template: { type: "icon", props: { name: "x" }, onTap: back } };
  assert.deepEqual(found(screen(list)), ["/body/children/0/template"]);
});

test("部品の中は使う側の場所で知らせる。カスタムコンポーネントは中が分からないので名前があるとみなす", () => {
  const card = { body: { type: "column", onTap: back, children: [{ type: "icon", props: { name: "heart" } }] } };
  const doc = { components: { card }, body: { type: "column", children: [{ type: "@component/card" }, { type: "@component/card" }] } };
  assert.deepEqual(found(doc), ["/body/children/0", "/body/children/1"]);
  const named = { body: { type: "column", onTap: back, children: [{ type: "icon", props: { name: "heart", alt: "${args.name}" } }] } };
  assert.deepEqual(found({ ...doc, components: { card: named } }), []);
  assert.deepEqual(found(screen({ type: "column", onTap: back, children: [{ type: "ratingStars" }] })), []);
});

test("読めない画面は見ない（ほかの検査が知らせる）", () => {
  assert.deepEqual(found(null), []);
  assert.deepEqual(found({ body: 3 }), []);
});

test("公開の前の検査の組に入る", () => {
  const issues = checkRelease([{ name: "home", document: screen({ type: "icon", props: { name: "close" }, onTap: back }) as Json }], null, { checkRoutes: false });
  assert.deepEqual(
    issues.filter((i) => i.kind === "a11y").map((i) => `${i.screen} ${i.path}`),
    ["home /body/children/0"],
  );
});

test("題の画像は navigation の title が要る（バーを隠した画面は見ない）", () => {
  const titleImage = { url: "https://cdn.example.com/logo.png", aspectRatio: 4 };
  const bar = (navigation: object) => found({ navigation, body: { type: "column" } });
  assert.deepEqual(bar({ titleImage }), ["/navigation/titleImage"]);
  assert.deepEqual(bar({ titleImage, title: "" }), ["/navigation/titleImage"]);
  assert.deepEqual(bar({ titleImage, title: "みどり書店" }), []);
  assert.deepEqual(bar({ titleImage, bar: "hidden" }), []);
  assert.deepEqual(bar({ titleImage: null }), []);
});
