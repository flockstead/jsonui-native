// 縦横比を padding で作る枠（height: 0; padding-bottom: 125%）の前処理（純粋な関数。DOM に触らない）。
// 画像を入れる枠の高さを padding だけで決め、中身（img）は高さ 0 の中身の欄からはみ出して padding の上に描かれる。
// 取り込みは padding を余白として写し、中身をその上に積むので、画像の下に同じ高さの空きが付き、入れ子の枠ごとに高さが 2 倍、3 倍に伸びていた。
// 中身の欄の高さがほぼ 0 で、上下の padding が枠の高さを決めている枠の、流れの子は、描いた位置に重ねる（absolute にする）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { px } from "./html-style.ts";

/** 中身の欄の高さが 0 とみなす上限（px）。 */
const SLACK = 1.5;
/** 木をたどる深さの上限。 */
const MAX_DEPTH = 512;

/**
 * 子が描いた高さ。高さ 0 の流れの子（画像を包むリンクなど）は、中ではみ出して描いた子孫の下の端までを高さとみなす
 * （高さ 0 の a の中の img が padding の上に描かれる形）。
 */
const drawnHeight = (box: SnapshotBox, depth = 0): number => {
  if (box.style.display === "none" || box.style.visibility === "hidden" || box.width <= 0) return 0;
  if (box.height > SLACK || depth > 8) return box.height;
  let bottom = box.height;
  for (const child of box.children) {
    const h = drawnHeight(child, depth + 1);
    if (h > SLACK) bottom = Math.max(bottom, child.y + h - box.y);
  }
  return bottom;
};
const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed";

/** 上下の padding だけで高さを決め、流れの子がはみ出している枠か。 */
export function paddingSized(box: SnapshotBox): boolean {
  const padding = (px(box.style["padding-top"]) ?? 0) + (px(box.style["padding-bottom"]) ?? 0);
  const border = (px(box.style["border-top-width"]) ?? 0) + (px(box.style["border-bottom-width"]) ?? 0);
  if (padding <= SLACK || box.height - padding - border > SLACK) return false;
  const flow = box.children.filter((c) => inFlow(c) && drawnHeight(c) > 0);
  return flow.length > 0 && flow.some((c) => drawnHeight(c) > SLACK);
}

const clips = (box: SnapshotBox): boolean => ["hidden", "clip"].some((v) => box.style["overflow-x"] === v || box.style["overflow-y"] === v);

/** 下の端 bottom より下へはみ出した箱（と子孫）の高さを bottom までに詰める（変わらなければ同じ箱）。 */
function clampBottom(box: SnapshotBox, bottom: number, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.y >= bottom) return box;
  const height = Math.min(box.height, bottom - box.y);
  let changed = height < box.height - SLACK;
  const children = box.children.map((child) => {
    const next = clampBottom(child, bottom, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  if (!changed) return box;
  return { ...box, height, children };
}

function visit(box: SnapshotBox, depth: number, clipped: boolean): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  const inner = clipped || clips(box);
  let children = box.children.map((child) => {
    const next = visit(child, depth + 1, inner);
    if (next !== child) changed = true;
    return next;
  });
  if (!paddingSized({ ...box, children })) return changed ? { ...box, children } : box;
  children = children.map((c) => (inFlow(c) ? { ...c, style: { ...c.style, position: "absolute" } } : c));
  // 子を外へ出すので、枠は位置指定の箱にする（子を枠に対して置く）。
  const position = box.style.position === undefined || box.style.position === "static" ? "relative" : box.style.position;
  // 外の枠が切り取るなら、枠の下へはみ出した中身（縦横比の枠より高い画像）は見えていない。sdui-json-native の枠ははみ出しを切らないので、
  // 中身の高さを枠の下の端までに詰める（詰めないと、次の段の上に画像が重なる）。
  if (clipped || clips(box)) children = children.map((c) => clampBottom(c, box.y + box.height, depth + 1));
  return { ...box, style: { ...box.style, position }, children };
}

/** 縦横比を padding で作る枠の流れの子を、描いた位置に重ねる木を返す（変わらなければ同じ箱）。 */
export function overlayPaddedContent(root: SnapshotBox): SnapshotBox {
  return visit(root, 0, false);
}
