// absolute で横 1 列に並べた札を、流れの横並びとして読む前処理（純粋な関数。DOM に触らない）。
// Flickity などのカルーセルは、札をみな absolute にして translate で横へずらして並べる。取り込みは absolute の札を 1 枚ずつ
// 枠の上に重ねるので、窓の外の札まで同じ枠に重なり、札どうしが重なって崩れていた。札がみな移動だけの transform を持つ absolute で、
// 上の端と高さがそろい、左から重ならずに並ぶなら、札を流れに戻し、枠を横の flex にする（はみ出す分は今までどおり横の scroll になる）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { translation } from "./html-cancel-shift.ts";

/** 位置・大きさがそろっているとみなす差（px）。 */
const SLACK = 2;
/** 札の間に許す隙間（px）。 */
const MAX_GAP = 64;
/** 木をたどる深さの上限。 */
const MAX_DEPTH = 512;

const shown = (box: SnapshotBox): boolean => box.style.display !== "none" && box.style.visibility !== "hidden" && box.width > 0 && box.height > 0;

/** 札の並び（左から順）として読めるか。 */
function absoluteRow(box: SnapshotBox): boolean {
  const kids = box.children.filter(shown);
  if (kids.length < 2 || kids.length !== box.children.length) return false;
  if (!kids.every((k) => k.style.position === "absolute" && translation(k.style.transform) !== null)) return false;
  const first = kids[0]!;
  if (!kids.every((k) => Math.abs(k.y - first.y) <= SLACK && Math.abs(k.height - first.height) <= SLACK)) return false;
  for (let i = 1; i < kids.length; i++) {
    const gap = kids[i]!.x - (kids[i - 1]!.x + kids[i - 1]!.width);
    if (gap < -SLACK || gap > MAX_GAP) return false;
  }
  // 窓の外まで並ぶこと（枠の中に収まる absolute の並びは、重ねて置いた飾りのことがある）。
  const last = kids[kids.length - 1]!;
  return last.x + last.width > box.x + box.width + SLACK;
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  let children = box.children.map((child) => {
    const next = visit(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  if (!absoluteRow({ ...box, children })) return changed ? { ...box, children } : box;
  children = children.map((k) => {
    const { position: _p, transform: _t, ...style } = k.style;
    return { ...k, style };
  });
  const gap = children.length > 1 ? Math.max(0, children[1]!.x - (children[0]!.x + children[0]!.width)) : 0;
  return { ...box, style: { ...box.style, display: "flex", "flex-direction": "row", "column-gap": `${gap}px` }, children };
}

/** absolute で横 1 列に並べた札を、流れの横並びに戻した木を返す（変わらなければ同じ箱）。 */
export function flowAbsoluteRows(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
