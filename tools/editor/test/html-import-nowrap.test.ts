// 折り返さない文字（white-space: nowrap・pre）の写し方。実在のページを一括で取り込んで、ボタン・タブ・カウントダウンの数字のような
// 1 行の短い文字が、端末・プレビューで 1 字ずつ縦に折り返して下の行を押し下げていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, style: Record<string, string>, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x: 20, width: 40, height: 20, style: { "font-size": "16px", ...style }, ...extra });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function textProps(t: SnapshotBox): JsonObject {
  const { document } = htmlToDocument(body([t]));
  const found: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (o.type === "text") found.push((o.props ?? {}) as JsonObject);
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  assert.equal(found.length, 1, JSON.stringify(document));
  return found[0]!;
}

test("white-space: nowrap・pre の文字は 1 行に限る", () => {
  assert.equal(textProps(text("ログイン", { "white-space": "nowrap" })).maxLines, 1);
  assert.equal(textProps(text("00", { "white-space": "pre" })).maxLines, 1);
});

test("折り返す文字（normal・pre-wrap・pre-line）は行を限らない", () => {
  assert.equal(textProps(text("説明の文", {})).maxLines, undefined);
  assert.equal(textProps(text("説明の文", { "white-space": "pre-wrap" })).maxLines, undefined);
  assert.equal(textProps(text("説明の文", { "white-space": "pre-line" })).maxLines, undefined);
});

test("改行を含む pre の文字は行を数えられないので限らない。line-clamp の行数は上書きしない", () => {
  assert.equal(textProps(text("1 行目\n2 行目", { "white-space": "pre" }, { height: 40 })).maxLines, undefined);
  assert.equal(textProps(text("見出し", { "white-space": "nowrap", "-webkit-line-clamp": "2" })).maxLines, 2);
});
