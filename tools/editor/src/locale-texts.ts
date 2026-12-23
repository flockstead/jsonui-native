// 画面の言語の版（#1626。仕様 16 節）を作る判定。元の画面の文言を集め、訳を当てた言語の版を作る。React には触らない。
//
// 運営の人は、画面を言語の数だけ組み直さずに、文言の訳だけを書く。言語の版は「元の文書の文言を訳に置き換えたもの」で、
// 配信には元と同じ形の JSON として置く（tools/hosting の札 `_locale.<元の札>@<言語タグ>`）。
// 訳したときの原文は翻訳の画面の訳の表（translate.ts）が持つ。ここは文言の集め方と、表の無い版から訳を読み直す道具。

import { isObject, type Json } from "./json.ts";

/** 訳す文言を持つキー（部品の props・画面のバー・アクションの文言）。 */
const TEXT_KEYS = new Set([
  "text", "title", "subtitle", "label", "placeholder", "message", "accessibilityLabel", "accessibilityHint", "description",
  "confirmLabel", "cancelLabel", "badge", "caption", "helperText", "errorText", "emptyText",
]);

/** 訳さない所（式の名前・データ・状態の初めの値・アクションの名前など、文言でない値が入るキー）。 */
const SKIP_KEYS = new Set(["state", "data", "request", "params", "env", "route", "id", "key", "bind", "type", "url", "src", "icon", "style", "name", "value", "visible", "format", "locale"]);

/** 1 つの文言の場所。`path` は JSON の中の場所（キーと番号の並び）。 */
export interface TextSpot {
  path: Array<string | number>;
  text: string;
}

/**
 * 文言として訳す値か。全体が 1 つの `${…}` の式だけのもの・字の無いもの（数・記号だけ）・`@string/` などのトークンは訳さない。
 * `合計 ${n} 円` のように式を含む文は訳す（訳でも `${n}` をそのまま残す）。
 */
export function isTranslatable(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "") return false;
  if (/^\$\{[^}]*\}$/.test(trimmed)) return false;
  if (/^@[a-z]+\//.test(trimmed)) return false;
  return /\p{L}/u.test(trimmed.replace(/\$\{[^}]*\}/g, ""));
}

/** 画面の文言を、書いてある順に集める。 */
export function textSpots(document: Json): TextSpot[] {
  const spots: TextSpot[] = [];
  const walk = (value: Json, path: Array<string | number>, key: string | null): void => {
    if (typeof value === "string") {
      if (key !== null && TEXT_KEYS.has(key) && isTranslatable(value)) spots.push({ path, text: value });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, [...path, index], key));
      return;
    }
    if (!isObject(value)) return;
    for (const [name, child] of Object.entries(value)) {
      if (SKIP_KEYS.has(name)) continue;
      walk(child, [...path, name], name);
    }
  };
  walk(document, [], null);
  return spots;
}

/** 訳す文言の一覧（同じ文は 1 つにまとめ、最初に出た順）。 */
export function sourceTexts(document: Json): string[] {
  return [...new Set(textSpots(document).map((spot) => spot.text))];
}

export function at(document: Json, path: ReadonlyArray<string | number>): Json | undefined {
  let value: Json | undefined = document;
  for (const step of path) {
    if (typeof step === "number") value = Array.isArray(value) ? value[step] : undefined;
    else value = isObject(value) ? value[step] : undefined;
    if (value === undefined) return undefined;
  }
  return value;
}

/** 文言の場所の、すぐ上の部品（`type` を持つオブジェクト）の `type` と `id`。突き合わせで同じ部品かを見る。 */
export function ownerOf(document: Json, path: ReadonlyArray<string | number>): string {
  for (let length = path.length - 1; length >= 0; length -= 1) {
    const value = at(document, path.slice(0, length));
    if (isObject(value) && typeof value.type === "string") return `${value.type}#${typeof value.id === "string" ? value.id : ""}`;
  }
  return "";
}

