// 余白付きの何行もの文字（max-width で幅を絞った帯の文）を、真ん中に寄せる列の中で描いた幅に決める。
// 中身なりのままだと窓の幅まで伸び、ブラウザと違う所で折れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

function bar(text: string, width: number, height: number): SnapshotBox {
  const p = box({ kind: "text", name: "div.p2", text, x: (390 - width) / 2, y: 8, width, height, style: { display: "block", "padding-left": "28px", "padding-right": "28px", "font-size": "14px", "line-height": "20px", "text-align": "center" } });
  const item = box({ name: "div.item", y: 0, height: height + 16, style: { display: "flex", "flex-direction": "column", "align-items": "center", "padding-top": "8px", "padding-bottom": "8px" }, children: [p] });
  return box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [item] });
}

/** 文字を包む、左右 28 の余白の枠。 */
function padded(node: Node): Node | null {
  if (JSON.stringify(node.props?.padding ?? {}).includes('"horizontal":28')) return node;
  for (const c of node.children ?? []) {
    const found = padded(c);
    if (found !== null) return found;
  }
  return null;
}

test("余白付きで 2 行に折れた長い文字は、描いた幅の枠にする", () => {
  const found = padded(htmlToDocument(bar("Members get free gift wrapping on every order through the end of May.", 358, 40)).document.body as unknown as Node);
  assert.ok(found !== null);
  assert.equal(found.props?.width, 358, JSON.stringify(found));
});

test("1 行の文字・高さだけ背の高い短い文字は、中身なりのまま", () => {
  for (const [text, width, height] of [["Free shipping over $50", 241, 20], ["Shop Now", 123, 40]] as const) {
    const found = padded(htmlToDocument(bar(text, width, height)).document.body as unknown as Node);
    assert.ok(found !== null, text);
    assert.equal(found.props?.width, undefined, `${text} ${JSON.stringify(found)}`);
  }
});
