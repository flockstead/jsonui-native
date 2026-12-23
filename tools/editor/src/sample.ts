// キャンバスで `${式}` を見本の値で描くための、式言語（仕様の 5 節）の評価。
// 画面の state の初めの値と、list の項目（item・index）を名前として引く。描くための見本なので、
// アプリの関数・t()・matches() は評価せず null にする（両実装と完全に同じ結果を約束しない。保存する JSON は変えない）。
// 上限（式の長さ 2048・再帰 256・評価のノード数 10000）は仕様と同じにして、サーバの JSON で固まらないようにする。
// React に触れない（Node のテストで確かめる）。

import { formatDate } from "./date-format.ts";
import { formatCurrency, formatNumber } from "./number-format.ts";
import { durationParts, formatDuration, relativeTime, timestamp } from "./time-format.ts";
import { ARRAY_FUNCTIONS, exceedsArrayLimit } from "./array-functions.ts";
import { MAX_TEXT_LENGTH, replaceText, substring } from "./text-functions.ts";
import { MAX_MATCH_WORK, Pattern, PatternSyntaxError } from "./pattern.ts";
import { isObject, type Json } from "./json.ts";

export { MAX_TEXT_LENGTH };

/** 式から引ける名前（state・data・env と、item・index などの一時スコープ）。 */
export type Scope = Readonly<Record<string, Json>>;

export const MAX_LENGTH = 2048;
export const MAX_DEPTH = 256;
/** 構文木の高さの上限（葉は 1。括弧は数えない）。 */
export const MAX_HEIGHT = 64;
export const MAX_STEPS = 10000;

/** 字句。at は式の中の始まり（UTF-16 の位置。読めないときの位置の知らせに使う）。 */
type Token =
  | { kind: "num"; value: number; at: number }
  | { kind: "str"; value: string; at: number }
  | { kind: "name"; value: string; at: number }
  | { kind: "op"; value: string; at: number };

type Ast =
  | { kind: "lit"; value: Json }
  | { kind: "name"; name: string }
  | { kind: "member"; target: Ast; key: Ast | string }
  | { kind: "call"; name: string; args: Ast[] }
  | { kind: "unary"; op: string; operand: Ast }
  | { kind: "binary"; op: string; left: Ast; right: Ast }
  | { kind: "cond"; test: Ast; then: Ast; else: Ast };

/** 読めない・評価をやめた式。code は両実装の報告の code（expressionSyntax・expressionTooDeep・evaluationStepLimit）。 */
class Fail extends Error {
  readonly code: string;
  /** 読めなくなった所（UTF-16 の位置）。分からなければ null。 */
  readonly offset: number | null;
  constructor(code = "expressionSyntax", offset: number | null = null) {
    super(code);
    this.code = code;
    this.offset = offset;
  }
}

