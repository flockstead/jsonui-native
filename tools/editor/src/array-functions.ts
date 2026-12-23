// 配列を作り替える組み込み関数（仕様 5.4 節）。両実装の JsonUIArrayFunctions と同じ決まり。どれも新しい配列を返し、元の値は変えない。
// 1 つ目の引数の null は空の配列として読む。配列でも null でもない値・整数でない添字は null。React に触れない。

import { isObject, type Json } from "./json.ts";

/** 結果の配列の要素数の上限（list の項目の上限と同じ）。 */
export const MAX_ARRAY_COUNT = 10_000;

/** 結果が上限を超え、しかも引数のどの配列よりも長い（足したことで超えた）か。増えない結果には上限をかけない。 */
export function exceedsArrayLimit(count: number, args: readonly Json[]): boolean {
  if (count <= MAX_ARRAY_COUNT) return false;
  const longest = Math.max(0, ...args.map((a) => (Array.isArray(a) ? a.length : 0)));
  return count > longest;
}

/** `==` の等しさ（数は値、配列・オブジェクトは中まで）。 */
export function jsonEqual(a: Json, b: Json): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => jsonEqual(v, b[i] as Json));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k] as Json, b[k] as Json));
}

/** ドット区切りのパス。空・空の区切りがあれば null。 */
export function parsePath(text: string): string[] | null {
  const parts = text.split(".");
  return parts.some((p) => p === "") ? null : parts;
}

/** 配列の添字として読める区切り（0 か、先頭が 0 でない数字だけの 9 桁まで）。 */
export function pathIndex(segment: string): number | null {
  return /^(0|[1-9][0-9]{0,8})$/.test(segment) ? Number(segment) : null;
}

/** パスの値。途中で見つからなければ undefined。 */
export function valueAt(value: Json, path: readonly string[]): Json | undefined {
  let current: Json = value;
  for (const segment of path) {
    if (isObject(current)) {
      if (!Object.hasOwn(current, segment)) return undefined;
      current = current[segment] as Json;
    } else if (Array.isArray(current)) {
      const i = pathIndex(segment);
      if (i === null || i >= current.length) return undefined;
      current = current[i] as Json;
    } else return undefined;
  }
  return current;
}

const items = (v: Json | undefined): Json[] | null => (v === null ? [] : Array.isArray(v) ? v : null);

const MAX_SAFE = 9_007_199_254_740_992;

/** 整数の数値（±2^53 に収める）。 */
export function integer(v: Json | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v)) return null;
  return Math.min(Math.max(v, -MAX_SAFE), MAX_SAFE);
}

function append(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  return a === null ? null : [...a, args[1] as Json];
}

function remove(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  return a === null ? null : a.filter((v) => !jsonEqual(v, args[1] as Json));
}

function toggle(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  if (a === null) return null;
  const x = args[1] as Json;
  return a.some((v) => jsonEqual(v, x)) ? a.filter((v) => !jsonEqual(v, x)) : [...a, x];
}

function concat(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  const b = items(args[1]);
  return a === null || b === null ? null : [...a, ...b];
}

/** 負の添字は末尾から。範囲の外は端に収め、to が from 以下なら空。 */
function slice(args: Json[]): Json {
  if (args.length !== 2 && args.length !== 3) return null;
  const a = items(args[0]);
  if (a === null) return null;
  const rawFrom = integer(args[1]);
  const rawTo = args.length === 3 ? integer(args[2]) : a.length;
  if (rawFrom === null || rawTo === null) return null;
  const clamp = (i: number) => (i < 0 ? Math.max(0, a.length + i) : Math.min(a.length, i));
  const from = clamp(rawFrom);
  const to = clamp(rawTo);
  return from < to ? a.slice(from, to) : [];
}

/** from 番目を抜いて to 番目に入れる。どちらかが範囲の外なら元のまま。 */
function move(args: Json[]): Json {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const from = integer(args[1]);
  const to = integer(args[2]);
  if (a === null || from === null || to === null) return null;
  if (from < 0 || from >= a.length || to < 0 || to >= a.length) return [...a];
  const out = [...a];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as Json);
  return out;
}

const keyOf = (element: Json, path: readonly string[]): Json => valueAt(element, path) ?? null;

function filter(args: Json[]): Json {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  return a.filter((v) => jsonEqual(keyOf(v, path), args[2] as Json));
}

/** どの要素の中のパスの値も `==` で x と等しいか（空・null は true）。読み方は filter と同じ。 */
function every(args: Json[]): Json {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  return a.every((v) => jsonEqual(keyOf(v, path), args[2] as Json));
}

/** 要素の中のパスの値が `==` で x と等しいものがあるか（空・null は false）。 */
function some(args: Json[]): Json {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  return a.some((v) => jsonEqual(keyOf(v, path), args[2] as Json));
}

/** 数値・文字列・それ以外の順にまとめ、まとまりの中を `<` の順に（安定）。desc は数値どうし・文字列どうしの順だけ逆。 */
function sortBy(args: Json[]): Json {
  if (args.length !== 2 && args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  let descending = false;
  if (args.length === 3) {
    if (args[2] !== "asc" && args[2] !== "desc") return null;
    descending = args[2] === "desc";
  }
  const rank = (v: Json) => (typeof v === "number" ? (Number.isFinite(v) ? 0 : 2) : typeof v === "string" ? 1 : 2);
  const order = (l: Json, r: Json) =>
    (typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string") ? (l < r ? -1 : l > r ? 1 : 0) : 0;
  const keyed = a.map((v) => ({ v, k: keyOf(v, path) }));
  keyed.sort((l, r) => {
    const rl = rank(l.k);
    const rr = rank(r.k);
    if (rl !== rr) return rl - rr;
    return descending ? order(r.k, l.k) : order(l.k, r.k);
  });
  return keyed.map((e) => e.v);
}

/** 名前 → 実装。 */
export const ARRAY_FUNCTIONS: Readonly<Record<string, (args: Json[]) => Json>> = { append, remove, toggle, concat, slice, move, filter, sortBy, every, some };
