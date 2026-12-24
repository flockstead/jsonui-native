// テーマ（仕様 15 節の JSON。`{appearance, colors, …}`）を、エディタで読む・書き換える道具。React に触らない。
// キャンバスは、テーマの色（`@color/<名前>`）を見本の色に置き換え、テーマの見た目（ライト・ダーク）で描く。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { color } from "./preview-style.ts";

/** 描く見た目。 */
export type Scheme = "light" | "dark";
/** テーマの `appearance`（仕様 15.3 節）。 */
export type Appearance = "system" | "light" | "dark";

/** 見た目の決め方の呼び名。 */
export const APPEARANCE_LABELS: Readonly<Record<Appearance, string>> = { system: "端末に合わせる", light: "いつもライト", dark: "いつもダーク" };

/** 選べる見た目（選ぶ所に並べる順）。 */
export const APPEARANCES: readonly Appearance[] = ["system", "light", "dark"];

/** 色の名前（`@color/<名前>` の名前）。空でなく、前後に空白が無く、改行を含まない 64 文字まで。 */
export function isColorName(name: string): boolean {
  return name.length > 0 && name.length <= 64 && name.trim() === name && !/[\n\r]/.test(name);
}

/** テーマの `appearance`。書いていない・読めない値は `system`（ライブラリと同じ）。 */
export function appearanceOf(theme: Json | null): Appearance {
  const value = isObject(theme) ? theme.appearance : undefined;
  return value === "light" || value === "dark" ? value : "system";
}

/** キャンバスで描く見た目。固定したテーマならその見た目、`system` なら `device`（キャンバスで選んだ端末の見た目）。 */
export function schemeOf(theme: Json | null, device: Scheme): Scheme {
  const appearance = appearanceOf(theme);
  return appearance === "system" ? device : appearance;
}

/** テーマの 1 つの色の値（色の文字列か `{light, dark}`）を、見た目 `scheme` の色にする。読めなければ undefined。 */
export function colorValue(value: Json | undefined, scheme: Scheme): string | undefined {
  if (typeof value === "string") return color(value);
  if (isObject(value) && Object.keys(value).length === 2) {
    const light = color(value.light);
    const dark = color(value.dark);
    if (light !== undefined && dark !== undefined) return scheme === "dark" ? dark : light;
  }
  return undefined;
}

/** テーマの色の表（名前 → 見た目 `scheme` の色）。読めない色は入れない（ライブラリも報告して読み飛ばす）。 */
export function themeColors(theme: Json | null, scheme: Scheme): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  const colors = isObject(theme) ? theme.colors : undefined;
  if (!isObject(colors)) return result;
  for (const name of Object.keys(colors)) {
    const resolved = colorValue(colors[name], scheme);
    if (resolved !== undefined) result.set(name, resolved);
  }
  return result;
}

/**
 * キャンバスの色の表に、名前付きのテーマ（骨格の theme が指す）の色を足す。既定のテーマの色が先に勝ち、名前付きのテーマは
 * 名前の順で先のものが勝つ（どの画面がどのアプリのものかは決めないので、全部のテーマの色を 1 つの表にする）。見た目（scheme）は
 * 既定のテーマで決めたものを使う。
 */
export function withNamedThemeColors(base: ReadonlyMap<string, string>, named: ReadonlyArray<{ name: string; theme: Json | null }>, scheme: Scheme): ReadonlyMap<string, string> {
  if (named.length === 0) return base;
  const result = new Map(base);
  for (const entry of [...named].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    for (const [name, color] of themeColors(entry.theme, scheme)) if (!result.has(name)) result.set(name, color);
  }
  return result;
}

const TOKEN = "@color/";

/**
 * 値の中の `@color/<名前>` の文字列を、表の色に置き換えた写し（キャンバスで描くためだけ。保存する JSON は変えない）。
 * 表に無い名前はそのまま（描くときは指定なしになる）。置き換えるものが無ければ、同じ値を返す。
 */
export function withThemeColors(value: Json, colors: ReadonlyMap<string, string>): Json {
  if (colors.size === 0) return value;
  if (typeof value === "string") {
    return value.startsWith(TOKEN) ? (colors.get(value.slice(TOKEN.length)) ?? value) : value;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const replaced = withThemeColors(item, colors);
      if (replaced !== item) changed = true;
      return replaced;
    });
    return changed ? next : value;
  }
  if (isObject(value)) {
    let result: JsonObject | null = null;
    for (const key of Object.keys(value)) {
      const item = value[key] as Json;
      const replaced = withThemeColors(item, colors);
      if (replaced !== item) {
        result ??= copyObject(value);
        put(result, key, replaced);
      }
    }
    return result ?? value;
  }
  return value;
}

function themeObject(theme: Json | null): JsonObject {
  return isObject(theme) ? copyObject(theme) : {};
}

function colorsOf(theme: JsonObject): JsonObject {
  return isObject(theme.colors) ? copyObject(theme.colors) : {};
}

/** `appearance` を書き換えた写し。`system` は書かない（既定。書いていないテーマと同じ）。 */
export function setAppearance(theme: Json | null, appearance: Appearance): JsonObject {
  const next = themeObject(theme);
  if (appearance === "system") delete next.appearance;
  else put(next, "appearance", appearance);
  return next;
}

