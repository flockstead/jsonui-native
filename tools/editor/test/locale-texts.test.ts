import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { expressionMismatch, isTranslatable, localeLabel, localizedDocument, readTranslations, sourceTexts } from "../src/locale-texts.ts";

const base: Json = {
  state: { title: "状態の文字は訳さない" },
  data: { items: { request: { title: "取得の文字も訳さない" } } },
  navigation: { title: "カート" },
  body: {
    type: "column",
    children: [
      { type: "text", id: "head", props: { text: "カート" } },
      { type: "text", props: { text: "合計 ${state.total} 円" } },
      { type: "text", props: { text: "${data.items.value.name}" } },
      { type: "text", props: { text: "123" } },
      { type: "button", props: { label: "注文する" }, onTap: [{ type: "toast", message: "注文しました" }] },
      { type: "textField", props: { placeholder: "クーポン 🎟️", bind: "state.code" } },
    ],
  },
};

test("訳す文言を集める（式だけ・数字だけ・state・data は除く。同じ文は 1 つ）", () => {
  assert.deepEqual(sourceTexts(base), ["カート", "合計 ${state.total} 円", "注文する", "注文しました", "クーポン 🎟️"]);
  assert.equal(isTranslatable("${a}"), false);
  assert.equal(isTranslatable("  "), false);
  assert.equal(isTranslatable("@color/primary"), false);
  assert.equal(isTranslatable("か\u3099"), true);
  assert.equal(isTranslatable("❤️"), false);
});

test("訳を当てた言語の版を作り、そこから訳の表を読み直す（往復）", () => {
  const table = new Map([["カート", "Cart"], ["注文する", "Order"], ["合計 ${state.total} 円", "Total ${state.total} yen"]]);
  const localized = localizedDocument(base, table) as { navigation: { title: string }; body: { children: Array<{ props: Record<string, string> }> } };
  assert.equal(localized.navigation.title, "Cart");
  assert.equal(localized.body.children[0]?.props.text, "Cart");
  assert.equal(localized.body.children[4]?.props.label, "Order");
  // 訳の無い文言は原文のまま。元の画面は変えない。
  assert.equal(localized.body.children[5]?.props.placeholder, "クーポン 🎟️");
  assert.equal((base as { navigation: { title: string } }).navigation.title, "カート");
  assert.deepEqual([...readTranslations(base, localized)].sort(), [...table].sort());
  assert.equal(readTranslations(base, null).size, 0);
});

test("元の画面を組み替えた後は、部品の種類か id が変わった所を訳にしない", () => {
  const localized = localizedDocument(base, new Map([["カート", "Cart"], ["注文する", "Order"]]));
  const changed = structuredClone(base) as { body: { children: Json[] } };
  // 先頭に部品を足すと、後ろの部品の場所が 1 つずれる。
  changed.body.children.unshift({ type: "image", props: { src: "x" } });
  const table = readTranslations(changed, localized);
  // バーのタイトルは同じ場所なので読める。ずれた本文の文字は読まない（種類が違う）。
  assert.equal(table.get("カート"), "Cart");
  assert.equal(table.has("注文する"), false);
});

test("訳で式を消した・変えたら知らせる", () => {
  assert.equal(expressionMismatch("合計 ${n} 円", "Total ${n} yen"), null);
  assert.deepEqual(expressionMismatch("合計 ${n} 円", "Total yen"), { missing: ["${n}"], extra: [] });
  assert.deepEqual(expressionMismatch("a", "${x}"), { missing: [], extra: ["${x}"] });
});

test("言語の名前", () => {
  assert.equal(localeLabel("en"), "英語（en）");
  assert.equal(localeLabel("sw"), "sw");
});

test("リリースの札の名前と候補の順（画面の後、テストの前）", async () => {
  const { entryLabel, releaseCandidates } = await import("../src/release.ts");
  assert.equal(entryLabel({ kind: "locale", name: "home@en" }), "画面「home」の英語（en）の版");
  const s = (name: string) => ({ name, draftHash: "a", publishedHash: null, updatedAt: "" });
  assert.deepEqual(releaseCandidates([s("home")], null, [], [], [], [s("home")], [s("home@en")]).map((c) => [c.kind, c.name]), [["screen", "home"], ["locale", "home@en"], ["tests", "home"]]);
});
