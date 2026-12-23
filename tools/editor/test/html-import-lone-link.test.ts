// 写真のカードの下の、左に余白を取った横並びにただ 1 つの「→ SHOP …」のリンク。描いた幅（111px）の列に決めていて、
// 端末・プレビューの字がブラウザより少し広いだけで 2 行に折れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

/** 左に 16px の余白の横並びに、幅 `width` の 1 行のリンクを 1 つ（`sibling` なら右に同じ幅の札を足す）。 */
function card(width: number, grow = false, sibling = false): SnapshotBox {
  const text = box({ kind: "text", tag: "p", name: "p", text: "→ SHOP RAINCOATS", x: 16, y: 260, width, height: 16, style: { display: "block", "font-size": "12px", "line-height": "16px" } });
  const link = box({ name: "div.link", x: 16, y: 260, width, height: 16, style: { display: "flex", ...(grow ? { "flex-grow": "1" } : {}) }, children: [box({ name: "div", x: 16, y: 260, width, height: 16, style: { display: "block" }, children: [text] })] });
  const other = box({ kind: "text", tag: "p", name: "p", text: "NEW", x: 16 + width, y: 260, width: 30, height: 16, style: { display: "block", "font-size": "12px", "line-height": "16px" } });
  const row = box({ name: "div.row", x: 0, y: 260, width: 195, height: 16, style: { display: "flex", "padding-left": "16px" }, children: sibling ? [link, other] : [link] });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 0, y: 0, width: 195, height: 244, style: { display: "block" } });
  const a = box({ tag: "a", name: "a", x: 0, y: 0, width: 195, height: 284, style: { display: "flex", "flex-direction": "column" }, children: [photo, row] });
  return box({ tag: "body", name: "body", width: 195, height: 300, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [a] });
}

/** リンクの文字までの道の枠の幅。 */
function widths(node: Node, path: unknown[] = []): unknown[] | null {
  if (node.type === "text" && String(node.props?.text).includes("SHOP")) return path;
  for (const c of node.children ?? []) {
    const found = widths(c, [...path, node.props?.width]);
    if (found !== null) return found;
  }
  return null;
}

test("横並びにただ 1 つの、右に空きのある 1 行のリンクは、描いた幅に決めない", () => {
  const path = widths(htmlToDocument(card(111)).document.body as unknown as Node);
  assert.ok(path !== null);
  assert.ok(!path.includes(111), JSON.stringify(path));
});

test("伸びる子・隣のある子は今までどおり描いた幅", () => {
  for (const [width, grow, sibling] of [[111, false, true], [111, true, false]] as const) {
    const path = widths(htmlToDocument(card(width, grow, sibling)).document.body as unknown as Node);
    assert.ok(path !== null && (path.includes(width) || path.includes("fill")), `${width} ${grow} ${sibling} ${JSON.stringify(path)}`);
  }
});

/** 左に寄せる縦並びに、見出しと、中身なりの横並びに入れた 1 行の「SHOP NOW」（`align` は文字の揃え）。 */
function panel(align: string): SnapshotBox {
  const title = box({ kind: "text", tag: "h2", name: "h2", text: "冬のコレクション", x: 24, y: 20, width: 342, height: 32, style: { display: "block", "font-size": "24px", "line-height": "32px" } });
  const label = box({ kind: "text", tag: "span", name: "span", text: "SHOP NOW", x: 24, y: 72, width: 76, height: 24, style: { display: "block", "font-size": "16px", "line-height": "24px", "text-align": align } });
  const cta = box({ name: "div.cta", x: 24, y: 72, width: 76, height: 24, style: { display: "flex" }, children: [label] });
  const col = box({ name: "div.panel", x: 16, y: 0, width: 358, height: 116, style: { display: "flex", "flex-direction": "column", "padding-left": "8px", "padding-top": "20px", "row-gap": "20px" }, children: [title, cta] });
  return box({ tag: "body", name: "body", width: 390, height: 200, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [col] });
}

test("左に寄せる縦並びの中の、地の色の無い左揃えの 1 行の文字の枠は、描いた幅に決めない", () => {
  const path = widths(htmlToDocument(panel("left")).document.body as unknown as Node);
  assert.ok(path !== null && !path.includes(76), JSON.stringify(path));
});

test("真ん中揃えの文字の枠は、描いた幅のまま（中身なりにすると文字が左へ寄る）", () => {
  const path = widths(htmlToDocument(panel("center")).document.body as unknown as Node);
  assert.ok(path !== null && path.includes(76), JSON.stringify(path));
});

/** inline-flex の横並びに、真ん中揃えの 1 行のリンクを 2 つ（`display` は横並びの display）。 */
function pair(display: string): SnapshotBox {
  const link = (t: string, x: number, w: number): SnapshotBox =>
    box({ name: "div", x, y: 100, width: w, height: 21, style: { display: "block" }, children: [box({ tag: "a", name: "a", x, y: 100, width: w, height: 21, style: { display: "block", "text-align": "center" }, children: [box({ kind: "text", tag: "span", name: "span", text: t, x, y: 101, width: w, height: 19, style: { display: "block", "font-size": "15px", "line-height": "21px", "text-align": "center" } })] })] });
  const row = box({ name: "div.links", x: 24, y: 100, width: 186, height: 21, style: { display, "column-gap": "8px" }, children: [link("SHOP WOMEN", 24, 100), link("SHOP MEN", 132, 78)] });
  const holder = box({ name: "div", x: 24, y: 100, width: 342, height: 21, style: { display: "block" }, children: [row] });
  const title = box({ kind: "text", tag: "h2", name: "h2", text: "冬のコレクション", x: 24, y: 40, width: 342, height: 30, style: { display: "block", "font-size": "24px", "line-height": "30px" } });
  const col = box({ name: "div.col", x: 24, y: 40, width: 342, height: 81, style: { display: "flex", "flex-direction": "column", "row-gap": "30px" }, children: [title, holder] });
  return box({ tag: "body", name: "body", width: 390, height: 200, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [col] });
}

test("inline-flex のリンクの組は、どの子も描いた幅・残りの幅に決めない", () => {
  const path = widths(htmlToDocument(pair("inline-flex")).document.body as unknown as Node);
  assert.ok(path !== null && !path.includes(186) && !path.slice(-3).includes("fill"), JSON.stringify(path));
});
