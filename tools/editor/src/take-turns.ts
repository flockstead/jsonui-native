// 同じ枠の中で、アプリでは一度に片方しか出ない部品（「カートに入れる」と「売り切れ」など）を見つける。条件が、まだ無い取得したデータで決まる
// ものは、エディタではどれも出しておくが（pending-visible.ts）、そのまま並べると、3 つのボタンが押し合うようなアプリに無い見た目になる。
// 条件の「かつ・または・でない」の組み立てだけを見て、一緒に真にならないと分かるものだけを扱う。React に触れない。

import { isHidden } from "./hidden-visible.ts";
import { isObject, type Json } from "./json.ts";
import { dependsOnPendingData } from "./pending-visible.ts";
import { MAX_DEPTH, parseExpression, segments, type ExpressionAst, type Scope } from "./sample.ts";

type Ast = ExpressionAst;

/** 条件の組み立て。atom は、真か偽かが別々に決まるとみなす部分（same が同じものは、同時に 2 つは真にならない）。 */
type Logic = { kind: "atom"; key: string; same: string | null; usual: boolean } | { kind: "fixed"; value: boolean } | { kind: "not"; of: Logic } | { kind: "and" | "or"; left: Logic; right: Logic } | { kind: "if"; test: Logic; then: Logic; else: Logic };

const not = (of: Logic): Logic => ({ kind: "not", of });
const isLit = (node: Ast, value: Json): boolean => node.kind === "lit" && node.value === value;

type Size = "null" | "zero" | "some";
/**
 * [target] の中身の数を「値が無い」「0」「1 つ以上」に分けたもの（ほかに、長さの無い値がある）。`length(null)` は null で、`null != 0` は真、
 * `null < 1` は偽なので（式の仕様）、「値が無い」と「0」は分けて見る。ふつうは 1 つ以上あるとする。
 */
const sizeOf = (target: Ast, size: Size): Logic => {
  const group = `size ${JSON.stringify(target)}`;
  return { kind: "atom", key: `${group} ${size}`, same: group, usual: size === "some" };
};
const lengthOf = (node: Ast): Ast | null => (node.kind === "call" && node.name === "length" ? (node.args[0] ?? null) : null);

/** 名前がこれなら、ふつうは当たらない（売り切れ・失敗・読み込み中など）。 */
const UNUSUAL = /sold_?out|out_?of_?stock|unavailable|error|fail|empty|disabled|expired|ended|closed|loading|pending|hidden/i;
/** 真偽の値 [node] が、ふつうは真か（読む名前の最後で決める）。 */
const isUsual = (node: Ast): boolean => !(node.kind === "member" && typeof node.key === "string" && UNUSUAL.test(node.key));

function logicOf(node: Ast, depth = 0): Logic {
  const atom = (key: string, usual: boolean, same: string | null = null): Logic => ({ kind: "atom", key, same, usual });
  const of = (child: Ast) => logicOf(child, depth + 1);
  if (depth > MAX_DEPTH) return atom(JSON.stringify(node), true);
  if (node.kind === "lit") return { kind: "fixed", value: node.value !== null && node.value !== false };
  if (node.kind === "unary" && node.op === "!") return not(of(node.operand));
  if (node.kind === "call" && node.name === "isEmpty" && node.args[0] !== undefined) return { kind: "or", left: sizeOf(node.args[0], "null"), right: sizeOf(node.args[0], "zero") };
  if (node.kind === "cond") {
    return { kind: "if", test: of(node.test), then: of(node.then), else: of(node.else) };
  }
  if (node.kind === "binary") {
    const { op, left, right } = node;
    if (op === "&&" || op === "||") return { kind: op === "&&" ? "and" : "or", left: of(left), right: of(right) };
    const counted = lengthOf(left);
    if (counted !== null) {
      if (((op === "==" || op === "<=") && isLit(right, 0)) || (op === "<" && isLit(right, 1))) return sizeOf(counted, "zero");
      if ((op === ">" && isLit(right, 0)) || (op === ">=" && isLit(right, 1))) return sizeOf(counted, "some");
      if (op === "!=" && isLit(right, 0)) return not(sizeOf(counted, "zero"));
    }
    if (op === "==" || op === "!=") {
      // 無い（null）・いいえ（false）・0 は、ふつうは当たらない。
      const usual = right.kind !== "lit" || (typeof right.value === "string" ? !UNUSUAL.test(right.value) : right.value === true ? isUsual(left) : right.value === false ? !isUsual(left) : right.value !== null && right.value !== 0);
      const equal = atom(`${JSON.stringify(left)} == ${JSON.stringify(right)}`, usual, right.kind === "lit" ? JSON.stringify(left) : null);
      return op === "==" ? equal : not(equal);
    }
    if (op === "<" || op === "<=") return atom(JSON.stringify(node), false);
  }
  return atom(JSON.stringify(node), isUsual(node));
}

type Atom = Extract<Logic, { kind: "atom" }>;

