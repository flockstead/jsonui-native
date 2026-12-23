// 白い地の商品カードの影。前は影をまるごと飛ばし、カードが白いページに溶けていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { shadowOf } from "../src/html-shadow.ts";

test("外側の影を color・blur・x・y にする", () => {
  assert.deepEqual(shadowOf("rgba(0, 0, 0, 0.25) 4px 4px 10px 0px"), { shadow: { color: "#00000040", blur: 10, x: 4, y: 4 }, notes: [] });
  assert.deepEqual(shadowOf("rgb(255, 0, 0) 0px -2px 0px 0px").shadow, { color: "#FF0000", blur: 0, x: 0, y: -2 });
  assert.deepEqual(shadowOf("none"), { shadow: null, notes: [] });
  assert.deepEqual(shadowOf(undefined), { shadow: null, notes: [] });
});

test("内側の影・重ねた影・spread・透明な影は知らせて、外側の最初の見える影だけ", () => {
  const read = shadowOf("rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(0, 0, 0) 0px 0px 4px 2px inset, rgb(0, 0, 0) 1px 2px 3px 4px, rgb(1, 1, 1) 0px 0px 1px 0px");
  assert.deepEqual(read.shadow, { color: "#000000", blur: 3, x: 1, y: 2 });
  assert.equal(read.notes.length, 3);
  assert.equal(shadowOf("rgb(0, 0, 0) 0px 0px 4px 0px inset").shadow, null);
  assert.equal(shadowOf("rgb(0, 0, 0) 0px 0px 400px 0px").shadow?.blur, 100);
});

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 170, height: 200, style: {}, children: [], ...partial });

test("影のあるカードは shadow を書き、知らせない", () => {
  const card = box({ name: "div.card", x: 20, y: 20, style: { display: "block", "background-color": "rgb(255, 255, 255)", "border-top-left-radius": "10px", "border-top-right-radius": "10px", "border-bottom-left-radius": "10px", "border-bottom-right-radius": "10px", "box-shadow": "rgba(0, 0, 0, 0.25) 4px 4px 10px 0px" },
    children: [box({ tag: "p", name: "p", kind: "text", text: "空気清浄機", x: 30, y: 30, width: 100, height: 20, style: { color: "rgb(0, 0, 0)", "font-size": "14px" } })] });
  const result = htmlToDocument(box({ tag: "body", name: "body", width: 390, height: 800, viewportWidth: 390, viewportHeight: 800, style: { display: "block" }, children: [card] }));
  const json = JSON.stringify(result.document);
  assert.match(json, /"shadow":\{"color":"#00000040","blur":10,"x":4,"y":4\}/);
  assert.ok(!result.warnings.some((w) => w.message.includes("影")), JSON.stringify(result.warnings));
});
