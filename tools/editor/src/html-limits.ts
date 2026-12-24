// HTML の取り込みの後始末：描いた幅（390）だけで決めた大きさを、CSS の大きさの上下限・伸び方・折り返しに合わせて書き直す。
// 取り込みは描いた 1 つの幅から大きさを決めるので、幅の違う端末では、上限で止まった箱・最小の高さの節・等分の列・折り返す並びが
// ブラウザと違う形になる。描いた幅での見た目は変えずに、大きさの上下限（minWidth・maxWidth・minHeight）・残りを取る幅・折り返す row・
// 入るほうを選ぶ並び（firstFit）に置き換える。純粋な関数（DOM に触らない）。
import type { FigmaCounterAlign, FigmaNode, FigmaPrimaryAlign } from "./layout-tree.ts";
import { edgeLinesOf } from "./html-edges.ts";
import { heldInMinimum, itemAlign, lineGap, toColumns } from "./html-columns.ts";
import { fillsInside, mainAlign, singleLine } from "./html-geometry.ts";
import type { JsonObject } from "./json.ts";
import { centeredByMargins, fitsOneLine, heldByMax, heldByMin } from "./html-min-size.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, cssGap, innerWidth, px } from "./html-style.ts";

export interface LimitContext {
  /** 写したノードのもとの箱（取り込みが足した枠には無い）。 */
  boxOf: (node: FigmaNode) => SnapshotBox | undefined;
  /** 変換した後のノードに足す手直し。 */
  later: (node: FigmaNode, change: (out: Record<string, unknown>) => void) => void;
}

/** 位置・幅の比べの許し（px）。 */
const EPSILON = 1.5;
/** 折り返す並びにするのに要る空き（中身の幅に対する割合）。 */
const TIGHT = 0.05;
/** 長さの上限（schema/sdui.schema.json の lengthValue の maximum）。 */
const MAX_LENGTH = 10000;
/** 並びを 2 通り書く（firstFit）とき、1 通りのノードの数の上限。長い中身を 2 度書かない。 */
const MAX_CHOICE_NODES = 16;

/**
 * 木の全部の枠に、下の規則を上から順に当てる。`root` の幅は、描いた幅に決めたものか幅いっぱいなら決まっている（中身なりなら決まらない）。
 * 幅の決まらない枠（中身なり）の中では、残りを取る幅・折り返しは書けないので、最小の大きさだけを写す。
 */
export function applyLimits(root: FigmaNode, context: LimitContext): void {
  visit(root, root.layoutSizingHorizontal !== "HUG", true, context);
}

/** `stacked` は、横並びの直接の子でないか。firstFit は親の残りを分け合わないので、横並びの子の並びは 2 通りにしない（1 つ目が幅を全部取る）。 */
function visit(node: FigmaNode, definite: boolean, stacked: boolean, context: LimitContext): void {
  const box = context.boxOf(node);
  if (box !== undefined) holdMinimum(node, box);
  const columns = definite && box !== undefined && toColumns(node, box, context.boxOf);
  if (definite && !columns) {
    if (node.layoutMode === "VERTICAL") for (const child of node.children ?? []) capWidth(child, context.boxOf(child));
    if (node.layoutMode === "HORIZONTAL" && box !== undefined) {
      shareGrowing(node, box, context);
      wrapRow(node, box, stacked, context);
    }
    if (node.layoutMode === "VERTICAL" && box !== undefined) unstackRow(node, box, stacked, context);
  }
  for (const child of node.children ?? []) visit(child, child.layoutSizingHorizontal === "FIXED" || (definite && child.layoutSizingHorizontal === "FILL"), node.layoutMode !== "HORIZONTAL", context);
}

// ---- 幅の上限（max-width）----

/**
 * 幅の上限で決まった子は、残りを取る幅と上限で書く。描いた幅に決めると、上限より狭い端末ではみ出す。
 */
function capWidth(child: FigmaNode, box: SnapshotBox | undefined): void {
  if (box === undefined || (child.type !== "FRAME" && child.type !== "TEXT") || child.layoutSizingHorizontal === "FILL" || !heldByMax(box)) return;
  child.layoutSizingHorizontal = "FILL";
  child.maxWidth = box.width;
}

