// 公開の前の検査のうち、式の分かれ道が返す文字の定数が、その場所に書ける値かを見る純粋な関数（release-gate.ts から呼ぶ）。
//
// `"alignment": "${state.wide ? 'top' : 'center'}"` の 'top' は row に無い値で、端末は報告して既定値で描く（仕様 13 節）。直接書けば
// スキーマの検査で分かるのに、式の中に書くとスキーマは「式」としか見ない。そこで、式の代わりに分かれ道の文字を 1 つずつ置いた画面を
// 作り、同じスキーマの検査に通す。選べる値の表を別に持たないので、spans・グラデーションの
// 中の値も同じに見る（navigate の presentation などは式で書けないので、式を書いた時点でスキーマの検査が知らせる）。
// - 見るのは、文字全体が 1 つの式（`${…}`）で、`? :` と `??` の行き着く先が文字の定数の所だけ。比べる相手（`item.kind == 'top'`）・
//   関数の引数（`t('top')`）・つなぐ文字・`${args.align}` のように式だけでは決まらない値は見ない。
// - 元からスキーマに合わない画面は、先にそちらを直すので見ない。

import { isObject, type Json } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { documentLabel, type NamedDocument, type SchemaIssue } from "./release-schema.ts";
import { MAX_DEPTH, parseExpression, segments, type ExpressionAst } from "./sample.ts";
import type { DocumentValidator, ReleaseValidators } from "./validate.ts";

/** 式の値になりうる文字の定数（書いた順。同じ文字は 1 つ）。 */
export function branchLiterals(value: string): string[] {
  const parts = segments(value);
  const only = parts.length === 1 ? parts[0] : undefined;
  const ast = only?.kind === "expression" ? parseExpression(only.source) : null;
  const out = new Set<string>();
  const visit = (node: ExpressionAst, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (node.kind === "lit" && typeof node.value === "string") out.add(node.value);
    else if (node.kind === "cond") {
      visit(node.then, depth + 1);
      visit(node.else, depth + 1);
    } else if (node.kind === "binary" && node.op === "??") {
      visit(node.left, depth + 1);
      visit(node.right, depth + 1);
    }
  };
  if (ast !== null) visit(ast, 0);
  // `${` を含む文字を置くと、また式に見えてしまう。
  return [...out].filter((literal) => !literal.includes("${"));
}

/** 場所 path（JSON Pointer）の文字を replacements の文字に置き換えた写し。 */
function replaced(document: Json, replacements: ReadonlyMap<string, string>): Json {
  const copy = (value: Json, path: string): Json => {
    const literal = replacements.get(path);
    if (literal !== undefined) return literal;
    if (Array.isArray(value)) return value.map((item, i) => copy(item, `${path}/${i}`));
    if (!isObject(value)) return value;
    // `__proto__` という名前のキーも、そのままのキーとして写す。
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copy(child as Json, `${path}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`)]));
  };
  return copy(document, "");
}

/** 文書 1 つの、分かれ道の文字の誤り。validator に通っている文書だけを渡す。 */
function checkDocument(validator: DocumentValidator, document: Json): Array<{ path: string; message: string }> {
  const places: Array<{ path: string; literals: string[] }> = [];
  forEachExpressionString(document, (value, path) => {
    const literals = branchLiterals(value);
    if (literals.length > 0) places.push({ path, literals });
  });
  const found = new Map<string, Array<{ path: string; message: string }>>();
  // どの場所も k 番目の文字に置き換えて 1 回で検査する（場所ごとに検査すると、大きな画面で遅い）。
  const rounds = Math.max(0, ...places.map((p) => p.literals.length));
  for (let k = 0; k < rounds; k++) {
    const round = new Map<string, string>();
    for (const { path, literals } of places) {
      const literal = literals[k];
      if (literal !== undefined) round.set(path, literal);
    }
    const problems = validator(replaced(document, round));
    for (const [path, literal] of round) {
      const here = problems.filter((p) => p.path === path);
      const first = here[0];
      if (first === undefined) continue;
      const allowed = here.find((p) => p.allowed !== undefined)?.allowed;
      const why = allowed === undefined ? `スキーマに合わない: ${first.message}` : `選べる値でない（使える値: ${allowed.join("・")}）`;
      const list = found.get(path) ?? [];
      list.push({ path, message: `式の分かれ道の '${literal}' は、${why}` });
      found.set(path, list);
    }
  }
  return places.flatMap(({ path }) => found.get(path) ?? []);
}

/** 画面・骨格・部品の束の、式の分かれ道に書いた、その場所に書けない文字を返す。 */
export function checkBranchValues(
  validators: ReleaseValidators,
  screens: ReadonlyArray<{ name: string; document: Json }>,
  apps: readonly NamedDocument[],
  libraries: readonly NamedDocument[],
): SchemaIssue[] {
  const run = (validator: DocumentValidator, screen: string, document: Json): SchemaIssue[] =>
    validator(document).length > 0 ? [] : checkDocument(validator, document).map((issue) => ({ screen, ...issue }));
  return [
    ...screens.flatMap((s) => run(validators.document, s.name, s.document)),
    ...apps.flatMap((a) => run(validators.app, documentLabel("app", a.name), a.document)),
    ...libraries.flatMap((l) => run(validators.componentLibrary, documentLabel("束", l.name), l.document)),
  ];
}
