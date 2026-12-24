// 中身なりの枠の下限（minWidth・minHeight）の中で、中身を中央・末尾に置く形。純粋な関数（Figma の API に触らない）。
import type { OutNode } from "./layout-convert.ts";
import type { FigmaNode } from "./layout-tree.ts";

/**
 * 中身なりの主軸に下限（`column` の `minHeight`・`row` の `minWidth`）があり、中身を中央・末尾に置く枠。下限まで広がった空きは spacer では
 * 埋まらない（スクロールの中では残りが決まらない）ので、下限を持つ `stack` の `alignment` で中身を置く。余白は `stack` が持つ。
 */
export function placeInMinimum(out: OutNode, node: FigmaNode, type: "column" | "row"): OutNode {
  const vertical = type === "column";
  const place = node.primaryAxisAlignItems;
  if ((vertical ? node.minHeight : node.minWidth) === undefined || (vertical ? node.layoutSizingVertical : node.layoutSizingHorizontal) !== "HUG" || (place !== "CENTER" && place !== "MAX")) return out;
  const { padding, ...rest } = out.props ?? {};
  const across = String(rest.alignment ?? (vertical ? "start" : "center"));
  const main = place === "CENTER" ? "" : vertical ? "bottom" : "end";
  const side = across === "center" ? "" : vertical ? across : across === "start" ? "top" : "bottom";
  // stack の alignment の名前は「縦＋横」（topStart・bottom・center など）。
  const [y, x] = vertical ? [main, side] : [side, main];
  const alignment = y === "" ? (x === "" ? "center" : x) : x === "" ? y : `${y}${x[0]!.toUpperCase()}${x.slice(1)}`;
  if (vertical && node.layoutSizingHorizontal !== "HUG") rest.width = "fill";
  if (!vertical && node.layoutSizingVertical !== "HUG") rest.height = "fill";
  return { type: "stack", props: { ...(padding === undefined ? {} : { padding }), alignment }, children: [{ ...out, props: rest }] };
}
