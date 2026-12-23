// 公開の前に、式の値の型の食い違い（数と文字を + でつなぐ・文字と数を < で比べる など）を見つける純粋な関数（#1064）。
// 式言語は暗黙の変換をしないので（5.3 節）、型が合わない演算は両 OS で黙って null か false になる。画面は崩れず、値だけが消える。
// React・D1 に触れない。release-check.ts の checkRelease が画面ごとに呼ぶ。
//
// 真偽として読む所（visible・sticky・if の condition、式の中の ?: の条件・&& と || の左辺・!）に、いつも真の値（数・文字・配列・
// オブジェクトだけで null も false も無い）が来るときも知らせる。null と false だけが偽なので、0・''・空の配列で隠すつもりの書き方は効かない。
//
// 値の型は「あり得る型の組」（null・真偽・数・文字・配列・オブジェクト）で持つ。決めきれない所は全部の型（ANY）にし、
// 演算の両辺の組から「どの組み合わせでも成り立たない」ときだけ知らせる（誤って知らせないことを優先する）。
//
// - state の型: 画面の `state` の初めの値と、`setState` が書く値・入力の `bind`（部品の書く型。textField は文字、toggle は真偽など。
//   種類の分からない bind は ANY）・`scrollState`（オブジェクト）を重ねる。
//   `setState` の値の式が state を読むので、型の組が増えなくなるまで回す。書く先の頭を式で組み立てる `setState` があれば state は全部 ANY。
//   初めの値の配列の中は ANY（append などで変わる）。初めの値のオブジェクトに無く、どこからも書かないキーは null。
// - `data`・`env`・`item`・`args` などほかの名前は ANY。データの契約を渡したときは release-data.ts が見本の応答の型で引き直す（RootTypes）。
//   アプリの関数の結果も ANY。
// - 組み込みの関数は、結果の型と、引数が取れる型（VALUE_PARAMS）を持つ。取れない型しか来ない引数は知らせる（その呼び出しは null）。
// - 知らせた所の値は ANY として外へ伝える（1 つの誤りを外側の演算で何度も知らせない）。state の型を推すときは null（実際の値）。
// - 入力の部品の bind の先に、部品が読めない型の初めの値・setState の定数を入れている所も知らせる（checkBinds）。
// - 片方がいつも null の演算・引数は知らせない（書かれていない state は check-screens の別の検査が知らせ、`x == null` は守りの書き方）。

import { isObject, type Json } from "./json.ts";
import { BUILTIN_FUNCTIONS, forEachExpressionString } from "./release-expressions.ts";
import { parseExpression, segments, type ExpressionAst } from "./sample.ts";
import type { ChainStep } from "./expression-reads.ts";

export interface ValueIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "value";
  message: string;
}

/** 型の組（ビットの和）。 */
export type ValueTypes = number;
export const T_NULL = 1;
export const T_BOOL = 2;
export const T_NUMBER = 4;
export const T_STRING = 8;
export const T_ARRAY = 16;
export const T_OBJECT = 32;
export const T_ANY = 63;

const NAMES: ReadonlyArray<[number, string]> = [
  [T_NULL, "null"],
  [T_BOOL, "真偽"],
  [T_NUMBER, "数"],
  [T_STRING, "文字"],
  [T_ARRAY, "配列"],
  [T_OBJECT, "オブジェクト"],
];

/** 型の組を「数か null」のように書く。 */
export function describeTypes(types: ValueTypes): string {
  if (types === T_ANY) return "何でも";
  return NAMES.filter(([bit]) => types & bit).map(([, name]) => name).join("か") || "（無し）";
}

/** JSON の値の型。 */
export function typeOfValue(value: Json | undefined): ValueTypes {
  if (value === null || value === undefined) return T_NULL;
  if (typeof value === "boolean") return T_BOOL;
  if (typeof value === "number") return T_NUMBER;
  if (typeof value === "string") return T_STRING;
  if (Array.isArray(value)) return T_ARRAY;
  return T_OBJECT;
}

