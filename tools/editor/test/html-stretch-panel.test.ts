// 写真の上に浮かせたヘッダーの帯（左右に同じ空きを空けて置いた absolute の板）。実在のページを一括で取り込んで、帯が中身なりの幅になり、
// 中の両端揃えの横並び（左のメニューと右のカート）が中身の幅まで縮んで、帯ごと真ん中の小さな箱になっていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const label = (t: string, x: number): SnapshotBox => box({ kind: "text", tag: "a", name: "a", text: t, x, y: 28, width: 40, height: 16, style: { display: "block", "font-size": "12px" } });

function page(justify: string, left: number): SnapshotBox {
  const width = 390 - left * 2;
  const row = box({ name: "div.row", x: left + 10, y: 20, width: width - 20, height: 32, style: { display: "flex", position: "relative", "justify-content": justify }, children: [label("メニュー", left + 10), label("カート", left + width - 50)] });
  const panel = box({ name: "div.bar", x: left, y: 20, width, height: 32, style: { display: "block", position: "absolute", "background-color": "rgb(255, 255, 255)", "border-top-left-radius": "12px", "border-top-right-radius": "12px", "border-bottom-left-radius": "12px", "border-bottom-right-radius": "12px", "padding-left": "10px", "padding-right": "10px" }, children: [row] });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 0, y: 0, width: 390, height: 400, style: { display: "block" } });
  const hero = box({ name: "div.hero", x: 0, y: 0, width: 390, height: 400, style: { display: "block", position: "relative" }, children: [photo, panel] });
  return box({ tag: "body", name: "body", height: 400, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [hero] });
}

/** 白い角丸の帯と、それを包む stack。 */
function bar(node: Node, parent: Node | null = null): [Node, Node | null] | null {
  if (node.props?.background === "#FFFFFF" && node.props?.cornerRadius === 12) return [node, parent];
  for (const c of node.children ?? []) {
    const found = bar(c, node);
    if (found !== null) return found;
  }
  return null;
}

test("両端へ配る横並びを持つ浮かせた帯は、左右の空きを余白にして層いっぱいにする", () => {
  const found = bar(htmlToDocument(page("space-between", 20)).document.body as unknown as Node);
  assert.ok(found !== null);
  const [panel, layer] = found;
  assert.equal(panel.props?.width, "fill", JSON.stringify(panel.props));
  assert.deepEqual((layer?.props?.padding as Record<string, unknown> | undefined)?.start, 20, JSON.stringify(layer?.props));
  assert.deepEqual((layer?.props?.padding as Record<string, unknown> | undefined)?.end, 20, JSON.stringify(layer?.props));
});

test("両端揃えでない帯・左右の空きのそろわない帯は今までどおり中身なり", () => {
  for (const [justify, left] of [["flex-start", 20], ["space-between", 20.5 + 10]] as const) {
    const doc = page(justify, left);
    if (justify === "space-between") doc.children[0]!.children[1]!.x = left + 6; // 左右の空きをずらす
    const found = bar(htmlToDocument(doc).document.body as unknown as Node);
    assert.ok(found !== null);
    assert.notEqual(found[0].props?.width, "fill", `${justify} ${JSON.stringify(found[0].props)}`);
  }
});

// 写真の上に左右 16px 空けて重ねた、左揃えの見出しの板。中身なりにすると、板が見出しの幅まで縮んで真ん中に寄っていた。
function captioned(align: string): SnapshotBox {
  const heading = box({ kind: "text", tag: "p", name: "p", text: "冬のおすすめ", x: 16, y: 300, width: 358, height: 32, style: { display: "block", "font-size": "24px", "text-align": align, color: "rgb(255, 255, 255)" } });
  const panel = box({ name: "div.caption", x: 16, y: 300, width: 358, height: 32, style: { display: "flex", position: "absolute", "flex-direction": "column", "justify-content": "center" }, children: [heading] });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 0, y: 0, width: 390, height: 400, style: { display: "block" } });
  const hero = box({ name: "div.hero", x: 0, y: 0, width: 390, height: 400, style: { display: "block", position: "relative" }, children: [photo, panel] });
  return box({ tag: "body", name: "body", height: 400, viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [hero] });
}

/** 見出しを重ねた層（寄せる向きを持つ stack）と、その中の板。 */
function caption(node: Node): [Node, Node] | null {
  if (node.type === "stack" && node.props?.alignment !== undefined && JSON.stringify(node).includes("冬のおすすめ")) return [node.children![0]!, node];
  for (const c of node.children ?? []) {
    const found = caption(c);
    if (found !== null) return found;
  }
  return null;
}

test("左揃えの文字を持つ、左右の空きのそろった重ねた板は、左右の空きを余白にして層いっぱいにする", () => {
  const found = caption(htmlToDocument(captioned("start")).document.body as unknown as Node);
  assert.ok(found !== null);
  const [panel, layer] = found;
  assert.equal(panel.props?.width, "fill", JSON.stringify(panel));
  assert.equal((layer?.props?.padding as Record<string, unknown> | undefined)?.start, 16, JSON.stringify(layer?.props));
});

test("真ん中揃えの文字だけの重ねた板は今までどおり中身なり", () => {
  const found = caption(htmlToDocument(captioned("center")).document.body as unknown as Node);
  assert.ok(found !== null);
  assert.notEqual(found[0].props?.width, "fill", JSON.stringify(found[0]));
});
