// 画面ドキュメントが使う能力から「この JSON に要るライブラリの版」を出す純粋な関数。
//
// 能力表 schema/capabilities.json の since（その能力が入ったライブラリの版）を、画面が使うものについて集め、最大を取る。
// - 部品の type・アクションの type・組み込みの関数（式の中の呼び出し）。
// - 追加（additions）: type より細かい能力。props のキー（component "*" は共通の見た目）、値の形（shape）、アクションのパラメータ、
//   列挙の値（value）、画面のバー（navigation）のキー。仕様 17 節の「版を上げずに足したもの」。
// 古いライブラリは、知らないものを読み飛ばす・報告して既定で描く・アプリに渡す（17 節）ので、画面は落ちずに黙って崩れる。
// 配信（tools/hosting）は公開のときにこの版を記録し、古いライブラリのアプリには読める版を返す。
//
// アプリの部品・アクション・関数（表に無い名前）は版を決めない（アプリの能力宣言 #1069 で見る）。描き方だけを直したもの
// （textAlign の置き場所など）は JSON から見分けられないので、表にも無い。React に触れない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { walkDocument } from "./release-types.ts";
import { expressionCalls, segments } from "./sample.ts";

/** 能力表の追加（type より細かい能力）。 */
export interface Addition {
  component?: string;
  action?: string;
  prop?: string;
  param?: string;
  /** 画面のバー（ドキュメントの navigation）のキー。 */
  navigation?: string;
  value?: string;
  shape?: "object" | "array" | "string" | "number";
  /** 値が言語のタグのとき、先頭の言語（`zh`・`ko`）がこの中にあれば当たる（`zh-TW` のような地域・文字付きも。大文字小文字は区別しない）。 */
  languages?: string[];
  since: string;
  older?: string;
}

/** 要る版を決めた能力 1 つ。 */
export interface LibraryNeed {
  /** 場所（JSON Pointer）。 */
  path: string;
  /** 能力の名前（`component:calendar`・`action:navigate.presentation=root`・`function:formatDate`・`prop:*.offset`）。 */
  feature: string;
  since: string;
  /** それより古いライブラリでの読まれ方（表に書いてあれば）。 */
  older?: string;
}

export interface LibraryRequirement {
  /** 要るライブラリの版（使う能力の since の最大）。能力を何も使わなければ表の最初の版。 */
  version: string;
  /** 版を決めた能力（since の新しい順。同じ版は、部品・アクションを木の順に、式の関数をその後に）。同じ能力は最初の場所だけ。 */
  needs: LibraryNeed[];
}

/** 能力表の最初の版（0.1.0 のタグより前に入ったものはこの版）。 */
export const BASE_LIBRARY_VERSION = "0.1.0";

/** 能力表のうち、版を決めるのに読む所（テストは小さな表を渡す）。 */
export interface LibraryTable {
  components: ReadonlyArray<{ type: string; since: string }>;
  actions: ReadonlyArray<{ type: string; since: string }>;
  functions: ReadonlyArray<{ name: string; since: string }>;
  additions: readonly Addition[];
}

