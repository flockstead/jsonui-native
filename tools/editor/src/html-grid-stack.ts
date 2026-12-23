// grid の同じセルに重ねた子を、重ねる層として読む前処理（純粋な関数。DOM に触らない）。
// ヒーローの帯でよくある形：1 つのセルの grid に、写真の枠と文字の枠を同じ grid-area で置いて重ねる（どちらも流れに乗った子）。
// 取り込みは grid の子を行・列に並べるので、同じセルの子は縦に積まれ、写真の下に白い文字が白地で出て、帯の高さも倍になっていた。
// ほとんど重なる流れの子のうち、後の方（後がはっきり大きい横に送る列なら先の方）を absolute とみなし、grid の枠に重ねる（位置は描いた位置で決める。html-import.ts の overlay）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { scrollRow } from "./html-bleed-scroll.ts";

const MAX_DEPTH = 512;
/** 重なりとみなす割合（小さい方の箱の面積に対する、重なった面積）。 */
const OVERLAP = 0.9;

const inFlow = (box: SnapshotBox): boolean =>
  box.style.position !== "absolute" && box.style.position !== "fixed" && box.style.display !== "none" && box.width > 0 && box.height > 0;

/** 重なった 2 つの子のうち、後の子が横に送る列で面積がこの倍を超えたら、後の子を流れに残す（grid の大きさを決めるのは大きい子）。 */
const LARGER = 1.2;

/** grid の列・行の読んだ値が 1 本の大きさだけか（"222px"。none・無し・繰り返しは違う）。 */
function singleTrack(value: string | undefined): boolean {
  const v = (value ?? "").trim();
  return v !== "" && v !== "none" && !/\s/.test(v) && !v.includes("(");
}

/** 2 つの箱が重なる面積の、小さい方の面積に対する割合。 */
export function overlapRatio(a: SnapshotBox, b: SnapshotBox): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.width * a.height, b.width * b.height);
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  let children = box.children.map((child) => {
    const next = visit(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  const display = box.style.display ?? "";
  if (display === "grid" || display === "inline-grid") {
    // 流れに残した子の番号。後の子がはっきり大きい横に送る列なら、それを流れに残し、先の小さい子を重ねる層にする
    // （同じセルに置いた小さなボタンが先にあっても、セルの大きさを決める一覧を流れに残す）。それ以外は先の子を残す
    // （写真の枠の後に大きな文字の枠を重ねたヒーローで、写真を層にすると描く順が逆になり、文字が写真に隠れる）。
    const kept: number[] = [];
    const layered = new Set<number>();
    // 列も行も 1 本の grid（読んだ値は暗黙の行も含む）は、子がみな同じセルにある。送る途中の札（transform で横へずらし、opacity 0 で隠した
    // 切り替えの帯の札）は描いた箱が重ならないが、同じセルに重ねた層として読む（横に並べると札の間が大きく空き、見えている札が外へ押し出されていた）。
    const oneCell = singleTrack(box.style["grid-template-columns"]) && singleTrack(box.style["grid-template-rows"]);
    children.forEach((child, i) => {
      if (!inFlow(child)) return;
      const at = oneCell && kept.length > 0 ? 0 : kept.findIndex((k) => overlapRatio(children[k] ?? child, child) >= OVERLAP);
      const other = at < 0 ? undefined : children[kept[at] ?? -1];
      if (other === undefined) {
        kept.push(i);
      } else if (scrollRow(child) && child.width * child.height > other.width * other.height * LARGER) {
        layered.add(kept[at] ?? -1);
        kept[at] = i;
      } else {
        layered.add(i);
      }
    });
    if (layered.size > 0) {
      changed = true;
      children = children.map((child, i) => (layered.has(i) ? { ...child, style: { ...child.style, position: "absolute" } } : child));
    }
  }
  return changed ? { ...box, children } : box;
}

/** grid の中で、ほとんど重なる流れの子の後の方（後がはっきり大きい横に送る列なら先の方）を absolute にした木を返す（変わらなければ同じ箱）。 */
export function stackGridCells(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
