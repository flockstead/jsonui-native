// 中身なりの幅で描かれた枠を見分ける（純粋な関数。DOM に触らない）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { innerWidth } from "./html-style.ts";

/** 縦に積む flex の子の横の揃えのうち、子を伸ばさない（中身なりの幅にする）もの。 */
const NOT_STRETCHED = ["center", "flex-start", "start", "self-start", "flex-end", "end", "self-end", "flow-start", "flow-end"];

/**
 * 横並びの枠 `box` が、親の中で中身なりの幅に縮んで描かれたか。縦に積む flex（flex-direction: column）の子で、横の揃え（align-self、
 * なければ親の align-items）が伸ばさない値で、親の中身より狭く描いたもの（真ん中に寄せた列の中の「女性向け・男性向け」のボタンの組）。
 * こうした枠は、子が端から端まで並んでいても、子が残りを取ったのではなく、枠が子の幅に合わせただけ。
 */
export function fitsContent(box: SnapshotBox, parent: SnapshotBox | null): boolean {
  if (parent === null || !(parent.style.display ?? "").endsWith("flex") || !(parent.style["flex-direction"] ?? "row").startsWith("column")) return false;
  // align-self は前の読み取り（保存した snapshot）に無いことがあるので、無ければ親の align-items で決める。
  const self = (box.style as Record<string, string | undefined>)["align-self"];
  const align = self !== undefined && self !== "auto" ? self : (parent.style["align-items"] ?? "normal");
  if (!NOT_STRETCHED.includes(align.replace(/^(safe|unsafe)\s+/, ""))) return false;
  return box.width < innerWidth(parent) - 1.5;
}
