// 取得したデータ（まだ無い）しだいで真にも偽にもなる visible を見分ける。エディタは取得しないので、
// `${data.items.status != 'success' || length(data.items.value.items) > 0}` のような「届いた中身があれば出す」部品を、
// 値が無いことで隠さずに描くため。端末で決まる値（最近見た商品・カートの数・ログインなど、アプリが渡す `env.…`）も同じに扱う。React に触れない（Node のテストで確かめる）。

import type { Json } from "./json.ts";
import { evaluateParsed, MAX_DEPTH, parseExpression, pathText, segments, type ExpressionAst, type Scope } from "./sample.ts";
import { awaitsValue, SAMPLE_ITEM } from "./sample-data.ts";

type Ast = ExpressionAst;

/** 範囲（Scope）に付ける印。true なら、範囲に無い `env.…` は「無い」でなく「端末でないと分からない」とみなす（エディタのキャンバスだけが付ける）。 */
export const UNKNOWN_ENV = "$unknownEnv";

/** 式がまだ無い取得したデータ（`data.<名前>.value…`。見本の項目の中なら値の無い `item.…`、UNKNOWN_ENV の範囲なら値の無い `env.…` も）を読むか。 */
function readsPending(node: Ast, scope: Scope, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  const any = (...nodes: Ast[]) => nodes.some((child) => readsPending(child, scope, depth + 1));
  switch (node.kind) {
    case "lit":
    case "name":
      return false;
    case "member": {
      const path = pathText(node) ?? "";
      const name = /^data\.([A-Za-z_]\w*)\.value(?![\w$])/.exec(path)?.[1];
      if (name !== undefined && awaitsValue(name, scope)) return true;
      if (scope[SAMPLE_ITEM] === true && path.startsWith("item.") && evaluateParsed(node, scope) === null) return true;
      if (scope[UNKNOWN_ENV] === true && path.startsWith("env.") && evaluateParsed(node, scope) === null) return true;
      return any(node.target, ...(typeof node.key === "string" ? [] : [node.key]));
    }
    case "call":
      return any(...node.args);
    case "unary":
      return any(node.operand);
    case "binary":
      return any(node.left, node.right);
    case "cond":
      return any(node.test, node.then, node.else);
  }
}

/** 条件の値。まだ無いデータで決まるなら null（分からない）。`&&`・`||`・`!`・`? :` は、分かる側だけで決まるならその値にする。 */
function decide(node: Ast, scope: Scope, depth = 0): boolean | null {
  if (depth > MAX_DEPTH) return null;
  const of = (child: Ast) => decide(child, scope, depth + 1);
  if (node.kind === "unary" && node.op === "!") {
    const value = of(node.operand);
    return value === null ? null : !value;
  }
  if (node.kind === "binary" && (node.op === "&&" || node.op === "||")) {
    // その値が片方にあれば、もう片方を見ずに決まる値（&& は偽、|| は真）。
    const settles = node.op === "||";
    const [left, right] = [of(node.left), of(node.right)];
    if (left === settles || right === settles) return settles;
    return left === null || right === null ? null : !settles;
  }
  if (node.kind === "cond") {
    const test = of(node.test);
    if (test !== null) return of(test ? node.then : node.else);
    const [then, otherwise] = [of(node.then), of(node.else)];
    return then === otherwise ? then : null;
  }
  if (readsPending(node, scope)) return null;
  const value = evaluateParsed(node, scope);
  return value !== null && value !== false;
}

/** visible が、まだ無い取得したデータしだいで決まるか（式 1 つで書いたものだけ。分かる所だけで真・偽が決まるなら false）。 */
export function dependsOnPendingData(visible: Json | undefined, scope: Scope): boolean {
  if (typeof visible !== "string" || !visible.includes("${")) return false;
  const parts = segments(visible);
  const [only] = parts;
  if (parts.length !== 1 || only?.kind !== "expression") return false;
  const ast = parseExpression(only.source);
  return ast !== null && decide(ast, scope) === null;
}
