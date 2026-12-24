// 公開の前の検査をまとめて呼ぶ入口。スキーマ・公開の前の検査（release-check.ts）・画面のテスト・状態をたどる検査を、
// 1 回の呼び出しで決まった順に回し、見つけたものを同じ形で返す。ブラウザにも Node にも依存しない（配信のサーバからも呼べる）。
//
// - スキーマの検査の関数は呼ぶ側が渡す（ブラウザ・Node は validate.ts の createReleaseValidators。Workers では実行中に関数を
//   作れないので、前もって作ったものを渡す）。
// - スキーマに通らない画面は、テストとたどる検査に渡さない。部品の束・契約が読めないときは、どの画面も渡さない（誤った報告になる）。
//   回さなかったものは skipped に理由を付けて返す。「見つからなかった」と「見ていない」を混ぜない。
// - たどる検査は、時間でなく回数（limits）で打ち切る。同じ入力なら同じ結果にし、計算の間は時計が進まない所でも止まるように。
//   時間でも止めたい呼ぶ側は signal を渡す。
// - 見つけたもののどれで公開を止めるかは、ここでは決めない（stage と kind で呼ぶ側が選ぶ）。

import { exploreScreens, matches } from "./explore-screens.ts";
import type { ExploreLimits } from "./explore.ts";
import { mergeLibraries } from "./component-library.ts";
import { isObject, type Json } from "./json.ts";
import { parseAppCapabilities } from "./release-app.ts";
import { checkRelease, type CheckIssue, type CheckScreen } from "./release-check.ts";
import { parseDataContract } from "./release-data.ts";
import { isUncertainFinding } from "./release-explore.ts";
import { checkBranchValues } from "./release-branch-values.ts";
import { checkSchema, documentLabel, type NamedDocument } from "./release-schema.ts";
import { checkThemeDefaults, mergeThemes } from "./release-theme.ts";
import { parseScreenDocument } from "./screen-doc.ts";
import { describeResult, runTests } from "./screen-test-source.ts";
import type { ReleaseValidators } from "./validate.ts";

/** 結果の形の版。GateReport・GateIssue の形か意味を変えたら上げる（検査の中身の版は呼ぶ側が渡す build）。 */
export const GATE_FORMAT = 1;

/** 渡せる JSON の深さ。これより深いものは検査の再帰が持たないことがあるので、中身を見ずに断る（端末が読む深さの上限と同じ）。 */
export const MAX_GATE_DEPTH = 512;

/** 検査の段。input は渡したもの（データの契約・アプリの能力宣言・部品の束の組）そのものの誤り。 */
export type GateStage = "input" | "schema" | "check" | "tests" | "explore";

export interface GateInput {
  /** 公開した後にある画面の全部（遷移・結果の受け渡しを組で見る）。 */
  screens: readonly CheckScreen[];
  apps?: readonly NamedDocument[];
  libraries?: readonly NamedDocument[];
  themes?: readonly NamedDocument[];
  /** 画面のテスト。document は `{"screen", "tests"}`（sdui-test.jar のファイルと同じ）。 */
  tests?: ReadonlyArray<{ screen: string; document: Json }>;
  /** データの契約（schema/data-contract.schema.json）。 */
  contract?: Json;
  /** アプリの能力宣言（schema/app-capabilities.schema.json）。 */
  capabilities?: Json;
}

export interface GateOptions {
  validators: ReleaseValidators;
  /** 検査のコードの版（コミットなど）。結果にそのまま入れる。 */
  build?: string | null;
  /** テストとたどる検査を回す画面（変えた画面だけにして時間を減らす）。省くと全部。 */
  targets?: readonly string[];
  /** 画面のテストを回すか（既定は回す）。 */
  runTests?: boolean;
  /** 状態をたどるか（既定はたどる）。false でなければ上限を渡せる。 */
  explore?: boolean | { limits?: Partial<ExploreLimits>; signal?: AbortSignal; yieldMs?: number };
  /** 公開の前の検査の調整（checkRelease と同じ）。 */
  check?: Pick<NonNullable<Parameters<typeof checkRelease>[2]>, "checkRoutes" | "knownRoutes" | "functions" | "components" | "actions" | "library">;
}

