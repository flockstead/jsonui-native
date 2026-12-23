// 候補の語を縦に送る検索欄：overflow: hidden の absolute のボタンの中に、大きさ 0 の absolute の ul、その中に absolute の li を縦に重ねる形。
// 前は窓の外の li も全部取り込み、ul を幅 0 の層にして語が 1 字ずつ縦に折れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { growZeroBoxes } from "../src/html-zero-box.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x, y, width: 120, height: 20, style: { "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const texts = (doc: unknown): string[] => [...JSON.stringify(doc).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]!);

function words(): SnapshotBox {
  const items = ["靴", "帽子", "鞄"].map((w, i) => box({ tag: "li", name: "li", x: 60, y: 110 + i * 40, width: 120, height: 20, style: { position: "absolute" }, children: [text(w, 60, 110 + i * 40)] }));
  return box({ tag: "ul", name: "ul", x: 60, y: 110, width: 0, height: 0, style: { position: "absolute" }, children: items });
}

function searchBox(): SnapshotBox {
  const button = box({ tag: "button", name: "button", x: 20, y: 100, width: 350, height: 40, style: { position: "absolute", "overflow-x": "hidden", "overflow-y": "hidden", "background-color": "rgb(240, 240, 240)" }, children: [words()] });
  return box({ name: "div.search", x: 0, y: 100, width: 390, height: 40, style: { position: "relative" }, children: [button] });
}

test("大きさ 0 の absolute の入れ物は、中の absolute の子の範囲になる", () => {
  const grown = growZeroBoxes(body([words()])).children[0]!;
  assert.deepEqual([grown.x, grown.y, grown.width, grown.height], [60, 110, 120, 100]);
});

test("流れの子を持つ・はみ出しを切る・大きさのある入れ物はそのまま", () => {
  const flow = { ...words(), children: [box({ x: 60, y: 110, width: 120, height: 20 })] };
  const clipped = { ...words(), style: { position: "absolute", "overflow-y": "hidden" } };
  const sized = { ...words(), width: 10, height: 10 };
  for (const b of [flow, clipped, sized]) assert.equal(growZeroBoxes(body([b])).children[0], b);
});

test("切り取る absolute の枠の中の absolute の子孫も、窓の外なら取り込まない", () => {
  const { document } = htmlToDocument(body([searchBox(), text("本文", 20, 300)]));
  assert.deepEqual(texts(document), ["靴", "本文"]);
  // 語は 1 字ずつ折れない（幅 0 の層に入れない）。
  assert.ok(!JSON.stringify(document).includes('"width":0'));
});

// 写真の上に浮かせたヘッダー：sticky で高さ 0 の header の中身（ロゴの帯）が下へはみ出し、同じ高さから始まる写真に重なる。
function floatingHeader(): SnapshotBox {
  const bar = box({ name: "div.bar", x: 0, y: 31, width: 390, height: 56, children: [text("ロゴ", 135, 49)] });
  const ghost = box({ name: "div.ghost", x: 0, y: -31, width: 390, height: 0 });
  const header = box({ tag: "header", name: "header", x: 0, y: 31, width: 390, height: 0, style: { position: "sticky", "background-color": "rgb(232, 179, 202)" }, children: [bar, ghost] });
  const hero = box({ tag: "main", name: "main", x: 0, y: 31, width: 390, height: 500, style: { "background-color": "rgb(200, 40, 60)" }, children: [text("本文", 20, 400)] });
  const strip = box({ name: "div.strip", x: 0, y: 0, width: 390, height: 31, children: [text("お知らせ", 20, 6)] });
  return body([strip, header, hero]);
}

test("流れの中の高さ 0 の枠の中身が次の兄弟に重なれば、中身の範囲の absolute の層にし、地の色を外す", () => {
  const out = growZeroBoxes(floatingHeader());
  const header = out.children[1]!;
  assert.equal(header.style.position, "absolute");
  assert.equal(header.height, 56);
  assert.equal(header.style["background-color"], undefined);
  // 写真・お知らせはそのまま。
  assert.equal(out.children[2]!.style.position, undefined);
});

test("高さ 0 の枠でも、次の兄弟が下から始まる・中身が absolute だけ・横に並ぶ子なら触らない", () => {
  const below = body([box({ name: "div.zero", y: 0, height: 0, children: [box({ name: "p", y: 0, height: 40 })] }), box({ name: "div.next", y: 40, height: 100 })]);
  assert.equal(growZeroBoxes(below), below);
  const abs = body([box({ name: "div.zero", y: 0, height: 0, children: [box({ name: "span.badge", y: 0, height: 32, style: { position: "absolute" } })] }), box({ name: "div.next", y: 0, height: 300 })]);
  assert.equal(growZeroBoxes(abs), abs);
  const side = body([box({ name: "div.zero", y: 0, height: 0, children: [box({ name: "div.l", x: 0, y: 0, width: 190, height: 40 }), box({ name: "div.r", x: 200, y: 0, width: 190, height: 40 })] }), box({ name: "div.next", y: 0, height: 300 })]);
  assert.equal(growZeroBoxes(side), side);
});

test("取り込み：浮かせたヘッダーは写真を下へ押さず、写真の上に重ねる（枠の外の空の包みは並びの間隔にしない）", () => {
  const { document } = htmlToDocument(floatingHeader());
  const json = JSON.stringify(document);
  assert.deepEqual(texts(document).filter((t) => t !== ""), ["お知らせ", "本文", "ロゴ"]);
  // ヘッダーは上から 31 の所に重ねた層で、ピンクの地は描かない。
  assert.ok(json.includes('"padding":{"top":31}'), json);
  assert.ok(!json.includes("#E8B3CA"), json);
  assert.ok(!json.includes('"spacing":62'), json);
});