/**
 * 縦に積む枠 `parent` の子 `box`（変換した `node`）が、幅の上限で決まり、左右の同じ空き（margin: 0 auto）で真ん中に置いた箱なら、真ん中に置く節。
 * `loose` は、枠の揃えが真ん中でない（ほかに左に寄せた子がある）か。そのときは幅いっぱいの枠で包んで真ん中に置く。当たらなければ null。
 * 描いた幅では親いっぱいの箱（{@link centeredLimit}）なら、`node` に上限を書き足す。
 */
export function centerHeld(box: SnapshotBox, node: FigmaNode, parent: SnapshotBox, loose: boolean): FigmaNode | null {
  const room = centeredLimit(box);
  if (room !== undefined && (node.type === "FRAME" || node.type === "TEXT") && node.layoutSizingHorizontal === "FILL") {
    node.maxWidth = room;
    return loose ? centered(box, node, innerWidth(parent)) : node;
  }
  if ((node.type !== "FRAME" && node.type !== "TEXT") || !centeredByMargins(box, innerWidth(parent))) return null;
  if (node.layoutSizingHorizontal !== "FILL") {
    node.layoutSizingHorizontal = "FIXED";
    node.width = box.width;
  }
  if (!loose) return node;
  return centered(box, node, innerWidth(parent));
}