export interface GateIssue {
  stage: GateStage;
  /** check は CheckIssue の kind、explore は見つけたものの種類、それ以外は段の名前。 */
  kind: string;
  /** 画面の名前か、`(app)`・`(束)`・`(テーマ)`・`(data)`・`(capabilities)`・`(tests 画面の名前)`。 */
  screen: string;
  /** 場所（JSON Pointer。explore は `body.children.0` の形、tests はテストの名前）。無ければ空。 */
  path: string;
  message: string;
}

export interface GateReport {
  /** 検査の版。 */
  version: { format: number; build: string | null };
  issues: GateIssue[];
  /** 回さなかった・途中でやめた検査と、その理由。全部の画面で回さなかったものは screen が空。 */
  skipped: Array<{ stage: GateStage; screen: string; reason: string }>;
  /** 通った・落ちたテストの数。 */
  tests: { passed: number; failed: number };
}

/** 公開する組を検査する。中身の誤りでは投げず、issues か skipped に入れて返す。signal で止めたときは ExploreAborted を投げる。 */
export async function checkForRelease(input: GateInput, options: GateOptions): Promise<GateReport> {
  const { screens, apps = [], libraries = [], themes = [], tests = [] } = input;
  const report: GateReport = { version: { format: GATE_FORMAT, build: options.build ?? null }, issues: [], skipped: [], tests: { passed: 0, failed: 0 } };
  const { issues, skipped } = report;

  const known = new Set(screens.map((s) => s.name));
  for (const name of new Set(options.targets ?? [])) {
    if (!known.has(name)) issues.push({ stage: "input", kind: "input", screen: name, path: "", message: "検査する画面に指定した名前の画面が無い" });
  }
  const deep = tooDeep(input);
  if (deep.length > 0) {
    for (const screen of deep) issues.push({ stage: "input", kind: "input", screen, path: "", message: `入れ子が深すぎて検査できない（${MAX_GATE_DEPTH} 段まで）` });
    for (const stage of ["schema", "check", "tests", "explore"] as const) skipped.push({ stage, screen: "", reason: "入れ子が深すぎるものがある" });
    return report;
  }

  const declared = input.capabilities === undefined ? null : parseAppCapabilities(input.capabilities);
  for (const error of declared?.errors ?? []) issues.push({ stage: "input", kind: "input", screen: "(capabilities)", path: error.path, message: error.message });
  const contract = input.contract === undefined ? null : parseDataContract(input.contract);
  for (const error of contract?.errors ?? []) issues.push({ stage: "input", kind: "input", screen: "(data)", ...splitPath(error) });

  // 画面の名前と札（`(束)` など）が同じでも取り違えないように、画面とそれ以外を分けて見る。
  const screenIssues = checkSchema(options.validators, screens, [], [], []);
  const sharedIssues = checkSchema(options.validators, [], apps, libraries, themes);
  for (const issue of [...screenIssues, ...sharedIssues]) issues.push({ stage: "schema", kind: "schema", ...issue });
  // 式の分かれ道の文字の誤りは、端末が既定値で描くだけなので、テストと状態をたどる検査は止めない（invalid に入れない）。
  for (const issue of checkBranchValues(options.validators, screens, apps, libraries)) issues.push({ stage: "schema", kind: "schema", ...issue });
  const invalid = new Set(screenIssues.map((issue) => issue.screen));
  const broken = new Set(sharedIssues.map((issue) => issue.screen));

  const merged = mergeLibraries(libraries.map((l) => ({ name: l.name ?? "", document: l.document })));
  for (const duplicate of merged.duplicates) issues.push({ stage: "input", kind: "input", screen: "(束)", path: "", message: `同じ名前の部品が 2 つの束にある: ${duplicate}` });
  const componentLibrary: Json | null = libraries.length === 0 ? null : { components: merged.table };
  const checked = checkTogether(input, componentLibrary, { ...options.check, app: declared?.capabilities ?? null, data: contract?.contract ?? null });
  for (const issue of checked) issues.push({ stage: "check", kind: issue.kind, screen: issue.screen ?? documentLabel("app", issue.app), path: issue.path, message: issue.message });

  const wanted = options.targets === undefined ? null : new Set(options.targets);
  const targets = screens.filter((s) => wanted === null || wanted.has(s.name));
  const libraryBroken = libraries.some((l) => broken.has(documentLabel("束", l.name)));
  /** その画面を動かせない理由（動かせれば null）。 */
  const reasonOf = (name: string): string | null => {
    if (libraryBroken) return "部品の束がスキーマに合わない";
    if (contract !== null && contract.errors.length > 0) return "データの契約を読めない";
    return invalid.has(name) ? "画面がスキーマに合わない" : null;
  };

  if (options.runTests !== false) {
    const documents = new Map(targets.map((s) => [s.name, s.document]));
    for (const { screen, document: file } of tests) {
      const document = documents.get(screen);
      if (document === undefined) {
        if (!known.has(screen)) issues.push({ stage: "tests", kind: "tests", screen, path: "", message: "テストの画面が無い" });
        continue;
      }
      if (!isObject(file) || !Array.isArray(file.tests)) {
        issues.push({ stage: "tests", kind: "tests", screen, path: "", message: "テストの形が違う（{\"screen\", \"tests\": […]} で書く）" });
        continue;
      }
      if (file.tests.length === 0) {
        skipped.push({ stage: "tests", screen, reason: "テストのファイルにテストが 1 件も無い" });
        continue;
      }
      const reason = reasonOf(screen);
      if (reason !== null) {
        skipped.push({ stage: "tests", screen, reason });
        continue;
      }
      const ran = await runTests(document, file.tests, componentLibrary, contract?.contract.responses ?? []);
      if (!ran.ok) {
        issues.push({ stage: "tests", kind: "tests", screen, path: "", message: ran.error });
        continue;
      }
      ran.value.map(describeResult).forEach((result) => {
        if (result.passed) report.tests.passed++;
        else {
          report.tests.failed++;
          issues.push({ stage: "tests", kind: "tests", screen, path: result.title, message: result.lines.join(" / ") });
        }
      });
    }
  }

  if (options.explore !== false) {
    const { limits, signal, yieldMs } = typeof options.explore === "object" ? options.explore : {};
    const list: Array<{ name: string; json: Json }> = [];
    for (const { name, document } of targets) {
      const reason = reasonOf(name);
      if (reason === null) list.push({ name, json: document });
      else skipped.push({ stage: "explore", screen: name, reason });
    }
    // 契約が読めないときは list が空（exploreScreens は形の違う契約で投げるので、呼ばない）。
    const outcomes = list.length === 0 ? [] : await exploreScreens(list, {
      timeoutMs: Number.POSITIVE_INFINITY,
      ...(componentLibrary === null ? {} : { library: componentLibrary }),
      ...(input.contract === undefined ? {} : { contract: input.contract }),
      ...(limits === undefined ? {} : { limits }),
      ...(signal === undefined ? {} : { signal }),
      ...(yieldMs === undefined ? {} : { yieldMs }),
    });
    const json = new Map(list.map((s) => [s.name, s.json]));
    for (const { name, result, error } of outcomes) {
      if (result === null) {
        issues.push({ stage: "explore", kind: "explore", screen: name, path: "", message: `画面が読めない（${error ?? "たどれない"}）` });
        continue;
      }
      if (result.truncated) skipped.push({ stage: "explore", screen: name, reason: `上限に届いて途中でやめた（${result.truncatedBy.join("・")}）` });
      if (result.findings.length === 0) continue;
      const doc = parseScreenDocument(json.get(name) ?? null, componentLibrary);
      // 見本の無いデータソースが 1 つでもあれば、そのデータが届いた後の入口はたどれていない。
      const responses = contract?.contract.responses ?? [];
      const hasSamples = doc !== null && doc.data.every(([, source]) => responses.some((r) => matches(r.match, source.request)));
      for (const finding of result.findings) {
        if (isUncertainFinding(doc, finding, hasSamples)) continue;
        issues.push({ stage: "explore", kind: finding.kind, screen: name, path: finding.location, message: finding.message });
      }
    }
  }
  return report;
}

