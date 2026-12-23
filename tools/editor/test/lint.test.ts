import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { lintDocument } from "../src/lint.ts";

const list = (padding: Json, rowPadding: Json, props: Record<string, Json> = {}): Json => ({
  body: {
    type: "column",
    props: { padding },
    children: [{ type: "list", props: { items: "${state.items}", ...props }, template: { type: "text", props: { text: "行", padding: rowPadding } } }],
  },
});

test("余白の重なり: 外側と行の両方に左右の余白があれば知らせる", () => {
  assert.deepEqual(lintDocument(list(16, 16)).map((w) => w.path), ["/body/children/0/template"]);
  assert.equal(lintDocument(list({ horizontal: 16 }, { start: 8 })).length, 1);
  assert.equal(lintDocument(list("@spacing/md", { end: "@spacing/sm" })).length, 1);
  // 深い所の一覧も、上のどこかに左右の余白があれば知らせる。
  const deep = { body: { type: "column", props: { padding: 16 }, children: [{ type: "stack", children: [(list(0, 16) as { body: Json }).body] }] } };
  assert.deepEqual(lintDocument(deep).map((w) => w.path), ["/body/children/0/children/0/children/0/template"]);
});

test("余白の重なり: 片方だけ・上下だけ・0・横の一覧は知らせない", () => {
  assert.equal(lintDocument(list(0, 16)).length, 0);
  assert.equal(lintDocument(list(16, 0)).length, 0);
  assert.equal(lintDocument(list({ vertical: 16 }, { horizontal: 16 })).length, 0);
  assert.equal(lintDocument(list(16, { top: 8, bottom: 8 })).length, 0);
  assert.equal(lintDocument(list(16, "0")).length, 0);
  assert.equal(lintDocument(list(16, 16, { axis: "horizontal" })).length, 0);
  // 背景のある行（カード）の内側の余白は字下げではない。
  const card: Json = {
    body: { type: "column", props: { padding: 16 }, children: [{ type: "list", props: { items: "${state.items}" }, template: { type: "text", props: { text: "行", padding: 12, background: "@color/surface" } } }] },
  };
  assert.equal(lintDocument(card).length, 0);
});

const pair = (a: Json, b: Json, type = "row", aTransition = true): Json => ({
  type,
  children: [
    { type: "icon", visible: a, props: { name: "plus" }, ...(aTransition ? { transition: "fade" } : {}) },
    { type: "icon", visible: b, props: { name: "checkmark" } },
  ],
});

test("反対の条件の出し入れ: column・row に並べて transition があれば知らせる（ノード単体の JSON も）", () => {
  assert.deepEqual(lintDocument(pair("${state.saved}", "${!state.saved}")).map((w) => w.path), ["/children/1"]);
  assert.equal(lintDocument(pair("${ !state.saved }", "${state.saved}", "column")).length, 1);
  assert.equal(lintDocument(pair("${!(state.saved)}", "${(state.saved)}")).length, 1);
  assert.equal(lintDocument(pair("${!(state.a && state.b)}", "${state.a && state.b}")).length, 1);
  // 日本語の名前・絵文字の入ったパスでも同じに読む。
  assert.equal(lintDocument(pair("${state.保存済み❤️}", "${!state.保存済み❤️}")).length, 1);
});

test("反対の条件の出し入れ: stack・transition なし・反対でない条件・式でない値は知らせない", () => {
  assert.equal(lintDocument(pair("${state.saved}", "${!state.saved}", "stack")).length, 0);
  assert.equal(lintDocument(pair("${state.saved}", "${!state.saved}", "row", false)).length, 0);
  assert.equal(lintDocument(pair("${state.a}", "${!state.b}")).length, 0);
  assert.equal(lintDocument(pair("${!state.a && state.b}", "${state.a && state.b}")).length, 0);
  assert.equal(lintDocument(pair("${state.a != 1}", "${state.a}")).length, 0);
  assert.equal(lintDocument(pair(true, false)).length, 0);
  assert.equal(lintDocument(pair("${(state.a) && (state.b)}", "${!(state.a) && (state.b)}")).length, 0);
});

const paths = (document: Json) => lintDocument(document).map((w) => w.path);
const screen = (...children: Json[]): Json => ({ body: { type: "column", children } });

