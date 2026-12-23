import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { countRows, EMPTY_TABLE, localizedOf, pointerOf, readTable, rowsOf, seedTable, withTranslation, type TranslateResource } from "../src/translate.ts";

const screen = (head: string): TranslateResource => ({
  base: "cart",
  kind: "screen",
  document: {
    navigation: { title: "カート ❤️" },
    body: {
      type: "column",
      children: [
        { type: "text", id: "head", props: { text: head } },
        { type: "text", props: { text: "カート ❤️" } },
        { type: "button", props: { label: "注文する" } },
      ],
    },
  },
});

const text = (document: Json, ...path: Array<string | number>): unknown => path.reduce<unknown>((value, step) => (value as Record<string | number, unknown>)?.[step], document);

test("訳がない・済み・古いを見分ける（同じ原文は 1 行）", () => {
  const before = screen("か\u3099いこく");
  let table = withTranslation(EMPTY_TABLE, before, "カート ❤️", "Cart ❤️");
  table = withTranslation(table, before, "か\u3099いこく", "Overseas");
  assert.deepEqual(rowsOf(before, table).map((row) => [row.source, row.status, row.pointers.length]), [
    ["カート ❤️", "done", 2],
    ["か\u3099いこく", "done", 1],
    ["注文する", "untranslated", 1],
  ]);
  // 元の文を変えると、その行は古い（前の訳と前の原文を出す）。
  const after = screen("海外へ送る");
  const rows = rowsOf(after, table);
  assert.deepEqual(rows.map((row) => [row.source, row.status, row.text, row.previous]), [
    ["カート ❤️", "done", "Cart ❤️", undefined],
    ["海外へ送る", "stale", "Overseas", "か\u3099いこく"],
    ["注文する", "untranslated", "", undefined],
  ]);
  assert.deepEqual(countRows(rows), { total: 3, untranslated: 1, stale: 1 });
  // 訳し直すと済みになる。
  assert.equal(rowsOf(after, withTranslation(table, after, "海外へ送る", "Ship abroad")).find((row) => row.source === "海外へ送る")?.status, "done");
});

test("言語の版は古い訳も当て、訳が 1 つも無ければ作らない", () => {
  const before = screen("か\u3099いこく");
  const table = withTranslation(EMPTY_TABLE, before, "か\u3099いこく", "Overseas");
  const localized = localizedOf(screen("海外へ送る"), table) as Json;
  assert.equal(text(localized, "body", "children", 0, "props", "text"), "Overseas");
  assert.equal(text(localized, "navigation", "title"), "カート ❤️");
  assert.equal(localizedOf(before, EMPTY_TABLE), null);
  // 元の文書は変えない。
  assert.equal(text(before.document, "body", "children", 0, "props", "text"), "か\u3099いこく");
});

test("部品が入れ替わった所の訳は使わず、消した文言の訳は次の保存で捨てる", () => {
  const before = screen("見出し");
  const table = withTranslation(EMPTY_TABLE, before, "見出し", "Heading");
  const moved: TranslateResource = { ...before, document: { body: { type: "column", children: [{ type: "button", props: { text: "見出し" } }] } } };
  assert.equal(rowsOf(moved, table)[0]?.status, "untranslated");
  const next = withTranslation(table, moved, "見出し", "");
  assert.equal(next.entries.cart, undefined);
});

test("同じ原文を後から足した所にも済んだ訳を当てる", () => {
  const before = screen("見出し");
  const table = withTranslation(EMPTY_TABLE, before, "注文する", "Order");
  const doc = structuredClone(before.document) as { body: { children: Json[] } };
  doc.body.children.push({ type: "button", props: { label: "注文する" } });
  const localized = localizedOf({ ...before, document: doc }, table) as Json;
  assert.equal(text(localized, "body", "children", 3, "props", "label"), "Order");
});

test("右の欄で作った言語の版から表を作る（表があれば触らない）", () => {
  const before = screen("見出し");
  const localized = structuredClone(before.document) as { body: { children: Array<{ props: Record<string, string> }> } };
  (localized.body.children[2] as { props: Record<string, string> }).props.label = "Order";
  const seeded = seedTable(EMPTY_TABLE, before, localized as unknown as Json);
  assert.deepEqual(seeded.entries.cart, { "/body/children/2/props/label": { source: "注文する", text: "Order", owner: "button#" } });
  assert.equal(seedTable(seeded, before, null), seeded);
  assert.equal(seedTable(seeded, before, localized as unknown as Json), seeded);
});

test("表の読み込みは形の違う所を捨て、場所の名前は JSON Pointer", () => {
  assert.deepEqual(readTable({ version: 1, entries: { a: { "/x": { source: "s", text: "t" }, "/y": { source: 1 } }, b: [] } }), { version: 1, entries: { a: { "/x": { source: "s", text: "t" } } } });
  assert.deepEqual(readTable(null), EMPTY_TABLE);
  assert.equal(pointerOf(["a/b", "c~d", 0]), "/a~1b/c~0d/0");
});

test("言語の版を作り直す候補と、表を保存するか", async () => {
  const { localePlan, shouldSaveTable } = await import("../src/translate.ts");
  const cart = screen("見出し");
  const other: TranslateResource = { base: "_app.shop", kind: "app", document: { tabs: [{ id: "home", label: "ホーム", icon: "house", route: "cart" }] } };
  const table = withTranslation(EMPTY_TABLE, cart, "注文する", "Order");
  assert.deepEqual(localePlan([cart, other], table).map((item) => item.base), ["cart"]);
  assert.deepEqual(localePlan([cart, other], table, "_app.shop"), []);
  assert.equal(shouldSaveTable(EMPTY_TABLE, null, "h"), false);
  assert.equal(shouldSaveTable(table, null, "h"), true);
  assert.equal(shouldSaveTable(table, "h", "h"), false);
  assert.equal(shouldSaveTable(EMPTY_TABLE, "h", "g"), true);
});
