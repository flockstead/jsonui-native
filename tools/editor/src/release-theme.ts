// 公開の前の検査のうち、テーマに無い名前を指すトークン（`@color/…`・`@space/…`・`@radius/…`・`@typography/…`・`@style/…`）を
// 見つける純粋な関数（release-check.ts から呼ぶ。テーマを渡したときだけ）。
//
// ライブラリはテーマに無い名前を `invalidProp` で報告し、指定なしとして描く（仕様 15 節）。報告はアプリのフックに流れるだけなので、
// 綴り違い（`@color/brnd`）や、テーマから消した名前は、両 OS で黙って色・余白・スタイルが消える。
// - 値がまるごとトークンの文字（`"@color/brand"`）と、式の中の文字の定数（`${cond ? '@color/a' : '@color/b'}`）を見る。
// - 表に出す文字（text・title など）と、state の初めの値は見ない（トークンとして読まない所）。
// - 名前は最初の `/` より後ろ全部で、大文字小文字も区別して比べる（15 節）。`@space/` は spaces、`@radius/` は radii で引く。
// - テーマの `defaults` が styles に無い名前を指すのも知らせる（ライブラリは invalidTheme を報告して使わない）。

import { isObject, type Json } from "./json.ts";
import { suggestion } from "./release-types.ts";

export interface ThemeIssue {
  path: string;
  message: string;
}

const MAX_DEPTH = 64;
const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** トークンの種類 → テーマのグループ。 */
const GROUPS: Readonly<Record<string, string>> = { color: "colors", space: "spaces", radius: "radii", typography: "typography", style: "styles" };
const WHOLE = /^@(color|space|radius|typography|style)\/([\s\S]*)$/;
const IN_EXPRESSION = /(['"])@(color|space|radius|typography|style)\/([^'"]*)\1/g;
/** 表に出す文字のキー（トークンとして読まない）。 */
const TEXT_KEYS = new Set(["text", "title", "subtitle", "placeholder", "message", "label", "accessibilityLabel", "accessibilityHint", "accessibilityValue"]);

/**
 * いくつかのテーマを 1 つに重ねる（グループごとに名前を足す。値はどれか 1 つ）。どのアプリにどのテーマが付くか分からない所
 * （エディタの公開の窓の画面）で、どのテーマにも無い名前だけを知らせるため。
 */
export function mergeThemes(themes: readonly Json[]): Json {
  const out: Record<string, Record<string, Json>> = {};
  for (const group of Object.values(GROUPS)) {
    out[group] = {};
    for (const theme of themes) {
      const value = isObject(theme) ? theme[group] : undefined;
      if (isObject(value)) for (const [name, v] of Object.entries(value)) if (v !== null) out[group][name] = v as Json;
    }
  }
  return out as Json;
}

/** テーマのグループごとの名前。 */
export function themeNames(theme: Json): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const group of Object.values(GROUPS)) {
    const value = isObject(theme) ? theme[group] : undefined;
    out.set(group, new Set(isObject(value) ? Object.entries(value).filter(([, v]) => v !== null).map(([k]) => k) : []));
  }
  return out;
}

const missing = (names: Map<string, Set<string>>, kind: string, name: string): string | null => {
  const group = GROUPS[kind] ?? kind;
  const known = names.get(group) ?? new Set<string>();
  if (name !== "" && known.has(name)) return null;
  if (name === "") return `@${kind}/ に名前が無い（指定なしとして描く）`;
  const near = suggestion(name, known);
  return `テーマの ${group} に ${name} が無い（@${kind}/${name} は指定なしとして描く）${near}`;
};

/** 画面ドキュメント（か骨格・部品の束）の中で、テーマに無い名前を指すトークンを返す。 */
export function checkThemeTokens(document: Json, theme: Json): ThemeIssue[] {
  const names = themeNames(theme);
  const issues: ThemeIssue[] = [];
  const visit = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      const whole = WHOLE.exec(value);
      if (whole !== null) {
        const message = missing(names, whole[1] ?? "", whole[2] ?? "");
        if (message !== null) issues.push({ path, message });
        return;
      }
      if (!value.includes("${")) return;
      for (const m of value.matchAll(IN_EXPRESSION)) {
        const message = missing(names, m[2] ?? "", m[3] ?? "");
        if (message !== null) issues.push({ path, message });
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (TEXT_KEYS.has(key) || at === "/state") continue;
      visit(child as Json, at, depth + 1);
    }
  };
  visit(document, "", 0);
  return issues;
}

/** テーマの defaults が styles に無い名前を指す所。 */
export function checkThemeDefaults(theme: Json): ThemeIssue[] {
  const defaults = isObject(theme) ? theme.defaults : undefined;
  if (!isObject(defaults)) return [];
  const names = themeNames(theme);
  const issues: ThemeIssue[] = [];
  const one = (value: Json, path: string): void => {
    if (typeof value !== "string") return;
    const whole = WHOLE.exec(value);
    if (whole === null || whole[1] !== "style") return;
    const message = missing(names, "style", whole[2] ?? "");
    if (message !== null) issues.push({ path, message: message.replace("指定なしとして描く", "使わない") });
  };
  for (const [type, value] of Object.entries(defaults)) {
    const at = `/defaults/${pointerKey(type)}`;
    if (Array.isArray(value)) value.forEach((item, i) => one(item as Json, `${at}/${i}`));
    else one(value as Json, at);
  }
  return issues;
}
