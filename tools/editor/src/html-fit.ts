// 1 行で描いた文字を、端末・プレビューの書体の字の幅で折らずに 1 行に収める（#873 の minimumScaleFactor を付ける）。
// ブラウザの Web の書体より端末の書体の字が 1〜2 割広いと、大見出し・値引きの数字（「50%OFF」）が「5 / 0」と折れる。
import type { JsonObject } from "./json.ts";
import { innerHeight, innerWidth, px } from "./html-style.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 縮めてよい下限（字の幅の違いは 1〜2 割なので、それより少し広く取る）。 */
export const FIT_SCALE = 0.7;
/** 折り返してよい文字のうち、縮めて 1 行に収める大きさの下限（px）。本文は端末の文字の設定で折り返すほうがよいので縮めない。 */
export const FIT_MIN_FONT_SIZE = 20;

/**
 * 文字に足す props（maxLines・minimumScaleFactor）。足さなければ `null`。
 * - 折り返さない文字（`maxLines` が 1。white-space: nowrap など）は、縮めてから「…」で切る（ブラウザははみ出して全部描く）。
 * - 折り返してよい文字は、1 行で描いた大きな文字（`FIT_MIN_FONT_SIZE` 以上）だけを 1 行に限って縮める。
 * - 「…」で切る文字（text-overflow: ellipsis・line-clamp）は、ブラウザも切っているのでそのまま。
 */
export function fitProps(style: Readonly<Record<string, string>>, box: SnapshotBox, characters: string, maxLines: number | null | undefined, truncates: boolean): JsonObject | null {
  if (characters.includes("\n")) return null;
  // 「…」で切る 1 行の文字でも、ブラウザでは切らずに全部描いていた（文字を描いた幅が中身の幅に収まる）なら、
  // 端末・プレビューの少し広い字で「Shop N…」と切れないよう、先に縮める。
  if (truncates) return maxLines === 1 && drawnWhole(box) ? { minimumScaleFactor: FIT_SCALE } : null;
  if (maxLines === 1) return { minimumScaleFactor: FIT_SCALE };
  if ((maxLines ?? undefined) !== undefined || !(bigLine(box) || tightLabel(box, characters))) return null;
  return { maxLines: 1, minimumScaleFactor: FIT_SCALE };
}

/**
 * 1 行で描いた大きな文字（`FIT_MIN_FONT_SIZE` 以上。「…」で切る文字・改行を含む文字は除く）か。縮めて 1 行に収める文字で、
 * 空きの無い横並びの中では残りを取る幅にする（html-shrink.ts。縮める余地を持たせる）。
 */
export function bigLine(box: SnapshotBox): boolean {
  const style = box.style;
  if (box.kind !== "text" || style["text-overflow"] === "ellipsis" || (box.text ?? "").includes("\n")) return false;
  const size = px(style["font-size"]) ?? 16;
  // 字の箱は行の高さより高いことがある（大きな数字を行の高さを詰めて描く）ので、字の大きさの 1.2 倍までの高さは 1 行とみなす。
  // ただし行の高さを詰めた何行もの見出し（32px の字・行の高さ 28.8px の 2 行＝57.6px）を 1 行とみなさないよう、
  // 行の高さが分かるときは、その 1.5 倍と字の大きさの 1.2 倍の大きい方で見る（前は両方の大きい方の 1.5 倍で、2 行が収まっていた）。
  const lineHeight = px(style["line-height"]);
  const limit = lineHeight !== undefined ? Math.max(lineHeight * 1.5, size * 1.2) : size * 1.2 * 1.5;
  return size >= FIT_MIN_FONT_SIZE && innerHeight(box) < limit;
}

/** ブラウザで文字を切らずに全部描いたか（読み取りの文字を描いた幅が中身の幅に収まる）。描いた幅が無ければ false。 */
function drawnWhole(box: SnapshotBox): boolean {
  return box.textWidth !== undefined && box.textWidth > 0 && box.textWidth <= innerWidth(box) + 0.5;
}

/** 縮めて収める短いラベルの字数の上限（ボタンの「Shop Now」など。文は折り返すほうがよい）。 */
const LABEL_MAX_CHARS = 24;

/**
 * 幅いっぱいまで字が詰まった 1 行の短いラベル（ボタンの文字。左右の余白で幅を決めた箱の中身の幅を、描いた字がほぼ埋める）か。
 * 字の幅が少し広い端末・プレビューの書体で「Shop / Now」と 2 行に折れるので、大きな見出しと同じく 1 行に限って縮める。
 */
function tightLabel(box: SnapshotBox, characters: string): boolean {
  if (box.kind !== "text" || box.textWidth === undefined || box.textWidth <= 0 || [...characters.trim()].length > LABEL_MAX_CHARS) return false;
  const size = px(box.style["font-size"]) ?? 16;
  const lineHeight = px(box.style["line-height"]) ?? size * 1.2;
  return innerHeight(box) < Math.max(lineHeight * 1.5, size * 1.2) && innerWidth(box) - box.textWidth <= TIGHT_SLACK;
}

/** 字が中身の幅を埋めているとみなす空き（px）。 */
const TIGHT_SLACK = 2;
