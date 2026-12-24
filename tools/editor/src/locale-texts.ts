// 画面の言語の版（仕様 16 節）を作る判定。元の画面の文言を集め、訳を当てた言語の版を作る。React には触らない。
//
// 運営の人は、画面を言語の数だけ組み直さずに、文言の訳だけを書く。言語の版は「元の文書の文言を訳に置き換えたもの」で、
// 配信には元と同じ形の JSON として置く（tools/hosting の札 `_locale.<元の札>@<言語タグ>`）。
// 訳したときの原文は翻訳の画面の訳の表（translate.ts）が持つ。ここは文言の集め方と、表の無い版から訳を読み直す道具。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { itemTextKeys } from "./item-texts.ts";
import { segments } from "./sample.ts";
import { allTexts, skeletonOf, withWrittenText } from "./written-texts.ts";

/** 訳す文言を持つキー（部品の props・画面のバー・アクションの文言）。 */
const TEXT_KEYS = new Set([
  "text", "title", "subtitle", "label", "placeholder", "message", "accessibilityLabel", "accessibilityHint", "description",
  "confirmLabel", "cancelLabel", "badge", "caption", "helperText", "errorText", "emptyText",
  "alt", "leftLabel", "rightLabel", "valuePrefix", "valueSuffix",
]);

/** 訳さない所（式の名前・データ・状態の初めの値・アクションの名前など、文言でない値が入るキー）。 */
const SKIP_KEYS = new Set(["state", "data", "request", "params", "env", "route", "id", "key", "bind", "type", "url", "src", "icon", "style", "name", "value", "visible", "format", "locale", "argTypes"]);

/**
 * 部品（コンポーネント）に渡す値 `args` で、文字と分かる名前。`args` の名前は部品を作った人が決めるので、上のキーだけでは
 * 「見出しの上の小さな文字」「添え書き」などが訳の一覧に出ず、訳した画面に日本語が残る。
 * 知らない名前は、日本語が入っていても集めない（部品の中で比べる・探すのに使う値を訳すと、言語の版だけ動かなくなる）。
 */
const ARG_TEXT_KEYS = new Set(["eyebrow", "note", "heading", "body", "button", "cta", "tagline", "season", "added"]);
const ARG_TEXT_ENDING = /[a-z](Title|Text|Note|Label|Message|Caption|Heading|Placeholder)$/;

/** キーの値が文言（お客さんに見える文字）か。inArgs は部品に渡す値の中か。URL・データの置き場所などは文言でない。 */
export function isTextKey(key: string, inArgs = false): boolean {
  if (TEXT_KEYS.has(key)) return true;
  if (!inArgs) return false;
  // 同じ種類の 2 つ目からは番号が付く（component-args.ts の title2・buttonTitle2）。
  const stem = key.replace(/\d+$/, "");
  return TEXT_KEYS.has(stem) || ARG_TEXT_KEYS.has(stem) || ARG_TEXT_ENDING.test(stem);
}

type Found = { path: Array<string | number>; value: Json };

/** 値の中の、パス（`name`・`date.label`）が指す文字。セルがオブジェクト（`{text, alt}`）なら、その中の見える文字。 */
function textsAt(item: Json | undefined, name: Json | undefined, base: Array<string | number>): Found[] {
  if (typeof name !== "string") return [];
  const steps = name.split(".");
  let value = item;
  for (const step of steps) value = isObject(value) && Object.hasOwn(value, step) ? value[step] : undefined;
  const path = [...base, ...steps];
  if (isObject(value)) return ["text", "alt"].flatMap((key) => (value[key] === undefined ? [] : [{ path: [...path, key], value: value[key] as Json }]));
  return value === undefined ? [] : [{ path, value }];
}

/**
 * 名前がキーで決まらない文言の場所（部品の props の中）: 表の列とセル・グラフの項目（`label` が指すパス）と系列の名前・カレンダーの日ごとの文字。
 * 表の行がオブジェクトなら、列の `key` が指すものだけ（ほかの値は画面に出ない）。
 * 一覧などに直に書いた中身は、並べる形（`template`）が文字・写真の説明として読む名前のもの（`${item.note}` の note。item-texts.ts）。
 */
function unnamedTexts(node: JsonObject, props: JsonObject): Found[] {
  const list = (key: string): Json[] => (Array.isArray(props[key]) ? props[key] : []);
  const direct = (values: readonly Json[], base: Array<string | number>): Found[] => values.map((value, i) => ({ path: [...base, i], value }));
  const found = (): Found[] => {
    switch (node.type) {
      case "table": {
        const columns = list("columns").map((column) => (isObject(column) ? column.key : undefined));
        return [...direct(list("columns"), ["columns"]), ...list("rows").flatMap((row, i) => (Array.isArray(row) ? direct(row, ["rows", i]) : columns.flatMap((key) => textsAt(row, key, ["rows", i]))))];
      }
      case "chart":
        return [...list("items").flatMap((item, i) => textsAt(item, props.label, ["items", i])), ...list("series").flatMap((line, i) => textsAt(line, "name", ["series", i]))];
      case "calendar":
        return isObject(props.labels) ? Object.entries(props.labels).map(([day, value]) => ({ path: ["labels", day], value })) : [];
      default: {
        const rows = list("items");
        const keys = rows.length === 0 ? [] : [...itemTextKeys(node, isTextKey)];
        return rows.flatMap((row, i) => keys.flatMap((key) => (isObject(row) && Object.hasOwn(row, key) ? [{ path: ["items", i, key], value: row[key] as Json }] : [])));
      }
    }
  };
  return found().filter(({ value }) => typeof value === "string");
}

