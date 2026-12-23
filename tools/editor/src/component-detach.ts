// コンポーネントの解除（Figma の「インスタンスの切り離し」）。使う所 `{"type": "@component/名前", "args": {…}}` を、
// 引数を埋めたコンポーネントの中身（body）に置き換える。React に触らない。
// 中身の式が読む `args.<名前>` は、使う側が渡した値（`"${式}"` なら `(式)`）か既定値のリテラルに書き換える（仕様 1.6・3・5.1 節）。
// 書き換えると意味が変わる所（式の中で使えない値・args を名前で引かない式・中の一覧の項目と重なる式）は解除せずに理由を返す。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { nodeAt, rootOf, updateAt, type Path } from "./tree.ts";
import { callerLocals, mapExpressions, REBINDING_SLOTS } from "./caller-locals.ts";
import { componentName, componentsOf, declaredArgs } from "./components.ts";
import { fail, ok, type Result } from "./result.ts";

/** 使う側にあればそちらを使うキー（仕様 1.6 節）。 */
const OVERRIDE_KEYS = ["id", "transition", "appear"] as const;
/** 使う側のものだけを使うキー（中身のルートのものは読まれない）。 */
const USE_ONLY_KEYS = ["visible", "sticky", "swipeActions"] as const;

/** 引数 1 つの埋め方。 */
interface Filler {
  /** 文字列全体が `${args.名前}` の所に置く値。 */
  raw: Json;
  /** 式の中の `args.名前` に置く式（式の中で使えない値なら null）。 */
  expression: string | null;
  /** 使う側の一時スコープ（item・index）を読むか（中の一覧の項目の置き場所では意味が変わる）。 */
  readsCaller: boolean;
}

/** 宣言していない引数（中身の式が読んでも null）。 */
const UNDECLARED: Filler = { raw: null, expression: "null", readsCaller: false };

class DetachError extends Error {}

/** 式の文字列リテラル（仕様 5.1 節。エスケープは \' \\ \n \t）。 */
function stringLiteral(text: string): string {
  return `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\t/g, "\\t")}'`;
}

/** 文字列が 1 つの `${式}` だけなら、その式。 */
function wholeExpression(text: string): string | null {
  if (!text.startsWith("${") || !text.endsWith("}")) return null;
  let found: string | null = null;
  let count = 0;
  const rest = mapExpressions(text, (expression) => {
    count += 1;
    found = expression;
    return "";
  });
  return count === 1 && rest === "${}" ? found : null;
}

/** 値を式のリテラルにする。式で書けない値（配列・オブジェクト・指数表記の数）は null。 */
function literal(value: Json): string | null {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    const text = String(Object.is(value, -0) ? 0 : value);
    return /e/i.test(text) ? null : text;
  }
  if (typeof value === "string") return stringLiteral(value);
  return null;
}

