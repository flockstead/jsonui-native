// 開閉する見出しの、真ん中揃えの文字と行末の 45° 回した矢印。回した矢印の外接の箱が行から 1〜2px 出るだけで、見出しが横の scroll になっていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

/** 幅 170 の inline の行に、文字（153）と、`transform` の 8px の矢印（外接の箱は 11.3px で行から 1.9px 出る）。 */
function heading(transform: string): SnapshotBox {
  const text = box({ kind: "#text" as never, tag: "#text", name: "#text", text: "店舗のご案内", x: 114, y: 104, width: 153, height: 21, style: { "font-size": "18px", "line-height": "27px" } });
  const icon = box({ tag: "i", name: "i", x: 274.6, y: 108, width: 11.31, height: 11.31, style: { display: "inline-block", position: "relative", transform, "border-right-width": "2px", "border-right-style": "solid", "border-right-color": "rgb(255, 255, 255)" } });
  const span = box({ tag: "span", name: "span", x: 114, y: 104, width: 170, height: 21, style: { display: "inline" }, children: [text, icon] });
  const button = box({ tag: "button", name: "button", x: 20, y: 100, width: 350, height: 30, style: { display: "inline-block", "text-align": "center", "padding-left": "8px" }, children: [span] });
  return box({ tag: "body", name: "body", width: 390, height: 200, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "padding-left": "20px" }, children: [button] });
}

const scrolls = (b: SnapshotBox): boolean => JSON.stringify(htmlToDocument(b).document.body).includes('"axis":"horizontal"');

test("行末の回した矢印が少し出るだけなら、横の scroll にしない", () => {
  assert.equal(scrolls(heading("matrix(-0.707107, 0.707107, -0.707107, -0.707107, 0, 0)")), false);
});

test("拡大した札が出るのは今までどおり（回転だけを許す）", () => {
  assert.equal(scrolls(heading("matrix(1.8, 0, 0, 1.8, 0, 0)")), true);
});
