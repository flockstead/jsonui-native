// カルーセルを包む枠に重ねた文字の札（html-carousel.ts の findSlides）。実在のページを一括で取り込んで、商品の写真を送るカルーセルの
// 左上に absolute で重ねた「Bestseller」の札が、包む枠ごと pager にしたときに消えていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[]; template?: Out };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 300, height: 300, style: { display: "block" }, children: [], ...p });
const slide = (i: number): SnapshotBox =>
  box({ name: "div.slide", x: i * 300, style: { display: "block" }, children: [box({ tag: "img", name: "img", x: i * 300, src: `https://example.test/${i}.jpg` })] });
const dots = (): SnapshotBox =>
  box({ tag: "ul", name: "ul.dots", x: 140, y: 280, width: 20, height: 8, style: { display: "flex", position: "absolute" }, children: [0, 1].map((i) => box({ tag: "li", name: "li", x: 140 + i * 12, y: 280, width: 8, height: 8, style: { display: "list-item", "background-color": "rgb(0, 0, 0)", "border-top-left-radius": "4px" } }))});

/** 横を切る枠 > [帯を切る枠 > 帯 > スライド 3 枚, 点の列(absolute)] と、左上に重ねた札(absolute)。 */
function page(label: boolean): SnapshotBox {
  const track = box({ name: "div.track", width: 900, style: { display: "flex" }, children: [0, 1, 2].map(slide) });
  const swiper = box({ name: "div.swiper", style: { display: "block", position: "relative", "overflow-x": "hidden" }, children: [track] });
  const inner = box({ name: "div.inner", children: [swiper, dots()] });
  const tag = box({ kind: "text", tag: "span", name: "span.tag", text: "おすすめ", x: 16, y: 16, width: 60, height: 20, style: { display: "block", position: "absolute", "font-size": "14px" } });
  const card = box({ name: "div.card", style: { display: "flex", position: "relative", "overflow-x": "hidden" }, children: label ? [inner, tag] : [inner] });
  return box({ tag: "body", name: "body", width: 390, viewportWidth: 390, viewportHeight: 800, children: [card] });
}

function all(node: Out, out: Out[] = []): Out[] {
  out.push(node);
  for (const c of node.children ?? []) all(c, out);
  if (node.template) all(node.template, out);
  return out;
}
const nodes = (root: SnapshotBox): Out[] => all(htmlToDocument(root).document.body as unknown as Out);

test("カルーセルを包む枠に重ねた文字の札は、pager の上に残す", () => {
  const found = nodes(page(true));
  assert.ok(found.some((n) => n.type === "pager"), "pager が無い");
  assert.ok(found.some((n) => n.type === "text" && n.props?.text === "おすすめ"), "札が消えた");
});

test("札の無いカルーセルは前のとおり pager にし、重ねたページ送りの点は取り込まない（pager が点を描く）", () => {
  const found = nodes(page(false));
  assert.ok(found.some((n) => n.type === "pager"));
  assert.ok(!JSON.stringify(found[0]).includes('"cornerRadius":4'), "点の列が残った");
});
