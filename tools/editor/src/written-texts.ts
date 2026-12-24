// 場合によって変わる文字（`${env.cartCount >= 3 ? '30% OFF がかかります' : 'あと ' + … + ' 点で 30% OFF'}`）の中から、
// お客さんに見える文字だけを抜き出し、式に触らずに直せるようにする。React に触れない（Node のテストで確かめる）。
//
// 直せるのは、式の結果になる所に書いた文字（`? :` の両側・`+` でつなぐ文字・`??` の両側）と、式の外の文字。
// 比べる相手（`== 'sale'`）・関数に渡す文字・`[ ]` の中の名前は、直すと動きが変わるので出さない。

import type { Json } from "./json.ts";
import { MAX_LENGTH, parseExpression, type ExpressionAst } from "./sample.ts";

/** 抜き出した文字 1 つ。start・end は値の中の場所（式の中の文字なら前後の `'` を含む）。 */
export interface WrittenText {
  text: string;
  start: number;
  end: number;
  /** 式の中の文字（`'…'`）か、式の外の文字か。 */
  quoted: boolean;
}

/** 読む文字か（区切りの記号・空白だけの文字は出さない）。 */
export const readable = (text: string) => /[\p{L}\p{N}]/u.test(text);

const ESCAPES: Readonly<Record<string, string>> = { "'": "'", "\\": "\\", n: "\n", t: "\t" };

/** 値の中の、お客さんに見える文字（書いてある順）。式が無い・読めない式があるときは空。 */
export function writtenTexts(value: Json | undefined): WrittenText[] {
  return typeof value === "string" ? allTexts(value).filter((written) => readable(written.text)) : [];
}

/** 結果になる所の文字を、記号・空の文字も含めて集める（文字を書き換えても数と順は変わらないので、欄は番号で指せる）。 */
export function allTexts(value: string): WrittenText[] {
  if (!value.includes("${")) return [];
  const found: WrittenText[] = [];
  let expressions = 0;
  let from = 0;
  let text = "";
  let i = 0;
  while (i < value.length) {
    // `$${` は `${`、`${'$'}` は `$` という文字（outsideText が書く形）。
    const escape = value.startsWith("$${", i) ? { source: "$${", text: "${" } : value.startsWith(DOLLAR, i) ? { source: DOLLAR, text: "$" } : null;
    if (escape !== null || !value.startsWith("${", i)) {
      text += escape?.text ?? value[i];
      i += escape?.source.length ?? 1;
      continue;
    }
    found.push({ text, start: from, end: i, quoted: false });
    const inside = expressionTexts(value, i + 2);
    if (inside === null) return [];
    expressions++;
    found.push(...inside.texts);
    i = inside.end + 1;
    from = i;
    text = "";
  }
  found.push({ text, start: from, end: i, quoted: false });
  return expressions === 0 ? [] : found;
}

/** `$` という文字を出す式。式のすぐ前の文字が `$` で終わると `$${`（エスケープ）になって式が文字に化けるので、こう書く。 */
const DOLLAR = "${'$'}";

/** 式の外の文字の書き方。すぐ後ろに式が続くとき（beforeExpression）は、終わりの `$` を式で書く。 */
export function outsideText(text: string, beforeExpression: boolean): string {
  const tail = beforeExpression ? (/\$+$/.exec(text)?.[0].length ?? 0) : 0;
  return text.slice(0, text.length - tail).replaceAll("${", () => "$${") + DOLLAR.repeat(tail);
}

/** 値から、結果になる所の文字を `''` にした骨組み。2 つの値で同じなら、条件や計算が同じで文字だけが違う。 */
export function skeletonOf(value: string): string {
  let out = "";
  let from = 0;
  for (const { start, end } of allTexts(value)) {
    out += `${value.slice(from, start)}''`;
    from = end;
  }
  return out + value.slice(from);
}

/** at から始まる式の中の文字と、式を閉じる `}` の場所。閉じていない・読めない式なら null。 */
function expressionTexts(value: string, at: number): { texts: WrittenText[]; end: number } | null {
  const literals: WrittenText[] = [];
  // 文字を番号に置き換えた式を読み、番号が結果の所にあるかで見分ける（構文木は場所を持たないため）。
  let marked = "";
  let i = at;
  while (value[i] !== "}") {
    if (i >= value.length) return null;
    if (value[i] !== "'") {
      marked += value[i];
      i++;
      continue;
    }
    const literal = literalAt(value, i);
    if (literal === null) return null;
    marked += `'${literals.length}'`;
    literals.push(literal);
    i = literal.end;
  }
  // 長さの上限は、番号に置き換える前の式で見る（超えた式はアプリで何も出ない）。
  if (i - at > MAX_LENGTH) return null;
  const ast = parseExpression(marked);
  if (ast === null) return null;
  const shown = new Set<number>();
  collect(ast, shown);
  return { texts: literals.filter((_, index) => shown.has(index)), end: i };
}

/** start の `'` から始まる文字。閉じていない・知らない書き方なら null。 */
function literalAt(value: string, start: number): WrittenText | null {
  let text = "";
  let i = start + 1;
  while (i < value.length) {
    const c = value[i] as string;
    if (c === "'") return { text, start, end: i + 1, quoted: true };
    if (c === "\\") {
      const escaped = ESCAPES[value[i + 1] ?? ""];
      if (escaped === undefined) return null;
      text += escaped;
      i += 2;
    } else {
      text += c;
      i++;
    }
  }
  return null;
}

/** 式の結果になる所の文字の番号を集める。 */
function collect(node: ExpressionAst, into: Set<number>): void {
  if (node.kind === "lit" && typeof node.value === "string") into.add(Number(node.value));
  else if (node.kind === "cond") {
    collect(node.then, into);
    collect(node.else, into);
  } else if (node.kind === "binary" && (node.op === "+" || node.op === "??")) {
    collect(node.left, into);
    collect(node.right, into);
  }
}

/**
 * target（allTexts・writtenTexts が返した 1 つ）の文字だけを書き換えた値。式の中なら `'`・`\` などを式の決まりで書く。
 * 書くと式が長さの上限を超えて何も出なくなるなら null。
 */
export function withWrittenText(value: string, target: WrittenText, text: string): string | null {
  const written = target.quoted
    ? `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("\n", "\\n").replaceAll("\t", "\\t")}'`
    : outsideText(text, value.startsWith("${", target.end));
  const next = value.slice(0, target.start) + written + value.slice(target.end);
  return allTexts(next).length === 0 ? null : next;
}
