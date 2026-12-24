// HTML の取り込み（html-import.ts）の Mapper の、枠の見た目（余白・地・グラデーション・影・枠線）を写す部分。
// 箱を写す本体は html-import.ts の Mapper が、この層を継いで持つ。React にも DOM にも触れない。
import type { FigmaNode } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { backgroundPhoto } from "./html-background.ts";
import { edgeLinesOf } from "./html-edges.ts";
import { MapperBase } from "./html-mapper-base.ts";
import { shadowOf } from "./html-shadow.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { background, border, clipsText, opacityOf, paints, parseColor, parseGradient, present, px } from "./html-style.ts";
import { fail } from "./result.ts";

export class FrameMapper extends MapperBase {
  /** 子を並べる要素・箱のある文字の枠。余白・地・角丸・枠線・影を写す（大きさと子は呼ぶ側が決める）。 */
  protected frameOf(box: SnapshotBox, path: string[]): FigmaNode {
    const style = box.style;
    const edges = edgeLinesOf(style);
    const frame: FigmaNode = {
      type: "FRAME",
      name: box.name,
      width: box.width,
      height: box.height,
      // 上・下の辺だけの線は、枠の外の divider にする（html-edges.ts）ので、余白に線の太さを含めない。
      paddingTop: (px(style["padding-top"]) ?? 0) + (edges?.top !== undefined ? 0 : border(style, "top")),
      paddingRight: (px(style["padding-right"]) ?? 0) + border(style, "right"),
      paddingBottom: (px(style["padding-bottom"]) ?? 0) + (edges?.bottom !== undefined ? 0 : border(style, "bottom")),
      paddingLeft: (px(style["padding-left"]) ?? 0) + border(style, "left"),
      fills: clipsText(style) ? [] : background(style, path, this),
    };
    this.round(frame, box);
    // 枠を覆う写真（background-image: url(…)）は、子を並べる要素（container）が後ろに敷く層にする。上に重ねたグラデーションは枠の背景に書く。
    const photo = clipsText(style) ? null : backgroundPhoto(style["background-image"], style["background-size"]);
    if (photo !== null && !photo.ok) this.warn(path, `${photo.error}は取り込めないので飛ばした（画像の部品で書く）`);
    else if (photo !== null) this.photos.set(frame, { photo: photo.value, path });
    const image = photo === null ? style["background-image"] : photo.ok ? photo.value.gradient : undefined;
    if (present(image) && !clipsText(style)) {
      const sized = photo === null && style["background-size"] !== undefined && !style["background-size"].includes(",") && !/^(?:auto(?: auto)?|100% 100%|cover)$/.test(style["background-size"]);
      const read: ReturnType<typeof parseGradient> = sized ? fail("大きさを決めた（繰り返す）背景") : parseGradient(image!, box.height > 0 ? box.width / box.height : 1, box, photo === null ? style["background-size"] : undefined);
      if (!read.ok) {
        this.warn(path, `${read.error}は取り込めないので飛ばした（background の linear・radial、または画像の部品で書く）`);
      } else {
        const gradient = read.value;
        for (const note of gradient.notes) this.warn(path, note);
        const under = parseColor(style["background-color"]);
        if (under !== undefined && under.a > 0 && /rgba\([^)]*,\s*0?\.\d+\)|transparent/.test(gradient.layer ?? image!)) {
          this.warn(path, "透ける色のあるグラデーションの下の単色は描けないので、グラデーションだけにした");
        }
        if (path.length === 1) this.warn(path, "画面の背景のグラデーションは、ページの長さでなく画面の高さに描く（スクロールしても動かない）");
        // Figma のノードの塗りは単色だけなので、変換した後の枠の background に書く（下の単色より手前に描かれるので置き換える）。
        this.later(frame, (out) => (out.props = { ...(out.props as JsonObject | undefined), background: gradient.background }));
      }
    }
    const opacity = opacityOf(style);
    if (opacity !== undefined) frame.opacity = opacity;
    const shadow = shadowOf(style["box-shadow"]);
    for (const note of shadow.notes) this.warn(path, note);
    if (shadow.shadow !== null) this.later(frame, (out) => (out.props = { ...(out.props as JsonObject | undefined), shadow: shadow.shadow }));
    else if (present(style["box-shadow"]) && shadow.notes.length === 0) frame.effects = 1;
    const widths = (["top", "right", "bottom", "left"] as const).map((side) => border(style, side));
    if (edges !== null) this.edges.set(frame, edges);
    else if (widths.some((w) => w > 0)) {
      const sides = (["top", "right", "bottom", "left"] as const).filter((side) => border(style, side) > 0);
      if (sides.some((side) => (style[`border-${side}-style`] ?? "none") !== "solid")) {
        this.warn(path, "実線でない枠線（点線・破線など）は取り込めないので、実線にした");
      }
      if (sides.some((side) => style[`border-${side}-color`] !== style[`border-${sides[0]!}-color`])) {
        this.warn(path, "辺ごとに違う色の枠線は取り込めないので、1 つの色にした");
      }
      if (widths.every((w) => Math.abs(w - widths[0]!) < 0.01)) {
        frame.strokes = paints(style[`border-${sides[0]!}-color`], path, this, "枠線");
        frame.strokeWeight = widths[0]!;
      } else {
        this.warn(path, "辺ごとに違う枠線（片側だけの線など）は取り込めないので飛ばした（区切りは divider で書く）");
      }
    }
    return frame;
  }
}
