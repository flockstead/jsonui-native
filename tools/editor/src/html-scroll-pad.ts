// 横を切る枠の左右の余白を、中の横に送る帯へ移す判定（#1398。純粋な関数）。
// カルーセルの部品には、切り取る枠（overflow-x: hidden）に左右の余白を付け、中の帯を余白の内側の幅にして、次の札を右の余白に覗かせる書き方がある
// （帯の幅 257px・右の余白 116px で、3 枚目の札が右の余白の中に見える）。CSS は枠の余白の外側（枠線の内側）で切るので、余白の中にも札が見える。
// 取り込みは余白の内側に横の scroll を置くので、scroll が帯の幅で切れ、3 枚目から先が見えなくなっていた。
// そこで、枠の左右の余白を帯（横の scroll）の中身の余白に移す。休んだ位置の見た目はブラウザと同じで、送ると札が枠の端まで流れる。
import type { FigmaNode } from "./layout-tree.ts";
import { paints } from "./html-bleed-scroll.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;

/** 横を切る枠か（overflow-x が visible 以外）。 */
function clipsX(box: SnapshotBox): boolean {
  const value = box.style["overflow-x"];
  return value === "hidden" || value === "clip" || value === "auto" || value === "scroll";
}

/** 枠 `frame`（`box`）がただ 1 つの子として横の scroll を持ち、横を切る枠なら、枠の左右の余白を scroll の中身の余白に移す。 */
export function padIntoScroll(frame: FigmaNode, box: SnapshotBox, kids: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>): void {
  if (!clipsX(box) || kids.length !== 1 || frame.layoutMode !== "VERTICAL") return;
  const { box: band, node: scroll } = kids[0]!;
  if (scroll.overflowDirection !== "HORIZONTAL" || scroll.layoutMode !== "HORIZONTAL") return;
  // 自分で横を切る・送る帯は、CSS でも余白の内側で切れて見えるので、そのままにする。
  if (clipsX(band)) return;
  // 地・影・枠線を描く帯は、広げると描く所が変わるので動かさない（グラデーションは後から書かれ、ここの fills には無いので style を見る）。
  if (paints(band)) return;
  const left = frame.paddingLeft ?? 0;
  const right = frame.paddingRight ?? 0;
  if (left <= 0 && right <= 0) return;
  // 真ん中・終わりに寄せた帯は、余白のすぐ内側から始まらない。枠いっぱいに広げると始まりの位置が動くので、そのままにする。
  if (Math.abs(band.x - box.x - left) > SLACK) return;
  scroll.paddingLeft = (scroll.paddingLeft ?? 0) + left;
  scroll.paddingRight = (scroll.paddingRight ?? 0) + right;
  frame.paddingLeft = 0;
  frame.paddingRight = 0;
  scroll.layoutSizingHorizontal = "FILL";
}
