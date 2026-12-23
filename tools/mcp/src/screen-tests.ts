// 画面のテスト（docs/spec/screen-tests.md）を MCP から回す（#1262）。実行器はエディタの TS の実装（screen-test.ts）をそのまま使い、
// jsonui-test.jar・両実装と同じ判定にする。データの契約を渡すと、jar の --data と同じく見本の応答を given.data の既定にする。

import type { Json } from "../../editor/src/json.ts";
import { mergeEquivalentKeys } from "../../editor/src/json-keys.ts";
import { parseDataContract } from "../../editor/src/release-data.ts";
import { parseScreenDocument, ScreenDocumentError } from "../../editor/src/screen-doc.ts";
import { describeResult } from "../../editor/src/screen-test-source.ts";
import { runScreenTest, withContractDefaults, type ScreenTestFailure } from "../../editor/src/screen-test.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** 1 回に回せるテストの数の上限。 */
export const MAX_TESTS = 200;

export interface ScreenTestsOutcome {
  passed: number;
  failed: number;
  results: Array<{ name: string; passed: boolean; failures: ScreenTestFailure[]; lines: string[] }>;
  /** 渡したデータの契約を読めなかった所（読めた見本だけを使う）。 */
  optionErrors: string[];
}

/** テストの並び（配列か、jar のファイルの形 `{ screen, tests }`）を取り出す。形が違えば null。 */
export function testsOf(value: Json): Json[] | null {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === "object" && Array.isArray(value.tests)) return value.tests;
  return null;
}

/** 画面にテストを回す。画面が読めなければ error。 */
export async function runScreenTests(document: Json, tests: readonly Json[], options: { data?: Json; componentLibrary?: Json } = {}): Promise<Result<ScreenTestsOutcome>> {
  let doc;
  try {
    // 両実装のパーサと同じく、正規等価なキーはまとめて読む（エディタの欄・jar と同じ結果にする）。
    doc = parseScreenDocument(mergeEquivalentKeys(document), options.componentLibrary === undefined ? null : mergeEquivalentKeys(options.componentLibrary));
  } catch (e) {
    if (e instanceof ScreenDocumentError) return fail(`画面が読めない（${e.message}）`);
    throw e;
  }
  const contract = options.data === undefined ? null : parseDataContract(options.data);
  const responses = contract?.contract.responses ?? [];
  const results: ScreenTestsOutcome["results"] = [];
  for (const [index, test] of tests.entries()) {
    const merged = mergeEquivalentKeys(test);
    const result = await runScreenTest(doc, responses.length === 0 ? merged : withContractDefaults(doc, merged, responses));
    const described = describeResult(result, index);
    results.push({ name: described.title, passed: described.passed, failures: result.failures, lines: described.lines });
  }
  const passed = results.filter((r) => r.passed).length;
  return ok({ passed, failed: results.length - passed, results, optionErrors: contract?.errors ?? [] });
}
