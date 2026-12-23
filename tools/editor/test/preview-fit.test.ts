// プレビューで maxLines に入りきらない文字を縮める割合（仕様 12 節の minimumScaleFactor。preview-fit.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitScale, minimumScaleOf } from "../src/preview-fit.ts";

test("maxLines があって 0 より大きく 1 未満のときだけ縮める", () => {
  assert.equal(minimumScaleOf({ maxLines: 1, minimumScaleFactor: 0.5 }), 0.5);
  assert.equal(minimumScaleOf({ maxLines: 1000, minimumScaleFactor: 0.001 }), 0.001);
  assert.equal(minimumScaleOf({ minimumScaleFactor: 0.5 }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 1, minimumScaleFactor: 1 }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 1, minimumScaleFactor: 0 }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 1, minimumScaleFactor: -0.5 }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 1, minimumScaleFactor: "0.5" }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 0, minimumScaleFactor: 0.5 }), undefined);
  assert.equal(minimumScaleOf({ maxLines: 1.5, minimumScaleFactor: 0.5 }), undefined);
});

test("入るなら 1、入らなければ入るいちばん大きい割合、割合の下限でも入らなければ下限", () => {
  assert.equal(fitScale(0.5, () => false), 1);
  // 幅 100 に、割合 1 で 130 の文字 → 100/130 ≒ 0.769
  const s = fitScale(0.5, (k) => 130 * k > 100);
  assert.ok(s <= 100 / 130 && s > 100 / 130 - 0.001, String(s));
  assert.equal(fitScale(0.5, () => true), 0.5);
});
