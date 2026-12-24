// 「どんなスマホで見るか」。キャンバスを、画面の小さいスマホ・文字を大きくしているお客さんの見え方で描く。標準の幅（390）と文字の大きさだけを
// 見ていると、値段が折れる・ボタンの文字が切れるのに、公開するまで気づけない。React に触れない。

import { FRAME_HEIGHT, FRAME_WIDTH } from "./board.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { DEFAULT_FONT_SIZE } from "./preview-style.ts";

export interface ViewerPhone {
  key: string;
  label: string;
  width: number;
  height: number;
  /** 文字を何倍にするか（スマホの「文字の大きさ」の設定）。 */
  text: number;
}

/** 先頭が標準。小さいスマホは、今も使われている中で小さいほうの Android の大きさ。 */
export const VIEWER_PHONES: readonly ViewerPhone[] = [
  { key: "standard", label: "標準のスマホ", width: FRAME_WIDTH, height: FRAME_HEIGHT, text: 1 },
  { key: "small", label: "小さいスマホ", width: 360, height: 640, text: 1 },
  { key: "large", label: "大きいスマホ", width: 430, height: 932, text: 1 },
  { key: "big-text", label: "文字を大きめ", width: FRAME_WIDTH, height: FRAME_HEIGHT, text: 1.35 },
  { key: "bigger-text", label: "文字を特大", width: FRAME_WIDTH, height: FRAME_HEIGHT, text: 2 },
  { key: "small-big-text", label: "小さい＋文字を大きめ", width: 360, height: 640, text: 1.35 },
];

export const STANDARD_PHONE = VIEWER_PHONES[0] as ViewerPhone;

export const phoneOf = (key: string): ViewerPhone => VIEWER_PHONES.find((phone) => phone.key === key) ?? STANDARD_PHONE;

/** 部品の `textScaling`（仕様 12 節）を重ねた文字の倍率。指定が無ければ外側 [outer] のまま、full は設定のとおりの倍率。 */
export function textScaleOf(textScaling: Json | undefined, outer: number, full: number): number {
  if (textScaling === "system") return full;
  if (textScaling === "fixed") return 1;
  return typeof textScaling === "number" && textScaling >= 1 && textScaling <= 10 ? Math.min(full, textScaling) : outer;
}

/** 文字の見た目（12 節の fontSize・lineHeight・letterSpacing）を [scale] 倍にした props。spans は部分ごとの大きさも。 */
export function scaledText(props: JsonObject, scale: number): JsonObject {
  if (scale === 1) return props;
  // 大きすぎて読めない値（1000 より上）にすると既定の大きさに戻るので、上限で止める。
  const times = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value * scale));
  const next: JsonObject = { ...props };
  if (typeof props.lineHeight === "number" && props.lineHeight <= 1000) next.lineHeight = times(props.lineHeight, 1000);
  if (typeof props.letterSpacing === "number" && Math.abs(props.letterSpacing) <= 100) next.letterSpacing = times(props.letterSpacing, 100);
  const size = props.fontSize;
  next.fontSize = times(typeof size === "number" && size > 0 && size <= 1000 ? size : DEFAULT_FONT_SIZE, 1000);
  if (Array.isArray(props.spans)) next.spans = props.spans.map((span) => (isObject(span) && typeof span.fontSize === "number" && span.fontSize <= 1000 ? { ...span, fontSize: times(span.fontSize, 1000) } : span));
  return next;
}
