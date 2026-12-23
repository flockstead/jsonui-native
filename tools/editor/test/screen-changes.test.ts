import assert from "node:assert/strict";
import { test } from "node:test";

import type { Json } from "../src/json.ts";
import { screenChanges, shownChanges } from "../src/screen-changes.ts";

const text = (value: string): Json => ({ type: "text", props: { text: value } });
const screen = (title: string, children: Json[]): Json => ({ version: 1, navigation: { title }, body: { type: "column", children } });

test("前の公開から変わった所を、足した・消した・変えたの文にする", () => {
  const before = screen("冬のセール", [text("冬のセール 🎄"), { type: "image", props: { url: "https://cdn.example.test/a.jpg" } }, text("送料無料")]);
  const after = screen("冬の大セール", [text("冬の大セール 🎄"), { type: "image", props: { url: "https://cdn.example.test/a.jpg" } }, { type: "button", props: { label: "見る" } }]);
  assert.deepEqual(
    screenChanges(before, after).map((c) => c.text),
    ["画面の見出し: 「冬のセール」 → 「冬の大セール」", "変えた: テキスト「冬のセール 🎄」 → テキスト「冬の大セール 🎄」", "消した: テキスト「送料無料」", "足した: ボタン「見る」"],
  );
});

test("同じなら空。部品が同じで見えない所だけ変わったら、その 1 文", () => {
  const a = screen("ホーム", [text("a")]);
  assert.deepEqual(screenChanges(a, a), []);
  const b = { ...(a as object), data: { list: { endpoint: "store.products" } } } as Json;
  assert.deepEqual(screenChanges(a, b).map((c) => c.kind), ["changed"]);
});

test("途中に足しても、後ろの部品を変えたとは数えない", () => {
  const before = screen("t", [text("1"), text("2"), text("3")]);
  const after = screen("t", [text("1"), { type: "image", props: {} }, text("2"), text("3")]);
  assert.deepEqual(screenChanges(before, after).map((c) => c.kind), ["added"]);
});

test("多いときは「ほか N か所」にまとめる", () => {
  const changes = Array.from({ length: 12 }, (_, i) => ({ kind: "added" as const, text: `足した: ${i}` }));
  const shown = shownChanges(changes);
  assert.equal(shown.length, 8);
  assert.equal(shown[7], "ほか 5 か所");
  assert.deepEqual(shownChanges(changes.slice(0, 8)).length, 8);
});
