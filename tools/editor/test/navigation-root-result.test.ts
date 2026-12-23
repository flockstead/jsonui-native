// 入れ替え（presentation: "root"）の遷移は、戻る先の画面が残らないので結果を受け取れない（仕様 1.5 節）。
// 空でない onResult を持つ navigate を root にすると、スキーマに通らず、アプリは onResult を報告して捨てる（仕様 1.3 節）。
// 遷移の出し方を変える操作（矢印の「出し方」・「ほかの遷移」の「出し方」）は、そういう遷移を入れ替えにしない（null を返す）か、
// スキーマに通る形にする。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scanNavigations } from "../src/board.ts";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { setPresentation, valueAtPointer } from "../src/navigation.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

const onResult: Json = [{ type: "setState", path: "picked", value: "${result.name} ❤️" }];
const screen = (onTap: Json): Json => ({ version: 1, state: { picked: null }, body: { type: "button", props: { title: "果物を選ぶ ☕" }, onTap } });

/** 結果を受け取る遷移（onResult が空でない）の形と、その場所。 */
const waiting: ReadonlyArray<readonly [string, Json, string]> = [
  ["アクション 1 つ（モーダル）", { type: "navigate", route: "pick", presentation: "modal", onResult }, "/body/onTap"],
  ["列の中（出し方を書いていない = プッシュ）", [{ type: "navigate", route: "pick", onResult }], "/body/onTap/0"],
  ["onResult がアクション 1 つ（シート）", { type: "navigate", route: "pick", presentation: "sheet", onResult: { type: "toast", message: "選びました" } }, "/body/onTap"],
];

test("結果を受け取る遷移（onResult）の出し方を「入れ替え」にしても、スキーマに通る（変えられないなら null）", () => {
  // どの形で崩れるかをまとめて見せる（形の名前 → 書いた navigate）。
  const broken: Record<string, Json> = {};
  for (const [name, onTap, pointer] of waiting) {
    const document = screen(onTap);
    assert.deepEqual(validate(document), [], `${name}: 元の画面はスキーマに通る`);
    const next = setPresentation(document, [pointer], "root");
    if (next !== null && validate(next).length > 0) broken[name] = valueAtPointer(next, pointer) ?? null;
  }
  assert.deepEqual(broken, {});
});

test("push・modal・sheet の間で変えるときは、onResult をそのまま残す（対照）", () => {
  for (const [name, onTap, pointer] of waiting) {
    const document = screen(onTap);
    const before = valueAtPointer(document, pointer);
    assert.ok(isObject(before));
    for (const presentation of ["push", "modal", "sheet"] as const) {
      const next = setPresentation(document, [pointer], presentation);
      assert.ok(next !== null, `${name} → ${presentation}`);
      assert.deepEqual(validate(next), [], `${name} → ${presentation}`);
      const after = valueAtPointer(next, pointer);
      assert.ok(isObject(after));
      assert.equal(after.presentation, presentation);
      assert.deepEqual(after.onResult, before.onResult, `${name} → ${presentation}`);
    }
  }
});

test("onResult が無い・空の遷移は「入れ替え」にできる（対照）", () => {
  const extras: JsonObject[] = [{}, { onResult: [] }, { onResult: null }];
  for (const extra of extras) {
    const document = screen([{ type: "navigate", route: "home", ...extra }]);
    assert.deepEqual(validate(document), []);
    const next = setPresentation(document, ["/body/onTap/0"], "root");
    assert.ok(next !== null, JSON.stringify(extra));
    assert.deepEqual(validate(next), [], JSON.stringify(extra));
    const after = valueAtPointer(next, "/body/onTap/0");
    assert.ok(isObject(after));
    assert.equal(after.presentation, "root");
  }
});

test("見本（catalog-navigate）の結果を受け取る遷移でも同じ", () => {
  const sample = JSON.parse(readFileSync(join(import.meta.dirname, "..", "samples", "catalog", "catalog-navigate.json"), "utf8")) as Json;
  assert.deepEqual(validate(sample), [], "見本はスキーマに通る");
  let checked = 0;
  for (const navigation of scanNavigations(sample).all) {
    const action = valueAtPointer(sample, navigation.path);
    if (!isObject(action)) continue;
    const result = action.onResult;
    if (result === undefined || result === null || (Array.isArray(result) && result.length === 0)) continue;
    checked += 1;
    const next = setPresentation(sample, [navigation.path], "root");
    if (next !== null) assert.deepEqual(validate(next), [], `${navigation.path}: ${JSON.stringify(valueAtPointer(next, navigation.path))}`);
  }
  assert.ok(checked >= 1, `${checked}`);
});
