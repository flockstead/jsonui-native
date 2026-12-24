// HTML の取り込みの、画面の幅で列の数が変わるカードの並び。描いた幅の行ごとに積んだ形を、同じ幅の列に並べる折り返す row
// （wrap と minColumnWidth）に書き直す。純粋な関数（DOM に触らない）。
//
// - grid の repeat(auto-fit・auto-fill, minmax(160px, 1fr)) と、折り返す flex の伸びる子（flex: 1 1 160px）は、書いた最小の幅を使う。
// - メディアクエリで列の数を変える grid（スマートフォンは 1 列、768px からは 3 列）は、どの幅でも列の数が合う最小の幅があれば、それを使う。
import type { FigmaCounterAlign, FigmaNode } from "./layout-tree.ts";
import { isGrid } from "./html-grid.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { SNAPSHOT_WIDTH } from "./html-snapshot.ts";
import { innerWidth, px } from "./html-style.ts";

const EPSILON = 1.5;
/** 列が入るかの許し（1 列ごと。SduiFlowLayout.columnTolerance と同じ）。 */
const TOLERANCE = 0.25;
/** 列の数を描いた幅のまま保つ、スマートフォンの画面の幅。 */
const PHONES = [320, 430] as const;
/** 長さの上限（schema/sdui.schema.json の columnWidthValue の maximum）。 */
const MAX_LENGTH = 10000;
/** 合わせるメディアクエリの幅の上限（タブレットの縦まで。それより広い画面の列の数は見ない）。 */
const TABLET = 1024;

/** 幅 `width` に、`minimum` 以上の列をいくつ並べるか（SduiFlowLayout.columns と同じ）。 */
export function fittingColumns(width: number, gap: number, minimum: number): number {
  return Math.max(1, Math.floor((width + gap) / (minimum - TOLERANCE + gap)));
}

/**
 * どの幅でも列の数が合う最小の幅（px の整数）。描いた幅の中身の幅 `inner` と列の数 `count`、広い画面の列の数 `wider` から決める。
 * 中身の幅は画面の幅と同じだけ広がるとみなす。スマートフォンの幅では描いた列の数を保ち、広い画面でも合うものが無ければ null。
 */
export function minimumFor(inner: number, gap: number, count: number, wider: ReadonlyArray<{ width: number; count: number }>): number | null {
  const outside = SNAPSHOT_WIDTH - inner;
  const steps = wider.filter((step) => step.width <= TABLET);
  if (steps.every((step) => step.count <= count)) return null;
  const wanted = [...PHONES.map((width) => ({ width, count })), ...steps];
  // n 列がちょうど入る幅が上限。n + 1 列が入ってしまう幅より大きくする。
  const most = Math.floor(Math.min(...wanted.map((w) => (w.width - outside - gap * (w.count - 1)) / w.count)));
  return most >= 1 && wanted.every((w) => fittingColumns(w.width - outside, gap, most) === w.count) ? most : null;
}

/** 縦に積む枠が、最小の高さの中で中身を上下の真ん中・下に置いているか（html-limits.ts の holdHeight が書く）。 */
export function heldInMinimum(node: FigmaNode): boolean {
  return node.layoutMode === "VERTICAL" && node.minHeight !== undefined && (node.primaryAxisAlignItems ?? "MIN") !== "MIN";
}

/** 折り返した行の間。行の間（row-gap）が無ければ、子の上下の margin。 */
export function lineGap(box: SnapshotBox, children: readonly SnapshotBox[]): number {
  const gap = px(box.style["row-gap"]) ?? 0;
  if (gap > 0) return gap;
  const margin = (child: SnapshotBox, side: "top" | "bottom"): number => Math.max(0, px(child.style[`margin-${side}`]) ?? 0);
  return Math.min(...children.map((child) => margin(child, "top") + margin(child, "bottom")));
}

/** CSS に書いた、行の中の上下の揃え（align-items）。 */
export function itemAlign(box: SnapshotBox): FigmaCounterAlign {
  return ({ center: "CENTER", end: "MAX", "flex-end": "MAX" } as const)[box.style["align-items"] ?? ""] ?? "MIN";
}