/** 組み込みの関数の結果の型（引数が合わなければ null も返す）。能力表の関数と同じ名前を全部持つ（テストが突き合わせる）。 */
export const VALUE_RESULTS: Readonly<Record<string, ValueTypes>> = {
  length: T_NUMBER | T_NULL,
  isEmpty: T_BOOL,
  lowercase: T_STRING | T_NULL,
  uppercase: T_STRING | T_NULL,
  trim: T_STRING | T_NULL,
  substring: T_STRING | T_NULL,
  replace: T_STRING | T_NULL,
  contains: T_BOOL | T_NULL,
  toNumber: T_NUMBER | T_NULL,
  t: T_STRING | T_NULL,
  matches: T_BOOL | T_NULL,
  append: T_ARRAY | T_NULL,
  remove: T_ARRAY | T_NULL,
  toggle: T_ARRAY | T_NULL,
  concat: T_ARRAY | T_NULL,
  slice: T_ARRAY | T_NULL,
  move: T_ARRAY | T_NULL,
  filter: T_ARRAY | T_NULL,
  sortBy: T_ARRAY | T_NULL,
  every: T_BOOL | T_NULL,
  some: T_BOOL | T_NULL,
  formatNumber: T_STRING | T_NULL,
  formatCurrency: T_STRING | T_NULL,
  formatDate: T_STRING | T_NULL,
  timestamp: T_NUMBER | T_NULL,
  durationParts: T_OBJECT | T_NULL,
  formatDuration: T_STRING | T_NULL,
  relativeTime: T_STRING | T_NULL,
};

/** 引数が取れる型だけなら null を返さない関数（5.4 節。null を返すのは引数の型の誤りのときだけ）。 */
const NON_NULL_WHEN_FITS: ReadonlySet<string> = new Set(["length", "lowercase", "uppercase", "trim"]);

/** 真偽として読むと、いつも真になる型の組か（null も false も含まない。何でもの組は決めない）。 */
export function alwaysTruthy(types: ValueTypes): boolean {
  return types !== T_ANY && types !== 0 && (types & (T_NULL | T_BOOL)) === 0;
}

function truthyHint(types: ValueTypes): string {
  if (types & T_NUMBER) return "0 も真なので、数は > 0 などで比べる";
  if (types & T_STRING) return "'' も真なので、文字は != '' か isEmpty で見る";
  return "空の配列・オブジェクトも真なので、isEmpty か length で見る";
}

const ARRAY_OR_NULL = T_ARRAY | T_NULL;
const TIME = T_NUMBER | T_STRING;
const LANGUAGE = T_STRING | T_NULL;

/**
 * 組み込みの関数の引数が取れる型（5.4 節）。書いていない引数は何でも取る。この外の型しか来ない引数があれば、呼び出しは null。
 * 配列の関数の 1 つ目（concat は両方）の null は空の配列として読む。
 */
export const VALUE_PARAMS: Readonly<Record<string, readonly ValueTypes[]>> = {
  length: [T_STRING | T_ARRAY | T_OBJECT],
  lowercase: [T_STRING],
  uppercase: [T_STRING],
  trim: [T_STRING],
  substring: [T_STRING, T_NUMBER, T_NUMBER],
  replace: [T_STRING, T_STRING, T_STRING],
  contains: [T_ARRAY | T_STRING],
  toNumber: [T_NUMBER | T_STRING],
  t: [T_STRING],
  matches: [T_STRING, T_STRING],
  append: [ARRAY_OR_NULL],
  remove: [ARRAY_OR_NULL],
  toggle: [ARRAY_OR_NULL],
  concat: [ARRAY_OR_NULL, ARRAY_OR_NULL],
  slice: [ARRAY_OR_NULL, T_NUMBER, T_NUMBER],
  move: [ARRAY_OR_NULL, T_NUMBER, T_NUMBER],
  filter: [ARRAY_OR_NULL, T_STRING],
  sortBy: [ARRAY_OR_NULL, T_STRING, T_STRING],
  every: [ARRAY_OR_NULL, T_STRING],
  some: [ARRAY_OR_NULL, T_STRING],
  formatNumber: [T_NUMBER, T_NUMBER],
  formatCurrency: [T_NUMBER, T_STRING],
  formatDate: [T_STRING, T_STRING, LANGUAGE, LANGUAGE],
  timestamp: [TIME],
  durationParts: [T_NUMBER],
  formatDuration: [T_NUMBER, T_STRING],
  relativeTime: [TIME, TIME, LANGUAGE],
};

