// 負の margin で重ねた顔の列（レビューの数の前のアバター 3 つ）。前は重ならずに並び、列が 17px 広がって右の文字がずれた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { overlapsRow, stackOverlapRows } from "../src/html-overlap-row.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 24, height: 24, style: {}, children: [], ...partial });
const avatar = (x: number, margin?: string): SnapshotBox => box({ tag: "img", name: "img.avatar", kind: "element", src: "https://example.com/a.png", x, y: 100, style: margin === undefined ? {} : { "margin-left": margin } });
const avatars = (style: Record<string, string> = {}): SnapshotBox =>
  box({ tag: "span", name: "span.avatars", x: 10, y: 100, width: 55.2, style: { display: "flex", ...style }, children: [avatar(10), avatar(25.6, "-8.4px"), avatar(41.2, "-8.4px")] });

test("2 つ目からがみな負の margin で前に重なる 1 行の flex だけ", () => {
  assert.ok(overlapsRow(avatars()));
  assert.ok(!overlapsRow(avatars({ "flex-wrap": "wrap" })));
  assert.ok(!overlapsRow(avatars({ "flex-direction": "column" })));
  const apart = avatars();
  apart.children = [avatar(10), avatar(38, "4px"), avatar(66, "4px")];
  assert.ok(!overlapsRow(apart));
  const one = avatars();
  one.children = [avatar(10), avatar(25.6, "-8.4px"), avatar(53, "4px")];
  assert.ok(!overlapsRow(one), "1 つでも重ならなければ");
});

test("重ねた列の子を描いた位置の absolute にし、列は描いた幅のまま", () => {
  const out = stackOverlapRows(box({ tag: "body", name: "body", width: 390, height: 800, children: [avatars()] }));
  const row = out.children[0]!;
  assert.equal(row.style.position, "relative");
  assert.deepEqual(row.children.map((c) => [c.style.position, c.style["margin-left"], c.x]), [["absolute", undefined, 10], ["absolute", undefined, 25.6], ["absolute", undefined, 41.2]]);
  const label = box({ tag: "span", name: "span.count", kind: "text", text: "1,024 件のレビュー", x: 75.2, y: 100, width: 120, height: 24, style: { color: "rgb(0, 0, 0)", "font-size": "14px" } });
  const line = box({ name: "div.reviews", x: 10, y: 100, width: 300, style: { display: "flex", "column-gap": "10px" }, children: [avatars(), label] });
  const json = JSON.stringify(htmlToDocument(box({ tag: "body", name: "body", width: 390, height: 800, viewportWidth: 390, viewportHeight: 800, style: { display: "block" }, children: [line] })).document);
  // 列は stack に重ねた 3 つの画像になり、幅は描いた 55.2（並べた 72 にならない）。
  assert.match(json, /"type":"stack".{0,80}"width":55\.2/);
});
