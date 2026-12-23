// HTML 取り込み：CSS にしか無い見た目の知らせ（変換の側は Figma のノードしか見ないので、ここで拾う）。html-import.ts から分けた。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, present } from "./html-style.ts";

/** 要素の取り込めない見た目の知らせと、transition を持つか（transition は数が多いので、呼ぶ側が 1 件にまとめる）。 */
export function unsupportedOf(box: SnapshotBox): { messages: string[]; transition: boolean } {
  const messages: string[] = [];
  let transition = false;
  const style = box.style;
  if (style.position === "sticky") messages.push("sticky の位置決めは取り込めないので、流れの中に置いた（貼り付く見出しは scroll の子の sticky で書く）");
  if (present(style["text-shadow"])) messages.push("文字の影は取り込めないので飛ばした");
  if (present(style.filter)) messages.push("filter は取り込めないので飛ばした");
  if (present(style["backdrop-filter"])) messages.push("backdrop-filter は取り込めないので飛ばした（すりガラスは material で書く）");
  if (present(style.transform)) messages.push("transform（回転・拡大・移動）は取り込めないので、変形せずに置いた");
  if (present(style["animation-name"])) messages.push("CSS の animation は取り込めないので飛ばした");
  if (style["transition-duration"] !== undefined && !/^0s(?:,\s*0s)*$/.test(style["transition-duration"])) transition = true;
  if (box.kind !== "element" || box.tag === "img") {
    // 枠の影・枠線は frameOf が写す（変換が知らせる）。文字と画像には付けられないので、ここで知らせる。
    if (present(style["box-shadow"])) messages.push("影は取り込めないので飛ばした");
    if (box.tag === "img" && (["top", "right", "bottom", "left"] as const).some((side) => border(style, side) > 0)) {
      messages.push("画像の枠線は取り込めないので飛ばした（枠で包んで border を書く）");
    }
  }
  if (box.runs !== undefined) {
    // spans で写す（text が知らせる）。
  } else if (box.inlineLinks !== undefined && box.inlineLinks > 0) {
    messages.push("文の中のリンクは取り込めないので、押せない文字にした（spans の link と onLink で書く）");
  } else if (box.mixed === true) {
    messages.push("文の一部だけの太字・色などは取り込めないので、文全体の見た目にした（spans で書く）");
  }
  return { messages, transition };
}
