// 右の「プロトタイプ」の「締め切り」（expiresAt。仕様 1.1 節「締め切りのイベント」）の欄の読み書き。React に触れない。
//
// 欄には、エポックからのミリ秒の数（1798729200000）・時差の付いた日時（2026-12-31T23:59:00+09:00）・
// それを返す `${式}`（`${data.sale.value.endsAt}`）のどれかを打つ。数字だけの文字は数にして書く（数字の文字列は読めない値）。

import { copyObject, put, type Json, type JsonObject } from "./json.ts";
import { canParse, segments } from "./sample.ts";
import { timestamp } from "./time-format.ts";

const MAX_MILLIS = 1e15;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** 欄に出す文字（書いていなければ空）。 */
export function expiresAtText(value: Json | undefined): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

/** 欄に打った文字を expiresAt の値にする。空は書かない（締め切りなし）。 */
export function expiresAtValue(text: string): Json | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (NUMBER.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/**
 * 欄に打った文字が、ライブラリが読める締め切りか。数は絶対値が 10^15 以下、文字は時差の付いた日時、
 * `${}` を含むなら中の式がどれも読めること（値は描くときに決まるので、ここでは確かめない）。
 */
export function isExpiresAt(text: string): boolean {
  const value = expiresAtValue(text);
  if (value === undefined) return true;
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= MAX_MILLIS;
  if (typeof value !== "string") return false;
  if (value.includes("${")) return segments(value).every((part) => part.kind === "text" || canParse(part.source));
  return timestamp([value]) !== null;
}

/** 日時を選ぶ欄に出す、時差の付いた日時（書いていなければ null）。式・読めない値なら undefined（文字の欄で書く）。 */
export function expiresAtStamp(value: Json | undefined): string | null | undefined {
  if (value === undefined || value === null) return null;
  if ((typeof value !== "string" && typeof value !== "number") || (typeof value === "string" && value.includes("${"))) return undefined;
  if (!isExpiresAt(String(value))) return undefined;
  const millis = typeof value === "number" ? value : timestamp([value]);
  if (typeof millis !== "number") return undefined;
  const date = new Date(millis);
  // datetime-local の欄が出せるのは 4 桁の年まで。
  return Number.isFinite(millis) && date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9998 ? date.toISOString() : undefined;
}

/** expiresAt を書き換えた部品の写し（undefined なら消す）。 */
export function withExpiresAt(node: JsonObject, value: Json | undefined): JsonObject {
  const copy = copyObject(node);
  if (value === undefined) delete copy.expiresAt;
  else put(copy, "expiresAt", value);
  return copy;
}
