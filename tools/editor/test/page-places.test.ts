import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { aimAt, placeOf, placesOf, splits, withAim } from "../src/page-places.ts";
import { HIDING_HEADER, underHeader, withoutHeader } from "../src/hiding-header.ts";
import { templateNode } from "../src/templates.ts";
import { addTarget, placeNew } from "../src/placing.ts";
import { nodeAt } from "../src/tree.ts";

const text = (words: string, more: JsonObject = {}): JsonObject => ({ type: "text", props: { text: words }, ...more });
const page = (...children: Json[]): JsonObject => ({ type: "scroll", props: { width: "fill", height: "fill" }, children: [{ type: "column", props: { spacing: 12, padding: { bottom: 24 }, width: "fill" }, children }] });
const child = (index: number) => ({ slot: "children", index });

test("本文の部品を上から順に、いちばん上・いちばん下と並べる", () => {
  assert.deepEqual(placesOf(page(text("見出し"), text("クーポン"), text("よくある質問"))).map((p) => [p.id, p.label]), [
    ["top", "いちばん上"],
    ["0/1", "テキスト「クーポン」"],
    ["0/2", "テキスト「よくある質問」"],
    ["bottom", "いちばん下"],
  ]);
  assert.deepEqual(placesOf(page(text("A"), text("同じ"), text("同じ"))).map((p) => p.label), ["いちばん上", "テキスト「同じ」（1 つ目）", "テキスト「同じ」（2 つ目）", "いちばん下"]);
  // スクロールしない画面・横の scroll では選べない。
  assert.deepEqual(placesOf({ type: "column", children: [text("A")] }), []);
  assert.deepEqual(placesOf({ type: "scroll", props: { axis: "horizontal" }, children: [text("A"), text("B")] }), []);
  assert.deepEqual(placesOf(page()).map((p) => p.id), ["top", "bottom"]);
});

test("途中の部品を行き先にすると、見た目を変えずに column を分けて名前を付ける", () => {
  const root = page(text("見出し"), text("ボタン"), text("クーポン"), text("質問"));
  const aimed = aimAt(root, "0/2");
  assert.deepEqual(aimed?.root, {
    type: "scroll",
    props: { width: "fill", height: "fill" },
    id: "page1",
    children: [
      { type: "column", props: { spacing: 12, width: "fill" }, children: [text("見出し"), text("ボタン")] },
      { type: "column", props: { spacing: 12, padding: { top: 12, bottom: 24 }, width: "fill" }, children: [text("クーポン"), text("質問")], id: "place1" },
    ],
  });
  assert.deepEqual(aimed.aim, { target: "page1", key: "place1" });
  // 前の部品の場所はそのまま、分けた後ろの部品は新しい column の中へ動く。
  assert.deepEqual(aimed.moved([child(0), child(1)]), [child(0), child(1)]);
  assert.deepEqual(aimed.moved([child(0), child(3)]), [child(1), child(1)]);
  for (const i of [0, 1, 2, 3]) assert.deepEqual(nodeAt(aimed.root, aimed.moved([child(0), child(i)])), nodeAt(root, [child(0), child(i)]));
  // もう一度選んでも、分け直さず同じ名前を使う。
  assert.equal(placeOf(aimed.root, { type: "scrollTo", ...aimed.aim }), "1");
  assert.deepEqual(aimAt(aimed.root, "1")?.root, aimed.root);
  // さらに手前で分けると、後ろの column の場所がずれる。
  const again = aimAt(aimed.root, "0/1");
  assert.deepEqual(again?.moved([child(1), child(0)]), [child(2), child(0)]);
  assert.equal(placeOf(again?.root as Json, { type: "scrollTo", target: "page1", key: "place1" }), "2");
});

