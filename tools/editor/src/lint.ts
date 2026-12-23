// 画面ドキュメントの「スキーマには合うが、見た目が崩れやすい書き方」を見つける純粋な関数（#231）。React に触れない。
//
// 直すかは書く人が決めるので、保存は止めない（知らせに出すだけ）。今見るもの:
// - 余白の重なり: 左右の余白（padding）のある親の中の list・grid の template の根にも、左右の余白がある（行だけ字下げが深くなる）。
// - 反対の条件の出し入れ: column・row に、visible を反対の条件にした 2 つの子が並び、どちらかに transition がある
//   （消える側が動いている間は 2 つとも場所を取るので、下や横の部品がずれる。stack に重ねると大きさが変わらない）。
// - 大きさの決まらない画像・動画: image・video に height（または width）も aspectRatio も無い（その向きは 0 になる。仕様 13 節）。
// - 残りを取る子の transition: column・row の中で残りを分け合う子（spacer・scroll・list・grid・pager・主軸の fill）に
//   transition がある（Android だけ残りを取らず、一覧がスクロールしなくなる。仕様 8 節）。
// - 同じ向きのスクロールの入れ子: list・grid・pager を、同じ向きの scroll の中に置き、動く向きの大きさを数で決めていない
//   （大きさが決まらない。仕様 14 節）。
// - Android で動かない animation: animation のあるノードで、動かないキー（文字の色・大きさ・太さ・グラデーション）や、
//   fill を含む式で width・height を変えている（fill と数の切り替えは iOS だけ動く。仕様 8 節）。
// - 見切れる子: scroll の交わる向き（横なら高さ、縦なら幅）の固定の長さ（padding の内側）より、すぐ中の子の固定の長さが大きい
//   （子は縮まず、枠からはみ出した所が切られる。13 節）。式・テーマのトークンの長さは測れないので見ない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { ratioSizesHeight } from "./preview-style.ts";
import { isNode, nodeSlotsOf, rootOf } from "./tree.ts";

