// 右のパネルの「表示」（出す条件 visible と、出入りの動き transition、出現の動き appear。仕様 1.1 節）の読み書きの決まり。React に触れない。
//
// 条件の欄には式の中身だけを打つ（`state.open`）。書くときに `${…}` で包む。true・false はそのまま真偽値にする。
// 文字と混ざった `${}`（`a${x}`）は手で書いたものとしてそのまま残す（欄にもそのまま出す）。
// 出入りの動き・出現の動きは、種類だけなら名前（"fade"）、ほかのキーがあれば {type, edge, duration, curve} で書く。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { canParse, segments } from "./sample.ts";

/** 文字列全体が 1 つの `${式}` なら、その式の中身。 */
function wholeExpression(value: string): string | null {
  const parts = segments(value);
  const [only] = parts;
  return parts.length === 1 && only?.kind === "expression" && value === `\${${only.source}}` ? only.source : null;
}

/** 欄に出す条件の文字（書いていなければ空）。 */
export function conditionText(visible: Json | undefined): string {
  if (visible === undefined) return "";
  if (typeof visible === "boolean" || visible === null) return String(visible);
  if (typeof visible !== "string") return JSON.stringify(visible);
  return wholeExpression(visible) ?? visible;
}

/** 欄に打った文字を visible の値にする。空は書かない（いつも出す）。 */
export function conditionValue(text: string): Json | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed.includes("${")) return text;
  return `\${${trimmed}}`;
}

/** 欄に打った文字が書ける条件か（中の式がどれも読めるか）。打っている途中の `state.` などは書かずに手元に持つ。 */
export function isCondition(text: string): boolean {
  const value = conditionValue(text);
  if (typeof value !== "string") return true;
  // `${` を含まない文字は、包む前の文字そのものが式として読めるか見る。包んでから分けると、`state.open}` が
  // 「式 + 文字 }」の文字列になって通り、偽でも出る条件に化ける（#512）。
  if (!text.includes("${")) return canParse(text.trim());
  return segments(value).every((part) => part.kind === "text" || canParse(part.source));
}

export const TRANSITION_TYPES = ["fade", "slide", "scale"] as const;
export type TransitionType = (typeof TRANSITION_TYPES)[number];
export const TRANSITION_EDGES = ["top", "bottom", "start", "end"] as const;
export type TransitionEdge = (typeof TRANSITION_EDGES)[number];
export const TRANSITION_CURVES = ["easeInOut", "easeIn", "easeOut", "linear", "spring"] as const;

/** 出入りの動きを欄ごとに分けたもの。読めない値（式・知らない名前）は null。 */
export interface TransitionParts {
  type: TransitionType;
  edge?: Json;
  duration?: Json;
  curve?: Json;
}

function isType(value: Json | undefined): value is TransitionType {
  return typeof value === "string" && (TRANSITION_TYPES as readonly string[]).includes(value);
}

/** 書いていない・null は "none"。欄で扱えない形（知らない種類・知らないキー）は "other"（詳細の JSON で直す）。 */
export function transitionParts(value: Json | undefined): TransitionParts | "none" | "other" {
  if (value === undefined || value === null) return "none";
  if (isType(value)) return { type: value };
  if (!isObject(value) || !isType(value.type)) return "other";
  if (Object.keys(value).some((k) => !["type", "edge", "duration", "curve"].includes(k))) return "other";
  const parts: TransitionParts = { type: value.type };
  for (const key of ["edge", "duration", "curve"] as const) if (value[key] !== undefined && value[key] !== null) parts[key] = value[key];
  return parts;
}

/** 欄の値を transition の値にする。種類だけなら名前、ほかのキーがあればオブジェクト（slide でない種類の edge は書かない）。 */
export function transitionValue(parts: TransitionParts | null): Json | undefined {
  if (parts === null) return undefined;
  const out: JsonObject = { type: parts.type };
  if (parts.type === "slide" && parts.edge !== undefined) out.edge = parts.edge;
  if (parts.duration !== undefined) out.duration = parts.duration;
  if (parts.curve !== undefined) out.curve = parts.curve;
  return Object.keys(out).length === 1 ? parts.type : out;
}

/**
 * ノードの visible・transition・appear を差し替える（キーの順を保ち、新しいキーは後ろ、undefined は消す）。
 * 条件を外すと出入りの動きも外す（出し入れしないので動かない）。出現の動きは条件と関わらないので残す。
 */
export function withShow(
  node: JsonObject & { type: string },
  change: { visible?: Json | undefined; transition?: Json | undefined; appear?: Json | undefined },
): JsonObject & { type: string } {
  const copy = copyObject(node) as JsonObject & { type: string };
  for (const key of ["visible", "transition", "appear"] as const) {
    if (!(key in change)) continue;
    const value = change[key];
    if (value === undefined) delete copy[key];
    else put(copy, key, value);
  }
  if ("visible" in change && change.visible === undefined) delete copy.transition;
  return copy;
}

/** 出入りの動きが効く親（column・row・stack・scroll の children。仕様 1.1 節）か。親が分からなければ true（知らせない）。 */
export function transitionWorksIn(parentType: string | null, slot: string | null): boolean {
  if (parentType === null || slot === null) return true;
  return slot === "children" && ["column", "row", "stack", "scroll"].includes(parentType);
}