/** 1 つの文言の場所。`path` は JSON の中の場所（キーと番号の並び）。 */
export interface TextSpot {
  path: Array<string | number>;
  text: string;
  /** 場合によって変わる文字（全体が 1 つの式）の中の文字なら、その番号（written-texts.ts の allTexts の並び）。 */
  part?: number;
  /** part があるとき、その式の骨組み（条件や計算が同じかを見る。skeletonOf）。 */
  shape?: string;
}

/** 前後の空白を除いた文字と、除いた空白（`' 点で 30% OFF'` の訳で、つなぐための空白を失わないように分けて持つ）。 */
function spaced(text: string): { before: string; text: string; after: string } {
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  return { before: text.slice(0, start), text: text.slice(start, end), after: text.slice(end) };
}

/** 文書の、spot と同じ場所の文字（言語の版から訳を読む）。同じ形の式でなければ undefined。 */
export function readSpot(document: Json, spot: TextSpot): string | undefined {
  const value = at(document, spot.path);
  if (typeof value !== "string") return undefined;
  if (spot.part === undefined) return value;
  if (skeletonOf(value) !== spot.shape) return undefined;
  return allTexts(value)[spot.part]?.text.trim();
}

/** 文書の spot の場所に文字を書く（document を書き換える）。書けたら true。 */
export function writeSpot(document: Json, spot: TextSpot, text: string): boolean {
  const parent = at(document, spot.path.slice(0, -1));
  const last = spot.path[spot.path.length - 1];
  let next = text;
  if (spot.part !== undefined) {
    const value = at(document, spot.path);
    const target = typeof value === "string" ? allTexts(value)[spot.part] : undefined;
    if (typeof value !== "string" || target === undefined) return false;
    // つなぐ空白は、訳に書いてあればそれを、無ければ原文のものを使う。
    const [original, own] = [spaced(target.text), spaced(text)];
    const written = withWrittenText(value, target, (own.before || original.before) + own.text + (own.after || original.after));
    if (written === null) return false;
    next = written;
  }
  if (Array.isArray(parent) && typeof last === "number") parent[last] = next;
  else if (isObject(parent) && typeof last === "string") parent[last] = next;
  else return false;
  return true;
}

/**
 * 文言として訳す値か。全体が 1 つの `${…}` の式だけのもの・字の無いもの（数・記号だけ）・`@string/` などのトークンは訳さない。
 * `合計 ${n} 円` のように式を含む文は訳す（訳でも `${n}` をそのまま残す）。
 */
export function isTranslatable(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "") return false;
  if (/^@[a-z]+\//.test(trimmed)) return false;
  return segments(trimmed).some((segment) => segment.kind === "text" && /\p{L}/u.test(segment.text));
}

/** 画面の文言を、書いてある順に集める。[accept] は集める文字（ふつうは訳すもの）。 */
export function textSpots(document: Json, accept: (text: string) => boolean = isTranslatable): TextSpot[] {
  const spots: TextSpot[] = [];
  const seen = new Set<string>();
  // inArgs: 部品に渡す値の中か。関数やアクションに渡す args は文言とは限らないので、部品のノードの args と、部品の定義の既定値だけ。
  const walk = (value: Json, path: Array<string | number>, key: string | null, inArgs: boolean, chart = false): void => {
    if (typeof value === "string") {
      if (key === null || !isTextKey(key, inArgs)) return;
      const place = JSON.stringify(path);
      if (seen.has(place)) return;
      seen.add(place);
      if (accept(value)) spots.push({ path, text: value });
      // 式の外に文が無ければ、式の中のお客さんに見える文字を 1 つずつ集める（「30% OFF がかかります」と「あと … 点で 30% OFF」など）。
      else {
        const shape = skeletonOf(value);
        allTexts(value).forEach((written, part) => {
          if (written.quoted && accept(written.text)) spots.push({ path, text: written.text.trim(), part, shape });
        });
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, [...path, index], key, inArgs));
      return;
    }
    if (!isObject(value)) return;
    // 名前がキーで決まらない文言。キーで分かるもの（title など）は下でも見つかるので、同じ場所は 1 度だけ集める。
    const own = isObject(value.props) ? unnamedTexts(value, value.props) : [];
    for (const spot of own) walk(spot.value, [...path, "props", ...spot.path], "text", inArgs);
    const component = typeof value.type === "string" && value.type.startsWith("@component/");
    for (const [name, child] of Object.entries(value)) {
      if (SKIP_KEYS.has(name)) continue;
      // グラフの `label` は、項目の名前を引くキー（見える文字ではない）。訳すと名前が出なくなる。
      if (name === "label" && chart) continue;
      walk(child, [...path, name], name, inArgs || (name === "args" && (component || (path.length === 2 && path[0] === "components"))), name === "props" && value.type === "chart");
    }
  };
  walk(document, [], null, false);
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
    const value = readSpot(localized, spot);
    if (value === undefined || value === spot.text || table.has(spot.text)) continue;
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
    writeSpot(copy, spot, translated);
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

/** 日本語の入っていない文か（ブランド名・「SALE」など、訳さずにそのまま使うことが多いもの）。差し込む値の中に日本語があれば、画面に日本語が出るので外す。 */
export function isPlainSource(source: string): boolean {
  return !/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u.test(source);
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
