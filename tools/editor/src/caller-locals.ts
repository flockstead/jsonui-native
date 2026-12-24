// 使う側の一時スコープ（list・grid・pager の項目の `item`・`index`）を読む式を、部品の引数に移す。React に触らない。
// 部品の中からは使う側の item・index が見えない（仕様 1.6 節）ので、一覧の行を部品にするときは、同じ名前の引数で渡し、
// 中の式を `args.item`・`args.index` に書き換える。式の字句は仕様 5.1 節、埋め込みは 3 節に合わせる。

import { isObject, put, type Json, type JsonObject } from "./json.ts";
import { isNode } from "./tree.ts";

/** 部品にするときに引数へ移す、使う側の一時スコープの名前。 */
export const CALLER_LOCALS = ["item", "index"] as const;
export type CallerLocal = (typeof CALLER_LOCALS)[number];

/** `item`・`index` を自分で決め直す置き場所（その中の `item`・`index` は、その並びの項目のもの）。 */
export const REBINDING_SLOTS: Readonly<Record<string, readonly string[]>> = {
  // onReorder は動かした項目の item と新しい番号の index を読む（仕様 14.1 節）。
  list: ["template", "sectionHeader", "onReorder"],
  grid: ["template"],
  pager: ["template"],
  // template を書いた並びは、項目の数だけ繰り返す（仕様 13 節）。
  row: ["template"],
  column: ["template"],
  // onSwipeLeft・onSwipeRight も払ったカードの item・index を読む（仕様 14.4 節）。
  swipeCards: ["template", "leftOverlay", "rightOverlay", "onSwipeLeft", "onSwipeRight"],
  // onRowTap は押した行の item・index を読む（仕様 13 節「表」）。
  table: ["onRowTap"],
};

type Rename = (name: CallerLocal) => string;

function isCallerLocal(name: string): name is CallerLocal {
  return (CALLER_LOCALS as readonly string[]).includes(name);
}

/**
 * 式 [expression] の中の名前 `item`・`index` を [rename] で置き換え、見つけた名前を [found] に足す。
 * メンバー名（`.item`）・文字列リテラル（`'item'`）・ほかの名前の一部（`items`・`item_1`）は置き換えない。
 */
export function rewriteExpression(expression: string, found: Set<CallerLocal>, rename: Rename): string {
  let out = "";
  let i = 0;
  let afterDot = false; // 直前の空白でない字句が `.`（後ろはメンバー名）
  while (i < expression.length) {
    const c = expression.charAt(i);
    if (c === "'") {
      // 文字列リテラル（エスケープは \' と \\）。閉じていなければ最後まで。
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
      // 名前の次の字句が `(` なら関数の呼び出し（仕様 5.2・5.4 節。アプリが item という関数を足すこともある）。
      let k = j;
      while (k < expression.length && /\s/u.test(expression.charAt(k))) k++;
      const call = expression.charAt(k) === "(";
      if (!afterDot && !call && isCallerLocal(name)) {
        found.add(name);
        out += rename(name);
      } else {
        out += name;
      }
      i = j;
      afterDot = false;
      continue;
    }
    if (/[0-9]/u.test(c)) {
      // 数値・`.` の後ろの添字（`items.0`）。続く英数字も同じ並びとして読む（名前の途中から読み始めない）。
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

/** 文字列の中の `${式}` だけを書き換える（`$${` は文字。閉じていない `${` から後ろはそのまま。仕様 3 節）。 */
export function rewriteTemplate(text: string, found: Set<CallerLocal>, rename: Rename): string {
  return mapExpressions(text, (expression) => rewriteExpression(expression, found, rename));
}

/** 文字列の中の `${式}` の式を [map] で置き換える（`$${` は文字。閉じていない `${` から後ろはそのまま）。 */
export function mapExpressions(text: string, map: (expression: string) => string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("$${", i)) {
      out += "$${";
      i += 3;
      continue;
    }
    if (text.startsWith("${", i)) {
      // 式は、文字列リテラルの外にある最初の `}` まで。
      let j = i + 2;
      let quoted = false;
      while (j < text.length && (quoted || text.charAt(j) !== "}")) {
        if (text.charAt(j) === "'") quoted = !quoted;
        else if (quoted && text.charAt(j) === "\\") j++;
        j++;
      }
      if (j >= text.length) return out + text.slice(i);
      out += "${" + map(text.slice(i + 2, j)) + "}";
      i = j + 1;
      continue;
    }
    out += text.charAt(i);
    i++;
  }
  return out;
}

/** [value] の中の式を書き換えた写し。`list` などの項目の置き場所（REBINDING_SLOTS）の中はそのまま（そこの item は別のもの）。 */
export function rewriteLocals(value: Json, found: Set<CallerLocal>, rename: Rename, depth = 0): Json {
  if (depth > 256) return value;
  if (typeof value === "string") return rewriteTemplate(value, found, rename);
  if (Array.isArray(value)) return value.map((v) => rewriteLocals(v, found, rename, depth + 1));
  if (!isObject(value)) return value;
  // type は配られた JSON の文字列なので、継承したプロパティ（constructor など）を引かない。
  const keep = isNode(value) && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, v] of Object.entries(value)) {
    const item = v ?? null;
    put(out, key, keep.includes(key) ? item : rewriteLocals(item, found, rename, depth + 1));
  }
  return out;
}

