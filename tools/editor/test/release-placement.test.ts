// 書いても効かない所のキー（src/release-placement.ts）。スキーマは通るが、両 OS で読み飛ばす・何もしない所。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkPlacement } from "../src/release-placement.ts";

const found = (document: unknown) => checkPlacement(document as Json).map((i) => `${i.path} ${i.message}`);
const tap = [{ type: "back" }];
const menu = [{ label: "削除", onTap: tap }];

test("menu は button・icon だけ。項目のある menu と一緒の onTap・onLongPress は走らない", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "x" }, menu },
        { type: "row", children: [], menu: [] },
        { type: "button", props: { title: "…" }, menu, onTap: tap, onLongPress: tap },
        { type: "icon", props: { name: "more" }, menu: [], onTap: tap },
        { type: "button", props: { title: "…" }, menu: null, onTap: tap },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/menu menu は button・icon だけに効く（text では読まない）",
    "/body/children/1/menu menu は button・icon だけに効く（row では読まない）",
    "/body/children/2/onTap 項目のある menu を持つ button の onTap は走らない（押すとメニューが開く）",
    "/body/children/2/onLongPress 項目のある menu を持つ button の onLongPress は走らない（押すとメニューが開く）",
  ]);
});

test("swipeActions は縦の list の template のルートだけ。部品の中身のルートには書けない", () => {
  const swipe = { trailing: [{ label: "削除", onTap: tap }] };
  const row = { type: "text", props: { text: "${item.name}" }, swipeActions: swipe };
  const doc = {
    components: { row: { body: { type: "text", props: { text: "x" }, swipeActions: swipe } } },
    body: {
      type: "column",
      children: [
        { type: "list", props: { items: "${data.a}" }, template: row },
        { type: "list", props: { items: "${data.a}", axis: "vertical" }, template: { type: "@component/row", args: {}, swipeActions: swipe } },
        { type: "list", props: { items: "${data.a}", axis: "${state.axis}" }, template: row },
        { type: "list", props: { items: "${data.a}", axis: "horizontal" }, template: row },
        { type: "grid", props: { items: "${data.a}" }, template: row },
        { type: "scroll", children: [row] },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/components/row/body/swipeActions 部品の中身のルートに swipeActions は書けない（読まない。部品を使うノードに書く）",
    "/body/children/3/template/swipeActions 横の list の行の swipeActions は何もしない（効くのは縦の list の template のルートだけ）",
    "/body/children/4/template/swipeActions grid の template の swipeActions は何もしない（効くのは縦の list の template のルートだけ）",
    "/body/children/5/children/0/swipeActions swipeActions は縦の list の template のルートでだけ効く（ここでは何もしない）",
  ]);
});

test("横の list・scroll の onRefresh と、部品を使うノードに書けないキー", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "list", props: { items: [], axis: "horizontal" }, template: { type: "text" }, onRefresh: tap },
        { type: "scroll", props: { axis: "horizontal" }, children: [], onRefresh: tap },
        { type: "scroll", children: [], onRefresh: tap },
        { type: "@component/card", args: { a: 1 }, id: "c", visible: true, props: { padding: 8 }, onTap: tap, expiresAt: "2026-01-01T00:00:00Z" },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/onRefresh 横の list の onRefresh は走らない（引っ張って更新は縦だけ）",
    "/body/children/1/onRefresh 横の scroll の onRefresh は走らない（引っ張って更新は縦だけ）",
    "/body/children/3/props 部品を使うノードに props は書けない（読まない。部品の中身に書くか、args で渡す）",
    "/body/children/3/onTap 部品を使うノードに onTap は書けない（読まない。部品の中身に書くか、args で渡す）",
    "/body/children/3/expiresAt 部品を使うノードに expiresAt は書けない（読まない。部品の中身に書くか、args で渡す）",
  ]);
});

