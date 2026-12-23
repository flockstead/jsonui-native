// 実在のページを一括で取り込んで見つけた、幅の写し方の規則を架空の箱で確かめる（ブラウザで描いた幅と、取り込んだ幅が合うか）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20, style: { "font-size": "16px" }, ...extra });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;

function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string") out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}

/** 記事の一覧の 1 枚: 左に幅 76 の台（真ん中に絵文字）、両端揃えで右に残りへ伸びる見出しの列（flex-grow: 1、台との間は 16）。 */
function card(thumbWidth: number): SnapshotBox {
  const thumb = box({ name: "div.thumb", x: 14, y: 0, width: thumbWidth, height: 76, style: { display: "flex", "justify-content": "center", "align-items": "center", "background-color": "rgb(255, 255, 255)" }, children: [text("📘", 14 + (thumbWidth - 40) / 2, 18, 40, { height: 40 })] });
  const title = box({ name: "div.title", x: 14 + thumbWidth + 16, y: 0, width: 362 - thumbWidth - 16, height: 76, style: { "flex-grow": "1" }, children: [text("雨の日に読む棚を作った話", 14 + thumbWidth + 16, 0, 362 - thumbWidth - 16, { tag: "h2", name: "h2" })] });
  return box({ tag: "article", name: "article.card", x: 14, width: 362, height: 76, style: { display: "flex", "justify-content": "space-between" }, children: [thumb, title] });
}

test("中身より広く描いた台（幅を決めた箱の真ん中のアイコン）は描いた幅を残し、隣の見出しを左へずらさない", () => {
  const { document } = htmlToDocument(body([box({ name: "div.list", height: 76, style: { "padding-left": "14px", "padding-right": "14px" }, children: [card(76)] })]));
  assert.deepEqual(validate(document), []);
  const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("📘"))!;
  const cells = (row.children as JsonObject[]).filter((k) => k.type !== "spacer");
  assert.equal(props(cells[0]).width, 76, JSON.stringify(row));
  assert.equal(props(cells[0]).alignment, "center", JSON.stringify(row));
  assert.equal(props(cells.at(-1)).width, "fill", JSON.stringify(row));
});

test("中身と同じ幅に描いた枠は今までどおり中身に合わせる（境目: 余りが 1.5px 以下なら中身なり）", () => {
  // 台の幅 = 絵文字の幅 40 + 余り。余り 1 は中身なり、余り 2 は描いた幅。
  const first = (width: number): unknown => {
    const { document } = htmlToDocument(body([box({ name: "div.list", height: 76, style: { "padding-left": "14px", "padding-right": "14px" }, children: [card(width)] })]));
    const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("📘"))!;
    return props((row.children as JsonObject[])[0]).width;
  };
  // 余り 1 の台は、隣の見出しが残りを取る（flex-grow）ので残りを取らない（#848。前は台も残りを取り、見出しと等分に広がっていた）。
  assert.notEqual(first(41), "fill");
  assert.equal(first(42), 42);
});

test("中身より広い枠でも、親の中身の幅いっぱいなら幅いっぱいのまま（描いた幅に固めない）", () => {
  const panel = box({ name: "div.panel", x: 0, y: 0, width: 390, height: 40, children: [text("短い", 0, 10, 40)] });
  const { document } = htmlToDocument(body([panel, text("下の文", 0, 50, 100)]));
  const short = nodes(document).find((n) => n.type !== "text" && JSON.stringify(n).includes("短い") && !JSON.stringify(n).includes("下の文"));
  assert.notEqual(props(short).width, 390, JSON.stringify(document));
});

test("縦に積む枠の中で枠より狭く描いた、幅いっぱいの文字を持つカード・ボタンは、描いた幅に決める（枠いっぱいに伸ばさない。#821）", () => {
  // 真ん中に寄せた縦並び（align-items: center）の中の、中身なりのカード。中の文字はカードの中身の幅いっぱい。
  const card = (x: number, width: number, extra: SnapshotBox["style"] = {}): SnapshotBox =>
    box({ name: "div.card", x, y: 20, width, height: 60, style: { display: "flex", "flex-direction": "column", "padding-left": "24px", "padding-right": "24px", "background-color": "rgb(34, 34, 34)", ...extra }, children: [text("今すぐ無料ではじめる😀", x + 24, 40, width - 48, { style: { "font-size": "16px", "flex-grow": "1" } })] });
  const column = (child: SnapshotBox): SnapshotBox => box({ name: "div.col", height: 100, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [child] });
  const widthOf = (child: SnapshotBox): unknown => {
    const { document } = htmlToDocument(body([column(child)]));
    assert.deepEqual(validate(document), []);
    return props(nodes(document).find((n) => props(n).background === "#222222")).width;
  };
  assert.equal(widthOf(card(37, 316)), 316);
  // 境目：中身の幅から 1.5px（丸めの許し）より狭ければ描いた幅、許しの内なら幅いっぱい（今までどおり）。
  assert.equal(widthOf(card(1, 388)), 388);
  assert.equal(widthOf(card(0.5, 389)), "fill");
  assert.equal(widthOf(card(0, 390)), "fill");
});
