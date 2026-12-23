// エディタの画面で書いた画面のテスト（docs/spec/screen-tests.md）を読み、選んだ画面に回す（#1067）。
// JSON は両実装のパーサと同じ規則（入れ子の深さ・有限な数・結合文字の続く長さ・正規等価なキーをまとめる）で読み、
// jsonui-test.jar と同じ結果になるようにする。書き出す形は jar が読むファイル（`{"screen", "tests"}`）と同じ。React に触れない。

import { isObject, type Json } from "./json.ts";
import { mergeEquivalentKeys } from "./json-keys.ts";
import { parseScreenDocument, ScreenDocumentError } from "./screen-doc.ts";
import { runScreenTest, withContractDefaults, type ScreenTestResult } from "./screen-test.ts";
import { fail, ok, type Result } from "./result.ts";

/** 入れ子の深さの上限（両実装の JSON のパーサと同じ）。 */
const MAX_NESTING = 512;
/** キーの結合文字の続く長さの上限（両実装の JsonKeys.MAX_COMBINING_RUN。U+034F は並びを区切る）。 */
const MAX_COMBINING_RUN = 30;
const MARK = /\p{M}/u;

function exceedsCombiningRun(text: string): boolean {
  let run = 0;
  for (const ch of text) {
    if (ch !== "͏" && MARK.test(ch)) {
      run++;
      if (run > MAX_COMBINING_RUN) return true;
    } else run = 0;
  }
  return false;
}

/** 両実装のパーサが読まない形なら、その理由。 */
function problemOf(value: Json, depth: number): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? null : "数が範囲を超えている";
  if (!Array.isArray(value) && !isObject(value)) return null;
  if (depth + 1 > MAX_NESTING) return `入れ子が ${MAX_NESTING} 段を超えている`;
  if (Array.isArray(value)) {
    for (const item of value) {
      const p = problemOf(item, depth + 1);
      if (p !== null) return p;
    }
    return null;
  }
  for (const [key, item] of Object.entries(value)) {
    if (exceedsCombiningRun(key)) return `キーに結合文字が ${MAX_COMBINING_RUN} より多く続く`;
    const p = problemOf(item as Json, depth + 1);
    if (p !== null) return p;
  }
  return null;
}

/** JSON の文字を、両実装のパーサと同じ規則で読む。読めなければ error。 */
export function readJson(text: string): Result<Json> {
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch (e) {
    return fail(`JSON として読めない（${e instanceof Error ? e.message : String(e)}）`);
  }
  const problem = problemOf(value, 0);
  return problem === null ? ok(mergeEquivalentKeys(value)) : fail(problem);
}

/** テストの並び（`[テスト…]` か、jar のファイルの形 `{"screen", "tests": [テスト…]}`）。読めなければ error。 */
export function readTests(text: string): Result<Json[]> {
  if (text.trim() === "") return ok([]);
  const read = readJson(text);
  if (!read.ok) return read;
  const v = read.value;
  if (Array.isArray(v)) return ok(v);
  if (isObject(v) && Array.isArray(v.tests)) return ok(v.tests);
  return fail("テストの配列か、{\"screen\": 画面, \"tests\": [テスト…]} の形で書く");
}

/**
 * 画面にテストを回した結果。画面が読めなければ error。responses（データの契約の行）を渡すと、当たるデータソースの見本の応答を
 * `given.data` の既定にする（jsonui-test.jar --data と同じ）。
 */
export async function runTests(
  document: Json,
  tests: readonly Json[],
  library: Json | null = null,
  responses: ReadonlyArray<{ match: Readonly<Record<string, Json>>; sample: Json }> = [],
): Promise<Result<ScreenTestResult[]>> {
  let doc;
  try {
    doc = parseScreenDocument(document, library);
  } catch (e) {
    if (e instanceof ScreenDocumentError) return fail(`画面が読めない（${e.message}）`);
    throw e;
  }
  const results: ScreenTestResult[] = [];
  for (const test of tests) results.push(await runScreenTest(doc, responses.length === 0 ? test : withContractDefaults(doc, test, responses)));
  return ok(results);
}

/** jsonui-test.jar が読むファイルの中身（リポジトリに置いて CI で回す）。 */
export function testFile(screen: string, tests: readonly Json[]): string {
  return `${JSON.stringify({ screen, tests }, null, 2)}\n`;
}

/** 結果を 1 行ずつの文に（失敗は「手順 n・確かめ・先：説明」）。 */
export function describeResult(result: ScreenTestResult, index: number): { passed: boolean; title: string; lines: string[] } {
  const title = result.name ?? `テスト ${index + 1}`;
  const lines = result.failures.map((f) => `${f.step < 0 ? "テスト全体" : `手順 ${f.step}`}・${f.check}${f.target === "" ? "" : `（${f.target}）`}：${f.message}`);
  return { passed: result.failures.length === 0, title, lines };
}

/** 配信に置く画面のテストの本文（jsonui-test.jar のファイルと同じ形。#1159）。 */
export function testFileValue(screen: string, tests: readonly Json[]): Json {
  return { screen, tests: [...tests] };
}

/** 配信から読んだ本文（`{"screen", "tests"}`）を、右の欄で書く形（テストの配列を 2 字下げ）にする。形が違えば null。 */
export function testsText(file: Json | null): string | null {
  if (!isObject(file) || !Array.isArray(file.tests)) return null;
  return file.tests.length === 0 ? "" : JSON.stringify(file.tests, null, 2);
}
