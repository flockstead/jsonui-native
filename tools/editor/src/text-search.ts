// 画面の中の、お客さんに見える文字を全部の画面から探し、まとめて置き換える（「冬のセール」を「春のセール」に）。React に触れない。
// 文字の集め方は翻訳と同じ（locale-texts.ts）。式（`${…}`）・URL・画面の名前には触らない。

import { isObject, type Json } from "./json.ts";
import { at, isTranslatable, readSpot, textSpots, writeSpot, type TextSpot } from "./locale-texts.ts";
import { matchesQuery } from "./part-words.ts";
import { placePath } from "./place-label.ts";
import { segments } from "./sample.ts";
import type { Path } from "./tree.ts";
import { outsideText } from "./written-texts.ts";

/** 見つかった文字 1 つ。path は文字を持つ部品（画面の題・コンポーネントの中身など、部品でなければ null）。 */
export interface TextHit {
  screen: string;
  text: string;
  path: Path | null;
}

/** 文字の、お客さんに見える部分（途中で値に変わる所は「…」）。 */
export function visibleText(text: string): string {
  return segments(text).map((part) => (part.kind === "text" ? part.text : "…")).join("");
}

/**
 * お客さんに見える文字か。アプリの処理などに渡す値（アクションの args・params）は、翻訳は集めても、置き換えるとアプリの動きが変わりうるので外す。
 */
function isShown(document: Json, spot: TextSpot): boolean {
  return spot.path.every((key, i) => {
    if (key !== "args" && key !== "params") return true;
    if (i === 2 && spot.path[0] === "components") return true;
    const owner = at(document, spot.path.slice(0, i));
    return isObject(owner) && typeof owner.type === "string" && owner.type.startsWith("@component/");
  });
}

const shownSpots = (document: Json): TextSpot[] => textSpots(document).filter((spot) => isShown(document, spot));

/** 式で比べている文字（`item.title == '冬'`）。同じ文字だけを変えると、出し分けが壊れる。 */
function comparedTexts(document: Json): Set<string> {
  const found = new Set<string>();
  const stack: Json[] = [document];
  while (stack.length > 0) {
    const value = stack.pop() as Json;
    if (typeof value === "string") {
      if (value.includes("==") || value.includes("!=")) for (const [, after, before] of value.matchAll(/[=!]=\s*'((?:[^'\\]|\\.)*)'|'((?:[^'\\]|\\.)*)'\s*[=!]=/g)) found.add((after ?? before ?? "").replaceAll("\\'", "'"));
    } else if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) stack.push(...(Object.values(value) as Json[]));
  }
  return found;
}

const token = (key: string | number): string => String(key).replaceAll("~", "~0").replaceAll("/", "~1");

/** 文字の場所（JSON Pointer。場合によって変わる文字の 1 つなら、後ろに番号）。 */
const spotAt = (spot: TextSpot): string => spotPlace(spot) + (spot.part === undefined ? "" : `#${spot.part}`);
const spotPlace = (spot: TextSpot): string => spot.path.map((key) => `/${token(key)}`).join("");

/** 画面の中の、お客さんに見える文字を、書いてある順に。at は文字の場所（JSON Pointer）。 */
export function shownTexts(document: Json): Array<{ text: string; at: string }> {
  return shownSpots(document).map((spot) => ({ text: visibleText(spot.text), at: spotPlace(spot) }));
}

/** [query] を含む文字を、画面の順・書いてある順に。全角・半角、ひらがな・カタカナの違いは同じとみなす。何も打っていなければ空。 */
export function findText(docs: Iterable<readonly [string, Json | null]>, query: string): TextHit[] {
  if (query.trim() === "") return [];
  return [...docs].flatMap(([screen, document]) =>
    document === null
      ? []
      : shownTexts(document)
          .filter(({ text }) => matchesQuery(text, query))
          .map(({ text, at: where }) => ({ screen, text, path: placePath(document, where) })),
  );
}

/** 日付だけの文字（「12/28〜1/3」）も含めて集める（訳す文字は、字のあるものだけ）。 */
const WITH_DATES = (text: string): boolean => isTranslatable(text) || segments(text).some((part) => part.kind === "text" && /[\d０-９]\s*[./／月-]\s*[\d０-９]/.test(part.text));

