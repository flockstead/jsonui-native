// 真ん中に寄せる縦の flex の中の、max-width で 2 行に折れた段落。取り込みで幅を書かない文字にしていて、プレビュー・端末では 1 行の長い文字に伸びていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

/** 真ん中寄せの縦の flex に、見出しと、幅 `width`・高さ `height` の段落。 */
function page(width: number, height: number): SnapshotBox {
  const title = box({ kind: "text", tag: "h2", name: "h2", text: "ギフトカード", x: 120, y: 20, width: 150, height: 32, style: { display: "block", "font-size": "24px", "line-height": "32px", "text-align": "center" } });
  const para = box({ kind: "text", tag: "p", name: "p", text: "金額はあなたが選び、服は相手が選ぶ。みんなうれしい贈り物です。", x: (390 - width) / 2, y: 62, width, height, style: { display: "block", "font-size": "14px", "line-height": "17px", "text-align": "center" } });
  const col = box({ name: "div.hero", width: 390, height: 120, style: { display: "flex", "flex-direction": "column", "align-items": "center", "text-align": "center" }, children: [title, para] });
  return box({ tag: "body", name: "body", width: 390, height: 200, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [col] });
}

/** 文字 `part` までの道の幅（文字自身を含む）。 */
function widths(node: Node, part: string, path: unknown[] = []): unknown[] | null {
  if (node.type === "text" && String(node.props?.text).includes(part)) return [...path, node.props?.width];
  for (const c of node.children ?? []) {
    const found = widths(c, part, [...path, node.props?.width]);
    if (found !== null) return found;
  }
  return null;
}

test("親より狭く何行にも折れて描いた段落は、描いた幅に決める", () => {
  const path = widths(htmlToDocument(page(234, 34)).document.body as unknown as Node, "金額");
  assert.ok(path?.includes(234), JSON.stringify(path));
});

test("1 行の文字は今までどおり中身なり（決めた幅だと字が少し広いだけで折れる）", () => {
  const body = htmlToDocument(page(234, 17)).document.body as unknown as Node;
  for (const part of ["金額", "ギフト"]) assert.ok(!widths(body, part)?.some((w) => typeof w === "number"), JSON.stringify(widths(body, part)));
});