/** 条件の真偽。value が決めていない部分（null）しだいなら、その部分を返す。 */
function truth(logic: Logic, value: (atom: Atom) => boolean | null): boolean | Atom {
  switch (logic.kind) {
    case "fixed":
      return logic.value;
    case "atom":
      return value(logic) ?? logic;
    case "not": {
      const of = truth(logic.of, value);
      return typeof of === "boolean" ? !of : of;
    }
    case "if": {
      const test = truth(logic.test, value);
      return typeof test === "boolean" ? truth(test ? logic.then : logic.else, value) : test;
    }
    case "and":
    case "or": {
      // その値が片方にあれば、もう片方を見ずに決まる値（and は偽、or は真）。
      const settles = logic.kind === "or";
      const left = truth(logic.left, value);
      if (left === settles) return settles;
      const right = truth(logic.right, value);
      if (right === settles) return settles;
      return typeof left === "boolean" ? right : left;
    }
  }
}

/** 試す組み合わせの数の上限。超えたら、一緒に出ることもあるとみなす。 */
const MAX_TRIES = 2000;

function exclusive(a: Logic, b: Logic): boolean {
  const both: Logic = { kind: "and", left: a, right: b };
  const chosen = new Map<string, boolean>();
  // 等しいと決めた相手（同じ値が、2 つの違う値と同時に等しいことは無い）。
  const equal = new Set<string>();
  let tries = 0;
  const possible = (): boolean => {
    if (++tries > MAX_TRIES) return true;
    const result = truth(both, (atom) => chosen.get(atom.key) ?? (atom.same !== null && equal.has(atom.same) ? false : null));
    if (typeof result === "boolean") return result;
    chosen.set(result.key, true);
    if (result.same !== null) equal.add(result.same);
    const found = possible();
    if (result.same !== null) equal.delete(result.same);
    chosen.set(result.key, false);
    const either = found || possible();
    chosen.delete(result.key);
    return either;
  };
  return !possible();
}

const read = new Map<string, Logic | null>();
/** visible の条件（式 1 つで書いたものだけ。ほかは null）。 */
function conditionOf(visible: Json | undefined): Logic | null {
  if (typeof visible !== "string" || !visible.includes("${")) return null;
  const known = read.get(visible);
  if (known !== undefined) return known;
  const parts = segments(visible);
  const ast = parts.length === 1 && parts[0]?.kind === "expression" ? parseExpression(parts[0].source) : null;
  const logic = ast === null ? null : logicOf(ast);
  if (read.size > 2000) read.clear();
  read.set(visible, logic);
  return logic;
}

const pairs = new Map<string, boolean>();
/** アプリで一緒に出ることの無い 2 つの条件か。 */
export function neverTogether(a: Json | undefined, b: Json | undefined): boolean {
  const [left, right] = [conditionOf(a), conditionOf(b)];
  if (left === null || right === null) return false;
  const key = `${a as string}\n${b as string}`;
  const known = pairs.get(key);
  if (known !== undefined) return known;
  const result = exclusive(left, right);
  if (pairs.size > 2000) pairs.clear();
  pairs.set(key, result);
  return result;
}

/** 部品の条件。隠している・何があっても出ない部品は、入れ替わる相手ではないので null。 */
function turnOf(node: Json | undefined): string | null {
  const visible = isObject(node) ? node.visible : undefined;
  return typeof visible === "string" && !isHidden(visible) && conditionOf(visible) !== null && !neverTogether(visible, visible) ? visible : null;
}

/** [children] の [index] 番目と、アプリで入れ替わりに出る部品の番号。 */
export function turnsWith(children: readonly Json[], index: number): number[] {
  const own = turnOf(children[index]);
  if (own === null) return [];
  return children.flatMap((child, i) => {
    const other = i === index ? null : turnOf(child);
    return other !== null && neverTogether(own, other) ? [i] : [];
  });
}

/**
 * [children] のうち、キャンバスに描かない番号。まだ無いデータで決まる部品が入れ替わりで並ぶとき、ふつうのデータ（中身がある・売り切れていない）で
 * 出るもの、無ければ先に書いたものを残す。選んでいる部品 [chosen] があれば、それを残す。
 */
export function waitingTurn(children: readonly Json[], scope: Scope, chosen: number | null = null): ReadonlySet<number> {
  const hidden = new Set<number>();
  const conditions = children.map(turnOf);
  if (conditions.filter((condition) => condition !== null).length < 2) return hidden;
  const usual = (i: number) => {
    const logic = conditionOf(conditions[i] ?? undefined);
    return logic !== null && truth(logic, (atom) => atom.usual) === true;
  };
  const order = conditions.flatMap((condition, i) => (condition !== null && dependsOnPendingData(condition, scope) ? [i] : []));
  order.sort((a, b) => Number(b === chosen) - Number(a === chosen) || Number(usual(b)) - Number(usual(a)) || a - b);
  const kept: number[] = [];
  for (const i of order) {
    if (kept.some((other) => neverTogether(conditions[i] ?? undefined, conditions[other] ?? undefined))) hidden.add(i);
    else kept.push(i);
  }
  return hidden;
}