test("数 1 つの余白・トークンの余白も引き継ぐ", () => {
  const root: JsonObject = { type: "scroll", children: [{ type: "column", props: { padding: "@space/m", spacing: "@space/s", width: "fill" }, children: [text("A"), text("B")] }] };
  const columns = aimAt(root, "0/1")?.root.children as JsonObject[];
  assert.deepEqual(columns.map((c) => (c.props as JsonObject).padding), [
    { top: "@space/m", start: "@space/m", end: "@space/m" },
    { top: "@space/s", bottom: "@space/m", start: "@space/m", end: "@space/m" },
  ]);
});

test("分けると見た目や動きが変わる column は分けない", () => {
  const column = { type: "column", props: { width: "fill" }, children: [] };
  assert.equal(splits(column), true);
  for (const props of [{}, { width: "fill", background: "#fff" }, { width: "fill", spacing: "${state.s}" }, { width: "fill", spacing: -8 }, { width: "fill", padding: "${state.p}" }, { width: "fill", height: 300 }]) assert.equal(splits({ ...column, props } as unknown as JsonObject), false, JSON.stringify(props));
  assert.equal(splits({ ...column, data: {} }), false);
  assert.equal(splits({ ...column, visible: "${state.a}" }), false);
  // 分けた側がまるごと消えることのある所では分けない。
  assert.deepEqual(placesOf(page(text("A", { visible: "${state.a}" }), text("B"), text("C", { visible: "${state.c}" }))).map((p) => p.id), ["top", "bottom"]);
});

test("いちばん上・いちばん下へは、scroll の名前だけを付ける", () => {
  const aimed = aimAt({ ...page(text("A", { id: "page1" })) }, "top");
  assert.equal(aimed?.root.id, "page2");
  assert.deepEqual(withAim({ type: "scrollTo", target: "x", key: "y", align: "center", animated: false }, { target: "page2", to: "top" }), { type: "scrollTo", target: "page2", animated: false, to: "top" });
  assert.deepEqual(withAim({ type: "scrollTo", target: "x", to: "top" }, { target: "page2", key: "place1" }), { type: "scrollTo", target: "page2", key: "place1" });
  assert.equal(aimAt(page(text("A")), "0/9"), null);
});

test("分けた後も、画面の最後に足す部品は最後の column に入る", () => {
  const root = aimAt(page(text("A"), text("B"), text("C")), "0/1")?.root as Json;
  assert.deepEqual(addTarget(root, []), { parent: [child(1)], slot: "children", index: 2 });
});

test("消えた行き先の名前は使い回さない", () => {
  const link = (key: string): JsonObject => ({ type: "button", props: { title: "行く" }, onTap: { type: "scrollTo", target: "page1", key } });
  const root = page(link("place1"), text("A"), text("B"));
  assert.deepEqual(aimAt({ ...root, id: "page1" }, "0/1")?.aim, { target: "page1", key: "place2" });
  // 上の帯のボタンが指している名前も避ける。
  assert.deepEqual(aimAt(page(text("A"), text("B")), "0/1", { navigation: { actions: [link("place1")] } })?.aim, { target: "page2", key: "place2" });
});

test("消えた行き先と、開発する人が決めた場所を分ける", () => {
  const root = { ...page(text("A"), { type: "list", id: "numbers" }), id: "page1" };
  assert.equal(placeOf(root, { type: "scrollTo", target: "numbers", key: "3" }), "other");
  assert.equal(placeOf(root, { type: "scrollTo", target: "page1", key: "${state.at}" }), "other");
  assert.equal(placeOf(root, { type: "scrollTo", target: "page1", key: "gone" }), "missing");
  assert.equal(placeOf(root, { type: "scrollTo", target: "gone", to: "top" }), "missing");
});

test("場所を取らない panel は行き先にせず、その後ろで分けない", () => {
  const panel: JsonObject = { type: "panel", props: { bind: "open" }, children: [] };
  assert.deepEqual(placesOf(page(panel, text("A"), text("B"))).map((p) => p.id), ["top", "0/2", "bottom"]);
});