const OPS = ["??", "||", "&&", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "%", "!", "?", ":", ".", "[", "]", "(", ")", ","];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i] ?? "";
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    const prev = tokens[tokens.length - 1];
    // `.` の直後の数字だけの並びは名前（items.0）。
    if (/[0-9]/.test(c) && !(prev?.kind === "op" && prev.value === ".")) {
      const m = /^[0-9]+(?:\.[0-9]+)?/.exec(source.slice(i));
      if (m === null) throw new Fail("expressionSyntax", i);
      const value = Number(m[0]);
      // 有限でない数（桁があふれたリテラル）は読めない（5.1 節。両実装と同じ）。
      if (!Number.isFinite(value)) throw new Fail("expressionSyntax", i);
      tokens.push({ kind: "num", value, at: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_0-9]/.test(c)) {
      // 名前は英字か _ で始まる。`.` の直後だけ、数字だけの並びも名前（items.0）。`state.0a` は誤り。
      const m = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+(?![A-Za-z_]))/.exec(source.slice(i));
      if (m === null) throw new Fail("expressionSyntax", i);
      tokens.push({ kind: "name", value: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (c === "'") {
      let value = "";
      const start = i;
      i++;
      for (;;) {
        if (i >= source.length) throw new Fail("expressionSyntax", start);
        const d = source[i] ?? "";
        if (d === "'") break;
        if (d === "\\") {
          const e = source[i + 1];
          const map: Record<string, string> = { "'": "'", "\\": "\\", n: "\n", t: "\t" };
          if (e === undefined || map[e] === undefined) throw new Fail("expressionSyntax", i);
          value += map[e];
          i += 2;
          continue;
        }
        value += d;
        i++;
      }
      i++;
      tokens.push({ kind: "str", value, at: start });
      continue;
    }
    const op = OPS.find((o) => source.startsWith(o, i));
    if (op === undefined) throw new Fail("expressionSyntax", i);
    tokens.push({ kind: "op", value: op, at: i });
    i += op.length;
  }
  return tokens;
}

const BINARY: readonly (readonly string[])[] = [["??"], ["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

function parse(tokens: Token[], end = 0): Ast {
  let at = 0;
  let depth = 0;
  const peek = () => tokens[at];
  /** 今の字句（無ければ式の終わり）で読めない。 */
  const fail = (index = at) => new Fail("expressionSyntax", tokens[index]?.at ?? end);
  const isOp = (value: string) => {
    const t = peek();
    return t?.kind === "op" && t.value === value;
  };
  const expect = (value: string) => {
    if (!isOp(value)) throw fail();
    at++;
  };
  const nest = <T>(fn: () => T): T => {
    if (++depth > MAX_DEPTH) throw new Fail("expressionTooDeep");
    try {
      return fn();
    } finally {
      depth--;
    }
  };
  const conditional = (): Ast => {
    const test = binary(0);
    if (!isOp("?")) return test;
    at++;
    const then = nest(conditional);
    expect(":");
    return { kind: "cond", test, then, else: nest(conditional) };
  };
  const binary = (level: number): Ast => {
    const ops = BINARY[level];
    if (ops === undefined) return unary();
    let left = binary(level + 1);
    for (;;) {
      const t = peek();
      if (t?.kind !== "op" || !ops.includes(t.value)) return left;
      at++;
      left = { kind: "binary", op: t.value, left, right: binary(level + 1) };
    }
  };
  const unary = (): Ast => {
    if (isOp("!") || isOp("-")) {
      const op = (peek() as { value: string }).value;
      at++;
      return nest(() => ({ kind: "unary", op, operand: unary() }));
    }
    return postfix();
  };
  const postfix = (): Ast => {
    let target = primary();
    for (;;) {
      if (isOp(".")) {
        at++;
        const t = peek();
        if (t?.kind !== "name") throw fail();
        at++;
        target = { kind: "member", target, key: t.value };
      } else if (isOp("[")) {
        at++;
        // 添字・関数の引数の中の式も 1 段と数える（両実装の parseConditional と同じ。5.5 節）。
        const key = nest(conditional);
        expect("]");
        target = { kind: "member", target, key };
      } else return target;
    }
  };
  const primary = (): Ast => {
    const t = peek();
    if (t === undefined) throw fail();
    at++;
    if (t.kind === "num" || t.kind === "str") return { kind: "lit", value: t.value };
    if (t.kind === "name") {
      if (/^[0-9]/.test(t.value)) throw fail(at - 1);
      if (t.value === "null") return { kind: "lit", value: null };
      if (t.value === "true") return { kind: "lit", value: true };
      if (t.value === "false") return { kind: "lit", value: false };
      if (isOp("(")) {
        at++;
        const args: Ast[] = [];
        if (!isOp(")")) {
          for (;;) {
            args.push(nest(conditional));
            if (!isOp(",")) break;
            at++;
          }
        }
        expect(")");
        return { kind: "call", name: t.value, args };
      }
      return { kind: "name", name: t.value };
    }
    if (t.value === "(") {
      const inner = nest(conditional);
      expect(")");
      return inner;
    }
    throw fail(at - 1);
  };
  // 最上位の式も 1 段と数える（括弧 255 個までは読め、256 個は深すぎる。limits.json）。
  const ast = nest(conditional);
  if (at !== tokens.length) throw fail();
  if (height(ast) > MAX_HEIGHT) throw new Fail("expressionTooDeep");
  return ast;
}

/** 構文木の高さ（葉は 1）。 */
function height(node: Ast): number {
  switch (node.kind) {
    case "lit":
    case "name":
      return 1;
    case "member":
      return 1 + Math.max(height(node.target), typeof node.key === "string" ? 0 : height(node.key));
    case "call":
      return 1 + Math.max(0, ...node.args.map(height));
    case "unary":
      return 1 + height(node.operand);
    case "binary":
      return 1 + Math.max(height(node.left), height(node.right));
    case "cond":
      return 1 + Math.max(height(node.test), height(node.then), height(node.else));
  }
}

function equal(a: Json, b: Json): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a !== "object" || typeof b !== "object") return a === b || (typeof a === "number" && typeof b === "number" && a === b);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => equal(v, b[i] as Json));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && equal(a[k] as Json, b[k] as Json));
}

const truthy = (v: Json) => v !== null && v !== false;
const finite = (n: number): Json => (Number.isFinite(n) ? n : null);

/** 前後の Unicode White_Space（全角スペースを含む）。 */
const SPACE = "[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const TRIM = new RegExp(`^${SPACE}+|${SPACE}+$`, "gu");

/** 引数を 1 つ取る関数。引数の数が違えば null。 */
const unary =
  (f: (a: Json) => Json) =>
  (args: Json[]): Json =>
    args.length === 1 ? f(args[0] ?? null) : null;

