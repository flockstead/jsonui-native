// 公開の前に、画面ドキュメントの式（`${…}`）を読み、両実装で必ず null になる書き方を見つける純粋な関数（#1065）。
// React・D1 に触れない。release-check.ts から呼ぶ。
//
// 今見るもの:
// - 読めない式: 構文の誤り、長さ（UTF-16 で 2048）や入れ子の上限超え（5.5 節）。両実装は `expressionSyntax` などを報告して null にする。
// - 知らない関数: 組み込み（能力表 schema/capabilities.json の functions）にも、アプリの関数（options.functions）にも無い名前。
//   両実装は `unknownFunction` を報告して null にする。アプリの関数を渡さないときは、組み込みでない名前を全部知らせる。
// - 引数の数の違い: 組み込みの関数を、能力表の minArgs〜maxArgs の外の数で呼んでいる。両実装は報告なしで null にする。
// - 閉じていない `${`: 両実装は `${` から後ろを文字のまま描き、`expressionSyntax` を報告する（3 節）。`$${` は文字の `${`。
// - 言語を省いた formatDate: 日本語の文字のある画面で、月の名前・曜日・午前午後（`MMM`・`E`・`a`）を出す書式を言語なしで
//   呼んでいる。両実装は英語（`Dec`・`Sat`・`PM`）で出す（5.4 節。誤りではないが、日本語の画面ではたいてい書き忘れ。#1544）。
//
// 両実装が式として読まない所（state の初めの値・部品の args の既定値・scrollTo/swipeCard の target・alert/haptic の style）は見ない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { expressionCalls, expressionProblem, hasUnclosedExpression, MAX_LENGTH, parseExpression, segments, type ExpressionAst } from "./sample.ts";

export interface ExpressionIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "expression" | "function";
  message: string;
}

export interface FunctionCapability {
  name: string;
  minArgs: number;
  /** null は上限なし。 */
  maxArgs: number | null;
  since: string;
}

/** 能力表の組み込み関数。 */
export const BUILTIN_FUNCTIONS: ReadonlyMap<string, FunctionCapability> = new Map(
  (capabilities.functions as FunctionCapability[]).map((f) => [f.name, f]),
);

/**
 * 両実装が `${}` を評価せず文字のまま読む所（見ない）。画面の `state` の初めの値（5.4 節）と部品の `args` の既定値（1.6 節）は
 * 場所で飛ばし、ここにはアクションの type ごとのキーを書く。
 */
const LITERAL_KEYS: Readonly<Record<string, readonly string[]>> = {
  scrollTo: ["target"],
  swipeCard: ["target"],
  alert: ["style"],
  haptic: ["style"],
};
const COMPONENT_ARGS = /^\/components\/[^/]+\/args$/;

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

const argsText = (f: FunctionCapability): string =>
  f.maxArgs === null ? `${f.minArgs} 個以上` : f.minArgs === f.maxArgs ? `${f.minArgs} 個` : `${f.minArgs}〜${f.maxArgs} 個`;

/** 読めない式の理由。構文の誤りは、見つかった所（何文字目の何）と、よくある書き違いの手がかりを添える（#1482）。 */
function unreadable(source: string): string {
  const problem = expressionProblem(source);
  if (problem === null || problem.code === "tooLong") return `長さが上限（${MAX_LENGTH}）を超えている`;
  if (problem.code !== "expressionSyntax") return "入れ子が深すぎる";
  const offset = problem.offset;
  if (offset === null) return "構文が誤っている";
  if (offset >= source.length) return "構文が誤っている：式が途中で終わっている";
  // 何文字目はコードポイントで数える（1 始まり。サロゲートの対を 2 つに数えない）。見せる字もコードポイント 1 つ。
  const near = [...source.slice(offset)][0] ?? "";
  const at = `${[...source.slice(0, offset)].length + 1} 文字目の「${near}」で構文が誤っている`;
  const hint = HINTS[near];
  return hint === undefined ? at : `${at}。${hint}`;
}

/** よくある書き違いの手がかり（式に書けないもの。5 節）。 */
const HINTS: Readonly<Record<string, string>> = {
  "[": "式に配列のリテラル `[…]` は書けない（`[` は添字 `a[i]` だけ）。空の既定値は書かず null のままにする（list の items は null なら項目なし）",
  "{": "式にオブジェクトのリテラル `{…}` は書けない。値は state か data に置いて読む",
  '"': "式の中の文字列は `'` で囲む",
  "=": "比べるのは `==`、代入は式でなく setState で書く",
  "&": "かつは `&&`",
  "|": "または は `||`",
};