/** 文字をそのまま文字として埋め込む（`${` を `$${` に。仕様 3 節）。 */
function asText(text: string): string {
  return text.replace(/\$\{/g, () => "$${");
}

function fillerOf(value: Json, given: boolean): Filler {
  if (!given) {
    // 既定値の `${}` は評価しない（仕様 1.6 節）。文字のまま。
    return { raw: typeof value === "string" ? asText(value) : value, expression: literal(value), readsCaller: false };
  }
  const readsCaller = callerLocals(value).length > 0;
  if (typeof value === "string") {
    const whole = wholeExpression(value);
    if (whole !== null) return { raw: value, expression: `(${whole})`, readsCaller };
    // `${}` と文字が混ざった値は文字列になるが、式の中で同じ文字列を作れない。
    return { raw: value, expression: value.includes("${") ? null : literal(value), readsCaller };
  }
  return { raw: value, expression: literal(value), readsCaller };
}

function check(name: string, filler: Filler, inSlot: boolean): Filler {
  if (inSlot && filler.readsCaller) throw new DetachError(`引数 ${name} の値が読む item・index が、中身の一覧の項目と重なる`);
  return filler;
}

/** 式の中の `args.名前` を埋める（字句は caller-locals.ts の rewriteExpression と同じ読み方）。 */
function fillExpression(expression: string, fillers: ReadonlyMap<string, Filler>, inSlot: boolean): string {
  let out = "";
  let i = 0;
  let afterDot = false;
  while (i < expression.length) {
    const c = expression.charAt(i);
    if (c === "'") {
      let j = i + 1;
      while (j < expression.length && expression.charAt(j) !== "'") j += expression.charAt(j) === "\\" ? 2 : 1;
      out += expression.slice(i, j + 1);
      i = j + 1;
      afterDot = false;
      continue;
    }
    if (/[A-Za-z_]/u.test(c)) {
      let j = i + 1;
      while (j < expression.length && /[A-Za-z0-9_]/u.test(expression.charAt(j))) j++;
      const name = expression.slice(i, j);
      let k = j;
      while (k < expression.length && /\s/u.test(expression.charAt(k))) k++;
      if (!afterDot && name === "args" && expression.charAt(k) !== "(") {
        // args は `args.名前` でだけ戻せる（`args` 丸ごと・`args[式]` は戻せない）。
        if (expression.charAt(k) !== ".") throw new DetachError("中身の式が args を名前で引かずに読んでいる");
        let m = k + 1;
        while (m < expression.length && /\s/u.test(expression.charAt(m))) m++;
        const match = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(expression.slice(m));
        if (match === null) throw new DetachError("中身の式が args を名前で引かずに読んでいる");
        const arg = match[0];
        const filler = check(arg, fillers.get(arg) ?? UNDECLARED, inSlot);
        if (filler.expression === null) throw new DetachError(`引数 ${arg} の値は式の中に書けない形（配列・オブジェクト・文字と式の混ざった値）`);
        out += filler.expression;
        i = m + arg.length;
        afterDot = false;
        continue;
      }
      out += name;
      i = j;
      afterDot = false;
      continue;
    }
    if (/[0-9]/u.test(c)) {
      let j = i + 1;
      while (j < expression.length && /[A-Za-z0-9_.]/u.test(expression.charAt(j))) j++;
      out += expression.slice(i, j);
      i = j;
      afterDot = false;
      continue;
    }
    out += c;
    if (!/\s/u.test(c)) afterDot = c === ".";
    i++;
  }
  return out;
}

/** 中身の値を埋める。inSlot は一覧などの項目の置き場所（item・index を決め直す所）の中か。 */
function fill(value: Json, fillers: ReadonlyMap<string, Filler>, inSlot: boolean, depth = 0): Json {
  if (depth > 256) throw new DetachError("中身が深すぎる");
  if (typeof value === "string") {
    const whole = wholeExpression(value);
    const named = whole === null ? null : /^\s*args\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/u.exec(whole);
    if (named !== null) {
      // 文字列全体が 1 つの args.名前 なら、値をそのまま置く（型を保つ）。
      const arg = named[1] as string;
      return check(arg, fillers.get(arg) ?? UNDECLARED, inSlot).raw;
    }
    return mapExpressions(value, (expression) => fillExpression(expression, fillers, inSlot));
  }
  if (Array.isArray(value)) return value.map((entry) => fill(entry, fillers, inSlot, depth + 1));
  if (!isObject(value)) return value;
  const slots = typeof value.type === "string" && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) put(out, key, fill(child ?? null, fillers, inSlot || slots.includes(key), depth + 1));
  return out;
}

/**
 * [path] のコンポーネントの使う所を、引数を埋めた中身に置き換える。定義は画面の components、無ければ [library]（配信の束）から引く。
 * 定義は残す（ほかの所で使っていなくても。Figma と同じ）。解除できなければ理由。
 */
export function detachComponent(document: Json, path: Path, library: JsonObject = {}): Result<{ document: JsonObject; path: Path }> {
  const found = rootOf(document);
  if (found === null || found.form !== "document" || !isObject(document)) return fail("画面のドキュメントでない");
  const use = nodeAt(found.node, path);
  const name = use === null ? null : componentName(use.type);
  if (use === null || name === null) return fail("コンポーネントの使う所でない");
  const table = componentsOf(document);
  const definition = Object.hasOwn(table, name) ? table[name] : Object.hasOwn(library, name) ? library[name] : undefined;
  const body = isObject(definition) ? definition.body : undefined;
  if (!isObject(body) || typeof body.type !== "string") return fail(`コンポーネント「${name}」の中身が無い`);
  const declared = declaredArgs(definition);
  const given = isObject(use.args) ? use.args : {};
  const fillers = new Map<string, Filler>();
  for (const [key, value] of Object.entries(declared)) {
    fillers.set(key, Object.hasOwn(given, key) ? fillerOf(given[key] ?? null, true) : fillerOf(value ?? null, false));
  }
  let filled: JsonObject;
  try {
    filled = fill(copyObject(body), fillers, false) as JsonObject;
  } catch (error) {
    if (error instanceof DetachError) return fail(`解除できない: ${error.message}`);
    throw error;
  }
  for (const key of USE_ONLY_KEYS) {
    if (Object.hasOwn(filled, key)) filled = withoutKey(filled, key);
    if (Object.hasOwn(use, key)) put(filled, key, use[key] ?? null);
  }
  for (const key of OVERRIDE_KEYS) {
    if (Object.hasOwn(use, key) && use[key] !== null) put(filled, key, use[key] ?? null);
  }
  const root = updateAt(found.node, path, () => filled);
  if (root === null) return fail("置き換える所が見つからない");
  const next = copyObject(document);
  put(next, "body", root);
  return ok({ document: next, path });
}

function withoutKey(value: JsonObject, key: string): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(value)) if (k !== key) put(out, k, v ?? null);
  return out;
}
