// リポジトリの見本（tools/editor/samples）を、そのまま配信に公開する手順。main に入ったときに Workers Builds の
// デプロイ（scripts/deploy.mjs → scripts/publish-samples.ts）から動く。管理 API と同じ検査（document.ts）と
// 同じ札の張り替え（store.ts）を使い、D1 への道だけが違う（Worker の中の D1 ではなく、Cloudflare の API）。
//
// 何をするかは planEntry が決める（純粋な関数）。中身のハッシュで比べるので、公開中と同じものは何もしない。
// リポジトリのファイルがある名前は、リポジトリが正（管理 API で直した下書きより優先する）。ただし、上書きするのは
// リポジトリの中身が公開中から変わったときだけで、変わっていなければ管理 API の下書きには触らない。上書きした下書きの
// 中身は消えない（blobs に残り、履歴に「下書き」として残る）。

import { checkApp, checkComponentLibrary, checkDocument, checkScreenTests, checkTheme, type CheckedDocument } from "./document.ts";
import { normalizeLocale } from "./locale.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, localeEntryName, TESTS_ENTRY_PREFIX, THEME_ENTRY, THEMES_ENTRY_PREFIX, type Screen, type Store } from "./store.ts";

/** 公開する見本 1 つ。`kind` で検査と札の名前が決まる。 */
export interface SampleEntry {
  kind: "screen" | "theme" | "namedTheme" | "app" | "components" | "tests" | "locale";
  /** 画面名・アプリ名・部品の束の名前・名前付きのテーマの名前（既定のテーマは "theme"）。画面のテストは、テストする画面の名前。言語の版は `<画面名>@<言語タグ>`。 */
  name: string;
  /** 読んだ元のファイル（報告に出すだけ）。 */
  source: string;
  text: string;
}

/**
 * 1 つの見本をどうするか。
 * - `unchanged`: 公開中も下書きもリポジトリと同じ
 * - `keepDraft`: 公開中はリポジトリと同じで、管理 API の下書きだけが違う（リポジトリは変わっていないので触らない）
 * - `publishDraft`: 下書きがすでにリポジトリと同じなので、公開だけする
 * - `create`: 配信にまだ無い
 * - `update`: 公開中から変わった（下書きは公開中と同じか無い）
 * - `overwriteDraft`: 公開中から変わり、管理 API の公開していない下書きもある。リポジトリで上書きする
 */
export type Plan = "unchanged" | "keepDraft" | "publishDraft" | "create" | "update" | "overwriteDraft";

export function planEntry(current: Screen | null, hash: string): Plan {
  if (current === null) return "create";
  const { draftHash, publishedHash } = current;
  if (publishedHash === hash) return draftHash === hash ? "unchanged" : "keepDraft";
  if (draftHash === hash) return "publishDraft";
  if (draftHash === null || draftHash === publishedHash) return "update";
  return "overwriteDraft";
}