/** 1 つの式を検査する（場所は呼ぶ側が付ける）。 */
export function checkExpression(source: string, appFunctions: ReadonlySet<string> | null = null): Array<Omit<ExpressionIssue, "path">> {
  const calls = expressionCalls(source);
  if (calls === null) {
    return [{ kind: "expression", message: `式 \${${clip(source)}} を読めない（${unreadable(source)}）。両 OS で null になる` }];
  }
  const out: Array<Omit<ExpressionIssue, "path">> = [];
  const seen = new Set<string>();
  for (const call of calls) {
    const builtin = BUILTIN_FUNCTIONS.get(call.name);
    if (builtin !== undefined) {
      if (call.args < builtin.minArgs || (builtin.maxArgs !== null && call.args > builtin.maxArgs)) {
        const once = `arity:${call.name}:${call.args}`;
        if (seen.has(once)) continue;
        seen.add(once);
        out.push({ kind: "function", message: `${call.name} を引数 ${call.args} 個で呼んでいるが、引数は ${argsText(builtin)}（いつも null）` });
      }
      continue;
    }
    if (appFunctions?.has(call.name)) continue;
    const once = `unknown:${call.name}`;
    if (seen.has(once)) continue;
    seen.add(once);
    out.push({
      kind: "function",
      message:
        appFunctions === null
          ? `${call.name} は組み込みの関数に無い（アプリが登録していなければ null）`
          : `${call.name} は組み込みの関数にもアプリの関数にも無い（いつも null）`,
    });
  }
  return out;
}

function clip(source: string): string {
  return source.length > 40 ? `${source.slice(0, 40)}…` : source;
}

/**
 * 画面ドキュメント（か骨格）の中で、両実装が式として読む文字をたどる（state の初めの値・部品の args の既定値・LITERAL_KEYS は飛ばす）。
 * 要るライブラリの版（release-library.ts）も同じ所を見る。
 */
export function forEachExpressionString(document: Json, visitor: (value: string, path: string) => void): void {
  const visit = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      if (value.includes("${")) visitor(value, path);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    const literal = typeof value.type === "string" && Object.hasOwn(LITERAL_KEYS, value.type) ? LITERAL_KEYS[value.type] : undefined;
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (literal?.includes(key) || at === "/state" || COMPONENT_ARGS.test(at)) continue;
      visit(child as Json, at, depth + 1);
    }
  };
  visit(document, "", 0);
}

/** 日本語の文字（かな・漢字）。 */
const JAPANESE = /[぀-ヿ㐀-鿿]/;

/** 木の文字（式の外も含む）に日本語の文字があるか。 */
function hasJapanese(document: Json): boolean {
  const visit = (value: Json, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    if (typeof value === "string") return JAPANESE.test(value);
    if (Array.isArray(value)) return value.some((item) => visit(item, depth + 1));
    return isObject(value) && Object.values(value).some((child) => visit(child as Json, depth + 1));
  };
  return visit(document, 0);
}

/** 書式が言語で変わる字（月の名前 `MMM`・`MMMM`、曜日 `E`、午前午後 `a`）を使うか。`'…'` の中は文字のまま。 */
function namesWords(format: string): boolean {
  const bare = format.replace(/'[^']*'/g, "");
  return /MMM|E|a/.test(bare);
}

/** 式の中の、言語を渡していない（省く・null）・言語で変わる書式の formatDate の書式。 */
function formatsWithoutLanguage(source: string): string[] {
  const ast = parseExpression(source);
  if (ast === null) return [];
  const out: string[] = [];
  const visit = (node: ExpressionAst, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    switch (node.kind) {
      case "member":
        visit(node.target, depth + 1);
        if (typeof node.key !== "string") visit(node.key, depth + 1);
        return;
      case "call": {
        const format = node.args[1];
        const language = node.args[2];
        const omitted = language === undefined || (language.kind === "lit" && language.value === null);
        if (node.name === "formatDate" && omitted && format?.kind === "lit" && typeof format.value === "string" && namesWords(format.value)) out.push(format.value);
        for (const arg of node.args) visit(arg, depth + 1);
        return;
      }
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

/** 画面ドキュメント（か骨格）の中の式をすべて検査する。 */
export function checkExpressions(document: Json, appFunctions: ReadonlySet<string> | null = null): ExpressionIssue[] {
  const out: ExpressionIssue[] = [];
  const japanese = hasJapanese(document);
  forEachExpressionString(document, (value, path) => {
    for (const part of segments(value)) {
      if (part.kind !== "expression") continue;
      for (const issue of checkExpression(part.source, appFunctions)) out.push({ path, ...issue });
      if (!japanese) continue;
      for (const format of formatsWithoutLanguage(part.source)) {
        out.push({ path, kind: "function", message: `formatDate の書式 '${format}' は月の名前・曜日・午前午後を言語で書くが、言語を渡していない（英語で出る。日本語なら 3 つ目の引数に 'ja' か env.locale）` });
      }
    }
    if (hasUnclosedExpression(value)) out.push({ path, kind: "expression", message: "閉じていない ${ がある（後ろは文字のまま出る。文字の ${ は $${ と書く）" });
  });
  return out;
}
