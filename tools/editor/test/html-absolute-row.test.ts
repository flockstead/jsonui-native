// Flickity のように、札をみな absolute にして translate で横へ並べたカルーセル。前は札を 1 枚ずつ枠の上に重ね、窓の外の札まで重なっていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { flowAbsoluteRows } from "../src/html-absolute-row.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function slider(gap = 12, y = (i: number) => 100 + i * 0): SnapshotBox {
  const cards = [0, 1, 2, 3].map((i) => {
    const x = 12 + i * (230 + gap);
    return box({ tag: "li", name: "li.card", x, y: y(i), width: 230, height: 300, style: { position: "absolute", transform: `matrix(1, 0, 0, 1, ${x - 12}, 0)`, "background-color": "rgb(240, 240, 240)" }, children: [box({ kind: "text", tag: "h3", name: "h3", text: `商品 ${i + 1}`, x, y: y(i) + 250, width: 200, height: 20, style: { "font-size": "14px" } })] });
  });
  const track = box({ name: "div.slider", x: 12, y: 100, width: 366, height: 300, style: { position: "absolute", transform: "matrix(1, 0, 0, 1, 0, 0)" }, children: cards });
  return box({ name: "div.viewport", x: 12, y: 100, width: 366, height: 300, style: { position: "relative" }, children: [track] });
}

test("absolute で横 1 列に並べた札は、流れの横並びに戻す", () => {
  const track = flowAbsoluteRows(body([slider()])).children[0]!.children[0]!;
  assert.equal(track.style.display, "flex");
  assert.equal(track.style["column-gap"], "12px");
  for (const card of track.children) {
    assert.equal(card.style.position, undefined);
    assert.equal(card.style.transform, undefined);
  }
});

test("上の端がそろわない・重なる・窓に収まる並びはそのまま", () => {
  for (const root of [body([slider(12, (i) => 100 + i * 40)]), body([slider(-100)])]) assert.equal(flowAbsoluteRows(root), root);
  const fits = slider();
  const narrow = { ...fits, children: [{ ...fits.children[0]!, children: fits.children[0]!.children.slice(0, 1) }] };
  const root = body([narrow]);
  assert.equal(flowAbsoluteRows(root), root);
});

test("取り込みで、札は横に並ぶ（同じ所に重ならない）", () => {
  const json = JSON.stringify(htmlToDocument(body([slider()])).document);
  assert.match(json, /"type":"(row|scroll)"/);
  assert.ok(json.includes("商品 4"));
  assert.ok(!json.includes('"alignment":"topStart","padding":{"start":242'), json);
});
