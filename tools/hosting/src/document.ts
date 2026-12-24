// 保存する画面ドキュメントの検査と、保存する形（本文・ハッシュ・版）への変換。
// サーバの外から来る JSON は信用しない入力として扱い、大きさ・深さ・スキーマを確かめてから保存する。

import type { Json as EditorJson } from "../../editor/src/json.ts";
import { isObject } from "../../editor/src/json.ts";
import { BASE_LIBRARY_VERSION, requiredLibrary } from "../../editor/src/release-library.ts";
import { validateApp, validateComponentLibrary, validateDocument, validateTheme } from "./generated/document-validator.js";

/** 1 つの画面ドキュメントの大きさの上限（UTF-8 のバイト数）。 */
export const MAX_DOCUMENT_BYTES = 256 * 1024;
/** テーマ（仕様 15 節の JSON）の大きさの上限（UTF-8 のバイト数）。 */
export const MAX_THEME_BYTES = 64 * 1024;
/** アプリの骨格（下のタブ。仕様 18 節）の大きさの上限。 */
export const MAX_APP_BYTES = 16 * 1024;
/** 部品の束（仕様 1.6 節）の本文の大きさの上限。いくつもの画面の部品をまとめるので、画面と同じだけ許す。 */
export const MAX_COMPONENT_LIBRARY_BYTES = MAX_DOCUMENT_BYTES;
/** 1 つの画面のテスト（`_tests.<画面名>`）の本文の大きさの上限。画面と同じだけ許す。 */
export const MAX_SCREEN_TESTS_BYTES = MAX_DOCUMENT_BYTES;
/** 1 つの言語の訳の表（`_translations.<言語タグ>`）の大きさの上限。全部の画面・骨格・部品の束の訳をまとめて持つ。 */
export const MAX_TRANSLATIONS_BYTES = 1024 * 1024;
/** 1 つの画面に置けるテストの数。 */
export const MAX_SCREEN_TESTS = 200;
/** 配列・オブジェクトの入れ子の深さの上限（ルートを 1 と数える）。 */
export const MAX_DEPTH = 64;
/** 返す検査の問題の数の上限。 */
export const MAX_PROBLEMS = 50;

export type { Json } from "../../editor/src/json.ts";
/** 配列でないオブジェクトに絞る（エディタの json.ts と同じもの）。 */
export { isObject };

export interface Problem {
  /** 問題のある場所（JSON Pointer）。 */
  path: string;
  message: string;
}

export type CheckedDocument =
  | { ok: true; body: string; hash: string; version: number; minLibrary: string }
  | { ok: false; status: 400 | 413 | 422; code: string; message: string; problems?: Problem[] };

/** 中身を読めるライブラリの一番古い版（能力表の since の最大。エディタの release-library.ts と同じ計算）。 */
function minLibraryOf(value: unknown): string {
  return requiredLibrary(value as EditorJson).version;
}