/** state の下のパスの 1 段。null は式で組み立てた段（どのキーにも当たる）。 */
type Step = string | null;

/** state へ書く所：パスと、書く値の型（式なら前の回の state の型で推す）。 */
interface Write {
  steps: Step[];
  /** 書く所の種類（入力の bind・setState・scrollState）。 */
  source: "bind" | "set" | "scroll";
  value: { kind: "types"; types: ValueTypes } | { kind: "expression"; ast: ExpressionAst };
}

/** state の型を引く道具。 */
export interface StateTypes {
  /** state の下のパス（段の並び）の値の型。 */
  at(steps: readonly Step[]): ValueTypes;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;
/** 型の組が増えなくなるまで回す回数の上限（超えたら書く所を全部 ANY にする）。 */
const MAX_ROUNDS = 12;

/** `state.` を省いたパス（`a.b.0`・`fav.${id}`）を段に分ける。式を含む段は null。 */
function stepsOf(path: string): Step[] {
  // 式の中の `.`（`fav.${args.id}`）で切らないように、式を印に置き換えてから切る。
  const marked = segments(path).map((part) => (part.kind === "text" ? part.text : "\u0000")).join("");
  return marked.split(".").map((part) => (part.includes("\u0000") ? null : part));
}

/** 文字の値（`${}` を含みうる）の型。全体が 1 つの式なら式の型、ほかは文字（3 節）。 */
function templateValue(value: string): Write["value"] {
  const parts = segments(value);
  const only = parts.length === 1 ? parts[0] : undefined;
  if (only?.kind === "expression") {
    const ast = parseExpression(only.source);
    return ast === null ? { kind: "types", types: T_NULL } : { kind: "expression", ast };
  }
  return { kind: "types", types: T_STRING };
}

/** 入力の部品の bind：書く先、書く値の型、読める値の型（13.1 節。外の型は報告して既定の表示）。 */
export interface InputBind {
  type: string;
  path: string;
  writes: ValueTypes;
  reads: ValueTypes;
}

/** `range` が真・偽・式のどれか。 */
function rangeOf(props: Readonly<Record<string, Json>>): boolean | null {
  const range = props.range;
  if (range === undefined || range === null || range === false) return false;
  return range === true ? true : null;
}

/** ノードが種類の分かる入力の部品なら、その bind（13.1 節）。 */
export function inputBind(node: Json): InputBind | null {
  if (!isObject(node) || typeof node.type !== "string" || !isObject(node.props)) return null;
  const props = node.props;
  const path = props.bind;
  if (typeof path !== "string") return null;
  const scalar = T_STRING | T_NUMBER | T_BOOL;
  switch (node.type) {
    case "textField":
      return { type: node.type, path, writes: T_STRING, reads: scalar | T_NULL };
    case "toggle":
      return { type: node.type, path, writes: T_BOOL, reads: T_BOOL | T_NULL };
    case "picker": {
      // 選んだ選択肢の value をそのまま書く。選択肢が式なら文字・数・真偽のどれか。
      const options = props.options;
      let writes = 0;
      if (Array.isArray(options)) {
        for (const option of options) {
          // 要素ごと式で書いた選択肢（`"${data.more}"`）は、評価するとどんな value にもなる。
          if (typeof option === "string" && option.includes("${")) writes |= scalar;
          if (!isObject(option)) continue;
          const value = option.value;
          writes |= typeof value === "string" && value.includes("${") ? scalar : typeOfValue(value) & scalar;
        }
      } else writes = scalar;
      return { type: node.type, path, writes: writes || scalar, reads: scalar | T_NULL };
    }
    case "datePicker":
      return { type: node.type, path, writes: T_STRING, reads: T_STRING | T_NULL };
    case "calendar": {
      const range = rangeOf(props);
      const shape = range === true ? T_OBJECT : range === false ? T_STRING : T_STRING | T_OBJECT;
      return { type: node.type, path, writes: shape, reads: shape | T_NULL };
    }
    case "table":
      // 並べ替えの状態 {column, descending}（仕様 13 節「表」）。
      return { type: node.type, path, writes: T_OBJECT, reads: T_OBJECT | T_NULL };
    case "slider": {
      const range = rangeOf(props);
      const shape = range === true ? T_ARRAY : range === false ? T_NUMBER : T_NUMBER | T_ARRAY;
      return { type: node.type, path, writes: shape, reads: shape | T_NULL };
    }
    default:
      return null;
  }
}

/**
 * 画面の state に書く所を集める。頭を式で組み立てる書き込み・深すぎてたどりきれない所・中身の分からない部品
 * （画面の components にも部品の束にも無い `@component/…`）があれば dynamic。
 * 部品の束は、画面が使うかによらず全部の部品の書く所を足す（書く所が増えるのは型が広がるだけで、誤って知らせない）。
 */
function collectWrites(document: Json, library: Json | null): { writes: Write[]; dynamic: boolean } {
  const writes: Write[] = [];
  let dynamic = false;
  const own = isObject(document) && isObject(document.components) ? document.components : {};
  const shared = isObject(library) && isObject(library.components) ? library.components : {};
  const add = (path: string, value: Write["value"], source: Write["source"]): void => {
    const steps = stepsOf(path);
    if (steps[0] === null || steps[0] === "") dynamic = true;
    else writes.push({ steps, value, source });
  };
  /** 種類の分かる入力の props（bind の書く型を決めたもの）。ほかの bind は何でも書くとみなす。 */
  const typed = new Set<object>();
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > MAX_DEPTH) {
      dynamic = true;
      return;
    }
    if (at === "/state") return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${at}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    if (typeof value.type === "string" && value.type.startsWith("@component/")) {
      const name = value.type.slice("@component/".length);
      if (!Object.hasOwn(own, name) && !Object.hasOwn(shared, name)) dynamic = true;
    }
    if (value.type === "setState" && typeof value.path === "string") {
      const written = value.value;
      add(value.path, typeof written === "string" ? templateValue(written) : { kind: "types", types: typeOfValue(written) }, "set");
    }
    const input = inputBind(value);
    if (input !== null && isObject(value.props)) {
      typed.add(value.props);
      // 式で組み立てた段のある bind は、埋めた値の `.` で深い所にも書きうるので、何でも書くとみなす。
      add(input.path, { kind: "types", types: stepsOf(input.path).includes(null) ? T_ANY : input.writes }, "bind");
    }
    if (typeof value.bind === "string" && !typed.has(value)) add(value.bind, { kind: "types", types: T_ANY }, "bind");
    if (typeof value.scrollState === "string") add(value.scrollState, { kind: "types", types: T_OBJECT }, "scroll");
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${key}`, depth + 1);
  };
  visit(document, "", 0);
  if (isObject(library)) visit(shared, "/library", 0);
  return { writes, dynamic };
}

/** 初めの値の中のパスの型。配列の中は ANY。 */
function initialAt(state: Json | undefined, steps: readonly Step[]): ValueTypes {
  let at: Json | undefined = state;
  for (const step of steps) {
    if (at === null || at === undefined || typeof at !== "object") return T_NULL;
    if (Array.isArray(at) || step === null) return T_ANY;
    if (!Object.hasOwn(at, step)) return T_NULL;
    at = at[step];
  }
  return typeOfValue(at);
}

/** 2 つのパスの短い方の長さまでが、どれも同じ段か式の段か。 */
function sharesPrefix(a: readonly Step[], b: readonly Step[]): boolean {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== null && b[i] !== null && a[i] !== b[i]) return false;
  return true;
}

/** 画面ドキュメントの state の型（初めの値と書く所を重ね、増えなくなるまで回したもの）。 */
export function stateTypes(document: Json, library: Json | null = null): StateTypes {
  const initial = isObject(document) ? document.state : undefined;
  const { writes, dynamic } = collectWrites(document, library);
  if (dynamic) return { at: () => T_ANY };
  let written: ValueTypes[] = writes.map(() => 0);
  const lookup = (types: readonly ValueTypes[]): StateTypes => ({
    at(steps) {
      if (steps.length === 0) return T_OBJECT;
      let out = initialAt(initial, steps);
      writes.forEach((write, i) => {
        if (!sharesPrefix(write.steps, steps)) return;
        const value = types[i] ?? T_ANY;
        if (write.steps.length === steps.length) out |= value;
        // 読む所の上へ書く: 書いた値の中を読む。配列・オブジェクトでなければ null。
        else if (write.steps.length < steps.length) out |= value & (T_ARRAY | T_OBJECT) ? T_ANY : T_NULL;
        // 読む所の下へ書く: 読む所は入れ物になる。
        else out |= T_ARRAY | T_OBJECT;
      });
      return out;
    },
  });
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const current = lookup(written);
    const next = writes.map((write, i) => (written[i] ?? 0) | (write.value.kind === "types" ? write.value.types : inferTypes(write.value.ast, current, T_NULL).types));
    if (next.every((types, i) => types === written[i])) return current;
    written = next;
  }
  return lookup(writes.map(() => T_ANY));
}

/** state のほかの名前（`data`・`item`・`args`）の型を引く道具（データの契約の見本から。release-data.ts）。 */
export interface RootTypes {
  roots: ReadonlySet<string>;
  /** 名前の後の並びの値の型。決めないなら null（何でも）。 */
  at(root: string, steps: readonly ChainStep[]): ValueTypes | null;
}

/** 式の型と、型の食い違い（場所の無い文言）。roots を渡すと、state のほかの名前の型もそこから引く。 */
export function inferTypes(
  ast: ExpressionAst,
  state: StateTypes,
  poison: ValueTypes = T_ANY,
  roots: RootTypes | null = null,
): { types: ValueTypes; problems: string[] } {
  const problems: string[] = [];
  const visit = (node: ExpressionAst): ValueTypes => {
    switch (node.kind) {
      case "lit":
        return typeOfValue(node.value);
      case "name":
        return node.name === "state" ? T_OBJECT : T_ANY;
      case "member": {
        const steps = stateSteps(node);
        if (steps !== null) {
          // 段の中の [式] も検査する。
          for (let at: ExpressionAst = node; at.kind === "member"; at = at.target) if (typeof at.key !== "string") visit(at.key);
          for (let i = 1; i < steps.length; i++) {
            if (scalarMember(memberAt(node, steps.length - 1 - i), state.at(steps.slice(0, i)))) return poison;
          }
          return state.at(steps);
        }
        const chain = roots === null ? null : rootChain(node, roots.roots);
        if (roots !== null && chain !== null) {
          for (let at: ExpressionAst = node; at.kind === "member"; at = at.target) if (typeof at.key !== "string") visit(at.key);
          return roots.at(chain.root, chain.steps) ?? T_ANY;
        }
        const target = visit(node.target);
        if (typeof node.key !== "string") visit(node.key);
        if (scalarMember(node, target)) return poison;
        return target & (T_ARRAY | T_OBJECT) ? T_ANY : T_NULL;
      }
      case "call": {
        const args = node.args.map(visit);
        const params = VALUE_PARAMS[node.name] ?? [];
        const result = VALUE_RESULTS[node.name];
        const arity = BUILTIN_FUNCTIONS.get(node.name);
        if (result === undefined || arity === undefined) return T_ANY;
        // 引数の数の違いは式の検査（release-expressions.ts）が知らせる。値は null。
        if (args.length < arity.minArgs || (arity.maxArgs !== null && args.length > arity.maxArgs)) return T_NULL;
        for (let i = 0; i < Math.min(args.length, params.length); i++) {
          const accepted = params[i] ?? T_ANY;
          const given = args[i] ?? T_ANY;
          if ((accepted & given) === 0 && given !== T_NULL) {
            problems.push(`${node.name} の ${i + 1} つ目の引数 ${show(node.args[i])} は${describeTypes(given)}だが、${describeTypes(accepted)}しか取らない（いつも null）`);
            return poison;
          }
        }
        // 取れる型だけが来るなら null にならない関数（引数の型の誤りでだけ null を返すもの）。
        const fits = params.every((accepted, i) => i >= args.length || ((args[i] ?? T_ANY) & ~accepted) === 0);
        return fits && NON_NULL_WHEN_FITS.has(node.name) ? result & ~T_NULL : result;
      }
      case "unary": {
        const operand = visit(node.operand);
        if (node.op === "!") {
          truthiness(node.operand, operand, "!");
          return T_BOOL;
        }
        if (!(operand & T_NUMBER) && operand !== T_NULL) {
          problems.push(`-${show(node.operand)} の ${show(node.operand)} は${describeTypes(operand)}で、数でない（いつも null）`);
          return poison;
        }
        return T_NUMBER | (operand & ~T_NUMBER ? T_NULL : 0);
      }
      case "cond":
        truthiness(node.test, visit(node.test), "?:");
        return visit(node.then) | visit(node.else);
      case "binary":
        return binary(node.op, node.left, node.right);
    }
  };
  /**
   * 文字・数・真偽（と null）にしかならない値のメンバを読む（`state.err.text` の err が文字）。中を持たないのでいつも null（5.3 節）。
   * いつも null の値（書いていない state）は別の検査が知らせるので見ない。data・item などの契約の見本から引く名前は release-data.ts が知らせる。
   */
  const scalarMember = (member: ExpressionAst, target: ValueTypes): boolean => {
    if (member.kind !== "member" || target === T_NULL || target & (T_ARRAY | T_OBJECT)) return false;
    problems.push(`${show(member.target)} は${describeTypes(target)}で、${show(member)} は読めない（中を持つのは配列・オブジェクトだけ。いつも null）`);
    return true;
  };
  /** 真偽として読む所（?: の条件・&&・||・!）に、いつも真の値（null でも false でもない）が来るなら知らせる。 */
  const truthiness = (node: ExpressionAst, types: ValueTypes, where: string): void => {
    if (!alwaysTruthy(types)) return;
    problems.push(`${where} の ${show(node)} は${describeTypes(types)}で、いつも真（null と false だけが偽。${truthyHint(types)}）`);
  };
  const binary = (op: string, leftAst: ExpressionAst, rightAst: ExpressionAst): ValueTypes => {
    const left = visit(leftAst);
    const right = visit(rightAst);
    const both = (bit: number): boolean => (left & bit) !== 0 && (right & bit) !== 0;
    // 片方がいつも null（書いていない state・null の定数）なら知らせない（書かれていない state は別の検査が知らせ、`== null` は守りの書き方）。
    const nullSide = left === T_NULL || right === T_NULL;
    const pair = `${show(leftAst)}（${describeTypes(left)}）と ${show(rightAst)}（${describeTypes(right)}）`;
    switch (op) {
      case "&&":
      case "||":
        // 右辺（`a || '既定'` の既定）は見ない。左辺が 0・'' で偽になるつもりの書き方を見つける。
        truthiness(leftAst, left, op);
        return T_BOOL;
      case "??":
        return (left & ~T_NULL) | (left & T_NULL ? right : 0);
      case "==":
      case "!=":
        if ((left & right) === 0 && !nullSide) {
          problems.push(`${pair}を ${op} で比べているが、型が違うので いつも ${op === "==" ? "false" : "true"}（暗黙の変換はしない）`);
        }
        return T_BOOL;
      case "<":
      case "<=":
      case ">":
      case ">=":
        if (!both(T_NUMBER) && !both(T_STRING) && !nullSide) {
          problems.push(`${pair}を ${op} で比べているが、比べられるのは数どうし・文字どうしだけ（いつも false）`);
        }
        return T_BOOL;
      case "+":
        if (!both(T_NUMBER) && !both(T_STRING) && !nullSide) {
          const hint = (left | right) & T_STRING ? "。文字にするなら ${…} を文字の中に埋め込むか formatNumber を使う" : "";
          problems.push(`${pair}を + でつないでいるが、+ は数どうし・文字どうしだけ（いつも null${hint}）`);
          return poison;
        }
        return (both(T_NUMBER) ? T_NUMBER : 0) | (both(T_STRING) ? T_STRING : 0) | T_NULL;
      default:
        if (!both(T_NUMBER) && !nullSide) {
          const hint = (left | right) & T_STRING ? "。文字の数は toNumber で数にする" : "";
          problems.push(`${pair}を ${op} で計算しているが、計算できるのは数どうしだけ（いつも null${hint}）`);
          return poison;
        }
        return T_NUMBER | T_NULL;
    }
  };
  const types = visit(ast);
  return { types, problems };
}

/** `state.a.b`・`state['a'].0` の段。根が state でない・state 自身なら null。 */
function stateSteps(node: ExpressionAst): Step[] | null {
  const steps: Step[] = [];
  let at = node;
  while (at.kind === "member") {
    const key = at.key;
    if (typeof key === "string") steps.push(key);
    else if (key.kind === "lit" && typeof key.value === "string") steps.push(key.value);
    // `[0]` は配列だけを引き、オブジェクトのキー "0" は引かない（5.3 節）。どの段にも当たる段として扱う。
    else steps.push(null);
    at = at.target;
  }
  if (at.kind !== "name" || at.name !== "state") return null;
  return steps.reverse();
}

/** member の並びを外側から skip 段たどった所（`state.a.b.c` の 1 段なら `state.a.b`）。 */
function memberAt(node: ExpressionAst, skip: number): ExpressionAst {
  let at = node;
  for (let i = 0; i < skip && at.kind === "member"; i++) at = at.target;
  return at;
}

/** `data.a.value.b`・`item['x'].0` の根の名前と並び。根が roots に無ければ null。 */
function rootChain(node: ExpressionAst, roots: ReadonlySet<string>): { root: string; steps: ChainStep[] } | null {
  const steps: ChainStep[] = [];
  let at = node;
  while (at.kind === "member") {
    const key = at.key;
    if (typeof key === "string") steps.push({ key, dotted: true });
    else if (key.kind === "lit" && typeof key.value === "string") steps.push({ key: key.value, dotted: false });
    else if (key.kind === "lit" && typeof key.value === "number") steps.push({ index: key.value });
    else steps.push(null);
    at = at.target;
  }
  if (at.kind !== "name" || !roots.has(at.name)) return null;
  return { root: at.name, steps: steps.reverse() };
}

/** 構文木を短い式の文字に戻す（文言用）。 */
function show(node: ExpressionAst | undefined): string {
  const text = node === undefined ? "" : render(node, 0);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function render(node: ExpressionAst, depth: number): string {
  if (depth > 16) return "…";
  switch (node.kind) {
    case "lit":
      return typeof node.value === "string" ? `'${node.value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : JSON.stringify(node.value);
    case "name":
      return node.name;
    case "member":
      return typeof node.key === "string" ? `${render(node.target, depth + 1)}.${node.key}` : `${render(node.target, depth + 1)}[${render(node.key, depth + 1)}]`;
    case "call":
      return `${node.name}(${node.args.map((arg) => render(arg, depth + 1)).join(", ")})`;
    case "unary":
      return `${node.op}${render(node.operand, depth + 1)}`;
    case "binary":
      return `(${render(node.left, depth + 1)} ${node.op} ${render(node.right, depth + 1)})`;
    case "cond":
      return `(${render(node.test, depth + 1)} ? ${render(node.then, depth + 1)} : ${render(node.else, depth + 1)})`;
  }
}