test("大きさの決まらない画像: 幅か高さが決まらなければ知らせる", () => {
  assert.deepEqual(paths(screen({ type: "image", props: { url: "https://example.com/a.png" } })), ["/body/children/0"]);
  assert.match(lintDocument(screen({ type: "image", props: { width: "fill" } }))[0]?.message ?? "", /高さ/);
  assert.match(lintDocument(screen({ type: "image", props: { height: 120 } }))[0]?.message ?? "", /幅/);
  // 日本語・絵文字の代わりの文字があっても、大きさの判定だけで決める。
  assert.equal(lintDocument(screen({ type: "image", props: { accessibilityLabel: "猫の写真❤️", url: "x" } })).length, 1);
});

test("大きさの決まらない画像: 幅と高さ・aspectRatio・名前付きのスタイルがあれば知らせない", () => {
  assert.equal(lintDocument(screen({ type: "image", props: { width: "fill", height: 120 } })).length, 0);
  assert.equal(lintDocument(screen({ type: "image", props: { width: 0, height: 0 } })).length, 0);
  assert.equal(lintDocument(screen({ type: "image", props: { aspectRatio: 1.5 } })).length, 0);
  assert.equal(lintDocument(screen({ type: "image", props: { width: "${state.w}", height: "${state.h}" } })).length, 0);
  assert.equal(lintDocument(screen({ type: "image", props: { style: "thumbnail" } })).length, 0);
  // 書いてあっても null は書いていないのと同じ。
  assert.equal(lintDocument(screen({ type: "image", props: { width: 40, height: null } })).length, 1);
});

test("残りを取る子の transition: column・row の中の spacer・scroll・list・fill に付けたら知らせる", () => {
  const list = { type: "list", transition: "fade", props: { items: "${state.items}" }, template: { type: "text" } };
  assert.deepEqual(paths(screen(list)), ["/body/children/0"]);
  assert.equal(lintDocument(screen({ type: "spacer", transition: "fade" })).length, 1);
  assert.equal(lintDocument(screen({ type: "scroll", transition: "slide", children: [] })).length, 1);
  assert.equal(lintDocument(screen({ type: "text", transition: "fade", props: { height: "fill" } })).length, 1);
  assert.equal(lintDocument({ type: "row", children: [{ type: "text", transition: "fade", props: { width: "fill" } }] }).length, 1);
});

test("残りを取る子の transition: 数の大きさ・別の軸の fill・stack の中・transition なしは知らせない", () => {
  assert.equal(lintDocument(screen({ type: "list", transition: "fade", props: { items: "${state.items}", height: 200 }, template: { type: "text" } })).length, 0);
  assert.equal(lintDocument(screen({ type: "text", transition: "fade", props: { width: "fill" } })).length, 0);
  assert.equal(lintDocument({ type: "stack", children: [{ type: "spacer", transition: "fade" }] }).length, 0);
  assert.equal(lintDocument(screen({ type: "spacer" })).length, 0);
  assert.equal(lintDocument(screen({ type: "text", transition: "fade" })).length, 0);
});

const inScroll = (axis: string, child: Json): Json => ({ body: { type: "scroll", props: { axis }, children: [{ type: "column", children: [child] }] } });

test("同じ向きのスクロールの入れ子: 横の scroll の中の pager・横の list を知らせる", () => {
  assert.deepEqual(paths(inScroll("horizontal", { type: "pager", children: [] })), ["/body/children/0/children/0"]);
  assert.equal(lintDocument(inScroll("horizontal", { type: "list", props: { axis: "horizontal", items: "${state.items}" }, template: { type: "text" } })).length, 1);
});

test("縦の scroll の中の縦の list・grid は知らせない（中身の高さで全部並べる。仕様 14.1 節）", () => {
  const list = { type: "list", props: { items: "${state.items}" }, template: { type: "text" } };
  assert.equal(lintDocument(inScroll("vertical", list)).length, 0);
  assert.equal(lintDocument(inScroll("vertical", { type: "grid", props: { items: "${state.items}" }, template: { type: "text" } })).length, 0);
  // axis を書かない scroll は縦。
  assert.equal(lintDocument({ body: { type: "scroll", children: [list] } }).length, 0);
});

test("同じ向きのスクロールの入れ子: 違う向き・動く向きの大きさを数で決めたもの・scroll の外は知らせない", () => {
  assert.equal(lintDocument(inScroll("vertical", { type: "list", props: { axis: "horizontal", items: "${state.items}" }, template: { type: "text" } })).length, 0);
  assert.equal(lintDocument(inScroll("vertical", { type: "pager", children: [] })).length, 0);
  assert.equal(lintDocument(inScroll("vertical", { type: "list", props: { items: "${state.items}", height: 110 }, template: { type: "text" } })).length, 0);
  assert.equal(lintDocument(inScroll("horizontal", { type: "pager", props: { width: 320 }, children: [] })).length, 0);
  assert.equal(lintDocument(screen({ type: "list", props: { items: "${state.items}" }, template: { type: "text" } })).length, 0);
  // 幅を式で決めた横の pager は、数か fill か分からないので知らせる。
  assert.equal(lintDocument(inScroll("horizontal", { type: "pager", props: { width: "${state.w}" }, children: [] })).length, 1);
});