/** 配列・オブジェクトの入れ子の深さ（スカラーは 0、`{}` は 1）。再帰せずに数える。 */
export function depthOf(value: unknown): number {
  let max = 0;
  const stack: Array<[unknown, number]> = [[value, 1]];
  while (stack.length > 0) {
    const [current, depth] = stack.pop() as [unknown, number];
    if (typeof current !== "object" || current === null) continue;
    if (depth > max) max = depth;
    for (const child of Object.values(current)) stack.push([child, depth + 1]);
  }
  return max;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * 保存すると値が変わってしまう数（JSON.parse で Infinity になる 1e400、2^53 を超えて丸められる整数）の場所。
 * 検査した値と配信する値をずらさないため、こうした数は受けない（両プラットフォームで同じ値に読めることも保つ）。
 */
export function unstableNumberPath(value: unknown): string | null {
  const stack: Array<[unknown, string]> = [[value, ""]];
  while (stack.length > 0) {
    const [current, path] = stack.pop() as [unknown, string];
    if (typeof current === "number") {
      if (!Number.isFinite(current) || (Number.isInteger(current) && !Number.isSafeInteger(current))) return path;
    } else if (typeof current === "object" && current !== null) {
      for (const [key, child] of Object.entries(current)) stack.push([child, `${path}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`]);
    }
  }
  return null;
}

type Parsed = { ok: true; value: unknown } | Extract<CheckedDocument, { ok: false }>;

/** 大きさ・JSON・深さ・保存できない数を確かめて読む（画面ドキュメントとテーマで同じ）。 */
function parseChecked(text: string, limit: number, what: string): Parsed {
  if (new TextEncoder().encode(text).byteLength > limit) {
    return { ok: false, status: 413, code: "tooLarge", message: `${what}が ${limit} バイトを超えている` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, status: 400, code: "invalidJson", message: `JSON として読めない: ${String(error)}` };
  }
  if (depthOf(parsed) > MAX_DEPTH) {
    return { ok: false, status: 400, code: "tooDeep", message: `入れ子が ${MAX_DEPTH} 段を超えている` };
  }
  const unstable = unstableNumberPath(parsed);
  if (unstable !== null) {
    return {
      ok: false,
      status: 422,
      code: "unstableNumber",
      message: "そのまま保存できない数がある（有限で、整数なら ±2^53 未満にする）",
      problems: [{ path: unstable, message: "有限でないか、精度を保てない整数" }],
    };
  }
  return { ok: true, value: parsed };
}

function problemsOf(errors: ReadonlyArray<{ instancePath: string; message?: string; params?: Record<string, unknown> }> | null | undefined, rewrite = (path: string) => path): Problem[] {
  return (errors ?? []).slice(0, MAX_PROBLEMS).map((error) => ({
    path: rewrite(error.instancePath),
    message: `${error.message ?? "不正"}${error.params && Object.keys(error.params).length > 0 ? ` ${JSON.stringify(error.params)}` : ""}`,
  }));
}

/**
 * 受け取ったテーマ（仕様 15 節の JSON。`{appearance, colors, …}`）を検査し、保存する形にする。オブジェクトだけを受ける
 * （`null` の「テーマなし」は保存しない）。版は 1 とする。
 */
export async function checkTheme(text: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_THEME_BYTES, "テーマ");
  if (!read.ok) return read;
  const parsed = read.value;
  if (!isObject(parsed) || !validateTheme(parsed)) {
    const problems = isObject(parsed) ? problemsOf(validateTheme.errors) : [{ path: "", message: "オブジェクトでない" }];
    return { ok: false, status: 422, code: "schemaViolation", message: "テーマのスキーマに合わない", problems };
  }
  const body = JSON.stringify(parsed);
  // テーマはノード・アクションを持たないので、最初の版で読める。
  return { ok: true, body, hash: await sha256Hex(body), version: 1, minLibrary: BASE_LIBRARY_VERSION };
}

/** 受け取ったアプリの骨格（仕様 18 節の JSON）を検査し、保存する形にする。版は `version`（無ければ 1）。 */
export async function checkApp(text: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_APP_BYTES, "アプリの骨格");
  if (!read.ok) return read;
  const parsed = read.value;
  if (!isObject(parsed) || !validateApp(parsed)) {
    const problems = isObject(parsed) ? problemsOf(validateApp.errors) : [{ path: "", message: "オブジェクトでない" }];
    return { ok: false, status: 422, code: "schemaViolation", message: "アプリの骨格のスキーマに合わない", problems };
  }
  const body = JSON.stringify(parsed);
  const version = typeof parsed.version === "number" ? parsed.version : 1;
  return { ok: true, body, hash: await sha256Hex(body), version, minLibrary: minLibraryOf(parsed) };
}

/** 受け取った部品の束（仕様 1.6 節の `{version, components}`）を検査し、保存する形にする。版は `version`（無ければ 1）。 */
export async function checkComponentLibrary(text: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_COMPONENT_LIBRARY_BYTES, "部品の束");
  if (!read.ok) return read;
  const parsed = read.value;
  if (!isObject(parsed) || !validateComponentLibrary(parsed)) {
    const problems = isObject(parsed) ? problemsOf(validateComponentLibrary.errors) : [{ path: "", message: "オブジェクトでない" }];
    return { ok: false, status: 422, code: "schemaViolation", message: "部品の束のスキーマに合わない", problems };
  }
  const body = JSON.stringify(parsed);
  const version = typeof parsed.version === "number" ? parsed.version : 1;
  return { ok: true, body, hash: await sha256Hex(body), version, minLibrary: minLibraryOf(parsed) };
}

/** 受け取った本文を検査し、保存する形にする。ノード単体の JSON は body だけのドキュメントとして検査する。 */
export async function checkDocument(text: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_DOCUMENT_BYTES, "画面ドキュメント");
  if (!read.ok) return read;
  const parsed = read.value;
  const single = isObject(parsed) && !Object.hasOwn(parsed, "body") && Object.hasOwn(parsed, "type");
  if (!validateDocument(single ? { body: parsed } : parsed)) {
    const problems = problemsOf(validateDocument.errors, (path) => (single ? path.replace(/^\/body/, "") : path));
    return { ok: false, status: 422, code: "schemaViolation", message: "スキーマに合わない", problems };
  }
  // 空白を除いた形で保存する（キーの順は変えない。エディタの書き出しと同じ順で返す）。
  const body = JSON.stringify(parsed);
  const version = isObject(parsed) && !single && typeof parsed.version === "number" ? parsed.version : 1;
  return { ok: true, body, hash: await sha256Hex(body), version, minLibrary: minLibraryOf(single ? { body: parsed } : parsed) };
}