/** 値を真偽として読むキー（ノードの visible・sticky、if の condition）。式 1 つの値がいつも真なら知らせる。 */
const CONDITION_KEY = /\/(visible|sticky|condition)$/;

/** 式 1 つの値（場所が真偽として読むキーなら、いつも真かも見る）の食い違い。 */
export function valueProblems(value: string, path: string, state: StateTypes, roots: RootTypes | null = null): string[] {
  const problems: string[] = [];
  const parts = segments(value);
  for (const part of parts) {
    if (part.kind !== "expression") continue;
    const ast = parseExpression(part.source);
    if (ast === null) continue;
    const found = inferTypes(ast, state, T_ANY, roots);
    problems.push(...found.problems);
    if (parts.length === 1 && CONDITION_KEY.test(path) && found.problems.length === 0 && alwaysTruthy(found.types)) {
      const key = path.slice(path.lastIndexOf("/") + 1);
      problems.push(`${key} の \${${part.source.length > 40 ? `${part.source.slice(0, 40)}…` : part.source}} は${describeTypes(found.types)}で、いつも真（null と false だけが偽。${truthyHint(found.types)}）`);
    }
  }
  return problems;
}

/**
 * 入力の部品の bind の先に、部品が読めない型の値を初めの値か setState の定数で入れている所（13.1 節。報告して既定の表示）。
 * 例: toggle の bind に文字の "true"、slider の bind に文字の "50"。式で書く値・式で組み立てたパスは見ない。
 */