const animated = (props: Record<string, Json>): Json => screen({ type: "text", props: { text: "あいう", animation: { duration: 200 }, ...props } });

test("Android で動かない animation: 文字の色・大きさ・グラデーション・fill を含む大きさの式を知らせる", () => {
  assert.match(lintDocument(animated({ color: "${state.on ? '#FF0000' : '#000000'}" }))[0]?.message ?? "", /color/);
  assert.match(lintDocument(animated({ fontSize: "${state.big ? 24 : 14}", fontWeight: "${state.w}" }))[0]?.message ?? "", /fontSize・fontWeight/);
  assert.match(lintDocument(animated({ background: { gradient: { colors: ["#000000", "${state.c}"] } } }))[0]?.message ?? "", /グラデーション/);
  assert.match(lintDocument(animated({ width: "${state.wide ? 'fill' : 80}" }))[0]?.message ?? "", /width/);
  assert.equal(lintDocument(animated({ color: "${state.c}", height: "${state.open ? 'fill' : 0}" })).length, 2);
});

test("Android で動かない animation: 数から数・式でない値・animation なしは知らせない", () => {
  assert.equal(lintDocument(animated({ width: "${state.wide ? 280 : 80}", opacity: "${state.o}", background: "${state.c}" })).length, 0);
  assert.equal(lintDocument(animated({ color: "#FF0000", fontSize: 14, width: "fill" })).length, 0);
  assert.equal(lintDocument(screen({ type: "text", props: { color: "${state.c}", width: "${state.on ? 'fill' : 80}" } })).length, 0);
});

test("読めない入力・空でも落ちない", () => {
  for (const input of [null, 1, "", [], {}, { body: null }, { body: { type: "column", children: [null, 1, { type: "row", children: "x" }] } }] as Json[]) {
    assert.deepEqual(lintDocument(input), []);
  }
});

/** わざと知らせの出る書き方を見せる見本（部品カタログで、見切れを見せる横スクロールの子）。 */
const INTENDED = new Set(["catalog-scroll.json/body/children/0/children/3/children/1/children/0/children/4"]);

test("見本の画面に知らせが出ない（出たら見本の書き方を見直す）", () => {
  const root = join(import.meta.dirname, "..", "samples");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".json")) {
        for (const w of lintDocument(JSON.parse(readFileSync(path, "utf8")) as Json)) {
          if (!INTENDED.has(`${entry.name}${w.path}`)) found.push(`${entry.name}${w.path}: ${w.message}`);
        }
      }
    }
  };
  walk(root);
  assert.deepEqual(found, []);
});

const scroller = (props: Record<string, Json>, child: Record<string, Json>): Json => ({
  body: { type: "column", children: [{ type: "scroll", props, children: [{ type: "stack", props: { width: 10, height: 10 } }, { type: "stack", props: child }] }] },
});

test("見切れる子: scroll の交わる向きの枠（padding の内側）より大きい子を知らせる", () => {
  assert.deepEqual(lintDocument(scroller({ axis: "horizontal", height: 150 }, { width: 100, height: 151 })).map((w) => w.path), ["/body/children/0/children/1"]);
  assert.equal(lintDocument(scroller({ width: 100 }, { width: 101 })).length, 1);
  // 余白の内側で比べる（150 - 8 - 8 = 134）。辺ごとの指定は vertical より勝つ。
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150, padding: 8 }, { height: 135 })).length, 1);
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150, padding: { vertical: 8, top: 0 } }, { height: 143 })).length, 1);
});

test("見切れる子: 枠ちょうど・小さい・長さが無い・式・スクロールの向きは知らせない", () => {
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150 }, { height: 150 })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150, padding: 8 }, { height: 134 })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "horizontal" }, { height: 500 })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: "fill" }, { height: 500 })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150 }, { height: "${state.h}" })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "horizontal", height: 150, padding: "@spacing/md" }, { height: 500 })).length, 0);
  assert.equal(lintDocument(scroller({ axis: "${state.axis}", width: 100, height: 100 }, { width: 500, height: 500 })).length, 0);
  // スクロールの向き（横の scroll の幅）は、はみ出してもスクロールで見せる。
  assert.equal(lintDocument(scroller({ axis: "horizontal", width: 100, height: 150 }, { width: 500, height: 10 })).length, 0);
});