/**
 * 受け取った画面のテスト（sdui-test.jar が読むファイルの形 `{"screen": <画面名>, "tests": [テスト…]}`）を検査し、
 * 保存する形にする。`screen` は札の画面名と同じでなければ断る。テストの中身（手順・確かめ）は実行器（エディタ・jar）が
 * 読めないものを失敗として知らせるので、ここではテストがオブジェクトで `steps` が配列であることだけを見る。
 * テストはアプリに配らないので、要るライブラリの版は最初の版とする。版は 1。
 */
export async function checkScreenTests(text: string, screen: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_SCREEN_TESTS_BYTES, "画面のテスト");
  if (!read.ok) return read;
  const parsed = read.value;
  const invalid = (problems: Problem[]) => ({ ok: false as const, status: 422 as const, code: "invalidScreenTests", message: "画面のテストの形に合わない", problems });
  if (!isObject(parsed)) return invalid([{ path: "", message: '{"screen": 画面名, "tests": [テスト…]} のオブジェクトでない' }]);
  const extra = Object.keys(parsed).filter((key) => key !== "screen" && key !== "tests");
  if (extra.length > 0) return invalid(extra.slice(0, MAX_PROBLEMS).map((key) => ({ path: `/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, message: "知らないキー（screen と tests だけ）" })));
  if (parsed.screen !== screen) return invalid([{ path: "/screen", message: `札の画面名「${screen}」と同じでない` }]);
  const tests = parsed.tests;
  if (!Array.isArray(tests)) return invalid([{ path: "/tests", message: "配列でない" }]);
  if (tests.length > MAX_SCREEN_TESTS) return invalid([{ path: "/tests", message: `テストは ${MAX_SCREEN_TESTS} 個まで` }]);
  const problems: Problem[] = [];
  for (const [index, test] of tests.entries()) {
    if (!isObject(test)) problems.push({ path: `/tests/${index}`, message: "オブジェクトでない" });
    else if (!Array.isArray(test.steps)) problems.push({ path: `/tests/${index}/steps`, message: "配列でない" });
    if (problems.length >= MAX_PROBLEMS) break;
  }
  if (problems.length > 0) return invalid(problems);
  const body = JSON.stringify(parsed);
  return { ok: true, body, hash: await sha256Hex(body), version: 1, minLibrary: BASE_LIBRARY_VERSION };
}

/**
 * 訳の表（エディタの翻訳の画面が書く）を確かめる。形は
 * `{"version": 1, "entries": {<元の札>: {<JSON Pointer>: {"source": 原文, "text": 訳, "owner"?: 部品, "shape"?: 場合によって変わる文の式の骨組み}}}}`。
 * 配らないので中身の意味は見ず、形と大きさだけを見る。
 */
export async function checkTranslations(text: string): Promise<CheckedDocument> {
  const read = parseChecked(text, MAX_TRANSLATIONS_BYTES, "訳の表");
  if (!read.ok) return read;
  const parsed = read.value;
  const invalid = (path: string, message: string) => ({ ok: false as const, status: 422 as const, code: "invalidTranslations", message: "訳の表の形に合わない", problems: [{ path, message }] });
  if (!isObject(parsed)) return invalid("", '{"version": 1, "entries": {…}} のオブジェクトでない');
  const extra = Object.keys(parsed).find((key) => key !== "version" && key !== "entries");
  if (extra !== undefined) return invalid(`/${escapePointer(extra)}`, "知らないキー（version と entries だけ）");
  if (parsed.version !== 1) return invalid("/version", "1 でない");
  const entries = parsed.entries;
  if (!isObject(entries)) return invalid("/entries", "オブジェクトでない");
  for (const [entry, spots] of Object.entries(entries)) {
    const at = `/entries/${escapePointer(entry)}`;
    if (!isObject(spots)) return invalid(at, "オブジェクトでない");
    for (const [pointer, record] of Object.entries(spots)) {
      const where = `${at}/${escapePointer(pointer)}`;
      if (!isObject(record) || typeof record.source !== "string" || typeof record.text !== "string") return invalid(where, '{"source": 文字列, "text": 文字列} でない');
      if (record.owner !== undefined && typeof record.owner !== "string") return invalid(`${where}/owner`, "文字列でない");
      if (record.shape !== undefined && typeof record.shape !== "string") return invalid(`${where}/shape`, "文字列でない");
      const unknown = Object.keys(record).find((key) => key !== "source" && key !== "text" && key !== "owner" && key !== "shape");
      if (unknown !== undefined) return invalid(`${where}/${escapePointer(unknown)}`, "知らないキー（source・text・owner・shape だけ）");
    }
  }
  const body = JSON.stringify(parsed);
  return { ok: true, body, hash: await sha256Hex(body), version: 1, minLibrary: BASE_LIBRARY_VERSION };
}

function escapePointer(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}
