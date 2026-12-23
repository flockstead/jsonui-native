// CSS の font-family を sdui-json-native の fontFamily に写す（#868）。汎用の分類だけを写し、名前のある書体は知らせに回す。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fontFamilyOf } from "../src/html-fonts.ts";

test("先頭が汎用名なら、その分類（sans-serif・system-ui は標準なので書かない）", () => {
  assert.deepEqual(fontFamilyOf("serif"), { family: "serif" });
  assert.deepEqual(fontFamilyOf("monospace"), { family: "monospace" });
  assert.deepEqual(fontFamilyOf("ui-rounded, sans-serif"), { family: "rounded" });
  assert.deepEqual(fontFamilyOf("sans-serif"), {});
  assert.deepEqual(fontFamilyOf("system-ui, -apple-system, sans-serif"), {});
});

test("名前のある書体は、並びの中の最初の汎用名の分類で描き、名前を返す", () => {
  assert.deepEqual(fontFamilyOf('"Example Headline", Georgia, serif'), { family: "serif", named: "Example Headline" });
  assert.deepEqual(fontFamilyOf("'Brand Sans', Helvetica, Arial, sans-serif"), { named: "Brand Sans" });
  assert.deepEqual(fontFamilyOf('"Noto Sans JP"'), { named: "Noto Sans JP" });
  assert.deepEqual(fontFamilyOf("Menlo, MONOSPACE"), { family: "monospace", named: "Menlo" });
});

test("空・未設定は何も書かない", () => {
  assert.deepEqual(fontFamilyOf(undefined), {});
  assert.deepEqual(fontFamilyOf(""), {});
  assert.deepEqual(fontFamilyOf(" , "), {});
});
