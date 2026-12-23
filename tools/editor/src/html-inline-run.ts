// HTML 取り込み：flex の横並びで、くっついて 1 行に並ぶ文字だけの子（「マイル<b>2倍</b>」）を、部分（spans）を持つ 1 つの文字にする（#862）。
// 子ごとの文字を横に並べると、端末・プレビューの字がブラウザより少し広いだけで、どの文字も縮められて 1 字ずつ縦に折れる
// （「下取 / り」「サー / ビス」）。1 つの文字なら、入らない分が次の行へ折り返すだけで済む。html-import.ts から呼ぶ純粋な関数。
import { splitRows } from "./html-geometry.ts";
import { iconGlyph } from "./html-icons.ts";
import type { SnapshotBox, SnapshotRun } from "./html-snapshot-types.ts";
import { cssGap, hasBox, innerWidth, px } from "./html-style.ts";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";

/** 子どうしがくっついているとみなす間（px）。字の箱の丸め。 */
const TOUCH = 1;

/** 文字の子の見た目を、部分 1 つの見た目にする（計算済みのスタイルのまま）。 */
function runOf(kid: SnapshotBox, text: string): SnapshotRun {
  const style = kid.style;
  return {
    text,
    ...(style["font-weight"] !== undefined ? { fontWeight: style["font-weight"] } : {}),
    ...(style.color !== undefined ? { color: style.color } : {}),
    ...(style["font-style"] !== undefined ? { fontStyle: style["font-style"] } : {}),
    ...(style["font-size"] !== undefined ? { fontSize: style["font-size"] } : {}),
    ...(style["text-decoration-line"] !== undefined ? { decoration: style["text-decoration-line"] } : {}),
    ...(kid.href !== undefined ? { href: kid.href } : {}),
  };
}

/**
 * `box` が、文字だけの子がすき間なく 1 行に並ぶ flex の横並びなら、その子の文字を部分に持つ 1 つの文字の箱（kind "text"）を返す。
 * そうでなければ null。子の見た目（地の色・余白・枠線）があるもの・入力欄・子の間に gap があるもの・行が分かれたものは対象外。
 * 子の文字の前後の空白は落とす（flex の子の文字の端の空白はブラウザも描かない）。揃えは justify-content から決める。
 */