export interface EntryReport {
  kind: SampleEntry["kind"];
  name: string;
  source: string;
  /** `invalid`（検査で断った）・`conflict`（途中で別の保存が入った）・`failed`（D1 の失敗）は失敗として数える。 */
  result: Plan | "invalid" | "conflict" | "failed";
  hash?: string;
  /** 上書きした・残した管理 API の下書きのハッシュ。 */
  draftHash?: string;
  message?: string;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * 見本の置き場（tools/editor/samples）のファイルを、公開する見本の並びにする。`path` は置き場からの相対パス（`/` 区切り）。
 * - `<アプリ>/<画面名>.json` → 画面（ファイル名が画面名）
 * - `<名前>.theme.json` → どれかの骨格の `theme` が `<名前>` を指していれば名前付きのテーマ（`/v1/themes/<名前>`）、
 *   どの骨格も指していなければ既定のテーマ（`/v1/theme`。既定は 1 つだけなので、2 つあれば問題にする）
 * - `<アプリ>.app.json` → アプリの骨格
 * - `<束の名前>.components.json` → 部品の束（仕様 1.6 節）
 * それ以外（README など）は無視する。部品の束を先に（画面が使う部品を先に置く）、次に画面、画面のテスト、テーマ・骨格を後に並べる
 * （骨格のタブが指す画面・骨格が指すテーマを先に置く）。
 *
 * `testFiles` は画面のテストの置き場（tools/editor/screen-tests。#1172）のファイルで、`<アプリ>/<画面名>.json` が
 * 札 `_tests.<画面名>` になる。テストする画面が見本に無い・画面と違うアプリのフォルダに置いたものは問題にする。
 *
 * `localeFiles` は画面の言語の版の置き場（tools/editor/screen-locales。#1626）のファイルで、`<アプリ>/<画面名>@<言語タグ>.json` が
 * 札 `_locale.<画面名>@<言語タグ>` になる（言語タグは形をそろえて書く）。画面が見本に無い・違うフォルダのものは問題にする。
 */
export function collectSamples(
  files: ReadonlyArray<{ path: string; text: string }>,
  testFiles: ReadonlyArray<{ path: string; text: string }> = [],
  localeFiles: ReadonlyArray<{ path: string; text: string }> = [],
): { entries: SampleEntry[]; problems: string[] } {
  const screens: SampleEntry[] = [];
  const themes: SampleEntry[] = [];
  const apps: SampleEntry[] = [];
  const libraries: SampleEntry[] = [];
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const named = themesNamedBySkeletons(files);
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const parts = file.path.split("/");
    const base = parts[parts.length - 1] ?? "";
    let entry: SampleEntry | null = null;
    if (parts.length === 1 && base.endsWith(".theme.json")) {
      const name = base.slice(0, -".theme.json".length);
      entry = named.has(name) ? { kind: "namedTheme", name, source: file.path, text: file.text } : { kind: "theme", name: "theme", source: file.path, text: file.text };
    } else if (parts.length === 1 && base.endsWith(".components.json")) {
      entry = { kind: "components", name: base.slice(0, -".components.json".length), source: file.path, text: file.text };
    } else if (parts.length === 1 && base.endsWith(".app.json")) {
      entry = { kind: "app", name: base.slice(0, -".app.json".length), source: file.path, text: file.text };
    } else if (parts.length === 2 && base.endsWith(".json")) {
      entry = { kind: "screen", name: base.slice(0, -".json".length), source: file.path, text: file.text };
    }
    if (entry === null) continue;
    if (entry.kind !== "theme" && !NAME.test(entry.name)) {
      problems.push(`${file.path}: 名前は英数字で始まり、英数字・-・_ の 64 文字まで`);
      continue;
    }
    const key = entryKey(entry);
    const other = seen.get(key);
    if (other !== undefined) {
      problems.push(entry.kind === "theme" ? `既定のテーマ（どの骨格の theme も指していないテーマ）が 2 つある（${other}・${file.path}）` : `${file.path}: ${other} と同じ名前`);
      continue;
    }
    seen.set(key, file.path);
    (entry.kind === "screen" ? screens : entry.kind === "theme" || entry.kind === "namedTheme" ? themes : entry.kind === "components" ? libraries : apps).push(entry);
  }
  const tests = collectTests(testFiles, screens, problems);
  const locales = collectLocales(localeFiles, screens, problems);
  return { entries: [...libraries, ...screens, ...locales, ...tests, ...themes, ...apps], problems };
}

/** 画面のテストの置き場のファイルを、公開する見本にする（collectSamples の続き）。`.json` でないもの・深さの違うものは無視する。 */
function collectTests(files: ReadonlyArray<{ path: string; text: string }>, screens: readonly SampleEntry[], problems: string[]): SampleEntry[] {
  const folderOf = new Map(screens.map((screen) => [screen.name, screen.source.split("/")[0]]));
  const tests: SampleEntry[] = [];
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const parts = file.path.split("/");
    const base = parts[1] ?? "";
    if (parts.length !== 2 || !base.endsWith(".json")) continue;
    const name = base.slice(0, -".json".length);
    const folder = folderOf.get(name);
    if (folder === undefined) problems.push(`screen-tests/${file.path}: テストする画面「${name}」が見本に無い`);
    else if (folder !== parts[0]) problems.push(`screen-tests/${file.path}: 画面は ${folder}/ にある（同じアプリのフォルダに置く）`);
    else tests.push({ kind: "tests", name, source: `screen-tests/${file.path}`, text: file.text });
  }
  return tests;
}