/** ロケールに依存しない、コードポイントごとの変換（1 文字ずつ変えるので、語末のσのような文脈の規則は使わない）。 */
const caseMap = (upper: boolean) =>
  unary((a) => (typeof a === "string" ? [...a].map((c) => (upper ? c.toUpperCase() : c.toLowerCase())).join("") : null));

/** 式から呼べる関数（名前 → 実装）。知らない名前は null。 */
const FUNCTIONS: Readonly<Record<string, (args: Json[]) => Json>> = {
  length: unary((a) => {
    if (typeof a === "string") return [...a].length;
    if (Array.isArray(a)) return a.length;
    if (isObject(a)) return Object.keys(a).length;
    return null;
  }),
  isEmpty: unary((a) => a === null || a === "" || (Array.isArray(a) && a.length === 0) || (isObject(a) && Object.keys(a).length === 0)),
  trim: unary((a) => (typeof a === "string" ? a.replace(TRIM, "") : null)),
  contains: (args) => {
    const [a, b] = args;
    if (args.length !== 2 || b === undefined) return null;
    if (Array.isArray(a)) return a.some((v) => equal(v, b));
    if (typeof a === "string" && typeof b === "string") return a.includes(b);
    return null;
  },
  toNumber: unary((a) => {
    if (typeof a === "number") return a;
    if (typeof a !== "string") return null;
    const s = a.replace(TRIM, "");
    return /^-?[0-9]+(\.[0-9]+)?$/.test(s) ? finite(Number(s)) : null;
  }),
  formatNumber,
  formatCurrency,
  formatDate,
  timestamp,
  durationParts,
  formatDuration,
  relativeTime,
  lowercase: caseMap(false),
  uppercase: caseMap(true),
  substring,
};

function call(name: string, args: Json[], budget: { work: number }, context?: EvaluationContext): Json {
  // 名前は式に書かれた文字列なので、Object の組み込みのキー（toString など）を引かない。
  if (Object.hasOwn(FUNCTIONS, name)) return (FUNCTIONS[name] as (args: Json[]) => Json)(args);
  if (Object.hasOwn(ARRAY_FUNCTIONS, name)) {
    const result = (ARRAY_FUNCTIONS[name] as (args: Json[]) => Json)(args);
    if (Array.isArray(result) && exceedsArrayLimit(result.length, args)) {
      context?.issues.push("evaluationStepLimit");
      return null;
    }
    return result;
  }
  if (name === "matches") return matches(args, budget, context);
  if (name === "replace") {
    const result = replaceText(args);
    if (result === undefined) context?.issues.push("evaluationStepLimit");
    return result ?? null;
  }
  if (context === undefined) return null;
  if (name === "t") return translate(args, context);
  const app = context.functions !== undefined && Object.hasOwn(context.functions, name) ? context.functions[name] : undefined;
  if (app !== undefined) {
    try {
      return app(args);
    } catch {
      context.issues.push("functionFailed");
      return null;
    }
  }
  context.issues.push("unknownFunction");
  return null;
}

/** `matches(text, pattern)`（5.6 節）。パターンの誤りは invalidPattern、照合の仕事量の上限は evaluationStepLimit で null。 */
function matches(args: Json[], budget: { work: number }, context?: EvaluationContext): Json {
  const [text, source] = args;
  if (args.length !== 2 || typeof text !== "string" || typeof source !== "string") return null;
  let pattern: Pattern;
  try {
    pattern = Pattern.compile(source);
  } catch (error) {
    if (!(error instanceof PatternSyntaxError)) throw error;
    context?.issues.push("invalidPattern");
    return null;
  }
  const result = pattern.matches(text, budget);
  if (result === null) {
    context?.issues.push("evaluationStepLimit");
    return null;
  }
  return result;
}

/** `t(key, 値…)`（16 節）。キーが無い・`{番号}` の引数が無いときは missingString。 */
function translate(args: Json[], context: EvaluationContext): Json {
  const key = args[0];
  if (typeof key !== "string") return null;
  let template: string | null;
  try {
    template = context.strings?.(key) ?? null;
  } catch {
    context.issues.push("functionFailed");
    return null;
  }
  if (template === null) {
    context.issues.push("missingString");
    return null;
  }
  const missing: number[] = [];
  const text = formatString(template, args.slice(1), missing);
  if (text === null) {
    context.issues.push("evaluationStepLimit");
    return null;
  }
  for (let i = 0; i < missing.length; i++) context.issues.push("missingString");
  return text;
}

