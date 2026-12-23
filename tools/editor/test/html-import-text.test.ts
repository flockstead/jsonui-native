// 実在のページを一括で取り込んで見つけた、文字の写し方の規則を架空の箱で確かめる（ブラウザで描いた形と、取り込んだ形が合うか）。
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

test("1 行で「…」に省略する文字は 1 行に限り、描いた幅に決める（端末で全文に伸びて隣を押し出さない）", () => {
  const name = text("とても長い名前のアカウント｜説明の続きがまだある", 16, 0, 280, { style: { "font-size": "14px", "text-overflow": "ellipsis", "overflow-x": "hidden" } });
  const date = text("5日前", 306, 0, 40, { style: { "font-size": "12px" } });
  const row = box({ name: "div.meta", height: 20, style: { display: "flex", "column-gap": "10px", "padding-left": "16px", "padding-right": "16px" }, children: [name, date] });
  const { document } = htmlToDocument(body([row]));
  assert.deepEqual(validate(document), []);
  const long = nodes(document).find((n) => n.type === "text" && String(props(n).text).startsWith("とても長い"))!;
  assert.equal(props(long).maxLines, 1, JSON.stringify(document));
  assert.equal(props(long).width, 280, JSON.stringify(document));
});

test("line-clamp のある文字は、省略があってもその行数のまま（1 行に縮めない）", () => {
  const title = text("見出しが 2 行まで出て、あとは省略される", 0, 0, 390, { height: 40, style: { "font-size": "16px", "text-overflow": "ellipsis", "-webkit-line-clamp": "2" } });
  const { document } = htmlToDocument(body([title]));
  const node = nodes(document).find((n) => n.type === "text")!;
  assert.equal(props(node).maxLines, 2);
});