export interface LintWarning {
  /** 場所（`/body/children/0/template` のような JSON Pointer。ノード単体の JSON では body を付けない）。 */
  path: string;
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

export function lintDocument(document: Json): LintWarning[] {
  const root = rootOf(document);
  if (root === null) return [];
  const warnings: LintWarning[] = [];
  visit(root.node, root.form === "document" ? "/body" : "", { padded: false, parent: null, scrollAxes: [] }, 0, warnings);
  return warnings;
}

/** たどるときに上から渡すもの。 */
interface Context {
  /** 上のどこかに左右の余白があるか。 */
  padded: boolean;
  /** すぐ上のノードの type（根なら null）。 */
  parent: string | null;
  /** 上にある scroll の向き。 */
  scrollAxes: readonly Axis[];
}

type Axis = "vertical" | "horizontal";

function visit(node: JsonObject & { type: string }, pointer: string, context: Context, depth: number, out: LintWarning[]): void {
  if (depth > MAX_DEPTH) return;
  lintNode(node, pointer, context, out);
  const padded = context.padded || hasHorizontalPadding(node);
  const scrollAxes = node.type === "scroll" ? [...context.scrollAxes, axisOf(node, "vertical")] : context.scrollAxes;
  const inner: Context = { padded, parent: node.type, scrollAxes };
  if ((node.type === "list" || node.type === "grid") && padded && !isHorizontalList(node)) {
    const template = node.template;
    // 背景・枠のある行（カード）の内側の余白は、字下げではないので数えない。
    if (isNode(template) && hasHorizontalPadding(template) && !isCard(template)) {
      out.push({
        path: `${pointer}/template`,
        message: "外側と同じ左右の余白（padding）が、一覧の行にも付いています（行だけ字下げが深くなります）。どちらかを外せます",
      });
    }
  }
  const children = node.children;
  if (Array.isArray(children)) {
    if (node.type === "column" || node.type === "row") lintToggledSiblings(children, pointer, out);
    if (node.type === "scroll") lintClippedChildren(node, children, pointer, out);
    children.forEach((child, i) => {
      if (isNode(child)) visit(child, `${pointer}/children/${i}`, inner, depth + 1, out);
    });
  }
  for (const slot of nodeSlotsOf(node.type)) {
    const child = node[slot];
    // list・grid の template・スロットは、自分（list など）の中に置いたものとして見る。
    if (isNode(child)) visit(child, `${pointer}/${slot}`, inner, depth + 1, out);
  }
}

/** ノード 1 つで分かる注意。 */
function lintNode(node: JsonObject & { type: string }, pointer: string, context: Context, out: LintWarning[]): void {
  const props: JsonObject = isObject(node.props) ? node.props : {};
  const has = (key: string) => props[key] !== undefined && props[key] !== null;
  if (node.type === "image" || node.type === "video") {
    const missing = [!has("width") && !has("aspectRatio") ? "幅" : null, !has("height") && !has("aspectRatio") ? "高さ" : null].filter((v) => v !== null);
    if (missing.length > 0 && !hasStyleReference(props)) {
      out.push({
        path: pointer,
        message: `${node.type === "video" ? "動画" : "画像"}の${missing.join("と")}が決まっていないので、見えないことがあります。右の欄の「サイズ」で${missing.includes("高さ") ? "高さ" : "幅"}か縦横の比を決めてください`,
      });
    }
  }
  if (hasTransition(node) && (context.parent === "column" || context.parent === "row") && sharesRemainder(node, context.parent)) {
    out.push({
      path: pointer,
      message: "残りの場所を分け合う部品に transition が付いています。Android ではこの部品が残りを取らず、一覧ならスクロールしなくなります。transition は中身の側に付けます",
    });
  }
  const ownAxis = scrollingAxis(node);
  // 動く向きの大きさを数で決めていれば、外の scroll の中でも大きさが決まる。
  const fixedMain = ownAxis !== null && typeof props[ownAxis === "vertical" ? "height" : "width"] === "number";
  // 縦の scroll の中の縦の list・grid は、項目を全部並べて中身の高さになる（仕様 14.1 節。#755）ので知らせない。
  const flowsInVerticalScroll = ownAxis === "vertical" && (node.type === "list" || node.type === "grid");
  if (ownAxis !== null && !fixedMain && !flowsInVerticalScroll && context.scrollAxes.includes(ownAxis)) {
    out.push({
      path: pointer,
      message: `外の scroll と同じ向きに動く ${node.type} です。大きさが決まらず、OS で描き方が変わります。外の scroll を外すか、向きを変えます`,
    });
  }
  if (has("animation")) {
    const still = ["color", "fontSize", "fontWeight", "fontFamily", "letterSpacing", "lineHeight"].filter((key) => isExpression(props[key]));
    const gradient = isObject(props.background) && JSON.stringify(props.background).includes("${");
    // 数から数への変化は両方で動く。式の中に fill があるときだけ知らせる。
    const size = ["width", "height"].filter((key) => isExpression(props[key]) && String(props[key]).includes("fill"));
    if (still.length > 0 || gradient) {
      out.push({ path: pointer, message: `animation では ${[...still, ...(gradient ? ["background のグラデーション"] : [])].join("・")} の変化は Android で動かず、すぐ切り替わります（iOS だけ動きます）` });
    }
    if (size.length > 0) {
      out.push({ path: pointer, message: `${size.join("・")} を式で変えています。fill と数を切り替えると、Android では動かずにすぐ変わります。数から数への変化だけにします` });
    }
  }
}

/** column・row の中で、ほかの子を測った残りを分け合う子か（両レンダラの stretches と同じ大まかな判定）。 */
function sharesRemainder(node: JsonObject & { type: string }, parent: "column" | "row"): boolean {
  const props: JsonObject = isObject(node.props) ? node.props : {};
  const main = parent === "row" ? props.width : props.height;
  if (typeof main === "number") return false;
  if (node.type === "pager" && parent === "column" && ratioSizesHeight(props)) return false;
  if (["spacer", "scroll", "list", "grid", "pager", "swipeCards"].includes(node.type)) return true;
  return main === "fill";
}

/** 自分でスクロールする向き（list は axis、grid は縦、pager は横）。スクロールしないものは null。 */
function scrollingAxis(node: JsonObject & { type: string }): Axis | null {
  if (node.type === "list") return axisOf(node, "vertical");
  if (node.type === "grid") return "vertical";
  if (node.type === "pager") return "horizontal";
  return null;
}

function axisOf(node: JsonObject, fallback: Axis): Axis {
  const axis = isObject(node.props) ? node.props.axis : undefined;
  return axis === "horizontal" || axis === "vertical" ? axis : fallback;
}

function isExpression(value: Json | undefined): boolean {
  return typeof value === "string" && value.includes("${");
}

/** 名前付きのスタイル（`props.style`）を使っているか（中身はテーマにあるので、ここでは決めつけない）。 */
function hasStyleReference(props: JsonObject): boolean {
  return props.style !== undefined && props.style !== null;
}

function lintToggledSiblings(children: Json[], pointer: string, out: LintWarning[]): void {
  const conditions = children.map((child) => (isNode(child) ? condition(child.visible) : null));
  for (let j = 1; j < children.length; j++) {
    const b = children[j];
    const cb = conditions[j];
    if (!isNode(b) || cb === null || cb === undefined) continue;
    for (let i = 0; i < j; i++) {
      const a = children[i];
      const ca = conditions[i];
      if (!isNode(a) || ca === null || ca === undefined) continue;
      if (!opposite(ca, cb)) continue;
      if (!hasTransition(a) && !hasTransition(b)) continue;
      out.push({
        path: `${pointer}/children/${j}`,
        message: `children/${i} と反対の条件で出し入れしています。動いている間は 2 つとも場所を取るので、周りの部品がずれます（stack に重ねると大きさが変わりません）`,
      });
      break;
    }
  }
}

function lintClippedChildren(node: JsonObject, children: Json[], pointer: string, out: LintWarning[]): void {
  const props = isObject(node.props) ? node.props : {};
  // 向きが式・読めない値なら、どちらで比べるか分からないので見ない。
  if (props.axis !== undefined && props.axis !== null && props.axis !== "horizontal" && props.axis !== "vertical") return;
  const horizontal = props.axis === "horizontal";
  const key = horizontal ? "height" : "width";
  const frame = props[key];
  if (typeof frame !== "number") return;
  const inner = frame - paddingAcross(props.padding, horizontal);
  if (Number.isNaN(inner)) return;
  children.forEach((child, i) => {
    if (!isNode(child) || !isObject(child.props)) return;
    const size = child.props[key];
    if (typeof size !== "number" || size <= inner) return;
    const length = horizontal ? "高さ" : "幅";
    out.push({
      path: `${pointer}/children/${i}`,
      message: `${length} ${size} が、${horizontal ? "横" : "縦"}スクロールの枠の内側（${inner}）より大きいので、はみ出した所が見切れます。子を小さくするか、スクロールの${length}を広げられます`,
    });
  });
}

/** 交わる向き（横の scroll なら上下、縦なら左右）の余白の合計。読めない値（式・トークン）は NaN。 */
function paddingAcross(padding: Json | undefined, horizontal: boolean): number {
  if (padding === undefined || padding === null) return 0;
  const side = (value: Json | undefined): number => (value === undefined || value === null ? 0 : typeof value === "number" ? value : Number.NaN);
  if (typeof padding === "number") return padding * 2;
  if (!isObject(padding)) return Number.NaN;
  const [a, b, both]: readonly [string, string, string] = horizontal ? ["top", "bottom", "vertical"] : ["start", "end", "horizontal"];
  const pick = (edge: string) => (padding[edge] !== undefined && padding[edge] !== null ? side(padding[edge]) : side(padding[both]));
  return pick(a) + pick(b);
}

/** `visible` の式の中身（`${…}` の中）を、空白を除いて返す。式でなければ null。 */
function condition(visible: Json | undefined): string | null {
  if (typeof visible !== "string") return null;
  const match = /^\$\{([\s\S]*)\}$/.exec(visible.trim());
  const inner = match?.[1];
  // 式の長さの上限（評価と同じ 2048）を超える式は見ない（描く途中で同期に走るので、長い式で止めない。#510）。
  if (inner === undefined || inner.length > MAX_CONDITION_LENGTH) return null;
  return stripParens(inner.replace(/\s+/g, ""));
}

/** 見る `visible` の式の長さの上限（`sample.ts` の評価と同じ）。 */
const MAX_CONDITION_LENGTH = 2048;

/**
 * 外側の括弧を外す（`(a)` → `a`。`(a)&&(b)` のように外側でつながっていない括弧は外さない）。
 * 括弧の対応は 1 回の走査で取る（外すたびに読み直すと、括弧の数の 2 乗の時間がかかる。#510）。
 */
function stripParens(expression: string): string {
  const closing = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < expression.length; i++) {
    if (expression[i] === "(") open.push(i);
    else if (expression[i] === ")") {
      const start = open.pop();
      if (start !== undefined) closing.set(start, i);
    }
  }
  let start = 0;
  let end = expression.length - 1;
  while (start < end && expression[start] === "(" && closing.get(start) === end) {
    start++;
    end--;
  }
  return expression.slice(start, end + 1);
}