/** 文言の `{番号}` を引数で置き換える（`{{`・`}}` は `{`・`}`）。長さの上限を超えたら null。両実装の JsonUIStrings.format と同じ。 */
function formatString(template: string, args: Json[], missing: number[]): string | null {
  let out = "";
  let i = 0;
  while (i < template.length) {
    const c = template[i] as string;
    const next = template[i + 1];
    if ((c === "{" && next === "{") || (c === "}" && next === "}")) {
      if (out.length + 1 > MAX_TEXT_LENGTH) return null;
      out += c;
      i += 2;
      continue;
    }
    if (c === "{") {
      let j = i + 1;
      let index = 0;
      while (j < template.length && /[0-9]/.test(template[j] as string)) {
        index = Math.min(index * 10 + Number(template[j]), 2147483647);
        j++;
      }
      if (j > i + 1 && template[j] === "}") {
        if (index < args.length) {
          const text = embedText(args[index] ?? null);
          if (out.length + text.length > MAX_TEXT_LENGTH) return null;
          out += text;
        } else missing.push(index);
        i = j + 1;
        continue;
      }
    }
    if (out.length + 1 > MAX_TEXT_LENGTH) return null;
    out += c;
    i++;
  }
  return out;
}

/** `target.key`・`target[key]` の値。配列は 0 以上の整数の添字（`.` で書いたときは数字だけの名前）、オブジェクトは文字列のキー。 */
function member(target: Json, key: Json, dotted: boolean): Json {
  if (Array.isArray(target)) {
    const index = dotted ? (/^(0|[1-9][0-9]*)$/.test(key as string) ? Number(key) : -1) : typeof key === "number" && Number.isInteger(key) ? key : -1;
    return index >= 0 && index < target.length ? (target[index] ?? null) : null;
  }
  if (isObject(target) && typeof key === "string") return Object.hasOwn(target, key) ? (target[key] ?? null) : null;
  return null;
}

