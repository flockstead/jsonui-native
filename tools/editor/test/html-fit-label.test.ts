// 字が中身の幅を埋める 1 行の短いラベル（html-fit.ts の tightLabel）。実在のページを一括で取り込んで、左右に 32px の余白を取った
// 「Shop Now」のボタンが、ブラウザより少し広い端末・プレビューの書体で「Shop / Now」と 2 行に折れていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SnapshotBox } from "../src/html-import.ts";
import { fitProps } from "../src/html-fit.ts";

const label = (text: string, width: number, textWidth: number, height = 20): SnapshotBox => ({
  tag: "a", name: "a.button", kind: "text", text, x: 0, y: 0, width, height, textWidth, children: [],
  style: { display: "flex", "padding-left": "32px", "padding-right": "32px", "font-size": "16px", "line-height": "20px" },
});

test("字が中身の幅を埋める 1 行の短いラベルは、1 行に限って縮める", () => {
  assert.deepEqual(fitProps({}, label("おすすめを見る", 131.5, 67.5), "おすすめを見る", undefined, false), { maxLines: 1, minimumScaleFactor: 0.7 });
});

test("空きのあるラベル・長い文・何行もの文字は縮めない", () => {
  assert.equal(fitProps({}, label("おすすめを見る", 160, 67.5), "おすすめを見る", undefined, false), null);
  const long = "この商品は数量限定のため、なくなりしだい販売を終えます。";
  assert.equal(fitProps({}, label(long, 390, 326), long, undefined, false), null);
  assert.equal(fitProps({}, label("おすすめを見る", 131.5, 67.5, 40), "おすすめを見る", undefined, false), null);
});