export function inlineRun(box: SnapshotBox): SnapshotBox | null {
  const display = box.style.display;
  if (box.kind !== "element" || (display !== "flex" && display !== "inline-flex")) return null;
  if ((box.style["flex-direction"] ?? "row") !== "row") return null;
  const kids = box.children.filter((k) => k.style.display !== "none" && k.width > 0 && k.height > 0);
  if (kids.length < 2 || kids.length !== box.children.length || cssGap(box) > 0) return null;
  if ((box.style["justify-content"] ?? "").includes("space-")) return null;
  // 子は文字だけ。見た目のある子・伸びる子（文字より広い箱で、隣を端へ押しやる）・隠した複製（sr-only の 1px）・アイコンフォントの字は対象外。
  const plain = (k: SnapshotBox): boolean =>
    (k.kind === "text" || k.kind === "#text") && k.field === undefined && k.children.length === 0 && !hasBox(k.style) && (k.text ?? "").trim() !== "" &&
    k.width >= 2 && k.height >= 2 && (Number.parseFloat(k.style["flex-grow"] ?? "0") || 0) === 0 && iconGlyph(k) === undefined;
  if (!kids.every(plain)) return null;
  if (splitRows(kids.map((k) => ({ box: k }))).length !== 1) return null;
  const sorted = [...kids].sort((a, b) => a.x - b.x);
  if (sorted.some((k, i) => i > 0 && Math.abs(k.x - (sorted[i - 1]!.x + sorted[i - 1]!.width)) > TOUCH)) return null;
  // 枠からはみ出す子（幅で切り取った星の塗り・流れる帯）は、1 つの文字にすると切り取りが消えるので対象外。
  if (sorted[0]!.x < box.x - TOUCH || sorted[sorted.length - 1]!.x + sorted[sorted.length - 1]!.width > box.x + box.width + TOUCH) return null;
  const runs: SnapshotRun[] = sorted.flatMap((kid) => {
    if (kid.runs !== undefined && kid.runs.length > 0) {
      const last = kid.runs.length - 1;
      return kid.runs.map((run, i) => ({ ...run, text: i === 0 ? run.text.trimStart() : i === last ? run.text.trimEnd() : run.text })).filter((run) => run.text !== "");
    }
    return [runOf(kid, (kid.text ?? "").trim())];
  });
  if (runs.some((run) => run.text === "\n")) return null;
  // 見た目がみな同じ子（値段の範囲「$89」「-」「$729」・星を 1 つずつ並べたもの）は、文字の並びとしてそのままでも見た目が変わらないので対象外。
  // 崩れるのは、太さ・色・大きさの違う部分が並ぶ札（子ごとの文字が縮められて 1 字ずつ折れる）。
  const look = (run: SnapshotRun): string => JSON.stringify([run.fontWeight, run.color, run.fontStyle, run.fontSize, run.decoration, run.href]);
  if (new Set(runs.map(look)).size < 2) return null;
  // まわりの見た目は、いちばん長い子のもの（部分に書く見た目を減らす）。
  const base = [...sorted].sort((a, b) => (b.text ?? "").length - (a.text ?? "").length)[0]!;
  const justify = (box.style["justify-content"] ?? "").replace(/^(?:un)?safe\s+/, "");
  const align = justify === "center" ? "center" : ["flex-end", "end", "right"].includes(justify) ? "right" : "left";
  const style = { ...box.style };
  for (const key of ["color", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-decoration-line"] as const) {
    const value = base.style[key];
    if (value !== undefined) style[key] = value;
    else delete style[key];
  }
  style["text-align"] = align;
  // 子が 1 行に収まっていたので、折り返さない並び（nowrap）の印は文字に移さない（入らなければ折り返すのが元の flex-wrap に近い）。
  delete style["white-space"];
  return { ...box, kind: "text", text: runs.map((run) => run.text).join(""), mixed: true, runs, style, children: [] };
}


/**
 * 1 つにした文字が枠（地の色・枠線）に包まれ、枠が中の文字より広く描かれていた（グリッドの列の幅・justify-content で真ん中に寄せた札）なら、
 * 枠を描いた幅に決め、文字を枠いっぱいにする（中身なりのままだと、子ごとに並べていたときの描いた幅より狭くなり、列がそろわない）。
 */
export function keepRunWidth(node: FigmaNode, source: SnapshotBox): void {
  const text = node.children?.[0];
  if (node.type !== "FRAME" || node.layoutSizingHorizontal !== "HUG" || text?.type !== "TEXT") return;
  const left = Math.min(...source.children.map((k) => k.x));
  const right = Math.max(...source.children.map((k) => k.x + k.width));
  if (right - left >= innerWidth(source) - TOUCH * 2) return;
  node.layoutSizingHorizontal = "FIXED";
  node.width = source.width;
  text.layoutSizingHorizontal = "FILL";
}

/**
 * 文字だけの 1 行が、枠の右端から字 1 つ分までしかはみ出していないか（行末の「、」「。」のぶら下がり。inline-block の中の見出しの 1 行など）。
 * ブラウザは句読点を枠の外へ出して描くだけで、横に送れるわけではない。横の scroll にすると、端末の字の幅が少し広いだけで行末が切れる。
 */
export function hangs(kids: ReadonlyArray<{ box: SnapshotBox }>, end: number): boolean {
  return kids.every(({ box }) => {
    if (box.kind !== "text" && box.kind !== "#text") return false;
    const over = box.x + box.width - end;
    return over <= 0 || over <= (px(box.style["font-size"]) ?? 16);
  });
}