function centered(box: SnapshotBox, node: FigmaNode, width: number): FigmaNode {
  return { type: "FRAME", name: `${box.name} の左右の余白`, width, height: box.height, layoutMode: "VERTICAL", counterAxisAlignItems: "CENTER", layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", children: [node] };
}

/**
 * 描いた幅では親いっぱいだが、広い端末では上限で止まり真ん中に置かれる箱（max-width: 600px; margin: 0 auto）の、上限（余白・枠線を含む）。
 * 左右の margin が auto かは、CSS に書いた値（`written`）で見る。読んでいなければ分からないので、今までどおり広がる。
 */
export function centeredLimit(box: SnapshotBox): number | undefined {
  const limit = box.written?.centerLimit;
  return limit !== undefined && limit <= MAX_LENGTH && limit > box.width + EPSILON ? limit : undefined;
}

/** 縦に積む枠の左右の揃え。子がみな枠いっぱいで（揃えが見えない）、広い端末で真ん中に置かれる子があれば、真ん中に揃える。 */
export function limitedCross(boxes: readonly SnapshotBox[], parent: SnapshotBox, drawn: FigmaCounterAlign): FigmaCounterAlign {
  if (drawn !== "MIN" || !boxes.some((b) => centeredLimit(b) !== undefined)) return drawn;
  return boxes.every((b) => b.width >= innerWidth(parent) - EPSILON) ? "CENTER" : drawn;
}

// ---- 最小の大きさ（min-width・min-height）----

/** 中身を置く向きの前後の空き（取り込みが余白に含めたもの）から、最小の大きさの中での揃えを決める。どれとも言えなければ null。 */
function slackAlign(before: number, after: number): "MIN" | "CENTER" | "MAX" | null {
  if (before + after < EPSILON) return "MIN";
  if (Math.abs(before - after) <= 2) return "CENTER";
  if (before < EPSILON) return "MIN";
  return after < EPSILON ? "MAX" : null;
}

/**
 * 最小の大きさで決まった枠は、中身なりと下限で書く。中身より高い分を余白・決めた高さで書くと、狭い端末で文字の行が増えたときに
 * 余白が残って伸びすぎる・決めた高さからはみ出す。
 */
function holdMinimum(node: FigmaNode, box: SnapshotBox): void {
  if (node.type !== "FRAME" || (node.layoutMode !== "VERTICAL" && node.layoutMode !== "HORIZONTAL") || (node.children ?? []).length === 0) return;
  const held = heldByMin(box);
  if (held.height) holdHeight(node, box);
  if (held.width) holdWidth(node, box);
}

function holdHeight(node: FigmaNode, box: SnapshotBox): void {
  const main = node.layoutMode === "VERTICAL";
  // 折り返す並びは、余った高さの中で行を真ん中・下に置けない（上から並べる）ので、描いた余白のままにする。
  if (!main && box.style["flex-wrap"] === "wrap") return;
  // 上・下の辺だけの線は枠の外の divider（html-edges.ts）なので、下限にも余白にも数えない。
  const edges = edgeLinesOf(box.style);
  const lines = (edges?.top?.width ?? 0) + (edges?.bottom?.width ?? 0);
  if (node.layoutSizingVertical === "FIXED") {
    // 1 行の文字の札：揃えは札の揃えのまま。
    if (!main || lines > 0 || (node.children ?? []).length !== 1 || node.children![0]!.type !== "TEXT" || (node.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_")) return;
    node.layoutSizingVertical = "HUG";
    node.minHeight = box.height;
    return;
  }
  if (node.layoutSizingVertical !== "HUG") return;
  const top = (px(box.style["padding-top"]) ?? 0) + (edges === null ? border(box.style, "top") : 0);
  const bottom = (px(box.style["padding-bottom"]) ?? 0) + (edges === null ? border(box.style, "bottom") : 0);
  const before = (node.paddingTop ?? 0) - top;
  const after = (node.paddingBottom ?? 0) - bottom;
  if (before + after < EPSILON) return;
  const align = slackAlign(before, after);
  const own = main ? (node.primaryAxisAlignItems ?? "MIN") : (node.counterAxisAlignItems ?? "MIN");
  if (own.startsWith("SPACE_") || own === "BASELINE") return;
  if (align === "CENTER" || align === "MAX") {
    node.paddingTop = top;
    node.paddingBottom = bottom;
    if (main) node.primaryAxisAlignItems = align;
    // 横並びは、子どうしも同じ揃えになる。高さの違う子を別の揃えで並べていれば変えない。
    else if (own === align || sameHeights(node)) node.counterAxisAlignItems = align;
    else {
      node.paddingTop = top + before;
      node.paddingBottom = bottom + after;
      return;
    }
  } else {
    // 上に寄せた中身（見出しの margin で少し下がったものも）は、上の余白はそのまま、下の空きだけを下限に任せる。
    // 横並びで揃えが上でないものは、下限の中でその揃えの位置へ動いてしまうので変えない。
    if (after < EPSILON || (!main && own !== "MIN")) return;
    node.paddingBottom = bottom;
    if (main && own !== "MIN") node.primaryAxisAlignItems = "MIN";
  }
  node.minHeight = box.height - lines;
}

function sameHeights(node: FigmaNode): boolean {
  const heights = (node.children ?? []).map((k) => k.height);
  return heights.every((h) => Math.abs(h - heights[0]!) <= EPSILON);
}

function holdWidth(node: FigmaNode, box: SnapshotBox): void {
  if (node.layoutSizingHorizontal !== "FIXED") return;
  const children = node.children ?? [];
  // 中に幅いっぱいの子があると、中身なりにした枠が親の幅まで広がる。1 行の文字だけの札（ボタン・数字の札）に限る。
  if (children.length !== 1 || children[0]!.type !== "TEXT" || node.layoutMode !== "VERTICAL") return;
  const text = children[0]!;
  if ((!singleLine(text, true) && !fitsOneLine(text.characters ?? "", box.style, innerWidth(box))) || (text.layoutSizingHorizontal === "FILL" && text.maxLines !== undefined)) return;
  text.layoutSizingHorizontal = "HUG";
  node.layoutSizingHorizontal = "HUG";
  node.minWidth = box.width;
}

// ---- 伸びる子（flex-grow）・折り返し（flex-wrap）----

function isRow(box: SnapshotBox): boolean {
  const display = box.style.display ?? "";
  return (display === "flex" || display === "inline-flex") && !(box.style["flex-direction"] ?? "row").startsWith("column");
}

/**
 * どの子も伸びて（flex-grow が 0 でない）、または割合の幅（calc(50% - 4px)）で行をちょうど埋めて、同じ幅に描いた横並びは、等分に残りを
 * 取る幅にする。描いた幅に決めると、狭い端末ではみ出し、広い端末では右が空く。
 */
function shareGrowing(node: FigmaNode, box: SnapshotBox, context: LimitContext): void {
  if (!isRow(box) || node.layoutWrap === "WRAP" || node.overflowDirection === "HORIZONTAL") return;
  const children = node.children ?? [];
  const boxes = children.map((k) => context.boxOf(k));
  if (children.length < 2 || boxes.some((b) => b === undefined)) return;
  const widths = boxes.map((b) => b!.width);
  if (widths.some((w) => Math.abs(w - widths[0]!) > EPSILON)) return;
  const grows = boxes.every((b) => (Number.parseFloat(b!.style["flex-grow"] ?? "0") || 0) > 0);
  const used = widths.reduce((n, w) => n + w, 0) + (node.itemSpacing ?? 0) * (widths.length - 1);
  // 上限（max-width）で止まった・伸び切らない（flex-grow: 0.1）子は、行に余りがある。
  if ((!grows && !boxes.every((b) => b!.written?.width === "ratio")) || Math.abs(innerWidth(box) - used) > EPSILON * 2) return;
  // 両端に配った並びは、残りを取る子があると間が空かないので、描いた間を書く。
  if ((node.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_")) node.primaryAxisAlignItems = "MIN";
  for (const child of children) child.layoutSizingHorizontal = "FILL";
}

/**
 * 折り返す横並び（flex-wrap: wrap）が、描いた幅では 1 行に収まっていたもの。
 * - 書き始め・真ん中・終わりに寄せる並びは、折り返す row にする（狭い端末・大きい字で次の行に送られる。寄せ方は lineAlignment）
 * - 両端に配る並びは、折り返す row では書けないので、入ればその並び、入らなければ折り返す row を選ぶ（firstFit）
 */
function wrapRow(node: FigmaNode, box: SnapshotBox, stacked: boolean, context: LimitContext): void {
  if (!isRow(box) || box.style["flex-wrap"] !== "wrap" || node.layoutWrap === "WRAP" || node.overflowDirection === "HORIZONTAL") return;
  if (node.layoutSizingHorizontal !== "FILL") return;
  const children = node.children ?? [];
  if (children.length < 2 || children.some((k) => k.layoutSizingHorizontal === "FILL" || context.boxOf(k) === undefined || fillsInside(k).length > 0)) return;
  // 描いた幅にほとんど空きの無い並びは、端末の字が少し広いだけで折り返すので、今までどおり字を縮めて 1 行に収める。
  const boxes = children.map((k) => context.boxOf(k)!);
  const used = boxes.reduce((n, b) => n + b.width, 0) + cssGap(box) * (boxes.length - 1);
  if (innerWidth(box) - used < innerWidth(box) * TIGHT) return;
  const lines = lineGap(box, boxes);
  // 2 つ目の子を margin-left: auto で端へ寄せた並び（見出しとタブ）は、描いた間（列の間より広い）で行をちょうど埋める。両端に配るのと同じ。
  const drawn = node.itemSpacing ?? 0;
  if (children.length === 2 && (node.primaryAxisAlignItems ?? "MIN") === "MIN" && drawn > cssGap(box) + EPSILON && Math.abs(innerWidth(box) - boxes[0]!.width - boxes[1]!.width - drawn) <= EPSILON) node.primaryAxisAlignItems = "SPACE_BETWEEN";
  const align = node.primaryAxisAlignItems ?? "MIN";
  if (!align.startsWith("SPACE_")) {
    if (align !== "MIN" || mainAlign(box.style["justify-content"]) === "MIN") toLines(node, align, lines);
    return;
  }
  if (!stacked || align !== "SPACE_BETWEEN" || children.some((k) => !plain(k)) || children.reduce((n, k) => n + size(k), 1) > MAX_CHOICE_NODES) return;
  const gap = Math.max(0, px(box.style["column-gap"]) ?? 0);
  context.later(node, (out) => chooseFitting(out, gap, lines));
}

/** 折り返す row にし、行を `align` に寄せる（変換が lineAlignment で書く）。 */
export function toLines(node: FigmaNode, align: FigmaPrimaryAlign, lines: number): void {
  node.layoutMode = "HORIZONTAL";
  node.layoutWrap = "WRAP";
  node.primaryAxisAlignItems = align;
  node.counterAxisSpacing = lines;
}

/**
 * 両端に配る・真ん中に寄せる折り返す横並び（flex-wrap: wrap）が、描いた幅では 1 つずつ別の行になって縦に積んだもの（見出しと「すべて見る」）。
 * 広い端末では 1 行に並ぶので、真ん中に寄せるものは行を真ん中に寄せる折り返す row に、両端に配るものは「1 行に入れば横並び、入らなければ
 * 描いたままの縦積み」の firstFit にする。
 */
function unstackRow(node: FigmaNode, box: SnapshotBox, stacked: boolean, context: LimitContext): void {
  if (!isRow(box) || box.style["flex-wrap"] !== "wrap" || node.layoutSizingHorizontal !== "FILL" || node.overflowDirection === "HORIZONTAL") return;
  const align = mainAlign(box.style["justify-content"]);
  const children = node.children ?? [];
  if ((align !== "SPACE_BETWEEN" && align !== "CENTER") || children.length < 2) return;
  // 幅いっぱいの子（割合の幅・長い文章）は、広い端末でも 1 行を占めることが多い。
  if (children.some((k) => k.layoutSizingHorizontal === "FILL" || context.boxOf(k) === undefined || fillsInside(k).length > 0)) return;
  const across = itemAlign(box);
  if (align === "CENTER") {
    if (heldInMinimum(node)) return;
    const lines = node.itemSpacing ?? 0;
    node.itemSpacing = Math.max(0, px(box.style["column-gap"]) ?? 0);
    node.counterAxisAlignItems = across;
    toLines(node, "CENTER", lines);
    return;
  }
  if (!stacked || children.some((k) => !plain(k))) return;
  if (children.reduce((n, k) => n + size(k), 1) > MAX_CHOICE_NODES) return;
  const gap = Math.max(0, px(box.style["column-gap"]) ?? 0);
  context.later(node, (out) => {
    if (out.type !== "column" || !Array.isArray(out.children) || out.children.length !== children.length || !still(out as JsonObject)) return;
    const { spacing: _, alignment: __, ...rest } = (out.props ?? {}) as JsonObject;
    const items = structuredClone(out.children) as JsonObject[];
    const spacer = (minLength: number): JsonObject => (minLength > 0 ? { type: "spacer", props: { minLength } } : { type: "spacer" });
    const spread = items.flatMap((c, i) => (i === 0 ? [c] : [spacer(gap), c]));
    choose(out, { ...out, type: "row", props: { ...rest, ...(across === "CENTER" ? {} : { alignment: across === "MAX" ? "end" : "start" }) }, children: spread } as JsonObject, { ...out } as JsonObject);
  });
}

/** 2 度書いてよいか（文字・画像・枠だけ。入力欄・動画などの状態を持つ部品は書かない）。変換の後の手直しで部品になる枠は {@link still} で見る。 */
function plain(node: FigmaNode): boolean {
  return ["FRAME", "TEXT", "RECTANGLE", "ELLIPSE", "VECTOR"].includes(node.type) && (node.children ?? []).every(plain);
}

function size(node: FigmaNode): number {
  return (node.children ?? []).reduce((n, k) => n + size(k), 1);
}

/** 変換した row を、「入ればそのまま・入らなければ折り返す row」の firstFit にする。 */
function chooseFitting(out: Record<string, unknown>, gap: number, lines: number): void {
  if (out.type !== "row" || !Array.isArray(out.children) || !still(out as JsonObject)) return;
  const row = { ...out } as JsonObject;
  const props = { ...((out.props ?? {}) as JsonObject) };
  const isSpacer = (c: unknown): boolean => c !== null && typeof c === "object" && (c as JsonObject).type === "spacer";
  const given = out.children as JsonObject[];
  const items = given.filter((c) => !isSpacer(c));
  if (gap > 0) row.children = given.map((c) => (isSpacer(c) ? { type: "spacer", props: { minLength: gap } } : c));
  const wrapped: JsonObject = { ...row, props: { ...props, wrap: true, ...(gap > 0 ? { spacing: gap } : {}), ...(lines > 0 ? { lineSpacing: lines } : {}) }, children: structuredClone(items) };
  choose(out, row, wrapped);
}

/** 2 度書いてよい部品だけか（変換した後の形。入力欄は枠から変わるので、変換の前には見分けられない）。 */
const STILL: ReadonlySet<unknown> = new Set(["column", "row", "stack", "spacer", "text", "image", "icon", "divider", "firstFit"]);
function still(node: JsonObject): boolean {
  return STILL.has(node.type) && ((node.children ?? []) as JsonObject[]).every(still);
}

/** `out` を、`first` が入ればそれ、入らなければ `second` の firstFit にする。出す条件は firstFit に移す。 */
function choose(out: Record<string, unknown>, first: JsonObject, second: JsonObject): void {
  // どちらも幅いっぱいの並びだったもの（重ねた層では、幅を後で外の枠に書く）。地の色が中身の幅まで縮まないように書く。
  for (const one of [first, second]) one.props = { ...((one.props ?? {}) as JsonObject), width: "fill" };
  const visible = first.visible;
  delete first.visible;
  delete second.visible;
  for (const key of Object.keys(out)) delete out[key];
  Object.assign(out, { type: "firstFit", ...(visible === undefined ? {} : { visible }), children: [first, second] });
}
