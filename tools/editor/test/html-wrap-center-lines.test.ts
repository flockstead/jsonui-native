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

/** 文字を持つ行が、両側の spacer で真ん中に寄せてあるか。 */
function centered(node: Node, text: string, parent: Node | null = null): boolean | null {
  if (node.type === "row" && (node.children ?? []).some((c) => c.props?.text === text)) {
    const kids = parent?.children ?? [];
    return parent?.type === "row" && kids[0]?.type === "spacer" && kids.at(-1)?.type === "spacer";
  }
  for (const c of node.children ?? []) {
    const found = centered(c, text, node);
    if (found !== null) return found;
  }
  return null;
}

test("真ん中寄せで折り返す並びは、分けた行ごとに真ん中へ寄せる", () => {
  const body = htmlToDocument(page("center")).document.body as unknown as Node;
  for (const text of ["規約", "卸売"]) assert.equal(centered(body, text), true, `${text} ${JSON.stringify(body)}`);
});

test("先頭寄せの折り返す並びは、今までどおり行を先頭に寄せる", () => {
  const body = htmlToDocument(page("flex-start")).document.body as unknown as Node;
  assert.notEqual(centered(body, "卸売"), true, JSON.stringify(body));
});