/** 一方がもう一方の否定（`!a` と `a`、`!(a)` と `a`）か。`!a && b` は `a && b` の否定ではない。 */
function opposite(a: string, b: string): boolean {
  return negated(a) === stripParens(b) || negated(b) === stripParens(a);
}

/** `!` の後ろ全体が 1 つの値（括弧でくくった式か、演算子を含まない値）なら、その中身。違えば null。 */
function negated(expression: string): string | null {
  if (!expression.startsWith("!") || expression.startsWith("!=")) return null;
  const rest = expression.slice(1);
  if (rest.startsWith("(")) {
    // 最初の `(` が最後の `)` で閉じていれば、外した中身が rest より短くなる。
    const inner = stripParens(rest);
    if (inner !== rest) return inner;
  }
  return /[&|?:<>=!+\-*/%,\s]/.test(rest) ? null : rest;
}

/** 背景・枠・影・すりガラスのある部品（内側の余白が字下げでなく、枠の中の余白になる）。 */
function isCard(node: JsonObject): boolean {
  const props = node.props;
  if (!isObject(props)) return false;
  return ["background", "border", "shadow", "material"].some((key) => props[key] !== undefined && props[key] !== null);
}

function hasTransition(node: JsonObject): boolean {
  return node.transition !== undefined && node.transition !== null;
}

function isHorizontalList(node: JsonObject): boolean {
  return isObject(node.props) && node.props.axis === "horizontal";
}

/** 左右（start・end）の余白があるか。式・テーマのトークン（`@spacing/…`）は、ありとみなす。 */
function hasHorizontalPadding(node: JsonObject): boolean {
  if (!isObject(node.props)) return false;
  const padding = node.props.padding;
  if (isObject(padding)) return [padding.start, padding.end, padding.horizontal].some(nonZero);
  return nonZero(padding);
}

function nonZero(value: Json | undefined): boolean {
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.trim() !== "" && value.trim() !== "0";
  return false;
}
