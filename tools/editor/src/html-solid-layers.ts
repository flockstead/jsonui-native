// 単色のグラデーションの層を重ねた背景の前処理（純粋な関数。DOM に触らない）。
// ボタンの地を `linear-gradient(白, 白), linear-gradient(青, 青)` のように単色のグラデーションの層で描き、
// タップしたとき・乗せたときに下の層の background-size を 0 から 100% へ伸ばして色を切り替える書き方がある。
// 取り込みは大きさを決めた背景を「繰り返す背景」として飛ばすので、白いボタンの地が消え、黒い文字が暗い写真の上に沈んでいた。
// 層がみな単色で、枠を覆う（100% 以上）か大きさ 0（見えない）なら、いちばん上の見える層の色を background-color にする。
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { parseColor, splitTopLevel } from "./html-style.ts";

/** 木をたどる深さの上限。 */
const MAX_DEPTH = 512;

const COLOR = /rgba?\([^)]*\)/g;

/** 同じ色だけで描いたグラデーションの層の色（rgb の文字列）。単色でなければ null。 */
export function solidLayer(layer: string): string | null {
  const m = /^(?:linear|radial)-gradient\((.*)\)$/s.exec(layer.trim());
  if (m === null) return null;
  const colors = m[1]!.match(COLOR) ?? [];
  if (colors.length < 2) return null;
  const first = parseColor(colors[0]);
  if (first === undefined) return null;
  const same = colors.every((c) => {
    const color = parseColor(c);
    return color !== undefined && color.r === first.r && color.g === first.g && color.b === first.b && color.a === first.a;
  });
  // 色の名前（red など）や currentcolor が混じっていれば、ほかの色かもしれないので読まない。
  const rest = m[1]!.replace(COLOR, "").replace(/to\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?|-?[\d.]+(?:deg|turn|rad|grad|%|px)|circle|ellipse|at|center|closest-side|farthest-side|closest-corner|farthest-corner|[\s,]/g, "");
  return same && rest === "" ? colors[0]! : null;
}

/** 層の大きさの 1 辺：覆う・見えない（0）・一部だけ。 */
function side(value: string | undefined, extent: number): "cover" | "none" | "part" {
  if (value === undefined || value === "auto") return "cover";
  const m = /^(-?[\d.]+)(px|%)$/.exec(value);
  if (m === null) return "part";
  const n = Number(m[1]);
  if (n <= 0) return "none";
  return (m[2] === "%" ? n >= 100 : n >= extent) ? "cover" : "part";
}

/** 層の大きさ（background-size の 1 つ）が枠を覆うか、見えないか、一部だけか。 */
function reach(size: string, box: SnapshotBox): "cover" | "none" | "part" {
  const value = size.trim();
  if (value === "cover" || value === "contain") return "cover";
  const [w, h] = value.split(/\s+/);
  const a = side(w, box.width);
  const b = side(h, box.height);
  if (a === "none" || b === "none") return "none";
  return a === "cover" && b === "cover" ? "cover" : "part";
}

/** 単色の層だけの背景なら、見える色（無ければ undefined）を返す。そうでなければ null（そのまま）。 */
export function flatColor(box: SnapshotBox): { color: string | undefined } | null {
  const style = box.style;
  const image = style["background-image"];
  if (image === undefined || image === "none" || (style["background-clip"] ?? "").includes("text")) return null;
  const layers = splitTopLevel(image.trim(), ",").map((layer) => layer.trim());
  const sizes = splitTopLevel((style["background-size"] ?? "auto").trim(), ",");
  const seen: string[] = [];
  for (const [index, layer] of layers.entries()) {
    const color = solidLayer(layer);
    if (color === null) return null;
    const r = reach(sizes[index % sizes.length] ?? "auto", box);
    if (r === "part") return null;
    if (r === "cover") seen.push(color);
  }
  // 上の層ほど先に書く。いちばん上の見える層が透けるなら、下の層・background-color と混ざった色になるので読まない。
  if (seen.length > 0 && (parseColor(seen[0]!)?.a ?? 0) < 1) return null;
  return { color: seen[0] };
}

function flatten(box: SnapshotBox): SnapshotBox {
  const flat = flatColor(box);
  if (flat === null) return box;
  const { "background-image": _image, "background-size": _size, ...rest } = box.style;
  const style: SnapshotStyle = flat.color === undefined ? rest : { ...rest, "background-color": flat.color };
  return { ...box, style };
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH) return box;
  let changed = false;
  const children = box.children.map((child) => {
    const next = visit(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  const own = flatten(box);
  if (own === box && !changed) return box;
  return { ...own, children };
}

/** 単色のグラデーションの層を重ねた背景を background-color に直した木を返す（変わらなければ同じ箱）。 */
export function flattenSolidLayers(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
