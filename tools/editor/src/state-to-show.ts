// 画面の中のタブの 2 つ目の中身のように、画面の state しだいで隠れている部品を選んだとき、それが出る state を見つける。
// 出ないままだと、何を直しているのか見えない。キャンバスで描くときだけ使い、保存する JSON は変えない。React に触れない。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { evaluateParsed, MAX_DEPTH, parseExpression, pathText, segments, type ExpressionAst, type Scope } from "./sample.ts";
import { nodeAt, type Path } from "./tree.ts";

const PLAIN_KEY = /^[A-Za-z_]\w*$/;

/** `state.a.b`（`state.a.b ?? 既定値` も）が指すキーの列。ほかの形は null。 */
function stateKeys(node: ExpressionAst): string[] | null {
  if (node.kind === "binary" && node.op === "??") return stateKeys(node.left);
  if (node.kind !== "member") return null;
  const [scope, ...keys] = (pathText(node) ?? "").split(".");
  return scope === "state" && keys.length > 0 && keys.every((key) => PLAIN_KEY.test(key)) ? keys : null;
}

/** keys の場所を value にした写し。途中が object でない値なら null。 */
function withValue(state: Json, keys: readonly string[], value: Json): JsonObject | null {
  const [key, ...rest] = keys;
  if (key === undefined || (state !== null && !isObject(state))) return null;
  const next = state === null ? {} : copyObject(state);
  const inner = rest.length === 0 ? value : withValue(Object.hasOwn(next, key) ? (next[key] ?? null) : null, rest, value);
  if (inner === null && rest.length > 0) return null;
  put(next, key, inner);
  return next;
}

/** 式の値の真・偽（null・false だけが偽）。 */
const holds = (node: ExpressionAst, scope: Scope, state: Json): boolean => {
  const value = evaluateParsed(node, { ...scope, state });
  return value !== null && value !== false;
};

/**
 * 式の真・偽を want にする state。もうそうならそのまま、state を変えても決められなければ undefined。
 * 両方そろえる所で、片方が state で決まらない（公開期間・取得したデータなど）ときは、決まる方だけを合わせる。
 */
function solve(node: ExpressionAst, want: boolean, scope: Scope, state: Json, depth = 0): Json | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (holds(node, scope, state) === want) return state;
  if (node.kind === "unary" && node.op === "!") return solve(node.operand, !want, scope, state, depth + 1);
  if (node.kind === "binary" && (node.op === "&&" || node.op === "||")) {
    const left = solve(node.left, want, scope, state, depth + 1);
    if ((node.op === "&&") !== want) return left !== undefined ? left : solve(node.right, want, scope, state, depth + 1);
    const both = solve(node.right, want, scope, left === undefined ? state : left, depth + 1);
    if (both === undefined || left === undefined) return both ?? left;
    // 右を合わせると左が崩れる（食い違う条件）なら、決められない。
    return holds(node.left, scope, left) === want && holds(node.left, scope, both) !== want ? undefined : both;
  }
  const settled = (keys: readonly string[], value: Json): Json | undefined => {
    const next = withValue(state, keys, value);
    return next !== null && holds(node, scope, next) === want ? next : undefined;
  };
  if (node.kind === "binary" && (node.op === "==" || node.op === "!=")) {
    const [side, literal] = node.right.kind === "lit" ? [node.left, node.right] : node.left.kind === "lit" ? [node.right, node.left] : [null, null];
    const keys = side === null ? null : stateKeys(side);
    if (keys === null || literal === null) return undefined;
    // 「〜でない」は、はい・いいえと「無い」（null）だけ逆の値が決まる。
    if ((node.op === "==") === want) return settled(keys, literal.value);
    return typeof literal.value === "boolean" ? settled(keys, !literal.value) : literal.value === null ? settled(keys, true) : undefined;
  }
  const keys = stateKeys(node);
  return keys === null ? undefined : settled(keys, want);
}