/** 画面の言語の版の置き場のファイルを、公開する見本にする（collectSamples の続き）。 */
function collectLocales(files: ReadonlyArray<{ path: string; text: string }>, screens: readonly SampleEntry[], problems: string[]): SampleEntry[] {
  const folderOf = new Map(screens.map((screen) => [screen.name, screen.source.split("/")[0]]));
  const locales: SampleEntry[] = [];
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const parts = file.path.split("/");
    const base = parts[1] ?? "";
    if (parts.length !== 2 || !base.endsWith(".json")) continue;
    const name = base.slice(0, -".json".length);
    const at = name.lastIndexOf("@");
    const screen = at < 0 ? "" : name.slice(0, at);
    const locale = at < 0 ? "" : name.slice(at + 1);
    const folder = folderOf.get(screen);
    if (at < 0 || normalizeLocale(locale) !== locale) problems.push(`screen-locales/${file.path}: 名前は <画面名>@<言語タグ>.json（言語タグは ${normalizeLocale(locale) ?? "ja・en-US など"} の形）`);
    else if (folder === undefined) problems.push(`screen-locales/${file.path}: 画面「${screen}」が見本に無い`);
    else if (folder !== parts[0]) problems.push(`screen-locales/${file.path}: 画面は ${folder}/ にある（同じアプリのフォルダに置く）`);
    else locales.push({ kind: "locale", name, source: `screen-locales/${file.path}`, text: file.text });
  }
  return locales;
}

/** 見本の骨格（`<アプリ>.app.json`）の `theme` が指すテーマの名前。読めない骨格は飛ばす（骨格の検査が報告する）。 */
function themesNamedBySkeletons(files: ReadonlyArray<{ path: string; text: string }>): Set<string> {
  const names = new Set<string>();
  for (const file of files) {
    if (file.path.includes("/") || !file.path.endsWith(".app.json")) continue;
    try {
      const theme = (JSON.parse(file.text) as { theme?: unknown } | null)?.theme;
      if (typeof theme === "string") names.add(theme);
    } catch {
      // 読めない骨格は publishSamples の検査が断って報告する。
    }
  }
  return names;
}

function entryKey(entry: SampleEntry): string {
  if (entry.kind === "theme") return THEME_ENTRY;
  if (entry.kind === "namedTheme") return `${THEMES_ENTRY_PREFIX}${entry.name}`;
  if (entry.kind === "app") return `${APP_ENTRY_PREFIX}${entry.name}`;
  if (entry.kind === "components") return `${COMPONENTS_ENTRY_PREFIX}${entry.name}`;
  if (entry.kind === "tests") return `${TESTS_ENTRY_PREFIX}${entry.name}`;
  if (entry.kind === "locale") {
    const at = entry.name.lastIndexOf("@");
    return localeEntryName(entry.name.slice(0, at), entry.name.slice(at + 1));
  }
  return entry.name;
}

/** 見本 1 つを、その種類の検査（管理 API と同じ）にかける。 */
export function checkSample(entry: SampleEntry): Promise<CheckedDocument> {
  if (entry.kind === "theme" || entry.kind === "namedTheme") return checkTheme(entry.text);
  if (entry.kind === "app") return checkApp(entry.text);
  if (entry.kind === "components") return checkComponentLibrary(entry.text);
  if (entry.kind === "tests") return checkScreenTests(entry.text, entry.name);
  return checkDocument(entry.text);
}

/** 失敗した報告か。 */
export function isFailure(report: EntryReport): boolean {
  return report.result === "invalid" || report.result === "conflict" || report.result === "failed";
}

