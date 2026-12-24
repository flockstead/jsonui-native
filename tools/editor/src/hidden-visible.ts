// 「アプリに出さない」にした部品の visible の書き方と読み方。隠す操作は hide-part.ts。React に触れない。
//
// 条件の無い部品は `false`。もとの条件（公開期間など）があれば `${false && (もとの条件)}` にして、出すときにそのまま戻す。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { segments } from "./sample.ts";

const HEAD = "${false && (";
const TAIL = ")}";

/** 隠した印のかっこの中（もとの条件の式）。その形でなければ null（開発する人の書いた `false && (a) || (b)` など）。 */
function innerOf(visible: string): string | null {
  if (!visible.startsWith(HEAD) || !visible.endsWith(TAIL) || segments(visible).length !== 1) return null;
  const inner = visible.slice(HEAD.length, -TAIL.length);
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quoted && c === "\\") i++;
    else if (c === "'") quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")" && --depth < 0) return null;
  }
  return inner;
}

/** 「アプリに出さない」にしてある visible か。 */
export function isHidden(visible: Json | undefined): boolean {
  return visible === false || (typeof visible === "string" && innerOf(visible) !== null);
}

/** 隠すときの visible。 */
export function hiddenOf(visible: Json | undefined): Json {
  if (typeof visible !== "string") return false;
  if (isHidden(visible)) return visible;
  const [part, ...rest] = segments(visible);
  return part?.kind === "expression" && rest.length === 0 ? `${HEAD}${part.source.trim()}${TAIL}` : false;
}

/** 出すときに戻す visible（もとの条件が無ければ undefined ＝ いつも出す）。隠していなければそのまま。 */
export function shownOf(visible: Json | undefined): Json | undefined {
  if (visible === false) return undefined;
  const inner = typeof visible === "string" ? innerOf(visible) : null;
  return inner === null ? visible : `\${${inner}}`;
}

/** 隠した部品を、何も出さない部品に置き換えた写し（場所はずれない）。お客さんに見えるものだけを調べる、公開の前の知らせに使う。 */
export function withoutHidden<T extends Json>(value: T): T {
  const visit = (json: Json, depth: number): Json => {
    if (depth > 256) return json;
    if (Array.isArray(json)) return json.map((item) => visit(item, depth + 1));
    if (!isObject(json)) return json;
    if (typeof json.type === "string" && isHidden(json.visible)) return { type: "spacer" };
    return Object.fromEntries(Object.entries(json).map(([key, child]) => [key, visit(child as Json, depth + 1)])) as JsonObject;
  };
  return visit(value, 0) as T;
}
