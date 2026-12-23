// HTML 取り込み：入力欄（input・textarea）の見た目。両 OS の textField は枠も地も無い素の欄なので、ページが描いた地の色・枠線・余白・
// 文字の色と大きさを写す（html-import.ts の field から呼ぶ）。React にも DOM にも触れない。

import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { fontFamilyOf } from "./html-fonts.ts";
import type { HtmlImportWarning, SnapshotBox, SnapshotStyle } from "./html-import.ts";
import { background, border, colorHex, paints, parseColor, px } from "./html-style.ts";
import type { JsonObject } from "./json.ts";

/** 変換した枠の props のうち、textField にも書ける共通の見た目（仕様 12 節）。 */
export const FIELD_PROPS = ["width", "padding", "background", "border", "cornerRadius", "opacity"] as const;

const SIDES = ["top", "right", "bottom", "left"] as const;

/**
 * 入力欄の枠。地の色・余白（枠線の太さを含む）と、4 辺が同じ太さ・同じ色の実線の枠線を写す。片側だけの線（下線の欄）は写さない
 * （divider は欄の外に置けないので、線の無い欄にする）。
 */
export function fieldFrame(box: SnapshotBox, path: string[], mapper: { warnings: HtmlImportWarning[] }): FigmaNode {
  const style = box.style;
  const pad = (side: (typeof SIDES)[number]): number => Math.max(0, (px(style[`padding-${side}`]) ?? 0) + border(style, side));
  const node: FigmaNode = {
    type: "FRAME",
    name: box.name,
    width: box.width,
    height: box.height,
    layoutMode: "VERTICAL",
    paddingTop: pad("top"),
    paddingRight: pad("right"),
    paddingBottom: pad("bottom"),
    paddingLeft: pad("left"),
    fills: background(style, path, mapper),
  };
  // 1 行の欄は、ブラウザが文字を縦の真ん中に置く。height で余白より高く決めた欄（高さ 50 の欄に余白 0 など）は、余りを上下の余白に分ける
  // （素の欄は 1 行の高さに縮むので、枠を描くと欄が細くなる）。複数行の欄は行数（minRows）で高さが決まる。
  if (box.field?.type !== "textarea") {
    const size = px(style["font-size"]) ?? 16;
    const line = px(style["line-height"]) ?? size * 1.2;
    const spare = box.height - pad("top") - pad("bottom") - line;
    if (spare > 1) {
      node.paddingTop = pad("top") + Math.floor(spare) / 2;
      node.paddingBottom = pad("bottom") + Math.floor(spare) / 2;
    }
  }
  const widths = SIDES.map((side) => border(style, side));
  const solid = SIDES.every((side) => (style[`border-${side}-style`] ?? "none") === "solid");
  const sameColor = SIDES.every((side) => style[`border-${side}-color`] === style["border-top-color"]);
  if (widths[0]! > 0 && widths.every((w) => Math.abs(w - widths[0]!) < 0.01) && solid && sameColor) {
    node.strokes = paints(style["border-top-color"], path, mapper, "枠線");
    node.strokeWeight = widths[0]!;
  }
  return node;
}

/** 入力した文字の見た目（色・大きさ・太さ・書体）。書いていない・読めない値は省く（OS の既定）。 */
export function fieldLook(style: SnapshotStyle, warned: Set<string>, registered: ReadonlySet<string>): JsonObject {
  const look: JsonObject = {};
  const color = parseColor(style.color);
  if (color !== undefined && color.a > 0) look.color = colorHex(color);
  const size = px(style["font-size"]);
  if (size !== undefined && size > 0 && size <= 200) look.fontSize = Math.round(size * 100) / 100;
  const weight = Number.parseInt(style["font-weight"] ?? "", 10);
  // 太さは 100 刻みだけ（スキーマ）。可変の書体の 450 などは近い刻みにする（Figma の変換と同じ丸め）。
  const snapped = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
  if (Number.isInteger(weight) && weight >= 1 && weight <= 1000 && snapped !== 400) look.fontWeight = snapped;
  const font = fontFamilyOf(style["font-family"], warned, registered);
  if (font.named !== undefined && registered.has(font.named)) look.fontFamily = `@font/${font.named}`;
  else if (font.family !== undefined) look.fontFamily = font.family;
  return look;
}

/**
 * 変換した後の枠を欄（textField・picker）に置き換える。枠が描いた見た目のうち欄にも書ける共通のもの（FIELD_PROPS）だけを残し、子は捨てる。
 * `later` は変換した後に当てる関数を登録する（html-mapper-base.ts）。
 */
export function becomeField(node: FigmaNode, type: string, props: JsonObject, later: (node: FigmaNode, change: (out: Record<string, unknown>) => void) => void): void {
  later(node, (out) => {
    const drawn = (out.props ?? {}) as JsonObject;
    const kept: JsonObject = {};
    for (const key of FIELD_PROPS) if (drawn[key] !== undefined) kept[key] = drawn[key]!;
    out.type = type;
    out.props = { ...props, ...kept };
    delete out.children;
  });
}
