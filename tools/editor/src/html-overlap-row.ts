// HTML 取り込み：負の margin で重ねた横並び（重ねたアバター・丸いアイコンの列）を重ねた層にする前処理（純粋な関数。DOM に触らない）。
// sdui-json-native の並びの間隔は負にできないので、前は重ならずに並び、列が広がって右の文字が 17px ずれていた（12-09、レビューの数の前の顔の列）。
// 2 つ目からの子がみな負の margin-left で前の子に重なる 1 行の flex の横並びは、子を描いた位置の absolute にする（重ねた層は stack で描く）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { px } from "./html-style.ts";

const MAX_DEPTH = 512;
/** 重なりとみなす最小の幅（px）。1px 未満は丸めのゆらぎ。 */
const MIN_OVERLAP = 1;

const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed";

/** 負の margin で前の子に重ねた横並びか。 */
export function overlapsRow(box: SnapshotBox): boolean {
  const display = box.style.display;
  if (display !== "flex" && display !== "inline-flex") return false;
  if ((box.style["flex-direction"] ?? "row") !== "row" || (box.style["flex-wrap"] ?? "nowrap") !== "nowrap") return false;
  const kids = box.children.filter((c) => c.kind !== "text" || c.width > 0);
  if (kids.length < 2 || !kids.every(inFlow) || kids.some((c) => c.width <= 0 || c.height <= 0)) return false;
  for (let i = 1; i < kids.length; i++) {
    const prev = kids[i - 1]!;
    const kid = kids[i]!;
    const margin = (px(kid.style["margin-left"]) ?? 0) + (px(prev.style["margin-right"]) ?? 0);
    // 前の子の右端より左から始まり（重なり）、それが負の margin によること。
    if (margin >= 0 || prev.x + prev.width - kid.x < MIN_OVERLAP || kid.x <= prev.x) return false;
  }
  return true;
}

/** 重ねた横並びの子を、描いた位置の absolute にした写し（変えるものが無ければ同じ木）。 */
export function stackOverlapRows(root: SnapshotBox): SnapshotBox {
  const walk = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH) return box;
    const children = box.children.map((c) => walk(c, depth + 1));
    const changed = children.some((c, i) => c !== box.children[i]);
    const next = changed ? { ...box, children } : box;
    if (!overlapsRow(next)) return next;
    const stacked = next.children.map((c) => {
      const style = { ...c.style, position: "absolute" };
      delete style["margin-left"];
      delete style["margin-right"];
      return { ...c, style };
    });
    return { ...next, style: { ...next.style, position: next.style.position ?? "relative" }, children: stacked };
  };
  return walk(root, 0);
}