/** 並びの子（描いた順）と、描いた列の数。行ごとの枠（取り込みが足したもの）は開く。ほかの物（すき間の枠など）が混じれば null。 */
function itemsOf(node: FigmaNode, boxOf: (node: FigmaNode) => SnapshotBox | undefined): { items: FigmaNode[]; count: number; aligns: Set<FigmaCounterAlign> } | null {
  const lines = node.layoutMode === "HORIZONTAL" ? [node] : (node.children ?? []).map((child) => (boxOf(child) === undefined && child.type === "FRAME" && child.layoutMode === "HORIZONTAL" ? child : null));
  const aligns = new Set<FigmaCounterAlign>();
  let count = 1;
  const items = lines.flatMap((line, i) => {
    if (line === null) return [(node.children ?? [])[i]!];
    const children = line.children ?? [];
    count = Math.max(count, children.length);
    if (children.length > 1) aligns.add(line.counterAxisAlignItems ?? "MIN");
    return children;
  });
  return items.length < 2 || items.some((item) => boxOf(item) === undefined) ? null : { items, count, aligns };
}

/** 書いた最小の幅か、メディアクエリから決めた最小の幅。`count` は描いた列の数。どちらも無ければ null。 */
function minimumOf(box: SnapshotBox, boxes: readonly SnapshotBox[], gap: number, count: number): number | null {
  const inner = innerWidth(box);
  if (isGrid(box)) {
    if (box.written?.minColumn !== undefined) return box.written.minColumn;
    return box.written?.columnsAt === undefined ? null : minimumFor(inner, gap, count, box.written.columnsAt);
  }
  if (!(box.style.display ?? "").endsWith("flex") || box.style["flex-wrap"] !== "wrap" || (box.style["flex-direction"] ?? "row") !== "row") return null;
  const least = boxes[0]?.written?.minColumn;
  if (least === undefined || boxes.some((b) => b.written?.minColumn !== least)) return null;
  return Math.max(least, ...boxes.map((b) => px(b.style["min-width"]) ?? 0));
}

/**
 * 画面の幅で列の数が変わる並びなら、`node` を同じ幅の列に並べる折り返す row（minColumnWidth）に書き直して true を返す。
 * 描いた幅での見た目が変わるもの（最後の行の子だけが広がった flex・2 列にまたがる子・列の数が合わないもの）は変えずに false。
 */
export function toColumns(node: FigmaNode, box: SnapshotBox, boxOf: (node: FigmaNode) => SnapshotBox | undefined): boolean {
  if (node.layoutSizingHorizontal !== "FILL" || node.overflowDirection === "HORIZONTAL" || node.layoutWrap === "WRAP") return false;
  const found = itemsOf(node, boxOf);
  if (found === null) return false;
  // 最小の高さの中で上下の真ん中・下に置いた並びは、折り返す row では上に寄ってしまうので変えない。
  if (heldInMinimum(node)) return false;
  const { items, count, aligns } = found;
  const boxes = items.map((item) => boxOf(item)!);
  const gap = Math.max(0, px(box.style["column-gap"]) ?? 0);
  const minimum = minimumOf(box, boxes, gap, count);
  // 読めない最小の幅（minmax(0px, 1fr) など。minColumnWidth は 1〜10000）は書かない。
  if (minimum === null || minimum < 1 || minimum > MAX_LENGTH) return false;
  const inner = innerWidth(box);
  const column = (inner - gap * (count - 1)) / count;
  if (boxes.some((b) => Math.abs(b.width - column) > EPSILON)) return false;
  // 少ない子は行を分け合う（auto-fit・flex）。auto-fill の空いた升は、描いた列の幅（上）が合わないのでここまで来ない。
  if (Math.min(fittingColumns(inner, gap, minimum), items.length) !== count) return false;
  // 行の間は描いたとおり（子の下の margin で空けた並びもある）。1 行に描いた並びは row-gap から決める。
  const lines = node.layoutMode === "VERTICAL" ? (node.itemSpacing ?? 0) : lineGap(box, boxes);
  node.layoutMode = "HORIZONTAL";
  node.layoutWrap = "WRAP";
  node.minColumnWidth = minimum;
  node.children = items;
  node.itemSpacing = gap;
  node.counterAxisSpacing = lines;
  node.primaryAxisAlignItems = "MIN";
  node.counterAxisAlignItems = aligns.size === 1 ? [...aligns][0]! : aligns.size === 0 ? itemAlign(box) : "MIN";
  for (const item of items) item.layoutSizingHorizontal = "FILL";
  return true;
}
