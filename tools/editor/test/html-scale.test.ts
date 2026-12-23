// 決まった大きさ（374×460）で組んだ札の中身を transform: scale(0.5) で枠へ縮めて置く形。
// 描いた箱は縮めた後の値だが、計算済みの文字の大きさは縮める前の 24px のままなので、前は札の名前が 2 倍の大きさで描かれ「…」に切れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { applyScales, uniformScale } from "../src/html-scale.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function tile(x: number, transform = "matrix(0.5, 0, 0, 0.5, 0, 0)", name = "div.tile"): SnapshotBox {
  const label = box({
    kind: "text", tag: "span", name: "span", text: "ワンピース", x: x + 50, y: 200, width: 60, height: 17,
    style: { "font-size": "24px", "line-height": "33.6px", "letter-spacing": "2px", "white-space": "nowrap", "text-align": "center" },
    runs: [{ text: "ワンピース", fontSize: "24px" }],
  });
  const content = box({
    name: "div.content", x, y: 0, width: 187, height: 230,
    style: { position: "absolute", transform, "min-width": "374px", "padding-left": "22px", "margin-top": "10px" },
    children: [label],
  });
  return box({ name, x, y: 0, width: 195, height: 240, style: { position: "relative" }, children: [content] });
}

test("上下左右とも同じ割合の拡大・縮小だけを読む", () => {
  assert.deepEqual(uniformScale("matrix(0.52139, 0, 0, 0.52139, 3, 4)"), { scale: 0.52139, tx: 3, ty: 4 });
  assert.equal(uniformScale("matrix(1, 0, 0, 1, 10, 0)"), null); // 移動だけ
  assert.equal(uniformScale("matrix(1, 0, 0, 0.3, 0, 0)"), null); // 縦だけ縮める（棒グラフの棒）
  assert.equal(uniformScale("matrix(0.7, 0.7, -0.7, 0.7, 0, 0)"), null); // 回転
  assert.equal(uniformScale("matrix(0, 0, 0, 0, 0, 0)"), null); // 見せない仕掛け
  assert.equal(uniformScale("none"), null);
  assert.equal(uniformScale(undefined), null);
});

test("縮めた要素と子孫の長さのスタイルに割合を掛け、transform は移動だけを残す", () => {
  const out = applyScales(body([tile(0)]));
  const content = out.children[0]!.children[0]!;
  assert.equal(content.style.transform, "matrix(1, 0, 0, 1, 0, 0)");
  assert.equal(content.style["min-width"], "187px");
  assert.equal(content.style["padding-left"], "11px");
  assert.equal(content.style["margin-top"], "10px"); // margin は親の座標なので自分の縮みでは変えない
  const label = content.children[0]!;
  assert.equal(label.style["font-size"], "12px");
  assert.equal(label.style["line-height"], "16.8px");
  assert.equal(label.style["letter-spacing"], "1px");
  assert.equal(label.style["white-space"], "nowrap");
  assert.equal(label.runs?.[0]?.fontSize, "12px");
});

test("縮めた要素の無い木はそのまま返す", () => {
  const root = body([tile(0, "matrix(1, 0, 0, 1, 0, 0)")]);
  assert.equal(applyScales(root), root);
});

test("同じ名前の兄弟で縮みが違う札（今の札だけ大きく見せるカルーセル）は当てない", () => {
  const item = (x: number, transform: string): SnapshotBox =>
    box({ name: "div.item", x, width: 312, height: 324, style: { transform, "min-width": "312px" }, children: [box({ kind: "text", tag: "p", name: "p", text: "新作", x, style: { "font-size": "20px" } })] });
  const strip = box({ name: "div.strip", height: 324, style: { display: "flex" }, children: [item(-200, "matrix(0.8, 0, 0, 0.8, 0, 0)"), item(39, "none")] });
  const root = body([strip]);
  assert.equal(applyScales(root), root);
});

test("取り込みでは、縮めた札の名前を縮めた後の文字の大きさで描く", () => {
  const { document } = htmlToDocument(body([tile(0)]));
  const texts: Array<Record<string, unknown>> = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node !== null && typeof node === "object") {
      const n = node as Record<string, unknown>;
      if (n.type === "text") texts.push(n.props as Record<string, unknown>);
      Object.values(n).forEach(walk);
    }
  };
  walk(document);
  assert.equal(texts.length, 1);
  assert.equal(texts[0]!.fontSize, 12);
});
