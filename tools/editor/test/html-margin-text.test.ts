// 3 列の商品カードの、左右に margin を取って真ん中に置いた 2 行の商品名。中身なりの文字になって、端末・プレビューで 1 行に伸びていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

function card(margin: number, height: number, text = "ふわふわの冬のスリッパ"): SnapshotBox {
  const name = box({ kind: "text", tag: "p", name: "p", text, x: margin, y: 120, width: 123 - margin * 2, height, style: { display: "block", "font-size": "12px", "line-height": "16px", "text-align": "center", "margin-left": `${margin}px`, "margin-right": `${margin}px` } });
  const price = box({ kind: "text", tag: "span", name: "span", text: "¥6,500", x: 45, y: 120 + height + 12, width: 33, height: 16, style: { display: "block", "font-size": "12px" } });
  const info = box({ name: "div.info", x: 0, y: 120, width: 123, height: height + 28, style: { display: "flex", "flex-direction": "column", "align-items": "center", "row-gap": "12px" }, children: [name, price] });
  return box({ tag: "body", name: "body", width: 123, height: 200, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [info] });
}

/** 文字を包む、左右の余白を持つ枠。 */
function inset(node: Node): Node | null {
  if (JSON.stringify(node.props?.padding ?? {}).includes('"horizontal":4') && JSON.stringify(node).includes("ふわふわ")) return node;
  for (const c of node.children ?? []) {
    const found = inset(c);
    if (found !== null) return found;
  }
  return null;
}

test("左右に margin を取った 2 行の文字は、左右の余白を持つ幅いっぱいの枠で包む", () => {
  const found = inset(htmlToDocument(card(4, 32)).document.body as unknown as Node);
  assert.ok(found !== null);
  assert.equal(found.props?.width, "fill", JSON.stringify(found));
});

test("1 行の文字・margin の無い文字は包まない", () => {
  for (const [margin, height] of [[4, 16], [0, 32]] as const) {
    assert.equal(inset(htmlToDocument(card(margin, height)).document.body as unknown as Node), null, `${margin} ${height}`);
  }
});

test("改行（br）だけで 2 行の文字は、margin の幅いっぱいでも包まない（折り返していない）", () => {
  const body = htmlToDocument(card(4, 32, "ふわふわの\n冬のスリッパ")).document.body as unknown as Node;
  assert.equal(inset(body), null, JSON.stringify(body));
  // 改行があっても、行の数より多く折れていれば包む。
  assert.ok(inset(htmlToDocument(card(4, 48, "ふわふわの\n冬のスリッパ")).document.body as unknown as Node) !== null);
});