/** 両辺を評価したあとの 2 項演算（&&・||・?? 以外）。比べられない・計算できないときは false か null。 */
function binaryValue(op: string, l: Json, r: Json): Json {
  if (op === "==") return equal(l, r);
  if (op === "!=") return !equal(l, r);
  if (op === "<" || op === "<=" || op === ">" || op === ">=") {
    if (!((typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string"))) return false;
    return op === "<" ? l < r : op === "<=" ? l <= r : op === ">" ? l > r : l >= r;
  }
  if (op === "+" && typeof l === "string" && typeof r === "string") return l + r;
  if (typeof l !== "number" || typeof r !== "number") return null;
  if (op === "+") return finite(l + r);
  if (op === "-") return finite(l - r);
  if (op === "*") return finite(l * r);
  if (r === 0) return null;
  return finite(op === "/" ? l / r : l % r);
}

function run(ast: Ast, scope: Scope, context?: EvaluationContext, place?: { source: string; location: string }): Json {
  let steps = 0;
  // 1 回の評価で matches() に使える照合の仕事量の残り（5.6 節）。
  const budget = { work: MAX_MATCH_WORK };
  const probe = context?.probe;
  const notes: Array<Pick<EvaluationNote, "kind" | "detail">> = [];
  // 無いキーを読んでも知らせない深さ（`??` の左・`? :` の条件・`&&`・`||`・`!` の中・null と真偽の定数と比べる側）。
  let guarded = 0;
  const guarding = <T>(fn: () => T): T => {
    if (probe === undefined) return fn();
    guarded++;
    try {
      return fn();
    } finally {
      guarded--;
    }
  };
  const noteMissing = (node: Ast, base: Json, key: string) => {
    if (probe === undefined || guarded > 0) return;
    if ((isObject(base) && !Object.hasOwn(base, key)) || typeof base === "string" || typeof base === "number" || typeof base === "boolean") {
      notes.push({ kind: "undefinedRead", detail: pathText(node) ?? "…" });
    }
  };
  const visit = (node: Ast): Json => {
    if (++steps > MAX_STEPS) {
      context?.issues.push("evaluationStepLimit");
      throw new Fail("evaluationStepLimit");
    }
    switch (node.kind) {
      case "lit":
        return node.value;
      case "name":
        return Object.hasOwn(scope, node.name) ? (scope[node.name] ?? null) : null;
      case "member": {
        const target = visit(node.target);
        const dotted = typeof node.key === "string";
        const key = typeof node.key === "string" ? node.key : visit(node.key);
        if (typeof key === "string") noteMissing(node, target, key);
        return member(target, key, dotted);
      }
      case "call":
        return call(node.name, node.args.map(visit), budget, context);
      case "unary": {
        if (node.op === "!") return !truthy(guarding(() => visit(node.operand)));
        const v = visit(node.operand);
        if (probe !== undefined && v !== null && typeof v !== "number") notes.push({ kind: "typeMismatch", detail: "-" });
        return typeof v === "number" ? finite(-v) : null;
      }
      case "cond":
        return truthy(guarding(() => visit(node.test))) ? visit(node.then) : visit(node.else);
      case "binary": {
        // 右辺を評価しないことがあるもの（短絡）だけここで扱う。
        const { op } = node;
        if (op === "&&") return guarding(() => truthy(visit(node.left)) && truthy(visit(node.right)));
        if (op === "||") return guarding(() => truthy(visit(node.left)) || truthy(visit(node.right)));
        if (op === "??") {
          const left = guarding(() => visit(node.left));
          return left === null ? visit(node.right) : left;
        }
        // `x == null`・`x != true` は無いことを確かめる書き方なので、x の側の無いキーは知らせない。
        const nullCheck = (op === "==" || op === "!=") && (isNullOrBool(node.left) || isNullOrBool(node.right));
        const l = nullCheck ? guarding(() => visit(node.left)) : visit(node.left);
        const r = nullCheck ? guarding(() => visit(node.right)) : visit(node.right);
        if (probe !== undefined) {
          if (mismatched(op, l, r)) notes.push({ kind: "typeMismatch", detail: op });
          const literal = node.left.kind === "lit" ? node.left.value : node.right.kind === "lit" ? node.right.value : null;
          if ((op === "==" || op === "!=") && typeof literal === "string") notes.push({ kind: "comparedText", detail: literal });
        }
        // `+` でつなぐ文字列も、テンプレートでつなぐのと同じ長さまで（両実装と同じ。5.5 節）。
        if (op === "+" && typeof l === "string" && typeof r === "string" && l.length + r.length > MAX_TEXT_LENGTH) {
          context?.issues.push("evaluationStepLimit");
          return null;
        }
        return binaryValue(op, l, r);
      }
    }
  };
  try {
    return visit(ast);
  } finally {
    if (probe !== undefined && notes.length > 0) {
      const wholePath = pathOf(ast) !== null;
      for (const n of notes) probe({ ...n, location: place?.location ?? "", source: place?.source ?? "", wholePath });
    }
  }
}

const isNullOrBool = (node: Ast) => node.kind === "lit" && (node.value === null || typeof node.value === "boolean");

/** 値の種類の名前（typeMismatch の判定）。 */
function kindOf(v: Json): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v === "object" ? "object" : typeof v;
}

/** どちらも null でない値の、型の合わない演算か（両実装の mismatched と同じ）。 */
function mismatched(op: string, l: Json, r: Json): boolean {
  if (l === null || r === null) return false;
  const same = kindOf(l) === kindOf(r);
  if (op === "==" || op === "!=") return !same;
  if (op === "+" || op === "<" || op === "<=" || op === ">" || op === ">=") return !(same && (typeof l === "number" || typeof l === "string"));
  return typeof l !== "number" || typeof r !== "number";
}

/** `state.a.b`・`data['x'].value` のような名前から始まるパス（定数でない添字・パスでない式なら null）。 */
export function pathOf(node: Ast): string | null {
  if (node.kind === "name") return node.name;
  if (node.kind !== "member") return null;
  if (typeof node.key !== "string" && node.key.kind !== "lit") return null;
  const base = pathOf(node.target);
  if (base === null) return null;
  if (typeof node.key === "string") return `${base}.${node.key}`;
  const key = node.key.value;
  return typeof key === "string" ? `${base}.${key}` : `${base}[${canonical(key)}]`;
}

/** 無いキーの読みの場所のパス。定数でない添字は `[…]` にして手前を残す（`state.m[…]`）。 */
export function pathText(node: Ast): string | null {
  if (node.kind === "name") return node.name;
  if (node.kind !== "member") return null;
  const base = pathText(node.target);
  if (base === null) return null;
  if (typeof node.key === "string") return `${base}.${node.key}`;
  if (node.key.kind !== "lit") return `${base}[…]`;
  const key = node.key.value;
  return typeof key === "string" ? `${base}.${key}` : `${base}[${canonical(key)}]`;
}

/**
 * 式の評価が黙って null・false にしたもの（画面の状態をたどる検査が集める。両実装の JsonUIEvaluationNote）。
 * kind は undefinedRead（無いキー・中を持たない値のメンバを読んだ。detail は読んだパス）・typeMismatch（detail は演算子）・
 * comparedText（文字の定数と == ・!= で比べた。detail はその文字）。wholePath は式の全体がパス 1 つか。
 */
export interface EvaluationNote {
  readonly kind: "undefinedRead" | "typeMismatch" | "comparedText";
  readonly detail: string;
  readonly location: string;
  readonly source: string;
  readonly wholePath: boolean;
}

/**
 * 両実装と同じ報告を出して評価するときの付け足し（画面のテストの実行器が使う。#1067）。issues に報告の code を足す。
 * functions はアプリの関数、strings は `t()` の文言の引き方（無ければ空の表で、`t()` は missingString）。
 * これを渡すと、知らない関数は unknownFunction を報告する（見本の描画では渡さず、黙って null）。
 */
export interface EvaluationContext {
  readonly issues: string[];
  readonly functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  readonly strings?: (key: string) => string | null;
  /** 黙って null・false にしたものを受け取る先（画面の状態をたどる検査だけが付ける。報告にはしない）。 */
  readonly probe?: (note: EvaluationNote) => void;
}


/** 式を評価し、両実装と同じ報告の code を context.issues に足す（長さの上限は expressionTooLong）。 */
export function evaluateReporting(source: string, scope: Scope, context: EvaluationContext): Json {
  if (source.length > MAX_LENGTH) {
    context.issues.push("expressionTooLong");
    return null;
  }
  let ast: Ast;
  try {
    ast = parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof Fail) context.issues.push(error.code);
    else if (error instanceof RangeError) context.issues.push("expressionTooDeep");
    else throw error;
    return null;
  }
  try {
    return run(ast, scope, context);
  } catch (error) {
    // 評価の上限は run の中で報告済み。
    if (error instanceof Fail) return null;
    if (error instanceof RangeError) {
      context.issues.push("evaluationStepLimit");
      return null;
    }
    throw error;
  }
}

/** 読んだ式の控え（同じ式を何度も評価する画面の状態をたどる検査のため）。数が上限を超えたら捨てて作り直す。 */
const PARSED = new Map<string, Ast | string>();
const MAX_PARSED = 4096;

/** 式を読む（評価しない）。読めなければ報告の code。 */
function parseReporting(source: string): Ast | string {
  const hit = PARSED.get(source);
  if (hit !== undefined) return hit;
  const parsed = parseUncached(source);
  // スタック切れ（RangeError）はその時の呼び出しの深さ次第なので控えない。
  if (parsed === STACK_EXHAUSTED) return "expressionTooDeep";
  if (PARSED.size >= MAX_PARSED) PARSED.clear();
  PARSED.set(source, parsed);
  return parsed;
}

const STACK_EXHAUSTED = "\u0000stack";

function parseUncached(source: string): Ast | string {
  if (source.length > MAX_LENGTH) return "expressionTooLong";
  try {
    return parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof Fail) return error.code;
    if (error instanceof RangeError) return STACK_EXHAUSTED;
    throw error;
  }
}

