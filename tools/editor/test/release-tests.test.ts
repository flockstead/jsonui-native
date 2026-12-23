import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../src/json.ts";
import { hasFailures, outcomeText, runReleaseTests, testedScreens, type ReleaseTestOutcome } from "../src/release-tests.ts";
import { readTests, testFileValue, testsText } from "../src/screen-test-source.ts";

// まとめて公開の前に、出す画面の保存したテストを回す（#1159）。

const counter: Json = {
  state: { qty: 1 },
  body: { type: "column", children: [{ type: "@component/card" }] },
};
// 画面の components に無い部品は、部品の束の表から引く。
const library = { card: { body: { type: "button", id: "plus", props: { title: "＋" }, onTap: { type: "setState", path: "qty", value: "${state.qty + 1}" } } } };
const pass: Json = { name: "押すと増える", steps: [{ tap: "plus" }, { expect: { state: { qty: 2 } } }] };
const fail: Json = { name: "増えない", steps: [{ expect: { state: { qty: 5 } } }] };

test("選んだ画面と、選んだテストの画面にテストを回す（名前の順、重ねない）", () => {
  assert.deepEqual(
    testedScreens([
      { kind: "tests", name: "b", hash: "1" },
      { kind: "screen", name: "b", hash: "2" },
      { kind: "screen", name: "a", hash: "3" },
      { kind: "app", name: "z", hash: "4" },
      { kind: "theme", name: null, hash: "5" },
    ]),
    ["a", "b"],
  );
  assert.deepEqual(testedScreens([]), []);
});

test("下書きの画面に下書きのテストを回し、部品は束の表から引く。テストの無い画面・無い画面は出さない", async () => {
  const screens = new Map<string, Json | null>([["home", counter], ["about", counter], ["gone", null]]);
  const tests = new Map<string, Json | null>([
    ["home", testFileValue("home", [pass, fail])],
    ["about", testFileValue("about", [pass])],
    ["gone", testFileValue("gone", [pass])],
    ["empty", testFileValue("empty", [])],
    ["broken", { screen: "broken", tests: 1 }],
  ]);
  const outcomes = await runReleaseTests(["about", "broken", "empty", "gone", "home", "none"], screens, tests, library);
  assert.deepEqual(outcomes, [
    { screen: "about", passed: 1, failed: [] },
    { screen: "broken", passed: 0, failed: [], error: "テストの形が違う" },
    { screen: "home", passed: 1, failed: ["増えない"] },
  ]);
  assert.equal(hasFailures(outcomes), true);
  assert.equal(hasFailures(outcomes.slice(0, 1)), false);
  assert.equal(hasFailures([]), false);
  assert.equal(outcomeText(outcomes[0] as ReleaseTestOutcome), "1 件すべて通った");
  assert.equal(outcomeText(outcomes[2] as ReleaseTestOutcome), "2 件中 1 件失敗: 増えない");
  assert.equal(outcomeText(outcomes[1] as ReleaseTestOutcome), "回せない（テストの形が違う）");
  // 部品の束が無ければ、知らない部品を押せず失敗する（束を引いていることの確かめ）。
  const without = await runReleaseTests(["about"], screens, tests, {});
  assert.equal(hasFailures(without), true);
});

test("配信に置く本文は jar のファイルの形で、欄に戻すとテストの配列になる", () => {
  const file = testFileValue("home", [pass]);
  assert.deepEqual(file, { screen: "home", tests: [pass] });
  const text = testsText(file);
  assert.ok(text !== null);
  assert.deepEqual(readTests(text), { ok: true, value: [pass] });
  assert.equal(testsText(testFileValue("home", [])), "");
  assert.equal(testsText({ screen: "home" }), null);
  assert.equal(testsText(null), null);
});
