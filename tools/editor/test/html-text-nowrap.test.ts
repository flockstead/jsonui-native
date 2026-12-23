// ブロックの間の文字（#text）の折り返し（html-import.ts の text）。実在のページを一括で取り込んで、white-space: nowrap のボタン
// （アイコンと文字を並べた flex）の文字が、親の nowrap を継がずに端末・プレビューの字の幅で 2 行に折れていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 文字 `label` の text の props。 */
function textProps(document: unknown, label: string): JsonObject | undefined {
  let found: JsonObject | undefined;
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "text" && (o.props as JsonObject | undefined)?.text === label) found = o.props as JsonObject;
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  return found;
}

/** nowrap の flex の中に、アイコンの箱とブロックの間の文字。 */
function tab(whiteSpace: string | undefined): SnapshotBox {
  const style: Record<string, string> = { display: "flex", "align-items": "center", "column-gap": "4px" };
  if (whiteSpace !== undefined) style["white-space"] = whiteSpace;
  const icon = box({ x: 32, y: 6, width: 15, height: 15, style: { display: "block", "background-color": "rgb(0, 0, 0)" } });
  const label = box({ tag: "#text", name: "文字", kind: "#text", text: "For You", x: 51, y: 5, width: 49, height: 20, style: { "font-size": "14px" } });
  return box({ x: 32, y: 6, width: 68, height: 20, style, children: [icon, label] });
}

test("ブロックの間の文字は、親の white-space: nowrap を継いで 1 行に限る", () => {
  assert.equal(textProps(htmlToDocument(body([tab("nowrap")])), "For You")?.maxLines, 1);
  assert.equal(textProps(htmlToDocument(body([tab(undefined)])), "For You")?.maxLines, undefined, "折り返す親なら限らない");
});
