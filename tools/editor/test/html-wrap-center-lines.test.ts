// 真ん中寄せで折り返すリンクの並び（フッターの「利用規約・プライバシー…」）。行ごとに分けたとき、各行が左に寄っていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const link = (t: string, x: number, y: number, width: number): SnapshotBox =>
  box({ kind: "text", tag: "li", name: "li", text: t, x, y, width, height: 24, style: { display: "list-item", "font-size": "14px" } });

function page(justify: string): SnapshotBox {
  // 1 行目 4 つ（幅 306、真ん中なら左の空き 18）、2 行目 3 つ（幅 196、左の空き 73）。
  const first = justify === "center" ? 42 : 24;
  const second = justify === "center" ? 97 : 24;
  const items = [
    link("規約", first, 300, 84), link("方針", first + 96, 300, 46), link("窓口", first + 154, 300, 79), link("店舗", first + 245, 300, 61),
    link("卸売", second, 336, 64), link("提携", second + 76, 336, 55), link("採用", second + 143, 336, 53),
  ];
  const list = box({ tag: "ul", name: "ul", x: 24, y: 300, width: 342, height: 60, style: { display: "flex", "flex-wrap": "wrap", "justify-content": justify, "column-gap": "12px", "row-gap": "12px" }, children: items });
  return box({ tag: "body", name: "body", height: 400, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "padding-left": "24px", "padding-right": "24px" }, children: [list] });
}

/** 文字を持つ、折り返す row の揃え。 */
function alignmentOf(node: Node, text: string): unknown {
  if (node.type === "row" && node.props?.wrap === true && (node.children ?? []).some((c) => c.props?.text === text)) return node.props.lineAlignment ?? "start";
  for (const c of node.children ?? []) {
    const found = alignmentOf(c, text);
    if (found !== undefined) return found;
  }
  return undefined;
}

test("真ん中・終わりに寄せて折り返す並びは、行を寄せる折り返す row（lineAlignment）にする", () => {
  for (const [justify, alignment] of [["center", "center"], ["flex-end", "end"], ["flex-start", "start"]] as const) {
    const body = htmlToDocument(page(justify)).document.body as unknown as Node;
    for (const text of ["規約", "卸売"]) assert.equal(alignmentOf(body, text), alignment, `${justify} ${text} ${JSON.stringify(body)}`);
  }
});

test("折り返す所が変わる真ん中寄せの並び（子の margin で間を空けたタグ）は、描いた行のまま積む", () => {
  // 左右の margin 4 を行の端でも数えるブラウザは 3 個 + 2 個。端末は端の margin を数えないので 4 個目が入ってしまう。
  const tag = (t: string, x: number, y: number, width: number) => ({ ...link(t, x, y, width), style: { display: "block", "font-size": "14px", margin: "4px" } });
  const items = [tag("規約", 53, 304, 80), tag("方針", 141, 304, 82), tag("窓口", 231, 304, 80), tag("店舗", 124, 336, 82), tag("採用", 214, 336, 60)];
  const list = box({ tag: "ul", name: "ul", x: 20, y: 300, width: 350, height: 64, style: { display: "flex", "flex-wrap": "wrap", "justify-content": "center" }, children: items });
  const body = htmlToDocument(box({ tag: "body", name: "body", height: 400, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "padding-left": "20px", "padding-right": "20px" }, children: [list] })).document.body as unknown as Node;
  assert.equal(alignmentOf(body, "規約"), undefined, JSON.stringify(body));
});
