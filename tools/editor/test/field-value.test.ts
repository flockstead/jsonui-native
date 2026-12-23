import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { formatFieldValue, parseFieldInput } from "../src/field-value.ts";

test("入力の読み方", () => {
  assert.equal(parseFieldInput(""), undefined);
  assert.equal(parseFieldInput("8"), 8);
  assert.equal(parseFieldInput("true"), true);
  assert.equal(parseFieldInput("null"), null);
  assert.equal(parseFieldInput('"8"'), "8");
  assert.deepEqual(parseFieldInput('{"top":8}'), { top: 8 });
  assert.equal(parseFieldInput("Hello"), "Hello");
  assert.equal(parseFieldInput("${state.count + 1}"), "${state.count + 1}");
  assert.equal(parseFieldInput(" 前後の空白 "), " 前後の空白 ");
  assert.equal(parseFieldInput("{壊れた"), "{壊れた");
  assert.equal(parseFieldInput("1e400"), "1e400");
  assert.equal(parseFieldInput("-1e400"), "-1e400");
  assert.equal(parseFieldInput("1e308"), 1e308);
});

test("表示した文字列を読むと元の値に戻る", () => {
  const values: Json[] = [
    "",
    "8",
    " 8",
    "true",
    "null",
    '"引用"',
    "Hello",
    "${state.name}",
    "こんにちは",
    "ＡＢＣ１２３",
    "👨‍👩‍👧",
    "が",
    "❤️",
    "@color/primary",
    0,
    -1.5,
    true,
    false,
    null,
    [],
    {},
    { top: 8, start: "${state.x}" },
    ["a", 1, null],
  ];
  for (const value of values) {
    assert.deepEqual(parseFieldInput(formatFieldValue(value)), value, JSON.stringify(value));
  }
  assert.equal(formatFieldValue(undefined), "");
});

test("そのまま見せてよい文字列は引用符を付けない", () => {
  assert.equal(formatFieldValue("Hello"), "Hello");
  assert.equal(formatFieldValue("${state.name}"), "${state.name}");
  assert.equal(formatFieldValue("8"), '"8"');
  assert.equal(formatFieldValue(""), '""');
});
