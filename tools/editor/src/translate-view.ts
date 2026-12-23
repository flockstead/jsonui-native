// 翻訳の画面の見せ方の判定（#1689 の作り直し）。訳すものの呼び名と、文言の「場所」（どの部品のどの文字か）を、
// 運営の人が読める言葉にする。EC の管理画面の翻訳のアプリにならい、行ごとに「場所・元の文・訳」を並べるために使う。React に触れない。

import { componentLabel, screenTitle } from "./component-labels.ts";
import { partInfo } from "./catalog.ts";
import { isObject, type Json } from "./json.ts";
import { at } from "./locale-texts.ts";
import type { TranslateResource, TranslateRow } from "./translate.ts";

/** 訳すものの種類（選ぶ欄の並び順）。 */
export const RESOURCE_KINDS: ReadonlyArray<{ kind: TranslateResource["kind"]; label: string }> = [
  { kind: "screen", label: "画面" },
  { kind: "components", label: "店の共通の部品" },
  { kind: "app", label: "アプリ全体（タブなど）" },
];

/** 訳すものの呼び名（画面は題、無ければ画面の名前）。 */
export function resourceName(resource: TranslateResource): string {
  if (resource.kind === "app") return "アプリ全体（タブなど）";
  if (resource.kind === "components") return "店の共通の部品";
  return screenTitle(resource.document) ?? resource.base;
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  text: "文字",
  title: "題",
  subtitle: "小見出し",
  label: "文字",
  placeholder: "入力の見本",
  message: "文",
  accessibilityLabel: "読み上げの名前",
  accessibilityHint: "読み上げの説明",
  description: "説明",
  confirmLabel: "決めるボタンの文字",
  cancelLabel: "やめるボタンの文字",
  badge: "バッジ",
  caption: "添え書き",
  helperText: "入力の助けの文",
  errorText: "間違いの知らせ",
  emptyText: "0 件のときの文",
};

/** 部品の一覧に無い、文言を持つアクションなどの呼び名。 */
const OWNER_NAMES: Readonly<Record<string, string>> = {
  alert: "確認の窓",
  toast: "短い知らせ",
  sheet: "下から出る窓",
  share: "共有",
  menu: "メニュー",
};

/** 部品の上の文字（ボタンの title・label など）は「文字」と呼ぶ。 */
const CAPTION_KEYS = new Set(["title", "label", "text"]);

/** JSON Pointer を JSON の中の場所にする（数だけの段は番号）。 */
export function pathOf(pointer: string): Array<string | number> {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((step) => step.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((step) => (/^(0|[1-9][0-9]*)$/.test(step) ? Number(step) : step));
}

/**
 * 1 か所の文言の場所の呼び名（「ボタンの文字」「上の帯の題」「お知らせのバナーの題」など）。
 * すぐ上の部品の呼び名と、キーの呼び名をつなぐ。部品の呼び名が分からなければキーの呼び名だけ。
 */
export function placeName(document: Json, pointer: string): string {
  const path = pathOf(pointer);
  const key = [...path].reverse().find((step): step is string => typeof step === "string") ?? "";
  const keyName = KEY_NAMES[key] ?? key;
  if (path[0] === "navigation") return `上の帯の${keyName}`;
  if (path[0] === "tabs") return `タブの${keyName}`;
  for (let length = path.length - 1; length >= 0; length -= 1) {
    const value = at(document, path.slice(0, length));
    if (isObject(value) && typeof value.type === "string") {
      if (value.type === "text" && key === "text") return "文";
      if (value.type === "button" && CAPTION_KEYS.has(key)) return "ボタンの文字";
      const owner = OWNER_NAMES[value.type] ?? partInfo(value.type)?.label ?? componentLabel(value.type);
      return `${owner}の${keyName}`;
    }
  }
  if (path[0] === "components" && typeof path[1] === "string") return `${componentLabel(path[1])}の${keyName}`;
  return keyName;
}

/** 1 行の場所の呼び名（同じ文が何か所にもあれば「ほか N か所」を足す）。 */
export function rowPlace(resource: TranslateResource, row: TranslateRow): string {
  const first = row.pointers[0];
  if (first === undefined) return "";
  const name = placeName(resource.document, first);
  return row.pointers.length > 1 ? `${name}（ほか ${row.pointers.length - 1} か所）` : name;
}

/** 前・次へ送るときの行き先（端では止まる）。 */
export function stepResource(bases: readonly string[], current: string | null, step: -1 | 1): string | null {
  const index = current === null ? -1 : bases.indexOf(current);
  const next = index + step;
  return next >= 0 && next < bases.length ? (bases[next] as string) : null;
}

/** 元の文を、そのまま出す文と差し込み（`${…}`。お客さんごとに変わる値）に分ける。差し込みは訳でもそのまま残す。 */
export function sourceParts(text: string): Array<{ text: string; expression: boolean }> {
  const parts: Array<{ text: string; expression: boolean }> = [];
  let rest = text;
  for (;;) {
    const start = rest.indexOf("${");
    const end = start < 0 ? -1 : rest.indexOf("}", start);
    if (start < 0 || end < 0) break;
    if (start > 0) parts.push({ text: rest.slice(0, start), expression: false });
    parts.push({ text: rest.slice(start, end + 1), expression: true });
    rest = rest.slice(end + 1);
  }
  if (rest !== "") parts.push({ text: rest, expression: false });
  return parts;
}