/** 書き換えてよい文字。コピーさせる文字（クーポンのコードなど）と、式で比べている文字は、変えると店の決めごとや出し分けと食い違うので外す。 */
function changeableSpots(document: Json): TextSpot[] {
  const compared = comparedTexts(document);
  return textSpots(document, WITH_DATES).filter((spot) => {
    const owner = at(document, spot.path.slice(0, -1));
    return isShown(document, spot) && !(isObject(owner) && owner.type === "copy") && !(spot.part === undefined && compared.has(spot.text));
  });
}

/** 書き換えてよい文字のうち、式の外の所を [change] に通すと変わるもの。at は文字の場所。 */
export function changedTexts(document: Json, change: (text: string) => string): Array<{ text: string; next: string; at: string }> {
  return changeableSpots(document).flatMap((spot) => {
    const next = changedOutside(spot.text, change);
    return next === null || next === spot.text ? [] : [{ text: visibleText(spot.text), next: visibleText(next), at: spotAt(spot) }];
  });
}

/** `changedTexts` のうち、[places]（文字の場所）だけを書き換えた写し。 */
export function changeTexts(document: Json, change: (text: string) => string, places: ReadonlySet<string>): Json {
  const copy = structuredClone(document);
  for (const spot of changeableSpots(document)) {
    const next = places.has(spotAt(spot)) ? changedOutside(spot.text, change) : null;
    if (next !== null && next !== spot.text && readSpot(copy, spot) === spot.text) writeSpot(copy, spot, next);
  }
  return copy;
}

/** 文字の、式の外の所を [change] に通したもの。組み立て直して元に戻らない文（閉じていない式など）は null。 */
function changedOutside(text: string, change: (text: string) => string): string | null {
  const parts = segments(text);
  // 式の直前の「$」は、続く `${` と合わさって別の意味（`$${`）になるので、outsideText に式として書かせる。
  const join = (each: (value: string) => string): string =>
    parts.map((part, i) => (part.kind === "expression" ? `\${${part.source}}` : outsideText(each(part.text), parts[i + 1]?.kind === "expression"))).join("");
  return join((value) => value) === text ? join(change) : null;
}

/** 文字 [text] の、式の外にある [from] を [to] にする。無ければ null。[from] は書いたとおり（NFC / NFD の違いだけは同じとみなす）。 */
export function replacedText(text: string, from: string, to: string): string | null {
  if (from.trim() === "") return null;
  const plain = (value: string): string => (value.includes(from) ? value.replaceAll(from, () => to) : value.normalize("NFC").replaceAll(from.normalize("NFC"), () => to));
  const found = segments(text).some((part) => part.kind === "text" && part.text.normalize("NFC").includes(from.normalize("NFC")));
  return found ? changedOutside(text, plain) : null;
}

export interface Replacement {
  /** 変わる画面だけの、置き換えた後の中身。 */
  docs: Map<string, Json>;
  /** 置き換えた所の数。 */
  count: number;
}

/** 全部の画面の文字の [from] を [to] に置き換える。 */
export function replaceText(docs: Iterable<readonly [string, Json | null]>, from: string, to: string): Replacement {
  const changed = new Map<string, Json>();
  let count = 0;
  for (const [screen, document] of docs) {
    if (document === null) continue;
    const spots: Array<{ spot: TextSpot; next: string }> = [];
    const compared = comparedTexts(document);
    for (const spot of shownSpots(document)) {
      if (spot.part === undefined && compared.has(spot.text)) continue;
      const next = replacedText(spot.text, from, to);
      if (next !== null && next !== spot.text) spots.push({ spot, next });
    }
    if (spots.length === 0) continue;
    const copy = structuredClone(document);
    let written = 0;
    for (const { spot, next } of spots) if (readSpot(copy, spot) === spot.text && writeSpot(copy, spot, next)) written += 1;
    if (written === 0) continue;
    count += written;
    changed.set(screen, copy);
  }
  return { docs: changed, count };
}
