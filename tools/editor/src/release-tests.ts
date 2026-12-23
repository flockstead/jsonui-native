// まとめて公開（リリース）の前に、出す画面の保存したテスト（#1159）を回す判定。React に触れない。
// 回すのは右の欄「テスト」と同じ実行器（screen-test-source.ts）で、画面は下書き（公開する版）、部品は配信の部品の束の下書きから引く。

import type { ReleaseEntryInput } from "./hosting-client.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { describeResult, runTests } from "./screen-test-source.ts";

/** 1 つの画面のテストを回した結果。 */
export interface ReleaseTestOutcome {
  screen: string;
  passed: number;
  /** 失敗したテストの名前（無名は「テスト n」）。 */
  failed: string[];
  /** 回せなかった理由（画面が読めない・テストの形が違う）。 */
  error?: string;
}

/** テストを回す画面の名前（選んだ画面と、選んだテストの画面。名前の順）。 */
export function testedScreens(selected: readonly ReleaseEntryInput[]): string[] {
  const names = new Set<string>();
  for (const entry of selected) if ((entry.kind === "screen" || entry.kind === "tests") && entry.name !== null) names.add(entry.name);
  return [...names].sort();
}

/**
 * `names` の画面のうち、テストのある画面にテストを回す。`screens` は画面名 → 下書き、`tests` は画面名 → テストの下書き
 * （`{"screen", "tests"}`）、`library` は部品の束をまとめた表（名前 → 定義）。テストの無い画面は結果に入れない。
 */
export async function runReleaseTests(
  names: readonly string[],
  screens: ReadonlyMap<string, Json | null>,
  tests: ReadonlyMap<string, Json | null>,
  library: JsonObject,
): Promise<ReleaseTestOutcome[]> {
  const outcomes: ReleaseTestOutcome[] = [];
  for (const screen of names) {
    const file = tests.get(screen);
    if (file === undefined || file === null) continue;
    if (!isObject(file) || !Array.isArray(file.tests)) {
      outcomes.push({ screen, passed: 0, failed: [], error: "テストの形が違う" });
      continue;
    }
    if (file.tests.length === 0) continue;
    // 画面が無い（消した）・下書きが無い画面のテストは回さない（公開するものが無いので、公開を止めない）。
    const document = screens.get(screen);
    if (document === undefined || document === null) continue;
    const ran = await runTests(document, file.tests, { components: library });
    if (!ran.ok) {
      outcomes.push({ screen, passed: 0, failed: [], error: ran.error });
      continue;
    }
    const described = ran.value.map(describeResult);
    outcomes.push({ screen, passed: described.filter((d) => d.passed).length, failed: described.filter((d) => !d.passed).map((d) => d.title) });
  }
  return outcomes;
}

/** 失敗した・回せなかったテストがあるか（あれば、公開の前に「承知で公開する」を選んでもらう）。 */
export function hasFailures(outcomes: readonly ReleaseTestOutcome[]): boolean {
  return outcomes.some((o) => o.error !== undefined || o.failed.length > 0);
}

/** 結果を 1 行の文にする。 */
export function outcomeText(outcome: ReleaseTestOutcome): string {
  if (outcome.error !== undefined) return `回せない（${outcome.error}）`;
  const total = outcome.passed + outcome.failed.length;
  return outcome.failed.length === 0 ? `${total} 件すべて通った` : `${total} 件中 ${outcome.failed.length} 件失敗: ${outcome.failed.join("、")}`;
}
