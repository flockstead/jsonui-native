// HTML 取り込み：box-shadow を sdui-json-native の shadow（仕様 12 節）に写す。React にも DOM にも触れない。
// 前は影をまるごと飛ばしていて、白い地の商品カードが白いページに溶け、札の縁が見えなくなっていた（12-09）。

import type { JsonObject } from "./json.ts";
import { colorHex, parseColor, splitTopLevel } from "./html-style.ts";

/** 読んだ影と、丸めた所の知らせ。影として描けなければ shadow は null（呼ぶ側が「取り込めない」と知らせる）。 */
export interface ShadowRead {
  shadow: JsonObject | null;
  notes: string[];
}

const LENGTH = /^(-?[\d.]+)px$/;

/** 1 つの影（`rgba(0, 0, 0, 0.25) 4px 4px 10px 0px` の形）を読む。inset・読めない形は null。 */
function one(source: string): { color: string; x: number; y: number; blur: number; spread: number; inset: boolean } | null {
  const words = splitTopLevel(source, " ").filter((w) => w !== "");
  let color: string | undefined;
  let inset = false;
  const lengths: number[] = [];
  for (const word of words) {
    if (word === "inset") inset = true;
    else if (LENGTH.test(word) || word === "0") lengths.push(Number(LENGTH.exec(word)?.[1] ?? 0));
    else {
      const parsed = parseColor(word);
      if (parsed === undefined || color !== undefined) return null;
      color = colorHex(parsed);
      if (parsed.a <= 0) color = "";
    }
  }
  if (lengths.length < 2 || lengths.length > 4) return null;
  const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
  return { color: color ?? "#000000", x, y, blur, spread, inset };
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value * 100) / 100));

/**
 * 計算済みの box-shadow を読む。外側に落とす最初の見える影を {color, blur, x, y} にする。
 * 内側の影（inset）・2 つ目からの影・広げる量（spread）は描けないので、notes で知らせる。
 */
export function shadowOf(value: string | undefined): ShadowRead {
  const notes: string[] = [];
  if (value === undefined || value === "" || value === "none") return { shadow: null, notes };
  const shadows = splitTopLevel(value, ",").map(one);
  if (shadows.some((s) => s === null)) return { shadow: null, notes };
  const outer = shadows.flatMap((s) => (s !== null && !s.inset && s.color !== "" ? [s] : []));
  if (shadows.some((s) => s?.inset === true)) notes.push("内側の影（inset）は取り込めないので飛ばした");
  const first = outer[0];
  if (first === undefined) return { shadow: null, notes };
  if (outer.length > 1) notes.push("重ねた影は取り込めないので、最初の 1 つだけにした");
  if (first.spread !== 0) notes.push("影を広げる量（spread）は取り込めないので、広げずにした");
  if (first.blur > 100) notes.push("ぼかしが 100 を超える影は、100 にした");
  return { shadow: { color: first.color, blur: clamp(first.blur, 0, 100), x: clamp(first.x, -1000, 1000), y: clamp(first.y, -1000, 1000) }, notes };
}