/** 全体が 1 つの式の文字なら、その式。 */
function onlyExpression(text: string): ExpressionAst | null {
  const [only, more] = segments(text);
  return only?.kind === "expression" && more === undefined ? parseExpression(only.source) : null;
}

/** 部品 [node] のタップが、[root] のどこかの出し分けを切り替えるもの（文字を 1 つ書くだけの setState か、開く・閉じるの切り替え）なら、切り替えた後の state。
 * 開く・閉じるの切り替えは、隠れている部品が出る向きのときだけ（見えている答えを隠さない）。 */
function afterTap(root: Json, node: JsonObject, scope: Scope, state: Json): Json | undefined {
  const tap = Array.isArray(node.onTap) && node.onTap.length === 1 ? node.onTap[0] : node.onTap;
  if (!isObject(tap) || tap.type !== "setState" || typeof tap.path !== "string" || typeof tap.value !== "string" || tap.value === "") return undefined;
  const keys = tap.path.split(".");
  if (!keys.every((key) => PLAIN_KEY.test(key)) || !new RegExp(`"visible":"[^"]*\\bstate\\.${keys.join("\\.")}\\b`).test(JSON.stringify(root))) return undefined;
  if (!tap.value.includes("${")) return withValue(state, keys, tap.value) ?? undefined;
  const ast = onlyExpression(tap.value);
  const next = ast === null ? null : withValue(state, keys, evaluateParsed(ast, { ...scope, state }));
  if (next === null) return undefined;
  const reads = new RegExp(`\\bstate\\.${keys.join("\\.")}\\b`);
  const opens = (value: Json): boolean => {
    if (Array.isArray(value)) return value.some(opens);
    // 押す部品の中（＋・−の印など）は数えない。
    if (!isObject(value) || value === node) return false;
    const visible = typeof value.visible === "string" && reads.test(value.visible) ? onlyExpression(value.visible) : null;
    return (visible !== null && !holds(visible, scope, state) && holds(visible, scope, next)) || Object.values(value).some((child) => opens(child as Json));
  };
  return opens(root) ? next : undefined;
}

/**
 * [path] の部品が見えるように [scope] の state を変えたもの。変えなくてよい・変えても決められなければ、そのまま返す。
 * タブを切り替えるボタンを選んだときは、切り替えた後の様子にする（押して中身を見て、続けて直せるように）。
 */
export function stateToShow(root: Json, path: Path | null, scope: Scope): Json {
  const state = scope.state ?? null;
  if (path === null) return state;
  const conditions: ExpressionAst[] = [];
  let last: JsonObject | null = null;
  /** 選んだ部品か、それを包むもののうち、いちばん内側の押せるもの（質問の行の中の文字を選んでも、答えを出す）。 */
  let tappable: JsonObject | null = null;
  for (let depth = 0; depth <= path.length; depth++) {
    last = nodeAt(root, path.slice(0, depth));
    if (last === null) return state;
    if (last.onTap !== undefined && last.onTap !== null) tappable = last;
    if (typeof last.visible !== "string") continue;
    const ast = onlyExpression(last.visible);
    if (ast !== null) conditions.push(ast);
  }
  const apply = (from: Json): Json => conditions.reduce<Json>((current, ast) => {
    const next = solve(ast, true, scope, current);
    return next === undefined ? current : next;
  }, from);
  // 後の条件が前の条件を崩した（食い違う条件）なら、どれかを当て直すと変わる。
  const settled = (value: Json): boolean => conditions.every((ast) => {
    const next = solve(ast, true, scope, value);
    return next === undefined || JSON.stringify(next) === JSON.stringify(value);
  });
  const solved = apply(state);
  const shown = settled(solved) ? solved : state;
  const tapped = tappable === null ? undefined : afterTap(root, tappable, scope, shown);
  // 切り替えると自分が隠れるボタン（次へ進むボタンなど）は、切り替える前の様子で描く。
  const stays = tapped !== undefined && settled(tapped) && conditions.every((ast) => !holds(ast, scope, shown) || holds(ast, scope, tapped));
  return stays && tapped !== undefined ? tapped : shown;
}
