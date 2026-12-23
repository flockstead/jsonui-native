import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { clickTarget, firstChild, sibling } from "../src/select.ts";
import type { Path } from "../src/tree.ts";

const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const t = (text: string): JsonObject => ({ type: "text", props: { text } });
// column [ 見出し, row [ a, column [ b, c ] ], list(template: 行) ]
const root: JsonObject = { type: "column", children: [t("見出し ❤️"), { type: "row", children: [t("a"), { type: "column", children: [t("b"), t("が")] }] }, { type: "list", template: t("行") }] };

test("何も選んでいなければ、押した所を含む画面のすぐ下の部品を選ぶ", () => {
  assert.deepEqual(clickTarget(at(1, 1, 0), null, "click"), at(1));
  assert.deepEqual(clickTarget(at(0), null, "click"), at(0));
  assert.deepEqual(clickTarget([], null, "click"), []);
});

test("選んでいる部品と同じ深さで選ぶ（中を押しても選んだまま、兄弟は同じ深さ、外は共通の祖先まで戻る）", () => {
  assert.deepEqual(clickTarget(at(1, 1, 0), at(1, 1), "click"), at(1, 1));
  assert.deepEqual(clickTarget(at(1, 0), at(1, 1), "click"), at(1, 0));
  assert.deepEqual(clickTarget(at(1, 1, 1), at(1, 1, 0), "click"), at(1, 1, 1));
  assert.deepEqual(clickTarget(at(0), at(1, 1, 0), "click"), at(0));
  assert.deepEqual(clickTarget(at(2), at(1, 1, 0), "click"), at(2));
});

test("ダブルクリックで 1 つ内側へ、⌘ で いちばん内側へ", () => {
  assert.deepEqual(clickTarget(at(1, 1, 0), at(1), "enter"), at(1, 1));
  assert.deepEqual(clickTarget(at(1, 1, 0), at(1, 1), "enter"), at(1, 1, 0));
  // 選んでいる部品の外をダブルクリックしたら、ふつうに押したのと同じ。
  assert.deepEqual(clickTarget(at(0), at(1), "enter"), at(0));
  assert.deepEqual(clickTarget(at(1, 1, 0), null, "deep"), at(1, 1, 0));
});

test("Enter は最初の子、Tab は同じ親の中の次・前（端で回る）", () => {
  assert.deepEqual(firstChild(root, at(1)), at(1, 0));
  assert.deepEqual(firstChild(root, at(2)), [...at(2), { slot: "template" }]);
  assert.equal(firstChild(root, at(0)), null);
  assert.deepEqual(sibling(root, at(1, 0), 1), at(1, 1));
  assert.deepEqual(sibling(root, at(1, 1), 1), at(1, 0));
  assert.deepEqual(sibling(root, at(0), -1), at(2));
  assert.equal(sibling(root, [], 1), null);
  assert.equal(sibling(root, [...at(2), { slot: "template" }], 1), null);
  assert.equal(sibling(root, at(9), 1), null);
});

test("画面のすぐ下から押すと、画面いっぱいを包むだけの部品（ただ 1 つの子）を飛ばして中の区切りを選ぶ", () => {
  // 読み込み（async）→ スクロール → 縦に並べる → [見出し, 縦に並べる（バナー・写真）, 商品の段]
  const root: JsonObject = {
    type: "async",
    loading: { type: "text", props: { text: "読み込み中" } },
    content: {
      type: "scroll",
      children: [
        {
          type: "column",
          children: [
            { type: "text", props: { text: "見出し" } },
            { type: "column", children: [{ type: "button", props: { title: "バナー" } }, { type: "image" }] },
            { type: "row", children: [{ type: "text" }] },
          ],
        },
      ],
    },
  };
  const banner: Path = [{ slot: "content" }, { slot: "children", index: 0 }, { slot: "children", index: 1 }, { slot: "children", index: 0 }];
  const section = banner.slice(0, 3);
  assert.deepEqual(clickTarget(banner, null, "click", root), section);
  // 選んだ区切りの中を押すと、同じ深さ（区切りの並び）で選ぶ。ダブルクリックでバナーへ入る。
  assert.deepEqual(clickTarget(banner, section, "click", root), section);
  assert.deepEqual(clickTarget(banner, section, "enter", root), banner);
  // 木を渡さなければ今までどおり。
  assert.deepEqual(clickTarget(banner, null, "click"), banner.slice(0, 1));
  // 押した物そのものが包みの奥なら、そこで止まる。
  assert.deepEqual(clickTarget(banner.slice(0, 2), null, "click", root), banner.slice(0, 2));
});

test("画面のすぐ下に子が 2 つ以上あれば、飛ばさない", () => {
  const wide: JsonObject = { type: "column", children: [{ type: "column", children: [{ type: "text" }] }, { type: "text" }] };
  assert.deepEqual(clickTarget([{ slot: "children", index: 0 }, { slot: "children", index: 0 }], null, "click", wide), [{ slot: "children", index: 0 }]);
});

test("画面のすぐ下から押すと、押した所を含むいちばん外側の ◆ コンポーネントを選ぶ", () => {
  const root: JsonObject = {
    type: "scroll",
    children: [
      { type: "@component/storeHeader" },
      { type: "column", children: [{ type: "column", children: [{ type: "@component/promoBanner" }, { type: "image" }] }, { type: "text" }] },
    ],
  };
  const banner: Path = [{ slot: "children", index: 1 }, { slot: "children", index: 0 }, { slot: "children", index: 0 }];
  assert.deepEqual(clickTarget(banner, null, "click", root), banner);
  // コンポーネントでない所は、包みを飛ばした区切り（今の深さ）。
  assert.deepEqual(clickTarget([{ slot: "children", index: 1 }, { slot: "children", index: 1 }], null, "click", root), [{ slot: "children", index: 1 }]);
  // 何かを選んでいる間は、今までどおり今の深さで選ぶ。
  assert.deepEqual(clickTarget(banner, banner.slice(0, 2), "click", root), banner.slice(0, 2));
});

test("包みを飛ばすのは並べる・包む部品だけで、一覧の行のひな形の中へは入らない", () => {
  const root: JsonObject = { type: "column", children: [{ type: "list", template: { type: "row", children: [{ type: "column", children: [{ type: "text" }, { type: "text" }] }] } }] };
  const text: Path = [{ slot: "children", index: 0 }, { slot: "template" }, { slot: "children", index: 0 }, { slot: "children", index: 0 }];
  assert.deepEqual(clickTarget(text, null, "click", root), text.slice(0, 1));
});
