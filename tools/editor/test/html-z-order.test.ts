// 写真のカード：写真（absolute）の上に薄い黒の層（absolute・z-index 2）、さらに文字（relative・z-index 5）。
// 前は黒の層を文字の手前に重ね、文字が沈んでいた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { flowLayerZ, insertByZ } from "../src/html-z-order.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function card(contentStyle: Record<string, string>): SnapshotBox {
  const shade = box({ name: "div.shade", y: 0, height: 400, style: { position: "absolute", "z-index": "2", opacity: "0.3", "background-color": "rgb(0, 0, 0)" } });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", y: 0, height: 400, style: { position: "absolute" } });
  const label = box({ kind: "text", tag: "p", name: "p", text: "新作", x: 20, y: 180, width: 350, height: 40, style: { "font-size": "32px", color: "rgb(255, 255, 255)" } });
  const content = box({ name: "div.content", y: 160, height: 80, style: contentStyle, children: [label] });
  return box({ name: "div.card", y: 0, height: 400, style: { position: "relative", display: "flex", "align-items": "center" }, children: [shade, photo, content] });
}

/** いちばん外の stack の子の並び（後ろから手前へ）を、中に文字・画像・塗りのどれがあるかで表す。 */
function order(doc: unknown): string[] {
  const find = (n: any): any => (n?.type === "stack" && Array.isArray(n.children) && n.children.length === 3 ? n : (n?.children ?? []).map(find).find(Boolean));
  const stack = find((doc as any).body);
  return stack.children.map((c: any) => {
    const j = JSON.stringify(c);
    return j.includes('"text":"新作"') ? "文字" : j.includes('"image"') ? "写真" : "黒";
  });
}

test("流れの子がみな z-index の位置指定なら、それより小さい z-index の層は後ろに、z-index の順で敷く", () => {
  assert.deepEqual(order(htmlToDocument(body([card({ position: "relative", "z-index": "5" })])).document), ["写真", "黒", "文字"]);
});

test("位置指定でない流れの子なら、z-index のある層は前どおり手前に重ねる", () => {
  assert.deepEqual(order(htmlToDocument(body([card({})])).document), ["写真", "文字", "黒"]);
});

test("flowLayerZ と insertByZ", () => {
  assert.equal(flowLayerZ(card({ position: "relative", "z-index": "5" })), 5);
  assert.equal(flowLayerZ(card({ position: "relative" })), null);
  assert.equal(flowLayerZ(card({ "z-index": "5" })), null);
  const layers: string[] = [];
  const zs: number[] = [];
  insertByZ(layers, zs, "a", 2);
  insertByZ(layers, zs, "b", 0);
  insertByZ(layers, zs, "c", 2);
  assert.deepEqual(layers, ["b", "a", "c"]);
});

// ヒーロー：文字の層（absolute・z-index 100）を先に、枠を覆う背景の層（absolute・z-index 1、中は透明な動画）を後に書いた形。
// 前は書いた順に重ね、背景の層が文字を覆っていた。CSS は位置指定の兄弟を z-index の順に描く。
test("手前に重ねる層も z-index の小さい順（同じなら書いた順）に重ねる", () => {
  const label = box({ kind: "text", tag: "h1", name: "h1", text: "新作", x: 20, y: 300, width: 350, height: 40, style: { "font-size": "32px", color: "rgb(255, 255, 255)" } });
  const content = box({ name: "div.content", x: 20, y: 300, width: 350, height: 40, style: { position: "absolute", "z-index": "100" }, children: [label] });
  const shade = box({ name: "div.shade", y: 0, height: 700, style: { position: "absolute", "z-index": "1", "background-color": "rgb(0, 0, 0)" } });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", y: 0, height: 700, style: { position: "absolute", "z-index": "1" } });
  const hero = box({ name: "div.hero", y: 0, height: 700, style: { position: "relative" }, children: [content, shade, photo] });
  const doc = htmlToDocument(body([hero])).document as any;
  const find = (n: any): any => (n?.type === "stack" && Array.isArray(n.children) && n.children.length === 4 ? n : (n?.children ?? []).map(find).find(Boolean));
  const labels = find(doc.body).children.slice(1).map((c: any) => {
    const j = JSON.stringify(c);
    return j.includes('"text":"新作"') ? "文字" : j.includes('"image"') ? "写真" : "黒";
  });
  assert.deepEqual(labels, ["黒", "写真", "文字"], JSON.stringify(doc));
});

// fixed の層はページのどこからでも集めるので、自分の z-index は祖先の重ねの中だけの順のことがある（z-index 10 のヘッダーの中の
// z-index 1000 のメニューは、外の z-index 100 の下のバーより奥に描く）。fixed の層は書いた順のまま重ねる。
test("fixed の層は z-index で並べ替えず、書いた順に重ねる", () => {
  const menu = box({ kind: "text", tag: "p", name: "p.menu", text: "メニュー", x: 0, y: 700, width: 390, height: 40, style: { position: "fixed", "z-index": "1000", "font-size": "16px" } });
  const header = box({ name: "header", y: 0, height: 60, style: { position: "sticky", "z-index": "10" }, children: [menu] });
  const bar = box({ kind: "text", tag: "p", name: "p.bar", text: "下のバー", x: 0, y: 700, width: 390, height: 40, style: { position: "fixed", "z-index": "100", "font-size": "16px" } });
  const json = JSON.stringify(htmlToDocument(body([header, box({ y: 60, height: 700 }), bar])).document);
  assert.ok(json.indexOf("メニュー") >= 0 && json.indexOf("メニュー") < json.indexOf("下のバー"), json);
});