/** 色を書く（無ければ最後に足す）。 */
export function setColor(theme: Json | null, name: string, value: Json): JsonObject {
  const next = themeObject(theme);
  const colors = colorsOf(next);
  put(colors, name, value);
  put(next, "colors", colors);
  return next;
}

/** 色を消す。 */
export function removeColor(theme: Json | null, name: string): JsonObject {
  const next = themeObject(theme);
  const colors = colorsOf(next);
  delete colors[name];
  put(next, "colors", colors);
  return next;
}

/** ライト・ダークで分けた色（`{light, dark}`）の、それぞれの値。分けていない・形が違えば null。 */
export function colorPair(value: Json | undefined): { light: Json; dark: Json } | null {
  if (!isObject(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "light") || !Object.hasOwn(value, "dark")) return null;
  return { light: value.light as Json, dark: value.dark as Json };
}

/**
 * 色をライト・ダークで分ける（`split` が true）か、1 つにまとめる。分けるときは両方を今の色にし、まとめるときはライトの色を残す
 * （まとめると両方の見た目でその色）。名前が無い・もうその形なら、同じ内容の写し。
 */
export function splitColor(theme: Json | null, name: string, split: boolean): JsonObject {
  const next = themeObject(theme);
  const colors = colorsOf(next);
  if (!Object.hasOwn(colors, name)) return next;
  const value = colors[name] as Json;
  const pair = colorPair(value);
  if (split && typeof value === "string") put(colors, name, { light: value, dark: value });
  else if (!split && pair !== null) put(colors, name, pair.light);
  else return next;
  put(next, "colors", colors);
  return next;
}

/** ライト・ダークで分けた色の片方を書く（分けていなければ、何もしない写し）。 */
export function setColorSide(theme: Json | null, name: string, scheme: Scheme, value: string): JsonObject {
  const next = themeObject(theme);
  const colors = colorsOf(next);
  const pair = colorPair(colors[name] as Json | undefined);
  if (pair === null) return next;
  // 書いてある順（`{dark, light}` でも）のまま、片方だけ書き換える。
  const edited = copyObject(colors[name] as JsonObject);
  put(edited, scheme, value);
  put(colors, name, edited);
  put(next, "colors", colors);
  return next;
}

/** 色の名前を変える（並びの位置は変えない）。新しい名前が既にあれば null。 */
export function renameColor(theme: Json | null, from: string, to: string): JsonObject | null {
  const next = themeObject(theme);
  const colors = colorsOf(next);
  if (from === to) return next;
  if (Object.hasOwn(colors, to) || !Object.hasOwn(colors, from)) return null;
  const renamed: JsonObject = {};
  for (const key of Object.keys(colors)) put(renamed, key === from ? to : key, colors[key] as Json);
  put(next, "colors", renamed);
  return next;
}

/** 足す色の名前の案（`color`・`color2`…のうち、まだ無いもの）。 */
export function nextColorName(theme: Json | null): string {
  const colors = isObject(theme) && isObject(theme.colors) ? theme.colors : {};
  for (let i = 1; ; i++) {
    const name = i === 1 ? "color" : `color${i}`;
    if (!Object.hasOwn(colors, name)) return name;
  }
}

/** テーマの色の名前（並びのまま）。 */
export function colorNames(theme: Json | null): string[] {
  return isObject(theme) && isObject(theme.colors) ? Object.keys(theme.colors) : [];
}

/** 色を使う側 1 つ: 呼び名と中身（読めていなければ null）。同じ呼び名が並んでもよい。 */
export type ColorSource = readonly [label: string, document: Json | null];

/**
 * 色の名前 → その色を使っている所の呼び名（出てくる順）。使っていない色は表に入れない。`theme` を渡すと、テーマの中の名前付きの
 * スタイル・部品の既定値が使う色も数える。色を指すのは、文字全体が `@color/名前` のときと、式の中の `'@color/名前'`（名前は全部が合うときだけ）。
 */
export function colorUses(names: readonly string[], sources: readonly ColorSource[], theme: Json | null = null): Map<string, string[]> {
  const known = new Set(names);
  const uses = new Map<string, Set<string>>();
  const own: ColorSource[] = isObject(theme) ? [["テーマの決まった見た目", [theme.styles ?? null, theme.defaults ?? null]]] : [];
  for (const [source, document] of [...sources, ...own]) {
    const visit = (value: Json): void => {
      if (typeof value === "string") {
        const found = value.includes("${") ? [...value.matchAll(/'@color\/((?:\\.|[^'\\])*)'/g)].map((match) => match[1] as string) : value.startsWith(TOKEN) ? [value.slice(TOKEN.length)] : [];
        for (const name of found) if (known.has(name)) uses.set(name, (uses.get(name) ?? new Set<string>()).add(source));
      } else if (Array.isArray(value)) value.forEach(visit);
      else if (isObject(value)) for (const key of Object.keys(value)) visit(value[key] as Json);
    };
    if (document !== null) visit(document);
  }
  return new Map([...uses].map(([name, users]) => [name, [...users]]));
}