/**
 * 見本を順に検査して公開する。1 つが失敗しても残りは続ける（失敗は報告に入れる）。
 * `dryRun` なら何も書かず、何をするかだけを返す。
 */
export async function publishSamples(
  store: Store,
  entries: readonly SampleEntry[],
  options: { actor: string; now: () => string; dryRun?: boolean },
): Promise<EntryReport[]> {
  const reports: EntryReport[] = [];
  for (const entry of entries) {
    const base = { kind: entry.kind, name: entry.name, source: entry.source };
    const checked = await checkSample(entry);
    if (!checked.ok) {
      const problems = (checked.problems ?? []).slice(0, 5).map((p) => `${p.path || "/"} ${p.message}`);
      reports.push({ ...base, result: "invalid", message: [checked.message, ...problems].join(" / ") });
      continue;
    }
    const key = entryKey(entry);
    try {
      const current = await store.getScreen(key);
      const plan = planEntry(current, checked.hash);
      const report: EntryReport = { ...base, result: plan, hash: checked.hash };
      if (current?.draftHash != null && (plan === "keepDraft" || plan === "overwriteDraft")) report.draftHash = current.draftHash;
      if (options.dryRun === true || plan === "unchanged" || plan === "keepDraft") {
        reports.push(report);
        continue;
      }
      if (plan !== "publishDraft") {
        // 読んだ下書きのときだけ張り替える（読んでから今までに管理 API で保存されていたら conflict にして触らない）。
        // まだ無ければ作るだけ（その間に管理 API で作られていたら conflict）。
        const saved =
          current === null
            ? await store.createDraft(key, checked, options.actor, options.now())
            : current.draftHash === null
              ? await store.saveDraft(key, checked, options.actor, options.now())
              : await store.saveDraft(key, checked, options.actor, options.now(), current.draftHash);
        if (saved !== "ok") {
          reports.push({ ...report, result: "conflict", message: "読んだ後に管理 API で保存された" });
          continue;
        }
      }
      const published = await store.publish(key, checked.hash, options.actor, options.now());
      if (published !== "ok") {
        reports.push({ ...report, result: "conflict", message: "公開の直前に管理 API で保存された" });
        continue;
      }
      // D1 への道が違うので、札が本当に張り替わったかを読み直して確かめる。
      const after = await store.getScreen(key);
      if (after?.publishedHash !== checked.hash) {
        reports.push({ ...report, result: "failed", message: "公開の札が張り替わっていない" });
        continue;
      }
      reports.push(report);
    } catch (error) {
      reports.push({ ...base, result: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }
  return reports;
}

const LABELS: Record<EntryReport["result"], string> = {
  unchanged: "同じ",
  keepDraft: "同じ（管理 API の下書きはそのまま）",
  publishDraft: "公開した（下書きが同じだった）",
  create: "新しく公開した",
  update: "公開した",
  overwriteDraft: "公開した（管理 API の下書きを上書き）",
  invalid: "検査で断った",
  conflict: "飛ばした（ほかの人が保存中）",
  failed: "失敗",
};

/** 報告を人が読む行にする（変わらなかったものは数だけ）。 */
export function formatReports(reports: readonly EntryReport[], dryRun = false): string[] {
  const lines: string[] = [];
  const unchanged = reports.filter((r) => r.result === "unchanged").length;
  for (const report of reports) {
    if (report.result === "unchanged") continue;
    const label = dryRun && !isFailure(report) && report.result !== "keepDraft" ? `（試し）${LABELS[report.result]}` : LABELS[report.result];
    const draft = report.draftHash === undefined ? "" : ` 下書き ${report.draftHash.slice(0, 12)}`;
    const message = report.message === undefined ? "" : ` ${report.message}`;
    lines.push(`- ${report.source}: ${label}${draft}${message}`);
  }
  lines.push(`見本 ${reports.length} 件のうち、変わらなかったもの ${unchanged} 件。失敗 ${reports.filter(isFailure).length} 件。`);
  return lines;
}