function checkBinds(document: Json, library: Json | null): ValueIssue[] {
  const initial = isObject(document) ? document.state : undefined;
  const { writes, dynamic } = collectWrites(document, library);
  if (dynamic) return [];
  const out: ValueIssue[] = [];
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > MAX_DEPTH || at === "/state") return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${at}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    const input = inputBind(value);
    const steps = input === null ? [] : stepsOf(input.path);
    if (input !== null && steps.every((step) => step !== null)) {
      let types = initialAt(initial, steps);
      for (const write of writes) {
        if (write.source === "set" && write.value.kind === "types" && write.steps.length === steps.length && write.steps.every((step, i) => step === steps[i])) {
          types |= write.value.types;
        }
      }
      const wrong = types === T_ANY ? 0 : types & ~input.reads;
      if (wrong !== 0) {
        out.push({
          path: `${at}/props/bind`,
          kind: "value",
          message: `${input.type} の bind の state.${input.path} に、初めの値か setState で${describeTypes(wrong)}を入れているが、${input.type} が読めるのは${describeTypes(input.reads)}だけ（報告して既定の表示になる）`,
        });
      }
    }
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${key}`, depth + 1);
  };
  visit(document, "", 0);
  return out;
}

/** 画面ドキュメントの式の、型の食い違い。library は部品の束（`{ components }`。画面が使う束の部品も state に書く）。 */
export function checkValues(document: Json, library: Json | null = null): ValueIssue[] {
  const state = stateTypes(document, library);
  const out: ValueIssue[] = [];
  forEachExpressionString(document, (value, path) => {
    const seen = new Set<string>();
    for (const message of valueProblems(value, path, state)) {
      if (seen.has(message)) continue;
      seen.add(message);
      out.push({ path, kind: "value", message });
    }
  });
  out.push(...checkBinds(document, library));
  return out;
}
