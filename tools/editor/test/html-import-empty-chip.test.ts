// 文字の無い札の大きさ。実在のページを一括で取り込んで、地の色と余白のある空の札（中身を後でスクリプトが入れる札）が、
// 中身なりの幅になって余白だけの小さな箱（14×10）に縮んでいた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

function page(text: string): SnapshotBox {
  const chip = (x: number): SnapshotBox =>
    box({ kind: "text", tag: "span", name: "span.chip", text, x, y: 20, width: 77, height: 25, style: { display: "block", "padding-top": "5px", "padding-bottom": "5px", "padding-left": "7px", "padding-right": "7px", "background-color": "rgba(255, 255, 255, 0.2)", "border-top-left-radius": "4px", "font-size": "13px", "line-height": "15px", "text-align": "center", "flex-grow": "1", "white-space": "nowrap" } });
  const row = box({ name: "div.chips", x: 37, y: 20, width: 316, height: 25, style: { display: "flex", "justify-content": "center", "column-gap": "3px" }, children: [chip(37), chip(117), chip(196), chip(276)] });
  return box({ tag: "body", name: "body", height: 100, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "padding-left": "37px", "padding-right": "37px", "background-color": "rgb(0, 113, 139)" }, children: [row] });
}

function chips(node: Node, out: Node[] = []): Node[] {
  if (node.props?.background === "#FFFFFF33") out.push(node);
  for (const c of node.children ?? []) chips(c, out);
  return out;
}

test("文字の無い札は描いた大きさのまま（余白だけの箱に縮めない）", () => {
  const found = chips(htmlToDocument(page("")).document.body as unknown as Node);
  assert.equal(found.length, 4);
  for (const c of found) {
    assert.equal(c.props?.width, "fill", "等分に伸びる子（flex-grow）は、描いた幅でなく残りを等分する");
    assert.equal(c.props?.height, 25, JSON.stringify(c.props));
  }
});

test("文字のある札は今までどおり中身で決める（描いた幅に固めない）", () => {
  const found = chips(htmlToDocument(page("在庫")).document.body as unknown as Node);
  assert.equal(found.length, 4);
  for (const c of found) assert.notEqual(c.props?.height, 25, JSON.stringify(c.props));
});