/** 契約の誤り（`/responses/0: …`）を、場所と文に分ける。 */
function splitPath(error: string): { path: string; message: string } {
  const at = error.startsWith("/") ? error.indexOf(": ") : -1;
  return at < 0 ? { path: "", message: error } : { path: error.slice(0, at), message: error.slice(at + 2) };
}

/** 深すぎるものの、報告に出す名前。 */
function tooDeep(input: GateInput): string[] {
  const all: Array<[string, Json | undefined]> = [
    ...input.screens.map((s): [string, Json] => [s.name, s.document]),
    ...(input.apps ?? []).map((a): [string, Json] => [documentLabel("app", a.name), a.document]),
    ...(input.libraries ?? []).map((l): [string, Json] => [documentLabel("束", l.name), l.document]),
    ...(input.themes ?? []).map((t): [string, Json] => [documentLabel("テーマ", t.name), t.document]),
    ...(input.tests ?? []).map((t): [string, Json] => [`(tests ${t.screen})`, t.document]),
    ["(data)", input.contract],
    ["(capabilities)", input.capabilities],
  ];
  return all.filter(([, document]) => document !== undefined && deeperThan(document, MAX_GATE_DEPTH)).map(([name]) => name);
}

/** 入れ子が limit 段より深いか。深い JSON を測るので再帰しない。 */
function deeperThan(value: Json, limit: number): boolean {
  let level: Json[] = [value];
  for (let depth = 0; level.length > 0; depth++) {
    if (depth > limit) return true;
    const next: Json[] = [];
    for (const item of level) {
      if (typeof item !== "object" || item === null) continue;
      for (const child of Object.values(item)) if (typeof child === "object" && child !== null) next.push(child as Json);
    }
    level = next;
  }
  return false;
}