test("締め切りのイベントは expiresAt と onExpire の組で書く", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "a" }, expiresAt: "${state.until}", onExpire: tap },
        { type: "text", props: { text: "b" }, expiresAt: "2026-12-31T00:00:00Z" },
        { type: "text", props: { text: "c" }, expiresAt: "2026-12-31T00:00:00Z", onExpire: [] },
        { type: "text", props: { text: "d" }, onExpire: tap },
        { type: "text", props: { text: "e" }, expiresAt: null, onExpire: [] },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/1/expiresAt expiresAt があるが onExpire が無い（締め切りに達しても何も起きない）",
    "/body/children/2/expiresAt expiresAt があるが onExpire が無い（締め切りに達しても何も起きない）",
    "/body/children/3/onExpire onExpire があるが expiresAt が無い（いつまでも走らない）",
  ]);
});

test("拡大できる image の onTap・onLongPress は走らない", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "image", props: { url: "https://example.com/a.png", zoomable: true }, onTap: tap, onLongPress: tap },
        { type: "image", props: { url: "https://example.com/a.png", zoomable: false }, onTap: tap },
        { type: "image", props: { url: "https://example.com/a.png" }, onTap: tap },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/onTap 拡大できる（zoomable）image の onTap は走らない（押す操作は拡大に使う）",
    "/body/children/0/onLongPress 拡大できる（zoomable）image の onLongPress は走らない（押す操作は拡大に使う）",
  ]);
});

test("progress の絵より小さい width・height は縮まない（円は 40×40、バーは高さ 4。#1538）", () => {
  const progress = (props: Record<string, unknown>) => ({ type: "progress", props });
  const doc = {
    body: {
      type: "column",
      children: [
        progress({ shape: "circle", width: 20, height: 20 }),
        progress({ shape: "circle", value: 0.6, height: 39 }),
        progress({ height: 2 }),
        // 効く・決められないもの：絵と同じか大きい枠・バーの幅・式の形と大きさ。
        progress({ shape: "circle", width: 40, height: 64 }),
        progress({ shape: "bar", width: 20, height: 4 }),
        progress({ shape: "${state.s}", width: 20 }),
        progress({ shape: "circle", width: "${state.w}" }),
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/props/width progress の円は 40×40 で描き、width: 20 で小さくしても縮まない（枠からはみ出して隣と重なる）",
    "/body/children/0/props/height progress の円は 40×40 で描き、height: 20 で小さくしても縮まない（枠からはみ出して隣と重なる）",
    "/body/children/1/props/height progress の円は 40×40 で描き、height: 39 で小さくしても縮まない（枠からはみ出して隣と重なる）",
    "/body/children/2/props/height progress のバーは高さ 4 で描き、height: 2 で小さくしても縮まない（枠からはみ出して隣と重なる）",
  ]);
});

test("reorder は見出しで区切らない縦の list だけ。items と bind は同じ配列、key が要り、行の onLongPress とは重なる", () => {
  const list = (props: object, row: object = {}) => ({ type: "list", props: { items: "${state.rows}", key: "id", reorder: { bind: "rows" }, ...props }, template: { type: "row", children: [], ...row } });
  const paths = (...children: unknown[]) => checkPlacement({ body: { type: "column", children } } as Json).map((i) => i.path.replace("/body/children/", ""));
  assert.deepEqual(paths(list({}), list({ items: "${ state.rows }" }), list({ reorder: null, axis: "horizontal" }), list({ axis: "${state.axis}" }), list({ items: "${state.tab == 'a' ? state.rows : []}" }), list({ section: "a..b" }), list({ items: "${state.a.rows}", reorder: { bind: "a.rows" } })), []);
  assert.deepEqual(paths(
    list({ axis: "horizontal" }),
    list({ section: "date" }),
    list({ items: "${state.others}" }),
    list({ items: "${data.rows.value}" }),
    list({ items: [1, 2] }),
    list({ key: null }),
    list({}, { onLongPress: tap }),
  ), [
    "0/props/reorder", "1/props/reorder", "2/props/reorder/bind", "3/props/reorder/bind", "4/props/reorder/bind", "5/props/reorder", "6/template/onLongPress",
  ]);
});
