import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../src/json.ts";
import { readJson, readTests, runTests, testFile } from "../src/screen-test-source.ts";

const screen = {
  state: { qty: 1 },
  body: { type: "column", children: [{ type: "button", id: "plus", props: { title: "＋" }, onTap: { type: "setState", path: "qty", value: "${state.qty + 1}" } }] },
};

test("両実装のパーサが読まない JSON は断る（範囲外の数・深すぎる入れ子・結合文字の長い並び）", () => {
  assert.equal(readJson("[1e400]").ok, false);
  assert.equal(readJson(`${"[".repeat(513)}${"]".repeat(513)}`).ok, false);
  assert.ok(readJson(`${"[".repeat(512)}${"]".repeat(512)}`).ok);
  assert.equal(readJson(JSON.stringify({ [`a${"́".repeat(31)}`]: 1 })).ok, false);
  assert.ok(readJson(JSON.stringify({ [`a${"́".repeat(30)}`]: 1 })).ok);
  // 正規等価なキーは 1 つにまとめる（綴りは最初、値は最後）。
  assert.deepEqual(readJson('{"\\u304c": 1, "\\u304b\\u3099": 2}'), { ok: true, value: { "\u304c": 2 } });
});

test("テストの配列と jar のファイルの形のどちらも読み、書いた画面に回す", async () => {
  const tests: Json[] = [
    { name: "押すと増える ❤️", steps: [{ tap: "plus" }, { expect: { state: { qty: 2 } } }] },
    { name: "落ちる", steps: [{ expect: { state: { qty: 5 } } }] },
  ];
  for (const text of [JSON.stringify(tests), testFile("s", tests)]) {
    const read = readTests(text);
    assert.ok(read.ok);
    const ran = await runTests(screen, read.value);
    assert.ok(ran.ok);
    assert.deepEqual(ran.value.map((r) => r.failures.map((f) => `${f.step} ${f.check} ${f.target}`)), [[], ["0 state state.qty"]]);
  }
  assert.deepEqual(readTests("  "), { ok: true, value: [] });
  assert.equal(readTests('{"tests": 1}').ok, false);
  assert.equal((await runTests([], [])).ok, false);
});
