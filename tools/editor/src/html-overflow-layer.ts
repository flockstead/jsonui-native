// HTML の取り込み（#343）の前処理（純粋な関数、DOM に触らない）。z-index を持つ流れの子（sticky のヘッダーの帯）の中の absolute の要素が、
// 帯の下へはみ出して後ろの兄弟（ヒーローの写真）の上に描かれる形を、親の上の層に移す。
// CSS では z-index の付いた帯が後ろの兄弟より手前に描かれるので、はみ出した白い丸いヘッダーは写真の上に乗る。取り込みは子を順に積むので、
// はみ出した部分が後ろの兄弟に隠れていた。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { zIndexOf as zOf } from "./html-z-order.ts";

/** はみ出しとみなす長さ（px）。 */
const OVERHANG = 8;
const MAX_DEPTH = 512;

const positioned = (box: SnapshotBox): boolean => box.style.position !== undefined && box.style.position !== "static";
const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed";
const clips = (box: SnapshotBox): boolean => [box.style["overflow-x"], box.style["overflow-y"]].some((v) => v !== undefined && v !== "visible");

/**
 * 親の流れの子 C が position と正の z-index を持ち、C の中の absolute の要素（切る枠・fixed をまたがない）が C の下の端から下へはみ出して、
 * C より後ろの流れの兄弟（C より小さい z-index）に重なるなら、その要素を C のすぐ後ろの子に移し、z-index を C のものにする
 * （CSS では C の重ねの中で描くので、親の層では C と同じ前後になる。層の前後は取り込みが z-index の順に決める）。入力は変えない。
 */
export function liftOverhangs(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  const children: SnapshotBox[] = [];
  box.children.forEach((child, i) => {
    let next = visit(child, depth + 1);
    if (next !== child) changed = true;
    children.push(next);
    if (!inFlow(child) || !positioned(child) || zOf(child) <= 0) return;
    const later = box.children.slice(i + 1).filter((s) => inFlow(s) && zOf(s) < zOf(child) && s.height > 0);
    const bottom = child.y + child.height;
    const overhangs = (a: SnapshotBox): boolean =>
      a.style.position === "absolute" && a.width > 0 && a.height > 0 && a.y + a.height > bottom + OVERHANG && later.some((s) => a.y < s.y + s.height && a.y + a.height > s.y);
    const taken: SnapshotBox[] = [];
    next = take(next, overhangs, taken, depth + 1);
    if (taken.length > 0) {
      changed = true;
      children[children.length - 1] = next;
      // 移した要素は帯（C）の重ねの中で描かれるので、C のすぐ後ろに置き、C の z-index で前後を決める（自分の z-index は C の中だけの順）。
      children.push(...taken.map((t) => ({ ...t, style: { ...t.style, "z-index": String(zOf(child)) } })));
    }
  });
  return changed ? { ...box, children } : box;
}

/** `box` の子孫から `pick` に当たる absolute の要素を外して `out` に集める（切る枠・fixed の中は見ない）。 */
function take(box: SnapshotBox, pick: (a: SnapshotBox) => boolean, out: SnapshotBox[], depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || clips(box)) return box;
  let changed = false;
  const children: SnapshotBox[] = [];
  for (const child of box.children) {
    if (child.style.position === "fixed") {
      children.push(child);
      continue;
    }
    if (pick(child)) {
      out.push(child);
      changed = true;
      continue;
    }
    const next = take(child, pick, out, depth + 1);
    if (next !== child) changed = true;
    children.push(next);
  }
  return changed ? { ...box, children } : box;
}
