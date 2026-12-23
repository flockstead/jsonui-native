// キャンバスの見本の描画で、式で書いた見た目の props を見本の値で評価する（#1356）。React に触らない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { resolve, type Scope } from "./sample.ts";
import { pendingValue } from "./sample-data.ts";
import { withThemeColors } from "./theme.ts";

/** 見本の値で評価しない（字面の `${式}` を目印付きで描く）文字の props。 */
const TEXT_PROPS = new Set(["text", "title", "label", "placeholder", "alt", "spans"]);

/**
 * 式で書いた props（`"background": "${state.on ? '@color/ink' : '#fff'}"` など）を、見本の値で評価した写し。
 * 色・太さ・大きさなどの見た目は評価した値で描く（評価した値の `@color/` もテーマの色に置き換える）。取得したデータで決まる値
 * （取得の前は決められない）と、文字の props（目印付きで描く）はそのまま。置き換えるものが無ければ同じ値を返す。
 */
export function sampledProps(props: JsonObject, scope: Scope, colors: ReadonlyMap<string, string>): JsonObject {
  let result: JsonObject | null = null;
  for (const key of Object.keys(props)) {
    const written = props[key];
    if (TEXT_PROPS.has(key) || written === undefined) continue;
    const evaluated = sampledValue(written, scope, colors, 0);
    if (evaluated === written) continue;
    result ??= { ...props };
    result[key] = evaluated;
  }
  return result ?? props;
}

/** 入れ子をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 32;

/**
 * 1 つの値の式を見本の値で評価した写し。オブジェクト・配列の中の値も評価する（`"border": {"color": "${…}"}`。両実装も props の
 * 入れ子の `${}` を評価する。#1424）。置き換えるものが無ければ同じ値を返す。
 */
function sampledValue(written: Json, scope: Scope, colors: ReadonlyMap<string, string>, depth: number): Json {
  if (typeof written === "string") {
    if (!written.includes("${") || pendingValue(written, scope) !== null) return written;
    const evaluated = resolve(written, scope);
    return evaluated === undefined || evaluated === written ? written : withThemeColors(evaluated, colors);
  }
  if (depth >= MAX_DEPTH) return written;
  if (Array.isArray(written)) {
    let out: Json[] | null = null;
    written.forEach((item, i) => {
      const evaluated = sampledValue(item, scope, colors, depth + 1);
      if (evaluated === item) return;
      out ??= [...written];
      out[i] = evaluated;
    });
    return out ?? written;
  }
  if (!isObject(written)) return written;
  let out: JsonObject | null = null;
  for (const [key, item] of Object.entries(written)) {
    const evaluated = sampledValue(item, scope, colors, depth + 1);
    if (evaluated === item) continue;
    out ??= { ...written };
    out[key] = evaluated;
  }
  return out ?? written;
}