/** 組を checkRelease にかける。骨格・テーマはいくつあってもよい（まとめ方は release-check.ts の checkDrafts と同じ）。 */
function checkTogether(input: GateInput, componentLibrary: Json | null, options: NonNullable<Parameters<typeof checkRelease>[2]>): Array<CheckIssue & { app?: string }> {
  const { screens, apps = [], themes = [] } = input;
  // どの画面がどのテーマで描かれるかは決まらないので、どのテーマにも無い名前だけを知らせ、地に溶けた色はテーマが 1 つのときだけ比べる。
  const theme = themes.length === 0 ? null : themes.length === 1 ? (themes[0]?.document ?? null) : mergeThemes(themes.map((t) => t.document));
  const all = { ...options, theme, componentLibrary, contrast: themes.length === 1 ? theme : null };
  // 骨格が 1 つなら、画面がその骨格で開かれると決まるので、画面に渡す値の渡し忘れも見る。
  const only = apps.length === 1 ? apps[0] : undefined;
  const issues: Array<CheckIssue & { app?: string }> = checkRelease(screens, only?.document ?? null, all).map((issue) =>
    issue.screen === null && only?.name !== undefined ? { ...issue, app: only.name } : issue,
  );
  if (apps.length > 1) {
    const seen = new Set(issues.filter((i) => i.screen === null).map((i) => `${i.kind} ${i.path} ${i.message}`));
    for (const app of apps) {
      for (const issue of checkRelease(screens, app.document, all)) {
        if (issue.screen !== null || seen.has(`${issue.kind} ${issue.path} ${issue.message}`)) continue;
        issues.push(app.name === undefined ? issue : { ...issue, app: app.name });
      }
    }
  }
  for (const entry of themes) {
    for (const found of checkThemeDefaults(entry.document)) issues.push({ screen: null, kind: "theme", ...found, path: `${documentLabel("テーマ", entry.name)}${found.path}` });
  }
  return issues;
}
