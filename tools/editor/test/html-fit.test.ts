// 1 行で描いた大きな文字の見分け（html-fit.ts の bigLine）。行の高さを詰めた 2 行の見出し（32px の字・行の高さ 28.8px）を
// 1 行とみなして maxLines 1 で縮めていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { bigLine, fitProps } from "../src/html-fit.ts";
import type { SnapshotBox } from "../src/html-snapshot-types.ts";

const heading = (height: number, style: Record<string, string>): SnapshotBox => ({ tag: "p", name: "p", kind: "text", text: "THE WARM COAT WEEK", x: 16, y: 0, width: 358, height, style: { display: "block", "font-size": "32px", ...style }, children: [] });

test("行の高さを詰めた 2 行の見出しは 1 行とみなさない", () => {
  assert.equal(bigLine(heading(57.59, { "line-height": "28.8px" })), false);
  assert.equal(bigLine(heading(28.8, { "line-height": "28.8px" })), true);
});

test("字の大きさの 1.2 倍までの高さ・行の高さの指定が無い 1 行は 1 行とみなす", () => {
  assert.equal(bigLine(heading(38, { "line-height": "28.8px" })), true);
  assert.equal(bigLine(heading(38, {})), true);
  assert.equal(bigLine(heading(77, {})), false);
  // 上下の余白は行の数に数えない。
  assert.equal(bigLine(heading(68.8, { "line-height": "28.8px", "padding-top": "20px", "padding-bottom": "20px" })), true);
});

// 「…」で切る 1 行のボタンの文字（ブラウザでは「Shop Now」を全部描いていた）は、端末の少し広い字で「Shop N…」と切れないよう先に縮める。
const button = (textWidth: number | undefined): SnapshotBox => ({ tag: "a", name: "a", kind: "text", text: "Shop Now", x: 0, y: 0, width: 114.8, height: 40, ...(textWidth === undefined ? {} : { textWidth }), style: { display: "block", "font-size": "14px", "padding-left": "24px", "padding-right": "24px", "text-overflow": "ellipsis", "white-space": "nowrap" }, children: [] });

test("ブラウザで切らずに描いた「…」の 1 行の文字は縮める", () => {
  assert.deepEqual(fitProps(button(65).style, button(65), "Shop Now", 1, true), { minimumScaleFactor: 0.7 });
});

test("ブラウザでも切れていた・描いた幅が分からない「…」の文字は縮めない", () => {
  assert.equal(fitProps(button(90).style, button(90), "Shop Now", 1, true), null);
  assert.equal(fitProps(button(undefined).style, button(undefined), "Shop Now", 1, true), null);
  assert.equal(fitProps(button(65).style, button(65), "Shop Now", 2, true), null);
});
