// オブジェクトのキーの同一視（仕様 7 節。両実装の JsonKeys）。
// キーの読み出しは正規化せずに完全一致で行う。ただし 1 つのオブジェクトに、正規等価なキー（NFC と NFD、KELVIN SIGN と K など）は
// 2 つ持たない（Swift の Dictionary が同じキーとして扱うので、両実装ともそろえている）。

import { isObject, type Json, type JsonObject } from "./json.ts";

/** 正規等価なものが同じになる比較用の形（NFD）。 */
export const canonicalKey = (key: string): string => key.normalize("NFD");

/** fields の中で key と同じとみなすキー（完全一致を優先し、無ければ正規等価なもの）。無ければ null。 */
export function existingKey(fields: JsonObject, key: string): string | null {
  if (Object.hasOwn(fields, key)) return key;
  const c = canonicalKey(key);
  for (const k of Object.keys(fields)) if (canonicalKey(k) === c) return k;
  return null;
}

/**
 * 正規等価なキーを 1 つにまとめた値（両実装の JSON のパーサと同じ：綴りは最初のもの、値は最後のもの）。
 * JSON.parse は正規等価なキーを別々に残すので、読み込んだ値をこれに通してから使う。
 */
export function mergeEquivalentKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map(mergeEquivalentKeys);
  if (!isObject(value)) return value;
  const spellings = new Map<string, string>();
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    const c = canonicalKey(key);
    let spelling = spellings.get(c);
    if (spelling === undefined) {
      spelling = key;
      spellings.set(c, key);
    }
    Object.defineProperty(out, spelling, { value: mergeEquivalentKeys(child as Json), enumerable: true, writable: true, configurable: true });
  }
  return out;
}
