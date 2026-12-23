// 実在のページを一括で取り込んで見つけた、並ぶ順の規則を架空の箱で確かめる（文書の順と、描いて見える順が違うとき）。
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
const img = (x: number, extra: Partial<SnapshotBox> = {}): SnapshotBox => box({ tag: "img", name: "img", x, width: 96, height: 50, src: "https://example.com/thumb.png", ...extra });

/** 横並びの子の中身を、出した順に「画像」「見出し」で返す。 */
function order(document: JsonObject): string[] {
  const row = JSON.stringify(document);
  const found = (JSON.parse(row) as JsonObject).body as JsonObject;
  const rows: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "row" && JSON.stringify(o).includes("thumb.png") && JSON.stringify(o).includes("見出し")) rows.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(found);
  const last = rows.at(-1)!;
  return (last.children as JsonObject[]).filter((k) => k.type !== "spacer").map((k) => (JSON.stringify(k).includes("thumb.png") ? "画像" : "見出し"));
}

test("order で右へ回したサムネイルは、文書では先でも右に並べる", () => {
  const card = box({ name: "div.card", x: 20, width: 350, height: 50, style: { display: "flex", "justify-content": "space-between", "padding-left": "20px", "padding-right": "20px" }, children: [img(274, { style: { order: "2" } }), box({ name: "div.title", x: 20, width: 242, height: 50, children: [text("見出しの文", 20, 0, 242, { tag: "h3", name: "h3" })] })] });
  const { document } = htmlToDocument(body([card]));
  assert.deepEqual(validate(document), []);
  assert.deepEqual(order(document), ["見出し", "画像"]);
});

test("row-reverse の横並びも、描いて見える順（左から）に並べる", () => {
  const card = box({ name: "div.card", width: 390, height: 50, style: { display: "flex", "flex-direction": "row-reverse" }, children: [img(294), text("見出しの文", 0, 0, 280)] });
  const { document } = htmlToDocument(body([card]));
  assert.deepEqual(order(document), ["見出し", "画像"]);
});

test("文書の順と見える順が同じ横並びは、今までどおりの順", () => {
  const card = box({ name: "div.card", width: 390, height: 50, style: { display: "flex" }, children: [img(0), text("見出しの文", 106, 0, 280)] });
  const { document } = htmlToDocument(body([card]));
  assert.deepEqual(order(document), ["画像", "見出し"]);
});