/**
 * 保存してある言語の版から、訳の表（原文 → 訳）を読み直す。元の画面の文言の場所ごとに、言語の版の同じ場所が文字列で、
 * すぐ上の部品の種類と id が同じなら、その文字列を訳とみなす（元の画面を組み替えた後でも、ずれた所は訳にしない）。
 * 訳が原文と同じ所は「まだ訳していない」とみなして表に入れない。同じ原文に違う訳があれば、最初のものを使う。
 */
export function readTranslations(base: Json, localized: Json | null): Map<string, string> {
  const table = new Map<string, string>();
  if (localized === null) return table;
  for (const spot of textSpots(base)) {
    const value = at(localized, spot.path);
    if (typeof value !== "string" || value === spot.text || table.has(spot.text)) continue;
    if (ownerOf(base, spot.path) !== ownerOf(localized, spot.path)) continue;
    table.set(spot.text, value);
  }
  return table;
}

/** 元の画面の文言を訳に置き換えた言語の版を作る（訳の無い文言は原文のまま。元の画面は変えない）。 */
export function localizedDocument(base: Json, translations: ReadonlyMap<string, string>): Json {
  const copy = structuredClone(base);
  for (const spot of textSpots(base)) {
    const translated = translations.get(spot.text);
    if (translated === undefined || translated.trim() === "") continue;
    const parent = at(copy, spot.path.slice(0, -1));
    const last = spot.path[spot.path.length - 1];
    if (Array.isArray(parent) && typeof last === "number") parent[last] = translated;
    else if (isObject(parent) && typeof last === "string") parent[last] = translated;
  }
  return copy;
}

/** 訳の中の `${…}` が原文と同じか（式を消した・書き換えた訳を見つける）。違えば、足りない・余計な式を返す。 */
export function expressionMismatch(source: string, translated: string): { missing: string[]; extra: string[] } | null {
  const of = (text: string): string[] => [...(text.match(/\$\{[^}]*\}/g) ?? [])].sort();
  const a = of(source);
  const b = of(translated);
  const missing = a.filter((e) => !b.includes(e));
  const extra = b.filter((e) => !a.includes(e));
  return missing.length === 0 && extra.length === 0 ? null : { missing, extra };
}

/** よく使う言語（選ぶ欄に出す順）。名前は運営の人が読む日本語。 */
export const COMMON_LOCALES: ReadonlyArray<{ tag: string; name: string }> = [
  { tag: "en", name: "英語" },
  { tag: "zh-Hans", name: "中国語（簡体字）" },
  { tag: "zh-Hant", name: "中国語（繁体字）" },
  { tag: "ko", name: "韓国語" },
  { tag: "th", name: "タイ語" },
  { tag: "vi", name: "ベトナム語" },
  { tag: "id", name: "インドネシア語" },
  { tag: "fr", name: "フランス語" },
  { tag: "de", name: "ドイツ語" },
  { tag: "es", name: "スペイン語" },
  { tag: "pt-BR", name: "ポルトガル語（ブラジル）" },
  { tag: "ja", name: "日本語" },
];

/** 言語タグを人が読む名前にする（`en` → `英語（en）`。知らない言語はタグのまま）。 */
export function localeLabel(tag: string): string {
  const known = COMMON_LOCALES.find((locale) => locale.tag === tag);
  return known === undefined ? tag : `${known.name}（${tag}）`;
}

/** 言語の版の元の札を、公開の窓の札の名前（release.ts の entryLabel）と同じ言葉で読む名前にする（画面「home」・アプリ全体の設定「shop」・店の共通のコンポーネント「shop」）。 */
export function localeBaseLabel(base: string): string {
  if (base.startsWith("_app.")) return `アプリ全体の設定「${base.slice("_app.".length)}」`;
  if (base.startsWith("_components.")) return `店の共通のコンポーネント「${base.slice("_components.".length)}」`;
  return `画面「${base}」`;
}
