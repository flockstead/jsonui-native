// ボタンの地を単色のグラデーションの層で描き、乗せたときに下の層の大きさを 0 から伸ばして色を切り替える書き方。
// 前は大きさを決めた背景として飛ばし、白いボタンの地が消えて、黒い文字が暗い写真の上に沈んでいた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { flatColor, flattenSolidLayers, solidLayer } from "../src/html-solid-layers.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 154, height: 46, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", width: 390, height: 800, viewportWidth: 390, viewportHeight: 800, children });
const WHITE = "linear-gradient(rgb(255, 255, 255), rgb(255, 255, 255))";
const BLUE = "linear-gradient(rgb(39, 117, 186), rgb(39, 117, 186))";
const button = (image: string, size: string): SnapshotBox =>
  box({ tag: "a", name: "a.button", kind: "text", text: "SHOP NOW", x: 118, y: 100, style: { display: "flex", color: "rgb(0, 0, 0)", "font-size": "12px", "background-image": image, "background-size": size } });

test("同じ色だけのグラデーションの層を単色として読む", () => {
  assert.equal(solidLayer(WHITE), "rgb(255, 255, 255)");
  assert.equal(solidLayer("linear-gradient(to right, rgb(1, 2, 3) 0%, rgb(1, 2, 3) 100%)"), "rgb(1, 2, 3)");
  assert.equal(solidLayer("linear-gradient(rgb(255, 255, 255), rgb(0, 0, 0))"), null);
  assert.equal(solidLayer('url("a.png")'), null);
});

test("いちばん上の見える層の色にする。大きさ 0 の層は見えない", () => {
  assert.deepEqual(flatColor(button(`${WHITE}, ${BLUE}`, "101% 101%, 0px 101%")), { color: "rgb(255, 255, 255)" });
  assert.deepEqual(flatColor(button(`${BLUE}, ${WHITE}`, "0px 101%, 100% 100%")), { color: "rgb(255, 255, 255)" });
  assert.deepEqual(flatColor(button(`${BLUE}`, "0% 100%")), { color: undefined });
});

test("一部だけの層（下線を描く 100% 1px）・透ける層・単色でない層はそのまま", () => {
  assert.equal(flatColor(button(WHITE, "100% 1px")), null);
  assert.equal(flatColor(button("linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5))", "100% 100%")), null);
  assert.equal(flatColor(button(`linear-gradient(rgb(255, 255, 255), rgb(0, 0, 0)), ${BLUE}`, "100% 100%, 0px 100%")), null);
  const root = body([button(WHITE, "100% 1px")]);
  assert.equal(flattenSolidLayers(root), root);
});

test("取り込みでは、ボタンの地を白で描く", () => {
  const { document } = htmlToDocument(body([button(`${WHITE}, ${BLUE}`, "101% 101%, 0px 101%")]));
  // 画面の地も白なので、文字を包む枠の地を見る。
  assert.match(JSON.stringify(document), /"width":154,"background":"#FFFFFF"/);
});
