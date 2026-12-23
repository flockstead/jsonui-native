// 上・下の辺だけの枠線（border-bottom の区切り線など）を、枠の上下に置いた divider に写す。純粋な関数（DOM に触らない）。
// JsonUI の枠線（border）は四辺そろいなので、片側だけの線は描けない。一覧の行の区切り・見出しの下線は Web でいちばんよく使う
// 書き方で、飛ばすと行の境目が消える。上下の辺は、枠を縦に積む包みに入れて、その上・下に横いっぱいの divider を置けば同じ形になる。
// 左右の辺（縦の線）は divider で書けないので、今までどおり飛ばして知らせる。
import type { FigmaNode, FigmaPaint } from "../../figma-plugin/src/figma-tree.ts";
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { border, px } from "./html-style.ts";

/** 上か下の辺の線（太さと、色の文字列）。 */
export type EdgeLine = { width: number; color: string | undefined };
export type EdgeLines = { top?: EdgeLine; bottom?: EdgeLine };

/**
 * 枠線が上・下の辺だけ（左右は 0）で、どれも実線なら、その線を返す。四辺そろい・左右にある・実線でない線は null（今までどおり）。
 * 上下の両方にあっても太さ・色が違ってよい（それぞれの divider にする）。角丸のある枠は、線が角に沿って曲がるので外す（今までどおり）。
 */
export function edgeLinesOf(style: SnapshotStyle): EdgeLines | null {
  if (border(style, "left") > 0 || border(style, "right") > 0) return null;
  if (["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].some((key) => (Number.parseFloat(style[key as keyof SnapshotStyle] ?? "0") || 0) > 0)) return null;
  const out: EdgeLines = {};
  for (const side of ["top", "bottom"] as const) {
    const width = border(style, side);
    if (width <= 0) continue;
    if ((style[`border-${side}-style`] ?? "none") !== "solid") return null;
    out[side] = { width, color: style[`border-${side}-color`] };
  }
  return out.top === undefined && out.bottom === undefined ? null : out;
}

/**
 * `frame` を縦に積む包みに入れ、上・下に divider（横いっぱいの線）を置いた包みを返す。包みは枠の大きさの決め方・置き方を引き継ぎ、
 * 枠は包みの幅いっぱい（高さは中身なり。高さを決めた枠は線の分を引いた高さ）にする。枠の余白には線の太さを含めない（呼ぶ側）。
 */
export function wrapWithEdgeLines(frame: FigmaNode, edges: EdgeLines, paint: (color: string | undefined) => FigmaPaint[]): FigmaNode {
  const line = (edge: EdgeLine, side: string): FigmaNode => ({ type: "LINE", name: `${frame.name} の${side}の線`, width: frame.width, height: 0, strokes: paint(edge.color), strokeWeight: edge.width, layoutSizingHorizontal: "FILL", layoutSizingVertical: "FIXED" });
  const lines = (edges.top?.width ?? 0) + (edges.bottom?.width ?? 0);
  const wrapper: FigmaNode = {
    type: "FRAME",
    name: `${frame.name} の包み`,
    width: frame.width,
    height: frame.height,
    layoutMode: "VERTICAL",
    itemSpacing: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    fills: [],
    // 中身なりの枠は、包みを描いた幅に決める（包みの中の枠と divider は幅いっぱいなので、中身なりのままだと仕様 13 節で親の幅いっぱいに広がる）。
    layoutSizingHorizontal: frame.layoutSizingHorizontal === "HUG" ? "FIXED" : frame.layoutSizingHorizontal,
    layoutSizingVertical: frame.layoutSizingVertical,
    layoutPositioning: frame.layoutPositioning,
    children: [...(edges.top !== undefined ? [line(edges.top, "上")] : []), frame, ...(edges.bottom !== undefined ? [line(edges.bottom, "下")] : [])],
  };
  if (frame.layoutPositioning === undefined) delete wrapper.layoutPositioning;
  delete frame.layoutPositioning;
  frame.layoutSizingHorizontal = "FILL";
  if (frame.layoutSizingVertical === "FIXED") frame.height = Math.max(0, frame.height - lines);
  else if (frame.layoutSizingVertical !== "FILL") frame.layoutSizingVertical = "HUG";
  // 不透明度は線にも効くので、包みに移す。
  if (frame.opacity !== undefined) {
    wrapper.opacity = frame.opacity;
    delete frame.opacity;
  }
  return wrapper;
}

/** hr の横線（上の枠線の太さ・色、無ければ地の色で 1px）。大きさの決め方は呼ぶ側が決める。 */
export function ruleLine(box: SnapshotBox, paint: (color: string | undefined) => FigmaPaint[]): FigmaNode {
  const thickness = Math.max(px(box.style["border-top-width"]) ?? 0, 1);
  const color = box.style["border-top-color"] ?? box.style["background-color"];
  return { type: "LINE", name: box.name, width: box.width, height: 0, strokes: paint(color), strokeWeight: thickness };
}
