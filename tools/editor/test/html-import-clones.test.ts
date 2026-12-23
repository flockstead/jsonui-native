// 輪のように回すカルーセルの写しのスライドの写し方（html-carousel.ts の withoutLoopClones）。実在のページを一括で取り込んで、
// 端の先に置いた写しの札（Splide の -clone01 など）まで横の scroll に並べ、ブラウザで見えている札が右へずれていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { isLoopClone, withoutLoopClones } from "../src/html-carousel.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const card = (name: string, t: string, x: number): SnapshotBox =>
  box({ tag: "li", name, x, y: 0, width: 312, height: 200, style: { display: "list-item" }, children: [box({ kind: "text", tag: "h3", name: "h3", text: t, x: x + 16, y: 16, width: 280, height: 26, style: { display: "block", "font-size": "18px" } })] });

test("写しの名前を見分ける", () => {
  for (const name of ["li#scenes-clone01", "div.splide__slide.splide__slide--clone", "div.slick-slide.slick-cloned", "div.swiper-slide.swiper-slide-duplicate"]) assert.ok(isLoopClone(box({ name })), name);
  for (const name of ["li#scenes-slide01", "div.cloned-sheep-gallery", "div.clonedeal", "section.duplicates"]) assert.ok(!isLoopClone(box({ name })), name);
});

test("写しだけの並びは外さない", () => {
  const all = [box({ name: "li.a-clone" }), box({ name: "li.b-clone" })];
  assert.equal(withoutLoopClones(all).length, 2);
});

test("横に送る札の並びから、端の先の写しを外す", () => {
  const cards = [card("li#scenes-clone01", "写しの冬", -615), card("li#scenes-clone02", "写しの春", -293), card("li#scenes-slide01", "冬の備え", 29), card("li#scenes-slide02", "春の遠足", 351), card("li#scenes-slide03", "夏の夜", 673), card("li#scenes-clone03", "写しの秋", 995)];
  const list = box({ tag: "ul", name: "ul#scenes-list", x: -615, y: 0, width: 312, height: 200, style: { display: "flex", "column-gap": "10px" }, children: cards });
  const track = box({ name: "div#scenes-track", x: 0, y: 0, width: 390, height: 200, style: { display: "block", "overflow-x": "hidden" }, children: [list] });
  const { document } = htmlToDocument(body([track]));
  const json = JSON.stringify(document);
  for (const t of ["冬の備え", "春の遠足", "夏の夜"]) assert.ok(json.includes(t), t);
  for (const t of ["写しの冬", "写しの春", "写しの秋"]) assert.ok(!json.includes(t), t);
});