const DEFAULT_TABLE: LibraryTable = {
  components: capabilities.components,
  actions: capabilities.actions,
  functions: capabilities.functions,
  additions: capabilities.additions as Addition[],
};

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** `x.y.z` の版を数の組にする。読めない版は null。 */
export function parseLibraryVersion(version: string): [number, number, number] | null {
  const m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** 版を比べる（a が新しければ正）。読めない版は一番古いものとして扱う。 */
export function compareLibraryVersions(a: string, b: string): number {
  const x = parseLibraryVersion(a) ?? [-1, -1, -1];
  const y = parseLibraryVersion(b) ?? [-1, -1, -1];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

const shapeOf = (value: Json): Addition["shape"] | null =>
  Array.isArray(value) ? "array" : isObject(value) ? "object" : typeof value === "string" ? "string" : typeof value === "number" ? "number" : null;

/** 値が追加の条件（値・形）に当たるか。null（書かないのと同じ）と空の配列（空のアクション列）は当たらない。 */
const matches = (addition: Addition, value: Json): boolean =>
  value !== null &&
  !(Array.isArray(value) && value.length === 0) &&
  (addition.value === undefined || value === addition.value) && (addition.shape === undefined || shapeOf(value) === addition.shape) &&
  (addition.languages === undefined || (typeof value === "string" && addition.languages.includes((value.split(/[-_]/)[0] ?? "").toLowerCase())));

/** 画面ドキュメント（か骨格）に要るライブラリの版と、それを決めた能力。 */
export function requiredLibrary(document: Json, table: LibraryTable = DEFAULT_TABLE): LibraryRequirement {
  const COMPONENT_SINCE = new Map(table.components.map((c) => [c.type, c.since]));
  const ACTION_SINCE = new Map(table.actions.map((a) => [a.type, a.since]));
  const FUNCTION_SINCE = new Map(table.functions.map((f) => [f.name, f.since]));
  const ADDITIONS = table.additions;
  const needs: LibraryNeed[] = [];
  const seen = new Set<string>();
  const need = (path: string, feature: string, since: string | undefined, older?: string): void => {
    if (since === undefined || seen.has(feature)) return;
    seen.add(feature);
    needs.push(older === undefined ? { path, feature, since } : { path, feature, since, older });
  };
  const additionFeature = (a: Addition): string =>
    a.navigation !== undefined
      ? `navigation:${a.navigation}`
      : a.component !== undefined
      ? `prop:${a.component}.${a.prop}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}${a.languages !== undefined ? `(${a.languages.join("・")})` : ""}`
      : `action:${a.action}.${a.param}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}${a.languages !== undefined ? `(${a.languages.join("・")})` : ""}`;

  if (isObject(document) && isObject(document.navigation)) {
    for (const a of ADDITIONS) {
      if (a.navigation === undefined) continue;
      const value = document.navigation[a.navigation];
      if (value !== undefined && matches(a, value)) need(`/navigation/${pointerKey(a.navigation)}`, additionFeature(a), a.since, a.older);
    }
  }
  walkDocument(document, {
    node: (node, path) => {
      const type = node.type as string;
      need(`${path}/type`, `component:${type}`, COMPONENT_SINCE.get(type));
      const props = node.props;
      // 画面の部品（@component/）の props は部品への引数で、見た目の props として読まない（1.6 節）。
      if (!isObject(props) || type.startsWith("@component/")) return;
      for (const a of ADDITIONS) {
        if (a.prop === undefined || (a.component !== "*" && a.component !== type)) continue;
        const value = props[a.prop];
        if (value !== undefined && matches(a, value)) need(`${path}/props/${pointerKey(a.prop)}`, additionFeature(a), a.since, a.older);
      }
    },
    action: (action, path) => {
      const type = action.type as string;
      need(`${path}/type`, `action:${type}`, ACTION_SINCE.get(type));
      for (const a of ADDITIONS) {
        if (a.action !== type || a.param === undefined) continue;
        const value = action[a.param];
        if (value !== undefined && matches(a, value)) need(`${path}/${pointerKey(a.param)}`, additionFeature(a), a.since, a.older);
      }
    },
  });

  // 式の中の組み込みの関数（式として読まない所は、式の検査と同じく見ない）。
  forEachExpressionString(document, (value, path) => {
    for (const part of segments(value)) {
      if (part.kind !== "expression") continue;
      for (const call of expressionCalls(part.source) ?? []) need(path, `function:${call.name}`, FUNCTION_SINCE.get(call.name));
    }
  });

  needs.sort((a, b) => compareLibraryVersions(b.since, a.since));
  const version = needs.reduce((max, n) => (compareLibraryVersions(n.since, max) > 0 ? n.since : max), BASE_LIBRARY_VERSION);
  return { version, needs };
}

/** library の版のライブラリで読めない能力（since が library より新しいもの）。library が読めない版なら null。 */
export function unsupportedFeatures(document: Json, library: string, table: LibraryTable = DEFAULT_TABLE): LibraryNeed[] | null {
  if (parseLibraryVersion(library) === null) return null;
  return requiredLibrary(document, table).needs.filter((n) => compareLibraryVersions(n.since, library) > 0);
}
