import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { Json } from "../src/json.ts";
import { checkLayout } from "../src/release-layout.ts";

const found = (document: unknown) => checkLayout(document as Json).map((i) => i.path);
const screen = (body: unknown) => ({ version: 1, body });
const text = { type: "text", props: { text: "新着" } };
const hscroll = { type: "scroll", props: { axis: "horizontal" }, children: [{ type: "row", props: { spacing: 8 }, children: [text] }] };

test("高さの無い row の子が横の scroll だけなら見つける（#1336 の形）", () => {
  assert.deepEqual(found(screen({ type: "column", children: [{ type: "row", props: { width: "fill" }, children: [hscroll] }] })), ["/body/children/0"]);
});

test("合わせる子だけ（pager・list・height: fill）なら見つけ、panel は数えない", () => {
  const pager = { type: "pager", children: [text] };
  const list = { type: "list", props: { items: "${data.items}" }, template: text };
  const fill = { type: "column", props: { height: "fill" }, children: [text] };
  const panel = { type: "panel", children: [text] };
  assert.deepEqual(found(screen({ type: "row", children: [pager, list, fill, panel] })), ["/body"]);
});

test("高さを決める子が 1 つでもあれば、row か子に大きさがあれば、見つけない", () => {
  assert.deepEqual(found(screen({ type: "row", children: [hscroll, text] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { height: 44 }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { height: "fill" }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { aspectRatio: 3 }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { style: "chips" }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ ...hscroll, props: { axis: "horizontal", height: 44 } }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ ...hscroll, props: { axis: "horizontal", style: "chips" } }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "pager", props: { aspectRatio: 1.5 }, children: [text] }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "panel", children: [text] }] })), []);
  assert.deepEqual(found(screen({ type: "column", children: [hscroll] })), []);
});

test("null の height・aspectRatio・style は書かないのと同じ", () => {
  assert.deepEqual(found(screen({ type: "row", props: { height: null, aspectRatio: null, style: null }, children: [{ ...hscroll, props: { axis: "horizontal", height: null } }] })), ["/body"]);
});

test("list の template・async の中の row も見る", () => {
  const row = { type: "row", children: [hscroll] };
  assert.deepEqual(found(screen({ type: "list", props: { items: "${data.items}" }, template: row })), ["/body/template"]);
  assert.deepEqual(found(screen({ type: "async", props: { source: "items" }, content: row })), ["/body/content"]);
});

test("見本の画面には、この置き方が無い", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const at = join(dir, name);
      if (statSync(at).isDirectory()) walk(at);
      else if (name.endsWith(".json")) files.push(at);
    }
  };
  walk(new URL("../samples", import.meta.url).pathname);
  const hits = files.flatMap((file) => found(JSON.parse(readFileSync(file, "utf8"))).map((path) => `${file}${path}`));
  assert.deepEqual(hits, []);
});

const badge = (offset: unknown) => ({ type: "text", props: { text: "1", width: 32, height: 32, offset } });
const photo = { type: "image", props: { src: "https://example.com/a.png", aspectRatio: 1 } };
const overlay = (alignment: unknown, offset: unknown, extra: Record<string, unknown> = {}) =>
  screen({ type: "stack", props: { ...(alignment === undefined ? {} : { alignment }), ...extra }, children: [photo, badge(offset)] });
const messages = (document: unknown) => checkLayout(document as Json).map((i) => i.message);
const first = (document: unknown): string => messages(document)[0] ?? "";

test("角に寄せた札の offset が片方は外・片方は内なら見つける（#1523 の番号の札の形）", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: -6 })), ["/body/children/1/props/offset"]);
  assert.match(first(overlay("bottomStart", { x: -6, y: -6 })), /横は親の外へ、縦は内へ/);
  assert.match(first(overlay("topEnd", { x: -4, y: -4 })), /縦は親の外へ、横は内へ/);
  // 書いていない alignment は topStart。
  assert.deepEqual(found(overlay(undefined, { x: -6, y: 6 })), ["/body/children/1/props/offset"]);
});

test("両方内・両方外・片方 0・中央に寄せた向きは見つけない", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: 6, y: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: 6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: 0, y: -6 })), []);
  assert.deepEqual(found(overlay("bottom", { x: -6, y: -6 })), []);
  assert.deepEqual(found(overlay("start", { x: -6, y: 6 })), []);
  assert.deepEqual(found(overlay("center", { x: -6, y: 6 })), []);
});

test("角丸・ぼかしのある stack の子を外へずらすと切れるので見つけ、内へなら見つけない", () => {
  assert.deepEqual(found(overlay("topEnd", { x: 6, y: -6 }, { cornerRadius: 12 })), ["/body/children/1/props/offset"]);
  assert.match(first(overlay("topEnd", { x: 6 }, { blur: 4 })), /切り抜く/);
  assert.deepEqual(found(overlay("topEnd", { x: -6, y: 6 }, { cornerRadius: 12 })), []);
  assert.deepEqual(found(overlay("center", { x: 6, y: 6 }, { cornerRadius: 12 })), []);
  assert.deepEqual(found(overlay("topEnd", { x: 6, y: -6 })), []);
});

test("式・名前付きのスタイル・部品を使う子・知らない alignment は見ない", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: "${state.x}", y: -6 })), []);
  assert.deepEqual(found(overlay("${state.a}", { x: -6, y: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: -6 }, { style: "card" })), []);
  assert.deepEqual(found(overlay("middle", { x: -6, y: -6 })), []);
  const usesStyle = screen({ type: "stack", props: { alignment: "bottomStart" }, children: [photo, { type: "text", props: { text: "1", style: "rank", offset: { x: -6, y: -6 } } }] });
  assert.deepEqual(found(usesStyle), []);
  const component = screen({ type: "stack", props: { alignment: "bottomStart" }, children: [photo, { type: "@component/rank", args: {} }] });
  assert.deepEqual(found(component), []);
});
