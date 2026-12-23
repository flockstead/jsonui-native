// props の値を 1 行の入力欄で編集するための、文字列 ⇄ JSON の値 の決まり。
// 値は文字列・数・真偽・null・オブジェクト・配列のどれでもよく（`${式}` は文字列）、
// 入力欄にはそのまま書けるようにしたい（`Hello` と打てば文字列、`8` と打てば数）。
//
// 決まり:
// - 空の入力は「指定なし」（undefined。キーを消す）。
// - JSON として読める入力は、その値（`8` → 8、`true` → true、`"8"` → 文字列の 8、`{"top":8}` → オブジェクト）。
//   ただし `1e400` のように有限でなくなる数は、打った文字列のまま。
// - それ以外は、打った文字列そのもの（前後の空白も含めて変えない）。
// - formatFieldValue で表示した文字列を parseFieldInput で読むと、元の値に戻る。

import type { Json } from "./json.ts";

export function parseFieldInput(text: string): Json | undefined {
  if (text === "") return undefined;
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    return text;
  }
  // JSON.parse("1e400") は Infinity になり、書き出すと null に変わってしまう。
  return typeof value === "number" && !Number.isFinite(value) ? text : value;
}

export function formatFieldValue(value: Json | undefined): string {
  if (value === undefined) return "";
  if (typeof value === "string") {
    // そのまま見せると別の値に読めてしまう文字列（"8"・"true"・"" など）だけ、引用符を付ける。
    return value === "" || parseFieldInput(value) !== value ? JSON.stringify(value) : value;
  }
  return JSON.stringify(value);
}

/** 欄の文字が値 value を表しているか（読み直すと同じ値になるか。"8" と 8 のような書き方の違いでは合わせない）。 */
export function sameField(text: string, value: Json | undefined): boolean {
  return JSON.stringify(parseFieldInput(text)) === JSON.stringify(value);
}