/**
 * ノードの中の式が読む、使う側の一時スコープの名前（CALLER_LOCALS の順）。中の `list` などの項目の置き場所の中は数えない。
 */
export function callerLocals(value: Json | undefined): CallerLocal[] {
  if (value === undefined) return [];
  const found = new Set<CallerLocal>();
  rewriteLocals(value, found, (name) => name);
  return CALLER_LOCALS.filter((name) => found.has(name));
}

/**
 * 式 [expression] が読む `args.<名前>` の名前を [names] に足す。`args` を名前で引かない読み方（`args` だけ・`args[…]`）が
 * あれば false。字句の読み方は rewriteExpression と同じ（文字列リテラル・メンバー名・関数の呼び出しは数えない）。
 */
function scanArgs(expression: string, names: Set<string>): boolean {
  let i = 0;
  let afterDot = false;
  let ok = true;
  while (i < expression.length) {
    const c = expression.charAt(i);
    if (c === "'") {
      let j = i + 1;
      while (j < expression.length && expression.charAt(j) !== "'") j += expression.charAt(j) === "\\" ? 2 : 1;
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
        // `args.名前` だけを読める形とみなす。
        let m = k + 1;
        while (m < expression.length && /\s/u.test(expression.charAt(m))) m++;
        const member = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(expression.slice(m));
        if (expression.charAt(k) === "." && member !== null) names.add(member[0]);
        else ok = false;
      }
      i = j;
      afterDot = false;
      continue;
    }
    if (/[0-9]/u.test(c)) {
      let j = i + 1;
      while (j < expression.length && /[A-Za-z0-9_.]/u.test(expression.charAt(j))) j++;
      i = j;
      afterDot = false;
      continue;
    }
    if (!/\s/u.test(c)) afterDot = c === ".";
    i++;
  }
  return ok;
}

/**
 * [value] の中の式が読む、外側の部品の引数の名前（`args.<名前>`。見つけた順）。部品の中身を直している間に「部品にする」とき、
 * 外側の部品の args は新しい部品の中から見えない（仕様 1.6 節）ので、同じ名前の引数で渡すのに使う。一覧の項目の置き場所の中も
 * 外側の args を見るので数える。名前で引かない読み方（`args` だけ・`args[…]`）があれば null。
 */
export function outerArgReads(value: Json | undefined): string[] | null {
  const names = new Set<string>();
  let ok = true;
  const walk = (v: Json | undefined, depth: number): void => {
    if (depth > 256 || v === undefined) return;
    if (typeof v === "string") {
      mapExpressions(v, (expression) => {
        if (!scanArgs(expression, names)) ok = false;
        return expression;
      });
    } else if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1);
    } else if (isObject(v)) {
      for (const item of Object.values(v)) walk(item ?? null, depth + 1);
    }
  };
  walk(value, 0);
  return ok ? [...names] : null;
}
