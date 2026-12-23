import assert from "node:assert/strict";
import { test } from "node:test";

import { colorLabel, colorWord } from "../src/color-words.ts";

test("テーマの色の名前に役目の呼び名を添える（知らない名前はそのまま）", () => {
  assert.equal(colorLabel("bg"), "背景（bg）");
  assert.equal(colorLabel("onInk"), "濃い地の上の文字（onInk）");
  assert.equal(colorLabel("冬の青 ❄️"), "冬の青 ❄️");
  assert.equal(colorWord("toString"), null);
  assert.equal(colorWord("constructor"), null);
});