/**
 * 値の中の `${}` を、両実装と同じ報告を出して評価する（文字列全体が 1 つの式なら式の値、混ざれば埋め込んだ文字列、
 * 配列・オブジェクトは中まで）。両実装の JsonUIBinding と同じく、先に値全体を読んで構文の報告を出し（閉じていない `${` は
 * 文字のまま残して expressionSyntax）、そのあと評価の報告を出す。報告は report(code, 場所) に出す（場所は配列・オブジェクトの
 * 中なら `location.0`・`location.key`）。オブジェクトのキーは JSON.parse が作った順に回す（整数に見えるキーが先になるのは JS の決まり）。
 */
export function resolveReporting(
  value: Json,
  scope: Scope,
  context: Omit<EvaluationContext, "issues">,
  location: string,
  report: (code: string, location: string) => void,
  compileReports = true,
): Json {
  type Part = { text: string } | { ast: Ast | null; source: string };
  type Compiled =
    | { kind: "const"; value: Json }
    | { kind: "array"; items: Compiled[] }
    | { kind: "object"; fields: Array<[string, Compiled]> }
    | { kind: "template"; location: string; parts: Part[] };
  const compile = (v: Json, at: string): Compiled => {
    if (Array.isArray(v)) return { kind: "array", items: v.map((item, i) => compile(item, `${at}.${i}`)) };
    if (isObject(v)) return { kind: "object", fields: Object.entries(v).map(([k, child]) => [k, compile(child, `${at}.${k}`)]) };
    if (typeof v !== "string" || !v.includes("${")) return { kind: "const", value: v };
    const { parts, unclosed } = scanSegments(v);
    const out: Part[] = [];
    for (const part of parts) {
      if (part.kind === "text") {
        out.push({ text: part.text });
        continue;
      }
      const ast = parseReporting(part.source);
      if (typeof ast === "string" && compileReports) report(ast, at);
      out.push({ ast: typeof ast === "string" ? null : ast, source: part.source });
    }
    if (unclosed && compileReports) report("expressionSyntax", at);
    return { kind: "template", location: at, parts: out };
  };
  const evaluateAst = (ast: Ast | null, source: string, at: string): Json => {
    if (ast === null) return null;
    const issues: string[] = [];
    let result: Json = null;
    try {
      result = run(ast, scope, { ...context, issues }, { source, location: at });
    } catch (error) {
      if (!(error instanceof Fail)) throw error;
    }
    for (const code of issues) report(code, at);
    return result;
  };
  const run2 = (c: Compiled): Json => {
    switch (c.kind) {
      case "const":
        return c.value;
      case "array":
        return c.items.map(run2);
      case "object": {
        // `__proto__` のキーも自分のキーとして置く（代入するとプロトタイプが変わる）。
        const out: Record<string, Json> = {};
        for (const [k, child] of c.fields) Object.defineProperty(out, k, { value: run2(child), enumerable: true, writable: true, configurable: true });
        return out;
      }
      case "template": {
        const [only] = c.parts;
        if (c.parts.length === 1 && only !== undefined && "ast" in only) return evaluateAst(only.ast, only.source, c.location);
        let text = "";
        for (const part of c.parts) {
          text += "text" in part ? part.text : embedText(evaluateAst(part.ast, part.source, c.location));
          if (text.length > MAX_TEXT_LENGTH) {
            report("evaluationStepLimit", c.location);
            return null;
          }
        }
        return text;
      }
    }
  };
  return run2(compile(value, location));
}

