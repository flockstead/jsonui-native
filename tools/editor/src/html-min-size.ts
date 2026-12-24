// 最小の大きさ（min-width・min-height）で決まった箱を見分ける。純粋な関数（DOM に触らない）。
// 丸いお気に入りのボタン・数字の札のように、中身（アイコンの字・短い数字）より大きい最小の大きさで描いた箱は、
// 中身なりにすると端末・プレビューで字の大きさまで縮む（26px の丸いボタンが 12×18 の字の形になる）。
// 描いた大きさが最小の大きさちょうどなら、中身は最小より小さい（大きければ箱も大きく描く）ので、描いた大きさに決めてよい。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { mainAlign } from "./html-geometry.ts";
import { border, innerWidth, px } from "./html-style.ts";

/** 最小の大きさと描いた大きさの差がこれ以内なら、最小の大きさで決まったとみなす（px。小数の丸め）。 */
const SLACK = 0.5;

/** 箱の幅・高さが、それぞれ min-width・min-height で決まっているか。 */
export function heldByMin(box: Pick<SnapshotBox, "width" | "height" | "style">): { width: boolean; height: boolean } {
  const held = (min: string | undefined, size: number): boolean => {
    const value = px(min);
    return value !== undefined && value > 0 && size > 0 && Math.abs(size - value) <= SLACK;
  };
  return { width: held(box.style["min-width"], box.width), height: held(box.style["min-height"], box.height) };
}

/**
 * 箱の幅が max-width で決まっているか（描いた幅が上限ちょうど）。上限より親が広いだけ中身の左右が空くが、その空きは親の幅で変わる。
 * content-box の箱の上限は余白・枠線を含まないので、除いた幅でも比べる。割合の上限（max-width: 80%）は px でないので数えない。
 */
export function heldByMax(box: Pick<SnapshotBox, "width" | "style">): boolean {
  const limit = px(box.style["max-width"]);
  if (limit === undefined || limit <= 0) return false;
  const edges = (px(box.style["padding-left"]) ?? 0) + (px(box.style["padding-right"]) ?? 0) + border(box.style, "left") + border(box.style, "right");
  return Math.abs(box.width - limit) <= SLACK || (edges > 0 && Math.abs(box.width - edges - limit) <= SLACK);
}

/** 幅の上限で決まり、左右の同じ空き（margin: 0 auto）で、中身の幅 `room` の親の真ん中に置いた箱か。 */
export function centeredByMargins(box: Pick<SnapshotBox, "width" | "style">, room: number): boolean {
  const left = px(box.style["margin-left"]) ?? 0;
  const right = px(box.style["margin-right"]) ?? 0;
  return heldByMax(box) && left >= 1 && Math.abs(left - right) <= 1.5 && Math.abs(box.width + left + right - room) <= 1.5;
}

/** 1 つだけの子を、主軸の揃え（justify-content）で置いた位置。間に空きを配る揃えは、子が 1 つなら真ん中か先頭。 */
function single(justify: string | undefined, reverse: boolean): "MIN" | "CENTER" | "MAX" {
  const align = mainAlign(justify, reverse);
  if (align === "SPACE_AROUND" || align === "SPACE_EVENLY") return "CENTER";
  if (align === "SPACE_BETWEEN") return reverse ? "MAX" : "MIN";
  return align;
}

/** 交差軸の揃え（align-items）。伸ばす・既定は先頭。 */
function cross(value: string | undefined): "MIN" | "CENTER" | "MAX" {
  const align = mainAlign(value);
  return align === "CENTER" || align === "MAX" ? align : "MIN";
}

/**
 * flex の箱の中の 1 つの文字を置く位置（横・縦）。行の向きは justify-content が横・align-items が縦、縦の向きはその逆。flex でなければ無し。
 * text-align が左でも、flex の箱は中身（1 行の文字）を真ん中・右に寄せて描く。箱を描いた大きさに決めると、この寄せが無いと文字が左上に寄る。
 */
export function flexTextAlign(style: SnapshotBox["style"]): { x: "MIN" | "CENTER" | "MAX"; y: "MIN" | "CENTER" | "MAX" } | undefined {
  if (style.display !== "flex" && style.display !== "inline-flex") return undefined;
  const direction = style["flex-direction"] ?? "row";
  const reverse = direction.endsWith("-reverse");
  return direction.startsWith("column")
    ? { x: cross(style["align-items"]), y: single(style["justify-content"], reverse) }
    : { x: single(style["justify-content"], reverse), y: cross(style["align-items"]) };
}

/** 端末・プレビューの字がブラウザより広くても 1 行に収まる見込みに取る余裕（字の幅の見積もりに掛ける）。 */
const ROOM = 1.25;

/**
 * 1 行の文字 `characters` が、幅 `width` に余裕をもって 1 行で収まるか。字の幅は全角（CJK・かな）を 1em、ほかを 0.6em と見積もる（字の幅は読み取りに無い）。
 * 最小の高さで決めた札の高さを決めてよいかに使う。折れると決めた高さからはみ出す。
 */
export function fitsOneLine(characters: string, style: SnapshotBox["style"], width: number): boolean {
  if (characters.includes("\n")) return false;
  const size = px(style["font-size"]) ?? 16;
  const spacing = px(style["letter-spacing"]) ?? 0;
  let total = 0;
  for (const ch of characters.trim()) total += (/[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-｠￠-￦]|[\u{20000}-\u{3fffd}]/u.test(ch) ? size : size * 0.6) + spacing;
  return total * ROOM <= width;
}

/**
 * 地の色・枠線の無い flex の文字の箱（`display: flex; justify-content: center; align-items: center` の a など）が、中の 1 行の文字を真ん中・右・下へ寄せて描いているか。
 * 箱が無いので枠で包まずに文字だけにすると、寄せが消えて文字が左上に寄り、箱の高さの分だけ下の中身が上へずれる。
 * 折れる文字は寄せでなく text-align で並ぶ（flex の中の文字は 1 つの塊で、折れると幅いっぱいになる）ので、余裕をもって 1 行に収まるものだけ。
 */
export function placesText(box: Pick<SnapshotBox, "kind" | "text" | "width" | "height" | "style">): boolean {
  if (box.kind !== "text" || (box.text ?? "").trim() === "") return false;
  const place = flexTextAlign(box.style);
  if (place === undefined || (place.x === "MIN" && place.y === "MIN")) return false;
  return fitsOneLine((box.text ?? "").trim(), box.style, innerWidth(box as SnapshotBox));
}
