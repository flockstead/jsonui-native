// キャンバスの見本の描画で、式で書いた見た目の props を見本の値で評価する。React に触らない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { resolve, type Scope } from "./sample.ts";
import { pendingValue } from "./sample-data.ts";
import { repeatedLocals } from "./preview-repeat.ts";
import { repeatsTemplate } from "./tree.ts";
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
 * 入れ子の `${}` を評価する）。置き換えるものが無ければ同じ値を返す。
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

/** 大きさの決め方（`fill`・固定の長さ・下限と上限・比）を決める props。 */
const SIZE_PROPS = ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio"];
const NO_COLORS: ReadonlyMap<string, string> = new Map();

/**
 * 大きさの props を見本の値で評価した写し（端末は評価してから大きさを決めるので、`"height": "${80}"` も固定の高さ）。
 * 取得したデータで決まる値はそのまま。置き換えるものが無ければ同じ値を返す。
 */
export function withSampledSizes(node: Json | undefined, scope: Scope): Json | undefined {
  if (!isObject(node) || !isObject(node.props)) return node;
  let props: JsonObject | null = null;
  for (const key of SIZE_PROPS) {
    const written = node.props[key];
    if (written === undefined || (typeof written !== "string" && written !== null)) continue;
    const evaluated = sampledValue(written, scope, NO_COLORS, 0);
    if (evaluated === written && written !== null) continue;
    props ??= { ...node.props };
    // null は書いていないのと同じ（大きさを決めない）。
    if (evaluated === null) delete props[key];
    else props[key] = evaluated;
  }
  return props === null ? node : { ...node, props };
}

/**
 * 親が並べ方を決めるときに見る子の形（中の `column`・`row` の子や `async` の content の大きさも見る）の、大きさを評価した写し。
 * 置き換えるものが無ければ同じ値を返す。
 */
export function withSampledShape(node: Json, scope: Scope, depth = 0): Json {
  const own = withSampledSizes(node, scope) as Json;
  if (!isObject(own) || depth >= MAX_DEPTH) return own;
  let out = own;
  // template を繰り返す row・column は、項目ごとに評価した子を並べた形にする（仕様 13 節「並びの繰り返し」）。
  if (repeatsTemplate(own)) {
    const { template, ...rest } = own;
    const props = isObject(own.props) ? own.props : {};
    return { ...rest, children: repeatedLocals(props, scope).map((locals) => withSampledShape(template as Json, { ...scope, ...locals }, depth + 1)) };
  }
  if (Array.isArray(own.children)) {
    const children = own.children.map((child) => withSampledShape(child, scope, depth + 1));
    if (children.some((child, i) => child !== (own.children as Json[])[i])) out = { ...out, children };
  }
  if (own.type === "async" && isObject(own.content)) {
    const content = withSampledShape(own.content, scope, depth + 1);
    if (content !== own.content) out = { ...out, content };
  }
  return out;
}