test("出たときの動きを持つ部品のある column・今いる区切りを読む画面は分けない", () => {
  assert.deepEqual(placesOf(page(text("A"), text("B", { onAppear: { type: "track", name: "x" } }))).map((p) => p.id), ["top", "bottom"]);
  const spy: JsonObject = { type: "scroll", props: { scrollState: "at" }, children: [text("${state.at.section}"), { type: "column", id: "menu", props: { width: "fill" }, children: [text("A"), text("B")] }, text("名前なし"), text("C", { id: "c" })] };
  assert.deepEqual(placesOf(spy).map((p) => p.id), ["top", "3", "bottom"]);
});

test("隠れるヘッダーを後から付けても、行き先はそのまま届く。消すと元に戻る", () => {
  const before = aimAt(page(text("見出し"), text("A"), text("B")), "0/2")?.root as JsonObject;
  const headed = underHeader(before, templateNode(HIDING_HEADER) as JsonObject)?.root as JsonObject;
  assert.equal(placesOf(headed).find((p) => p.id === placeOf(headed, { type: "scrollTo", target: "page1", key: "place1" }))?.label, "テキスト「B」");
  assert.deepEqual(withoutHeader(headed), before);
  // 画面の最後に足す部品は、最後の column に入る。
  const drop = addTarget(headed, []);
  assert.deepEqual(drop && nodeAt(headed, drop.parent)?.id, "place1");
});

test("隠れるヘッダーの付いた画面でも行き先を選べる", () => {
  const plain = page(text("見出し"), text("A"), text("B"));
  const headed = underHeader(plain, templateNode(HIDING_HEADER) as JsonObject)?.root as JsonObject;
  assert.deepEqual(placesOf(headed).map((p) => p.label), ["いちばん上", "テキスト「A」", "テキスト「B」", "いちばん下"]);
  const aimed = aimAt(headed, "1/2");
  const inside = (i: number) => [child(0), child(0), child(0), child(i)];
  for (const i of [0, 1, 2]) assert.deepEqual(nodeAt(aimed?.root as Json, aimed?.moved(inside(i)) ?? []), nodeAt(headed, inside(i)));
  assert.equal(placeOf(aimed?.root as Json, { type: "scrollTo", ...aimed?.aim }), "2");
  // 上の帯やヘッダーの場所は動かない。
  assert.deepEqual(aimed?.moved([child(1)]), [child(1)]);
});

test("読み込みの中の本文でも、場所をたどれる", () => {
  const root: JsonObject = { type: "async", source: "x", content: page(text("A"), text("B")) };
  const aimed = aimAt(root, "0/1");
  assert.deepEqual(aimed?.moved([{ slot: "content" }, child(0), child(1)]), [{ slot: "content" }, child(1), child(0)]);
});

test("テンプレを置いた後に続けて足す部品は、テンプレの中でなく後ろに置く", () => {
  const plain = page(text("見出し"));
  const put = (root: Json, type: string) => placeNew(root, addTarget(root, []) as NonNullable<ReturnType<typeof addTarget>>, type, []);
  const faq = put(plain, "template:faq");
  assert.deepEqual(addTarget(faq?.root as Json, faq?.path ?? [], "template:faq"), { parent: [child(0)], slot: "children", index: 2 });
  // 選び直した後は、今までどおり選んだまとまりの中に足す。
  assert.deepEqual(addTarget(faq?.root as Json, faq?.path ?? [])?.parent, faq?.path);
  // カードは中に足していく。
  const card = put(plain, "template:card");
  assert.deepEqual(addTarget(card?.root as Json, card?.path ?? [], "template:card"), addTarget(card?.root as Json, card?.path ?? []));
  // 枠の付いたテンプレでも、カードのほかは後ろ（余白の箱ごと、その次）。
  const coupon = put(plain, "template:couponCode");
  assert.deepEqual(addTarget(coupon?.root as Json, coupon?.path ?? [], "template:couponCode"), { parent: [child(0)], slot: "children", index: 2 });
  // 隠れるヘッダーの次は、本文の最後。
  const headed = put(plain, HIDING_HEADER);
  assert.deepEqual(addTarget(headed?.root as Json, headed?.path ?? [], HIDING_HEADER), addTarget(headed?.root as Json, []));
});
