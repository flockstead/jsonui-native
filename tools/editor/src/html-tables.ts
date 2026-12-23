// HTML の取り込み（#343）で使う表と決まった文言（読み飛ばす要素・入力欄の対応・埋めた画像の上限など）。

import type { JsonObject } from "./json.ts";

/** 写すときに読み飛ばす（中身を描かない）要素。 */
export const UNSUPPORTED: ReadonlyMap<string, string> = new Map([
  ["iframe", "埋め込み（iframe）は取り込めないので飛ばした（動画・地図はアプリのカスタムコンポーネントで描く）"],
  ["audio", "音声は取り込めないので飛ばした"],
  ["canvas", "canvas の絵は取り込めないので飛ばした"],
  ["object", "埋め込み（object）は取り込めないので飛ばした"],
  ["embed", "埋め込み（embed）は取り込めないので飛ばした"],
]);

/** 日本語・中国語の文字（かな・漢字・全角の記号）。 */
export const CJK = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/u;
export const CJK_ITALIC = "日本語の斜体は、iOS では傾かず Android では傾く（端末で見た目が分かれる）。強調は太さか色で書く";

/** タップしたときに開く（openURL にする）リンク先。 */
export const OPENABLE = /^(?:https?:|mailto:|tel:)/i;

/** spans の部分の上限（仕様 13.6 節）。 */
export const MAX_SPANS = 1000;

/** 文字を打つ欄でない input の type（取り込まずに知らせる）。 */
export const NOT_TEXT: ReadonlySet<string> = new Set([
  "checkbox", "radio", "range", "color", "file", "date", "time", "datetime-local", "month", "week", "submit", "reset", "button", "image", "hidden",
]);

/** input の type → textField の keyboard。ここに無い文字の欄は text。 */
export const KEYBOARDS: ReadonlyMap<string, string> = new Map([
  ["text", "text"], ["search", "text"], ["password", "text"], ["textarea", "text"],
  ["email", "email"], ["tel", "phone"], ["url", "url"], ["number", "number"],
]);

/** autocomplete → textField の contentType。 */
export const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ["name", "name"], ["given-name", "givenName"], ["family-name", "familyName"], ["email", "email"], ["username", "username"],
  ["current-password", "password"], ["new-password", "newPassword"], ["one-time-code", "oneTimeCode"], ["tel", "phone"],
  ["postal-code", "postalCode"], ["address-line1", "addressLine1"], ["address-line2", "addressLine2"], ["address-level2", "city"],
  ["address-level1", "region"], ["country", "country"], ["country-name", "country"], ["cc-number", "creditCardNumber"],
]);

/** 2 つの部分が、文字のほかは同じ見た目とリンクか。 */
export function sameLook(a: JsonObject, b: JsonObject): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete("text");
  return [...keys].every((k) => a[k] === b[k]);
}

export const SVG = "インラインの svg が大きすぎる（3 万字を超える）ので、url の無い画像にした（画像にして url を埋めるか、icon にする）";

/** ページに埋めた画像の data: URL。 */
export const DATA_IMAGE = /^data:image\/(?:svg\+xml|png|jpeg|webp|gif)[;,]/i;
/** そのまま url に書く埋めた画像の長さの上限（字）。画面の JSON を大きくしすぎない。 */
export const DATA_LIMIT = 60000;

/** SVG の文字列を、画像の url に書ける data: URL にする（% で符号にする。base64 より短く、読めば中身が分かる）。 */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** 変換（Figma 向け）の警告のうち、取り込みの側で言い直しているもの。 */
export const FIGMA_ONLY = ["画像の url が分からないので", "ベクターは画像として"];
