import assert from "node:assert/strict";
import { test } from "node:test";

import type { Json } from "../src/json.ts";
import { inlineText, withInlineText } from "../src/inline-text.ts";

const doc: Json = {
  version: 1,
  body: {
    type: "column",
    children: [
      { type: "text", props: { text: "冬のセール 🎄" } },
      { type: "button", props: { title: "見る" } },
      { type: "text", props: { text: "${state.name} さん" } },
      { type: "text", props: { text: "a", spans: [{ text: "a" }] } },
      { type: "image", props: { url: "x" } },
    ],
  },
};

test("文字とボタンのただの文字だけ、その場で直せる", () => {
  assert.deepEqual(inlineText(doc, [{ slot: "children", index: 0 }]), { key: "text", value: "冬のセール 🎄" });
  assert.deepEqual(inlineText(doc, [{ slot: "children", index: 1 }]), { key: "title", value: "見る" });
  assert.equal(inlineText(doc, [{ slot: "children", index: 2 }]), null);
  assert.equal(inlineText(doc, [{ slot: "children", index: 3 }]), null);
  assert.equal(inlineText(doc, [{ slot: "children", index: 4 }]), null);
  assert.equal(inlineText(doc, []), null);
});

test("直した文書を作る。同じ文字・直せない部品は null", () => {
  const next = withInlineText(doc, [{ slot: "children", index: 0 }], "冬の大セール ❄️");
  assert.ok(next !== null);
  assert.deepEqual(inlineText(next, [{ slot: "children", index: 0 }]), { key: "text", value: "冬の大セール ❄️" });
  assert.equal(withInlineText(doc, [{ slot: "children", index: 0 }], "冬のセール 🎄"), null);
  assert.equal(withInlineText(doc, [{ slot: "children", index: 4 }], "x"), null);
});