/** 式を評価する。読めない式・上限を超えた式は null。 */
export function evaluate(source: string, scope: Scope): Json {
  const ast = parseOrNull(source);
  return ast === null ? null : evaluateParsed(ast, scope);
}

/** 構文木（parseExpression）を評価する。上限を超えたら null。 */
export function evaluateParsed(ast: ExpressionAst, scope: Scope): Json {
  try {
    return run(ast, scope);
  } catch (error) {
    if (error instanceof Fail || error instanceof RangeError) return null;
    throw error;
  }
}

/** 式が読む `state`・`data` の直下のキー。キーを式で組み立てる所（`state[x]`）は key を null にする。読めない式は空。 */
export function scopeReads<S extends string = "state" | "data">(
  source: string,
  // この既定の値は、S が既定（"state" | "data"）のときだけ正しい（S を変えて呼ぶ側は scopes も渡す）。
  scopes: readonly S[] = ["state", "data"] as unknown as readonly S[],
): Array<{ scope: S; key: string | null }> {
  if (source.length > MAX_LENGTH) return [];
  let ast: Ast;
  try {
    ast = parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof Fail || error instanceof RangeError) return [];
    throw error;
  }
  const out: Array<{ scope: S; key: string | null }> = [];
  const wanted = new Set<string>(scopes);
  const visit = (node: Ast, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    switch (node.kind) {
      case "member":
        if (node.target.kind === "name" && wanted.has(node.target.name)) {
          const key = typeof node.key === "string" ? node.key : node.key.kind === "lit" && typeof node.key.value === "string" ? node.key.value : null;
          out.push({ scope: node.target.name as S, key });
        } else visit(node.target, depth + 1);
        if (typeof node.key !== "string") visit(node.key, depth + 1);
        return;
      case "call":
        for (const arg of node.args) visit(arg, depth + 1);
        return;
      case "unary":
        visit(node.operand, depth + 1);
        return;
      case "binary":
        visit(node.left, depth + 1);
        visit(node.right, depth + 1);
        return;
      case "cond":
        visit(node.test, depth + 1);
        visit(node.then, depth + 1);
        visit(node.else, depth + 1);
        return;
      default:
        return;
    }
  };
  visit(ast, 0);
  return out;
}

/**
 * 式が呼ぶ関数の名前と引数の数（公開前の検査が使う。#1065）。読めない式（構文の誤り・長さや入れ子の上限超え）は null。
 * 評価はしないので、`a ? f(1) : g(2)` の両方の枝の呼び出しを返す。
 */
export function expressionCalls(source: string): Array<{ name: string; args: number }> | null {
  if (source.length > MAX_LENGTH) return null;
  let ast: Ast;
  try {
    ast = parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof Fail || error instanceof RangeError) return null;
    throw error;
  }
  const out: Array<{ name: string; args: number }> = [];
  const visit = (node: Ast, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    switch (node.kind) {
      case "member":
        visit(node.target, depth + 1);
        if (typeof node.key !== "string") visit(node.key, depth + 1);
        return;
      case "call":
        out.push({ name: node.name, args: node.args.length });
        for (const arg of node.args) visit(arg, depth + 1);
        return;
      case "unary":
        visit(node.operand, depth + 1);
        return;
      case "binary":
        visit(node.left, depth + 1);
        visit(node.right, depth + 1);
        return;
      case "cond":
        visit(node.test, depth + 1);
        visit(node.then, depth + 1);
        visit(node.else, depth + 1);
        return;
      default:
        return;
    }
  };
  visit(ast, 0);
  return out;
}

/** 式として読めるか（評価はしない。長さの上限を超えたものは読めないとする）。 */
export function canParse(source: string): boolean {
  if (source.length > MAX_LENGTH) return false;
  try {
    parse(tokenize(source), source.length);
    return true;
  } catch (error) {
    if (error instanceof Fail || error instanceof RangeError) return false;
    throw error;
  }
}

