import { test } from "node:test";
import assert from "node:assert/strict";
import { draftAfterChange, sameDeps } from "../src/draft-text.ts";
import { formatFieldValue, sameField } from "../src/field-value.ts";
import type { Json } from "../src/json.ts";

const sync = (text: string, value: Json | undefined) => draftAfterChange(text, value, sameField, formatFieldValue);

test("外の値が変わったとき、打っている文字が同じ値を表していれば残し、違えば外の値の文字にする", () => {
  // "8" と 8、"8.0" と 8 のような書き方の違いでは欄を飛ばさない。
  assert.equal(sync("8", 8), "8");
  assert.equal(sync("8.0", 8), "8.0");
  // 取り消しで値が戻ったら、外の値の文字にする。
  assert.equal(sync("12", 8), formatFieldValue(8));
  assert.equal(sync("こんにちは❤️", "か\u3099"), formatFieldValue("か\u3099"));
  assert.equal(sync("", undefined), "");
});

test("依存の並びは要素ごとに Object.is で比べる（effect の依存と同じ。NaN は同じ、0 と -0 は違う）", () => {
  const docs = new Map();
  assert.equal(sameDeps([docs, 1, "a"], [docs, 1, "a"]), true);
  assert.equal(sameDeps([docs], [new Map()]), false);
  assert.equal(sameDeps([Number.NaN], [Number.NaN]), true);
  assert.equal(sameDeps([0], [-0]), false);
  assert.equal(sameDeps([], []), true);
  assert.equal(sameDeps([1], [1, 2]), false);
});
