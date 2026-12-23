// 横に送る枠の中の、窓より広い幅に決めた折り返す横並び（html-wrap.ts の wrapsRows、html-import.ts の overflowing）。実在のページを一括で取り込んで、
// 商品の札を 2 行に並べた幅 1600px の帯が横の scroll にならず、窓の幅の 2 行に札を 10 枚ずつ詰めて、札が 1 字ずつ縦に並ぶ幅に潰れていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const card = (i: number): SnapshotBox =>
  box({ kind: "text", tag: "a", name: "a.card", text: `商品 ${i}`, x: (i % 10) * 160, y: Math.floor(i / 10) * 100, width: 150, height: 90, style: { display: "block", "font-size": "16px", "background-color": "rgb(240, 240, 240)" } });

/** 横に送る枠 > block > 幅 1600px の折り返す横並び（札 20 枚、2 行）。 */
function page(wrap: string): SnapshotBox {
  const line = box({ name: "div.line", width: 1600, height: 200, style: { display: "flex", "flex-wrap": wrap }, children: Array.from({ length: 20 }, (_, i) => card(i)) });
  const frame = box({ name: "div.frame", height: 200, children: [line] });
  const scroller = box({ name: "div.scroller", height: 200, style: { display: "block", "overflow-x": "auto" }, children: [frame] });
  return box({ tag: "body", name: "body", height: 200, viewportWidth: 390, viewportHeight: 800, children: [scroller] });
}

function all(node: Out, out: Out[] = []): Out[] {
  out.push(node);
  for (const c of node.children ?? []) all(c, out);
  return out;
}
const nodes = (root: SnapshotBox): Out[] => all(htmlToDocument(root).document.body as unknown as Out);

test("横に送る枠の中の、窓より広い折り返す並びは、描いた幅のまま横の scroll にする", () => {
  const found = nodes(page("wrap"));
  assert.ok(found.some((n) => n.type === "scroll" && n.props?.axis === "horizontal"), "横の scroll が無い");
  assert.ok(found.some((n) => n.props?.width === 1600), "帯の幅が描いた 1600 でない");
});

test("窓に収まる折り返す並び（札の一覧）は、横の scroll にしない", () => {
  const cards = Array.from({ length: 4 }, (_, i) => box({ kind: "text", tag: "a", name: "a.card", text: `商品 ${i}`, x: (i % 2) * 195, y: Math.floor(i / 2) * 100, width: 190, height: 90, style: { display: "block", "font-size": "16px" } }));
  const line = box({ name: "div.line", height: 200, style: { display: "flex", "flex-wrap": "wrap" }, children: cards });
  const root = box({ tag: "body", name: "body", height: 200, viewportWidth: 390, viewportHeight: 800, children: [box({ name: "div.scroller", height: 200, style: { display: "block", "overflow-x": "auto" }, children: [line] })] });
  assert.ok(!nodes(root).some((n) => n.type === "scroll" && n.props?.axis === "horizontal"));
});