/**
 * 読めない式の理由（公開前の検査の文言に使う。#1482）。読める式は null。
 * code は両実装の報告の code（expressionSyntax・expressionTooDeep）か、長さの上限超えの `tooLong`。
 * offset は構文の誤りが見つかった所（UTF-16 の位置。式の終わりなら source.length）。
 */
export function expressionProblem(source: string): { code: string; offset: number | null } | null {
  if (source.length > MAX_LENGTH) return { code: "tooLong", offset: null };
  try {
    parse(tokenize(source), source.length);
    return null;
  } catch (error) {
    if (error instanceof Fail) return { code: error.code, offset: error.code === "expressionSyntax" ? error.offset : null };
    if (error instanceof RangeError) return { code: "expressionTooDeep", offset: null };
    throw error;
  }
}

/** 正規化した JSON（キーを UTF-16 の順に並べ、空白なし）。JS は整数に見えるキーを先に並べるので、自前で組む。 */
function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k] as Json)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** 3 節の埋め込みの形（null は空、配列・オブジェクトは正規化した JSON）。 */
export function embedText(value: Json): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return canonical(value);
}

/** 文字列を、文字と `${式}` の並びに分けたもの（3 節）。 */
export type Segment = { kind: "text"; text: string } | { kind: "expression"; source: string };

/**
 * 左から読む。`$${` は `${` という文字。`${` の後、文字列リテラル（'…'。\' を含む）の外にある最初の `}` までを式とする。
 * 閉じていなければ、`${` から後ろをそのまま文字として残す。
 */
export function segments(value: string): Segment[] {
  return scanSegments(value).parts;
}

/** 閉じていない `${` があるか（3 節。両実装は文字のまま残して `expressionSyntax` を報告する）。 */
export function hasUnclosedExpression(value: string): boolean {
  return scanSegments(value).unclosed;
}

function scanSegments(value: string): { parts: Segment[]; unclosed: boolean } {
  const out: Segment[] = [];
  let unclosed = false;
  let text = "";
  let i = 0;
  while (i < value.length) {
    if (value.startsWith("$${", i)) {
      text += "${";
      i += 3;
      continue;
    }
    if (value.startsWith("${", i)) {
      let j = i + 2;
      let quoted = false;
      while (j < value.length) {
        const c = value[j];
        if (quoted && c === "\\") j++;
        else if (c === "'") quoted = !quoted;
        else if (!quoted && c === "}") break;
        j++;
      }
      if (j >= value.length) {
        text += value.slice(i);
        unclosed = true;
        break;
      }
      if (text !== "") out.push({ kind: "text", text });
      text = "";
      out.push({ kind: "expression", source: value.slice(i + 2, j) });
      i = j + 1;
      continue;
    }
    text += value[i];
    i++;
  }
  if (text !== "") out.push({ kind: "text", text });
  return { parts: out, unclosed };
}

/** 値を見本の値にする。文字列全体が 1 つの `${式}` なら式の値、文字と混ざっていれば埋め込んだ文字列、それ以外はそのまま。 */
export function resolve(value: Json | undefined, scope: Scope): Json | undefined {
  if (typeof value !== "string" || !value.includes("${")) return value;
  const parts = segments(value);
  const [only] = parts;
  if (parts.length === 1 && only?.kind === "expression") return evaluate(only.source, scope);
  return parts.map((part) => (part.kind === "text" ? part.text : embedText(evaluate(part.source, scope)))).join("");
}

/** 画面の state の下のパス（13.1 節の bind。`a.b.0`）の値。読めないパス・無い値は null。式は組み立てずにたどる。 */
export function readStatePath(state: Json | undefined, path: Json | undefined): Json {
  if (typeof path !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*(\.(?:[A-Za-z_][A-Za-z0-9_]*|0|[1-9][0-9]*))*$/.test(path)) return null;
  let current: Json = state ?? null;
  for (const key of path.split(".")) {
    if (Array.isArray(current) && /^[0-9]+$/.test(key)) current = current[Number(key)] ?? null;
    else if (isObject(current) && Object.hasOwn(current, key)) current = current[key] ?? null;
    else return null;
  }
  return current;
}

/** 見本の評価器が評価する組み込み関数の名前（能力表 schema/capabilities.json との突き合わせに使う）。 */
export function previewFunctionNames(): string[] {
  return [...Object.keys(FUNCTIONS), ...Object.keys(ARRAY_FUNCTIONS), "replace"];
}

/** 式の構文木（型の検査 release-values.ts が読む）。 */
export type ExpressionAst = Ast;

/** 式を構文木にする。読めない式（構文の誤り・長さや入れ子の上限超え）は null。 */
export function parseExpression(source: string): ExpressionAst | null {
  return parseOrNull(source);
}

function parseOrNull(source: string): Ast | null {
  if (source.length > MAX_LENGTH) return null;
  try {
    return parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof Fail || error instanceof RangeError) return null;
    throw error;
  }
}
