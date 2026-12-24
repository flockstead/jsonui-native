// 部品の表示に使う見た目の変換（キャンバスの枠の中で使う）。React の型だけを使い、DOM には触れない（テストから読む）。
// 仕様（docs/spec/schema-v1.md の 12・13 節）の既定値と、組み込みのボタンの既定（15.2 節）に合わせ、iOS と Android を切り替えて描く。
// 見た目の正は実機。テーマ（トークン・名前付きのスタイル）はエディタでは解かないので、その値は指定なしとして描く。式は見本の値で描く（sample.ts）。

import type { HtmlSpan } from "./html-text.ts";
import { minimumScaleOf } from "./preview-fit.ts";
import { inlineMarkdown, type InlineSpan } from "./inline-markdown.ts";
import type { CSSProperties, HTMLAttributes } from "react";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Scope } from "./sample.ts";
import { partsText, sampleParts } from "./sample-data.ts";

/** どちらのプラットフォームの見た目で描くか。 */
export type Platform = "ios" | "android";

export const PLATFORMS: readonly Platform[] = ["ios", "android"];

export function isPlatform(value: unknown): value is Platform {
  return value === "ios" || value === "android";
}

export function show(value: Json | undefined): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** キャンバスに出す文字の `${式}` を見本の値で埋めた文字（sample-data.ts の sampleParts。目印は ‹名前›）。値が文字でなければ show と同じ。 */
export function sampleText(value: Json | undefined, scope: Scope): string {
  if (typeof value !== "string" || !value.includes("${")) return show(value);
  return partsText(sampleParts(value, scope));
}

/** 長さ（0 以上 10000 以下の数）。それ以外は指定なし。 */
export function px(value: Json | undefined): number | undefined {
  return typeof value === "number" && value >= 0 && value <= 10000 ? value : undefined;
}

/**
 * 見本の色にするのは `#rgb`・`#rgba`・`#rrggbb`・`#rrggbbaa` だけ。トークン（@color/…）と式は色として読めず、
 * それ以外の文字列を CSS に通すと `url(…)` で外部へ取りに行けてしまう。
 */
export function color(value: Json | undefined): string | undefined {
  return typeof value === "string" && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value) ? value : undefined;
}

type Padding = Pick<CSSProperties, "paddingTop" | "paddingBottom" | "paddingInlineStart" | "paddingInlineEnd">;

/** `padding`（12 節）。長さなら四辺、オブジェクトなら辺ごと（辺の指定が horizontal / vertical より勝ち、無い辺は 0）。 */
export function paddingOf(value: Json | undefined): Padding {
  const all = px(value);
  if (all !== undefined) return { paddingTop: all, paddingBottom: all, paddingInlineStart: all, paddingInlineEnd: all };
  if (!isObject(value)) return {};
  const side = (key: string, axis: string) => px(value[key]) ?? px(value[axis]) ?? 0;
  return {
    paddingTop: side("top", "vertical"),
    paddingBottom: side("bottom", "vertical"),
    paddingInlineStart: side("start", "horizontal"),
    paddingInlineEnd: side("end", "horizontal"),
  };
}

const WEIGHTS: Readonly<Record<string, number>> = {
  ultraLight: 100,
  thin: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  heavy: 800,
  black: 900,
};

/** `fontWeight`（12 節）。名前（大文字小文字を区別する）か、100〜900 の 100 刻みの数。 */
export function fontWeightOf(value: Json | undefined): number | undefined {
  if (typeof value === "string") return Object.hasOwn(WEIGHTS, value) ? WEIGHTS[value] : undefined;
  return typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 900 && value % 100 === 0 ? value : undefined;
}

/** `border`（12 節）。`color` が読めなければ枠線なし、`width` は省略時・読めないとき 1。 */
export function borderOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const c = color(value.color);
  return c === undefined ? undefined : `${px(value.width) ?? 1}px solid ${c}`;
}

/**
 * `shadow`（12 節）。数の意味は CSS の `box-shadow` と同じ（ぼかしの標準偏差は blur の半分、枠の外側にだけ描く）。
 * 省略・読めないキーは既定（`#00000040`・blur 4・x 0・y 4）。オブジェクトでなければ影なし。
 */
export function shadowOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const num = (v: Json | undefined, min: number, max: number, fallback: number) =>
    typeof v === "number" && v >= min && v <= max ? v : fallback;
  const x = num(value.x, -1000, 1000, 0);
  const y = num(value.y, -1000, 1000, 4);
  const blur = num(value.blur, 0, 100, 4);
  return `${x}px ${y}px ${blur}px ${color(value.color) ?? "#00000040"}`;
}

type Point = readonly [number, number];
const TOP: Point = [0.5, 0];
const BOTTOM: Point = [0.5, 1];
const POINTS: Readonly<Record<string, Point>> = {
  topStart: [0, 0],
  top: TOP,
  topEnd: [1, 0],
  start: [0, 0.5],
  center: [0.5, 0.5],
  end: [1, 0.5],
  bottomStart: [0, 1],
  bottom: BOTTOM,
  bottomEnd: [1, 1],
};

/**
 * `background`（12 節）。色か、線形のグラデーション `{linear: {colors, stops, from, to}}` を CSS の背景にする。
 * 読めない色が 1 つでもある・色が 2〜16 個でなければ背景なし。`stops` が読めなければ等間隔、点が読めない・同じなら上 → 下。
 * 2 点を結ぶ向きと位置を、CSS の角度と、その角度の線の上の位置に写す（枠が正方形のときに一致する。長方形では向きが少しずれる）。
 */
export function backgroundOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return color(value);
  const linear = value.linear;
  // 線形を書いていなければ放射状（両方あれば線形。仕様 12 節）。
  if ((linear === undefined || linear === null) && isObject(value.radial)) return radialOf(value.radial);
  if (!isObject(linear)) return undefined;
  const read = gradientStops(linear);
  if (read === undefined) return undefined;
  const { colors, stops } = read;
  const point = (v: Json | undefined): Point | undefined => (typeof v === "string" && Object.hasOwn(POINTS, v) ? POINTS[v] : undefined);
  // 片方だけ書いたときは、もう片方をその反対の点にする（中心について点対称）。
  const opposite = (p: Point): Point => [1 - p[0], 1 - p[1]];
  const writtenFrom = point(linear.from);
  const writtenTo = point(linear.to);
  let from: Point = writtenFrom ?? (writtenTo ? opposite(writtenTo) : TOP);
  let to: Point = writtenTo ?? (writtenFrom ? opposite(writtenFrom) : BOTTOM);
  if (from[0] === to[0] && from[1] === to[1]) [from, to] = [TOP, BOTTOM];
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // CSS の線は枠の中心を通り、長さは |ux| + |uy|（辺 1 の正方形）。
  const line = Math.abs(ux) + Math.abs(uy);
  const at = (s: number) => {
    const x = from[0] + dx * s - 0.5;
    const y = from[1] + dy * s - 0.5;
    return ((x * ux + y * uy) / line + 0.5) * 100;
  };
  const parts = colors.map((c, i) => `${c} ${Number(at(stops[i] ?? 0).toFixed(3))}%`);
  return `linear-gradient(${Number(angle.toFixed(3))}deg, ${parts.join(", ")})`;
}

/** グラデーションの色と位置（`linear`・`radial` で同じ読み方）。読めない色が 1 つでもある・色が 2〜16 個でなければ undefined。 */
function gradientStops(fields: JsonObject): { colors: string[]; stops: number[] } | undefined {
  if (!Array.isArray(fields.colors)) return undefined;
  const colors = fields.colors.map((c) => color(c));
  if (colors.length < 2 || colors.length > 16 || colors.some((c) => c === undefined)) return undefined;
  const n = colors.length;
  const raw = fields.stops;
  const valid =
    Array.isArray(raw) &&
    raw.length === n &&
    raw.every((v, i) => typeof v === "number" && v >= 0 && v <= 1 && (i === 0 || v >= (raw[i - 1] as number)));
  return { colors: colors as string[], stops: valid ? (raw as number[]) : colors.map((_, i) => i / (n - 1)) };
}

/**
 * 放射状のグラデーション `{radial: {colors, stops, center, radius}}`（12 節）を CSS の `radial-gradient` にする。形は枠と同じ
 * 縦横比の楕円で、横の半径は幅 × radius、縦の半径は高さ × radius（CSS の割合の楕円の大きさと同じ）。読めない center・radius は既定。
 */
function radialOf(radial: JsonObject): string | undefined {
  const read = gradientStops(radial);
  if (read === undefined) return undefined;
  const fraction = (v: Json | undefined) => (typeof v === "number" && v >= 0 && v <= 1 ? v : 0.5);
  const c = radial.center;
  const center: Point = typeof c === "string" && Object.hasOwn(POINTS, c) ? (POINTS[c] as Point) : isObject(c) ? [fraction(c.x), fraction(c.y)] : [0.5, 0.5];
  const r = radial.radius;
  const radius = typeof r === "number" && r > 0 && r <= 10 ? r : 0.5;
  const pct = (v: number) => `${Number((v * 100).toFixed(3))}%`;
  const parts = read.colors.map((col, i) => `${col} ${pct(read.stops[i] ?? 0)}`);
  return `radial-gradient(${pct(radius)} ${pct(radius)} at ${pct(center[0])} ${pct(center[1])}, ${parts.join(", ")})`;
}

/** 文字の大きさ（0 より大きく 1000 以下）。 */
function fontSizeOf(value: Json | undefined): number | undefined {
  return typeof value === "number" && value > 0 && value <= 1000 ? value : undefined;
}

/** 文字の大きさの既定（13 節。iOS の本文と同じ）。 */
export const DEFAULT_FONT_SIZE = 17;

/**
 * 組み込みのボタンの既定（15.2 節）。テーマの `defaults.button` が無いアプリでの見た目。
 * `props` に書いたキーが勝つ（キーごと）。`typography`・面の見た目があれば、文字の大きさ・太さは重ねない（standardButtonDefaults）。
 */
export const STANDARD_BUTTON: Readonly<Record<Platform, JsonObject>> = {
  ios: {
    background: "#007AFF",
    color: "#FFFFFF",
    cornerRadius: 10,
    padding: { horizontal: 16, vertical: 10 },
    fontWeight: "semibold",
    textAlign: "center",
  },
  android: {
    background: "#6750A4",
    color: "#FFFFFF",
    cornerRadius: 20,
    padding: { horizontal: 24, vertical: 10 },
    fontSize: 14,
    fontWeight: "medium",
    textAlign: "center",
  },
};

/**
 * ボタンの props に実際に重なる組み込みの既定（15.2 節）。`typography` か面の見た目（`background`・`border`・`material`）を
 * 書いたボタンには、文字の大きさ・太さを重ねない（見た目を書いたボタンは両 OS で同じ文字）。右のパネルの薄い字にも使う。
 */
export function standardButtonDefaults(props: JsonObject, platform: Platform): JsonObject {
  const written = (key: string) => props[key] !== undefined && props[key] !== null;
  const dropText = ["typography", "background", "border", "material"].some(written);
  const merged: JsonObject = {};
  for (const [key, value] of Object.entries(STANDARD_BUTTON[platform])) {
    if (dropText && (key === "fontSize" || key === "fontWeight")) continue;
    merged[key] = value;
  }
  return merged;
}

/** ボタンの props に組み込みの既定を重ねる（`null` のキーは書いていないものとする）。 */
export function withButtonDefaults(props: JsonObject, platform: Platform): JsonObject {
  const merged: JsonObject = standardButtonDefaults(props, platform);
  for (const [key, value] of Object.entries(props)) {
    if (value !== null) merged[key] = value;
  }
  return merged;
}

/** `blur`（12 節）を CSS の `filter` にする。標準偏差は `blur ÷ 2`（CSS の `blur()` は標準偏差）。0〜100 の外は読まない。 */
export function blurOf(value: Json | undefined): string | undefined {
  if (typeof value !== "number" || !(value > 0) || value > 100) return undefined;
  return `blur(${value / 2}px)`;
}

/** `material`（12 節）の塗り。iOS のすりガラスに近い明るい表示の半透明の白（Android の近似と同じ不透明度）。 */
const MATERIALS: Readonly<Record<string, number>> = { ultraThin: 0.35, thin: 0.55, regular: 0.72, thick: 0.85 };

export function materialOf(value: Json | undefined): string | undefined {
  if (typeof value !== "string" || !Object.hasOwn(MATERIALS, value)) return undefined;
  return `rgba(255, 255, 255, ${MATERIALS[value]})`;
}

/** 背景の上に重ねるもの（`background`）と、その下に敷くすりガラス（`material`）を、CSS の背景の層にまとめる。 */
function layeredBackground(props: JsonObject): string | undefined {
  const top = backgroundOf(props.background);
  const glass = materialOf(props.material);
  if (glass === undefined) return top;
  if (top === undefined) return glass;
  // CSS の背景の層は、色を最後の層にしか書けない。上の色は 1 色のグラデーションにして重ねる。
  const layer = top.includes("gradient(") ? top : `linear-gradient(${top}, ${top})`;
  return `${layer}, ${glass}`;
}

/** 12 節の `aspectRatio`（0 より大きく 1000 以下の数）。無い・読めなければ undefined。 */
export function ratioOf(props: JsonObject): number | undefined {
  const ratio = props.aspectRatio;
  return typeof ratio === "number" && ratio > 0 && ratio <= 1000 ? ratio : undefined;
}

/**
 * 12 節の幅・高さの下限と上限。下限が上限より大きければ下限が勝つのは CSS も同じ。残りを分け合う子の上限で余った長さは、
 * 端末では使わずに残す（CSS はほかの分け合う子に配る）。下限は、端末では親が使わせてよい大きさまで（CSS は親からはみ出す）。
 * どちらも見本の描画の既知の差。
 */
export function sizeLimitsOf(props: JsonObject): CSSProperties {
  return defined({ minWidth: px(props.minWidth), maxWidth: px(props.maxWidth), minHeight: px(props.minHeight), maxHeight: px(props.maxHeight) });
}

/** `height` が無く、`aspectRatio` で高さが決まるか（縦に並べる親の中の `pager`。14.3 節）。 */
export function ratioSizesHeight(props: JsonObject): boolean {
  return (props.height === undefined || props.height === null) && ratioOf(props) !== undefined;
}

/**
 * 縦に並べる親の中の `list`・`grid`・`pager`・`scroll`（と、その案内の枠）の縦の取り方。高さが固定の数なら残りを分け合わず、
 * その高さを取って縮まない（13 節。`flex: 1 1 0` は `height` より強く、縦のスクロールの中では 0 に潰れる）。
 * `height` の無い `pager` に `aspectRatio` があるときも、高さが幅と比で決まるので分け合わない（14.3 節）。
 * 書いていない・`fill`・書けない値なら、親の残りを分け合う。
 */
export function sharesColumnRemainder(props: JsonObject, type?: string): CSSProperties {
  return px(props.height) !== undefined || (type === "pager" && ratioSizesHeight(props)) ? { flexShrink: 0 } : { flex: "1 1 0", minHeight: 0 };
}

/**
 * `list`・`grid`・`pager` の項目 1 つを包む枠。横の `list` の項目は縮めない（はみ出した分は枠で切る。実機では横にスクロールする）。
 * `pager` のページは pager の大きさいっぱいを取る（端末と同じく、中の `fill` がページの大きさになる）。
 */
export function collectionCellStyle(type: string, horizontal: boolean): CSSProperties {
  return { display: "flex", flexDirection: "column", minWidth: 0, ...(horizontal ? { flexShrink: 0 } : {}), ...(type === "pager" || type === "swipeCards" ? { height: "100%" } : {}) };
}

/**
 * 12 節のスタイルを CSS にする。描く順番は opacity → shadow → border → 角丸で切り抜き → material → blur → 背景 → 大きさ →
 * padding（border-box）。エディタの `blur` は要素ごとぼかし（枠線もぼける。端末では背景と中身だけ）、`clip-path` で枠に切る
 * （`overflow` では `filter` を切れないため。そのぶん `blur` があると影も切れる）。`material` は明るい表示の白の近似で、
 * 後ろのぼかしの量は iOS の標準のすりガラスに見た目を寄せた固定の値（Android では後ろをぼかさないが、エディタはぼかす）。
 */
export function styleOf(props: JsonObject): CSSProperties {
  const corners = cornersOf(props.cornerRadius);
  const uniform = px(props.cornerRadius);
  const blur = blurOf(props.blur);
  // 切り抜くかは 0 を含めて「読める blur があるか」で決める（仕様 12 節。端末の実装と同じ）。
  const clipped = typeof props.blur === "number" && props.blur >= 0 && props.blur <= 100;
  const glass = materialOf(props.material);
  return defined({
    ...paddingOf(props.padding),
    width: props.width === "fill" ? "100%" : px(props.width),
    height: props.height === "fill" ? "100%" : px(props.height),
    ...sizeLimitsOf(props),
    aspectRatio: ratioOf(props),
    background: layeredBackground(props),
    backdropFilter: glass === undefined ? undefined : "blur(20px) saturate(180%)",
    filter: blur,
    border: borderOf(props.border),
    boxShadow: shadowOf(props.shadow),
    translate: offsetOf(props.offset),
    borderRadius: uniform,
    // 角ごとは書字方向に従う論理プロパティで書く（start は日本語・英語では左）。
    ...(uniform === undefined && corners !== undefined
      ? { borderStartStartRadius: corners[0], borderStartEndRadius: corners[1], borderEndStartRadius: corners[2], borderEndEndRadius: corners[3] }
      : {}),
    // 角ごとのオブジェクトは {} でも切り抜く（仕様 12 節）。数の 0 は今までどおり切り抜かない。
    overflow: (uniform !== undefined ? uniform > 0 : corners !== undefined) || clipped ? "hidden" : undefined,
    clipPath: clipped ? `inset(0 round ${corners === undefined || uniform !== undefined ? `${uniform ?? 0}px` : `${corners[0]}px ${corners[1]}px ${corners[3]}px ${corners[2]}px`})` : undefined,
    opacity: typeof props.opacity === "number" && props.opacity >= 0 && props.opacity <= 1 ? props.opacity : undefined,
    boxSizing: "border-box",
  });
}

/**
 * 12 節の `cornerRadius` を、上の始め・上の終わり・下の始め・下の終わりの 4 つの半径にする。長さなら 4 つ同じ、オブジェクトなら
 * 角ごと（書かない角・読めない角は 0）。読めなければ undefined（角丸なし）。枠に収まらないときの縮め方は CSS の決まりに任せる
 * （4 つをそろえて縮める。端末は 12 節の順で縮めるので、大きすぎる値ではずれる）。`clip-path` の角は物理の向き（左上から）で、
 * エディタの見本は左から右の画面だけを描く。
 */
export function cornersOf(value: Json | undefined): [number, number, number, number] | undefined {
  const all = px(value);
  if (all !== undefined) return [all, all, all, all];
  if (!isObject(value)) return undefined;
  const corner = (key: string) => px(value[key]) ?? 0;
  return [corner("topStart"), corner("topEnd"), corner("bottomStart"), corner("bottomEnd")];
}

/**
 * 12 節の `offset` を CSS の `translate` にする（並びの大きさは変えず、描く所だけずらす。端末と同じ）。エディタの見本は左から
 * 右の画面だけを描くので、x の正は右。オブジェクトでなければ undefined、読めない軸は 0。CSS の translate は重なりで前の要素を
 * 上に描くことがある（端末は後ろの兄弟が上）。重ねる見本は負の y で前の要素に重ねる形にする。
 */
export function offsetOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const axis = (v: Json | undefined) => (typeof v === "number" && Math.abs(v) <= 1000 ? v : 0);
  const x = axis(value.x);
  const y = axis(value.y);
  return x === 0 && y === 0 ? undefined : `${x}px ${y}px`;
}

/** 値が undefined のキーを除く（後から重ねたときに、前の指定を消さないため）。 */
function defined(style: CSSProperties): CSSProperties {
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as CSSProperties;
}

/**
 * `fontFamily`（12 節）の汎用の書体を CSS にする。`@font/名前` はアプリが登録する書体なので、同じ名前の書体を先頭に置き、
 * 標準の書体を代わりにする（エディタの画面がその書体を読み込んでいれば同じ書体で、無ければ標準の書体で描く）。
 */
const FAMILIES: Readonly<Record<string, string>> = {
  serif: 'ui-serif, "New York", "Noto Serif", Georgia, serif',
  monospace: 'ui-monospace, "SF Mono", "Droid Sans Mono", Menlo, monospace',
  rounded: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif',
};

export function fontFamilyOf(value: Json | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const named = /^@font\/(.+)$/.exec(value)?.[1];
  // 名前は CSS の文字列に入れるので、引用符・バックスラッシュ・改行を含む名前は使わない（標準の書体で描く）。
  if (named !== undefined) return /^[^"\\\n\r]{1,256}$/.test(named) ? `"${named}", system-ui, sans-serif` : undefined;
  return Object.hasOwn(FAMILIES, value) ? FAMILIES[value] : undefined;
}

/** 見本で描く文字の本来の行の高さ（字の大きさの倍）。 */
const NATURAL_LINE_HEIGHT = 1.25;

/** `lineHeight`（0 より大きく 1000 以下）・`letterSpacing`（-100 以上 100 以下）・`textDecoration` を CSS にする。 */
export function textDetailsOf(props: JsonObject): CSSProperties {
  const lineHeight = typeof props.lineHeight === "number" && props.lineHeight > 0 && props.lineHeight <= 1000 ? props.lineHeight : undefined;
  const spacing = typeof props.letterSpacing === "number" && Math.abs(props.letterSpacing) <= 100 ? props.letterSpacing : undefined;
  const decoration = props.textDecoration === "underline" ? "underline" : props.textDecoration === "strikethrough" ? "line-through" : undefined;
  return defined({
    fontFamily: fontFamilyOf(props.fontFamily),
    fontStyle: props.italic === true ? "italic" : undefined,
    // 書体の本来の行の高さ（見本では 1.25 倍）より小さい値は、本来の高さで止める（仕様 12 節。行が重ならない）。
    lineHeight: lineHeight !== undefined ? `max(${lineHeight}px, ${NATURAL_LINE_HEIGHT}em)` : undefined,
    letterSpacing: spacing !== undefined ? `${spacing}px` : undefined,
    textDecoration: decoration,
  });
}

/**
 * 1 行に限る文字（`maxLines: 1`）を、折り返さずに 1 行で右の端を「…」にして出せるか。端末（SwiftUI の `lineLimit(1)`・Compose の
 * `maxLines = 1` と Ellipsis）は字の途中で切って「…」にするが、`-webkit-line-clamp` は語の切れ目で折り返してから 2 行目を隠すので、
 * 「ACME DEV ブログ」が「ACME DEV…」になる（端末は「ACME DEV ブ…」）。`line` は値を埋めた後に描く文字（text は部分をつないだもの、button は title）。
 * 行の区切りを含む文字は、折り返さない書き方だと区切りの後ろまで 1 行に並ぶので line-clamp のまま。
 */
function singleLine(line: string | undefined): boolean {
  return line !== undefined && !/[\n\r\v\f\u0085\u2028\u2029]/.test(line);
}

/**
 * 幅を数・テーマの名前で決めた部品か。折り返さない文字は中身の幅まで広がるので、決めていなければ親の幅（`maxWidth: 100%`）で抑えて
 * 「…」を出す。決めた幅は端末でもその幅のまま（親からはみ出す）なので抑えない。
 */
function fixedWidth(width: Json | undefined): boolean {
  return typeof width === "number" || (typeof width === "string" && width.startsWith("@"));
}

/** 文字を出す部品の文字のスタイル（13 節の既定: 17・明るい表示の黒・先頭揃え）。 */
export function textStyleOf(props: JsonObject, line?: string): CSSProperties {
  const maxLines = typeof props.maxLines === "number" && Number.isInteger(props.maxLines) && props.maxLines >= 1 && props.maxLines <= 1000 ? props.maxLines : undefined;
  return {
    color: color(props.color) ?? CANVAS_FOREGROUND,
    fontSize: fontSizeOf(props.fontSize) ?? DEFAULT_FONT_SIZE,
    fontWeight: fontWeightOf(props.fontWeight) ?? 400,
    textAlign: props.textAlign === "center" ? "center" : props.textAlign === "end" ? "end" : "start",
    lineHeight: NATURAL_LINE_HEIGHT,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    // … なしで切る文字は、折り返しをそのままにして内側の枠（clipHeightOf）で行の数を切る。
    ...(clipHeightOf(props) !== undefined ? { ...(fixedWidth(props.width) ? {} : { maxWidth: "100%", minWidth: 0 }) } : maxLines === 1 && singleLine(line) ? { whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis", ...(fixedWidth(props.width) ? {} : { maxWidth: "100%", minWidth: 0 }) } : maxLines !== undefined ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: maxLines, overflow: "hidden" } : {}),
    ...textDetailsOf(props),
  };
}

/**
 * `textOverflow: "clip"`（12 節）で見せる高さ（内側の枠の maxHeight）。`maxLines` 行ぶんと、数で決めた `height` に丸ごと入る行の
 * 小さいほう（1 行は出す）。… で切る・行の数も高さも決めていない・縮める指定が効くなら `undefined`。
 */
export function clipHeightOf(props: JsonObject): string | undefined {
  const lines = props.maxLines;
  if (props.textOverflow !== "clip" || minimumScaleOf(props) !== undefined) return undefined;
  const limit = typeof lines === "number" && Number.isInteger(lines) && lines >= 1 && lines <= 1000 ? `${lines}lh` : undefined;
  if (typeof props.height !== "number") return limit;
  const whole = "max(1lh, round(down, 100%, 1lh))";
  return limit === undefined ? whole : `min(${limit}, ${whole})`;
}

/** 部分（`text` の `spans`）の数の上限（13.6 節）。超えた分は描かない。 */
export const MAX_SPANS = 1000;

/**
 * `text` の `spans`（13.6 節）を、描く部分の並びにする。配列でなければ `null`（`text` を描く）。オブジェクトでない要素は飛ばし、
 * 1000 個を超えた分は捨てる。リンクの部分の色は、最初のリンクの部分の `color`（無ければノードの文字の色）にそろえる。
 */
export function spansOf(props: JsonObject): { text: Json | undefined; style: CSSProperties }[] | null {
  if (!Array.isArray(props.spans)) return null;
  const spans = props.spans.slice(0, MAX_SPANS).filter(isObject);
  const isLink = (span: JsonObject) => span.link !== undefined && span.link !== null;
  const firstLink = spans.find(isLink);
  const linkColor = firstLink === undefined ? undefined : color(firstLink.color);
  return spans.map((span) => ({
    text: span.text,
    style: defined({
      fontSize: fontSizeOf(span.fontSize),
      fontWeight: fontWeightOf(span.fontWeight),
      color: isLink(span) ? linkColor : color(span.color),
      backgroundColor: color(span.backgroundColor),
      fontStyle: span.italic === true ? "italic" : span.italic === false ? "normal" : undefined,
      fontFamily: fontFamilyOf(span.fontFamily),
      // CSS の線は子で消せないので、spans のときは外の枠に線を付けず（ScreenPreview）、部分ごとに「部分の指定、無ければノードの指定」で付ける。
      textDecoration: decorationOf(isDecoration(span.textDecoration) ? span.textDecoration : props.textDecoration),
    }),
  }));
}

/**
 * `text` の `format: markdown`（13.6 節）で読んだ部分 1 つの見た目。リンクは `linkColor`（既定 #007AFF）、文の中のコードは等幅で
 * `codeBackground`（既定は薄い灰色）の塗り。線はノードの指定に部分の取り消し線を重ねる。
 */
export function inlineSpanStyle(span: InlineSpan | HtmlSpan, props: JsonObject): CSSProperties {
  const base = isDecoration(props.textDecoration) ? props.textDecoration : undefined;
  return defined({
    fontWeight: span.bold ? 700 : undefined,
    fontStyle: span.italic ? "italic" : undefined,
    color: span.link !== undefined ? (color(props.linkColor) ?? "#007AFF") : undefined,
    fontFamily: span.code ? fontFamilyOf("monospace") : undefined,
    backgroundColor: span.code ? (color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)") : undefined,
    textDecoration: decorationOf(span.strike ? "strikethrough" : "underline" in span && span.underline ? "underline" : base),
  });
}

/** `markdown` のかたまり（見本の表示用。13.7 節）。 */
export type MarkdownPreviewBlock =
  | { kind: "paragraph"; spans: InlineSpan[] }
  | { kind: "heading"; level: number; spans: InlineSpan[] }
  | { kind: "list"; markers: string[]; items: InlineSpan[][] }
  | { kind: "code"; text: string }
  | { kind: "divider" };

/** 見出しの文字の大きさ（13.7 節。レベル 1・2・3・4 以上）。 */
export function markdownHeadingSize(level: number): number {
  return level === 1 ? 28 : level === 2 ? 22 : level === 3 ? 20 : 17;
}

/** `markdown` の `text` を読む長さの上限（コードポイント。13.7 節）。 */
export const MAX_MARKDOWN_LENGTH = 20_000;

/**
 * `markdown` の文字を、見本に描くかたまりに分ける。端末の描き方（コアの `SduiMarkdown`）をなぞったもので、
 * 共有の表（schema/samples/components/markdown.json）で同じ結果になることを確かめる。
 */
export function markdownPreview(text: string): MarkdownPreviewBlock[] {
  const cps = Array.from(text);
  const source = cps.length > MAX_MARKDOWN_LENGTH ? cps.slice(0, MAX_MARKDOWN_LENGTH).join("") : text;
  const blocks: MarkdownPreviewBlock[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { mark: string; start: number; markers: string[]; items: string[] } | null = null;
  // 箇条書きの後に空行があったか（その後の印の無い行は新しい段落）。
  let blankAfterItem = false;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", spans: inlineMarkdown(paragraph.join("\n")) });
    paragraph = [];
    if (list !== null) blocks.push({ kind: "list", markers: list.markers, items: list.items.map((item) => inlineMarkdown(item)) });
    list = null;
    blankAfterItem = false;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fence = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence && !(fence[2]?.startsWith("`") && fence[3]?.includes("`"))) {
      flush();
      const mark = fence[2] ?? "```";
      // 中身の行は、囲みの字下げの数までの空白を外す。
      const indent = fence[1]?.length ?? 0;
      const dedent = (l: string) => l.slice(Math.min(indent, /^ */.exec(l)?.[0].length ?? 0));
      const closes = (l: string) => {
        const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(l);
        return m !== null && m[1]?.[0] === mark[0] && (m[1]?.length ?? 0) >= mark.length;
      };
      const body: string[] = [];
      for (i++; i < lines.length && !closes(lines[i] ?? ""); i++) body.push(dedent(lines[i] ?? ""));
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const level = headingLevel(line);
    if (level > 0) {
      flush();
      blocks.push({ kind: "heading", level, spans: inlineMarkdown(headingText(line, level)) });
      continue;
    }
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      flush();
      blocks.push({ kind: "divider" });
      continue;
    }
    const item = /^ {0,3}(?:([-*+])|(\d{1,9})([.)]))(?:[ \t]+(.*)|$)/.exec(line);
    if (item) {
      const mark = item[1] ?? item[3] ?? "-";
      if (paragraph.length > 0 || (list !== null && list.mark !== mark)) flush();
      if (list === null) list = { mark, start: item[2] === undefined ? 0 : Number(item[2]), markers: [], items: [] };
      list.markers.push(item[2] === undefined ? "•" : `${list.start + list.items.length}.`);
      list.items.push(item[4] ?? "");
      blankAfterItem = false;
      continue;
    }
    if (/^[ \t]*$/.test(line)) {
      if (list !== null) blankAfterItem = true;
      else if (paragraph.length > 0) flush();
      continue;
    }
    if (list !== null && !blankAfterItem) {
      list.items.push(`${list.items.pop() ?? ""}\n${line.trim()}`);
      continue;
    }
    if (list !== null) flush();
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** 行頭の `#` の見出しのレベル（見出しでなければ 0）。 */
function headingLevel(line: string): number {
  const m = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line);
  return m?.[1]?.length ?? 0;
}

/** 見出しの文字（前後の空白と、末尾の `#` の並びを外す）。正規表現の後戻りを避けて、手で外す。 */
function headingText(line: string, level: number): string {
  let body = line.trimStart().slice(level).trim();
  let end = body.length;
  while (end > 0 && body[end - 1] === "#") end--;
  if (end === 0) return "";
  if (end < body.length && (body[end - 1] === " " || body[end - 1] === "\t")) body = body.slice(0, end).trimEnd();
  return body;
}

/** 読める `textDecoration` か（読めない値は指定なしで、ノードの線のまま）。 */
function isDecoration(value: Json | undefined): boolean {
  return value === "none" || value === "underline" || value === "strikethrough";
}

/** `textDecoration` を CSS の線にする（`none`・指定なしは線なし）。 */
function decorationOf(value: Json | undefined): "underline" | "line-through" | "none" {
  return value === "underline" ? "underline" : value === "strikethrough" ? "line-through" : "none";
}

/** `column` の子の横の揃え（既定 start）・`row` の子の縦の揃え（既定 center）。 */
export function alignItemsOf(type: "column" | "row", value: Json | undefined): CSSProperties["alignItems"] {
  if (value === "start") return "flex-start";
  if (value === "center") return "center";
  if (value === "end") return "flex-end";
  return type === "column" ? "flex-start" : "center";
}

const STACK_ALIGN: Readonly<Record<string, readonly [string, string]>> = {
  topStart: ["start", "start"],
  top: ["start", "center"],
  topEnd: ["start", "end"],
  start: ["center", "start"],
  center: ["center", "center"],
  end: ["center", "end"],
  bottomStart: ["end", "start"],
  bottom: ["end", "center"],
  bottomEnd: ["end", "end"],
};

/** `stack` の子の置き場所（既定 topStart）。[縦, 横] を CSS の grid の align / justify にする。 */
export function stackAlignOf(value: Json | undefined): Pick<CSSProperties, "alignItems" | "justifyItems"> {
  const [vertical, horizontal] = (typeof value === "string" && Object.hasOwn(STACK_ALIGN, value) ? STACK_ALIGN[value] : undefined) ?? ["start", "start"];
  return { alignItems: vertical, justifyItems: horizontal };
}

/** プラットフォームごとの見た目（文字の書体・区切り線の色・スイッチ・端末の枠）。 */
export interface PlatformLook {
  fontFamily: string;
  dividerColor: string;
  /** textField の薄い文字（placeholder）の不透明度（iOS は UITextField の既定の色、Android は Compose のレンダラの値）。 */
  placeholderOpacity: number;
  statusBarHeight: number;
  /** 画面の下の帯（iOS のホームインジケータ・Android のナビゲーションバー）の高さ。 */
  bottomBarHeight: number;
}

export const LOOKS: Readonly<Record<Platform, PlatformLook>> = {
  ios: {
    // エディタは外部の書体を読まない。手元にある書体から、iOS の SF・ヒラギノに近いものを選ぶ（Mac ならそのもの）。
    // Mac 以外では、日本語を OS の標準の日本語の書体にする（中国語の書体で漢字を描かないよう、日本語の書体を先に並べる）。
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", system-ui, sans-serif',
    dividerColor: "rgba(60, 60, 67, 0.18)",
    placeholderOpacity: 0.3,
    statusBarHeight: 47,
    bottomBarHeight: 34,
  },
  android: {
    // Android の Roboto・Noto Sans CJK JP。無い端末（Mac など）では、OS の標準の書体と日本語の書体で描く。
    fontFamily: 'Roboto, "Noto Sans JP", "Noto Sans CJK JP", -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", Meiryo, system-ui, sans-serif',
    dividerColor: "rgba(136, 136, 136, 0.3)",
    placeholderOpacity: 0.4,
    statusBarHeight: 24,
    bottomBarHeight: 24,
  },
};

/** 描く見た目ごとの、画面の背景・既定の文字の色・区切り線の色（OS の標準の色に合わせる）。 */
export interface CanvasColors {
  background: string;
  foreground: string;
  divider: string;
}

export const CANVAS_COLORS: Readonly<Record<"light" | "dark", Readonly<Record<Platform, CanvasColors>>>> = {
  light: {
    ios: { background: "#FFFFFF", foreground: "#000000", divider: LOOKS.ios.dividerColor },
    android: { background: "#FFFFFF", foreground: "#000000", divider: LOOKS.android.dividerColor },
  },
  dark: {
    // iOS の systemBackground・label・separator（ダーク）、Material 3 の background・onBackground（ダーク）。
    ios: { background: "#000000", foreground: "#FFFFFF", divider: "rgba(84, 84, 88, 0.65)" },
    android: { background: "#141218", foreground: "#FFFFFF", divider: "rgba(136, 136, 136, 0.3)" },
  },
};

/** 既定の文字の色。画面の枠が見た目に合わせて `--sdui-fg` を決める（無ければ黒）。 */
export const CANVAS_FOREGROUND = "var(--sdui-fg, #000000)";
/** 既定の区切り線の色。画面の枠が `--sdui-divider` を決める。 */
export const CANVAS_DIVIDER = "var(--sdui-divider, rgba(60, 60, 67, 0.18))";

/** picker・datePicker の、どれも選んでいないときの薄い文字の不透明度（両方のレンダラで 0.5）。 */
export const PICKER_PLACEHOLDER_OPACITY = 0.5;

/** スイッチ（toggle）の見た目。iOS・Android とも同じ形で描く（Compose のレンダラも iOS に似せたスイッチを描く）。 */
export const SWITCH = { width: 51, height: 31, knob: 27, on: "#34C759", off: "rgba(120, 120, 128, 0.16)" } as const;
/** Android の Material 3 のスイッチ（地 52×32、切ったときのつまみ 16・入れたとき 24、枠 2）。 */
export const M3_SWITCH = { width: 52, height: 32, knobOff: 16, knobOn: 24, on: "#6750A4", off: "#E6E0E9", outline: "#79747E" } as const;

/** 選ぶ印・押す・つかむ（ScreenPreview の Node が付ける data-path・onClick など）。部品の絵のいちばん外の要素に渡す（渡し忘れると、キャンバスで選べない）。 */
export type PartAttributes = Omit<HTMLAttributes<HTMLElement>, "style" | "color">;

export const placeholder: CSSProperties = {
  border: "1px dashed #aaa",
  borderRadius: 6,
  padding: 8,
  color: "#666",
  fontSize: 12,
};

/**
 * `stack` の升目。親が渡す大きさで止める向き（row の中なら縦、column の中なら横、それ以外は両方。仕様 13 節）だけ、
 * 中身の大きさで親を押し広げないように 0 から始める。並べる向きは中身の大きさを下限に残す（詰まっても重ならない）。
 * ただし並べる向きでも、自分の大きさが決まっている（`fill` で残りを分け合う・長さを書いた）なら、その大きさで止める
 * （横のスクロールに並べた札が、1 行の文字の長さで札の幅を超えて広がっていた。端末の ZStack・Box も決めた幅に収める）。
 */
export function stackTracks(axis: "row" | "column" | null, props: JsonObject): CSSProperties {
  const bounded = "minmax(0, 1fr)";
  const sized = (value: Json | undefined): boolean => value === "fill" || typeof value === "number";
  return {
    gridTemplateColumns: axis === "row" && !sized(props.width) ? "auto" : bounded,
    gridTemplateRows: axis === "column" && !sized(props.height) ? "auto" : bounded,
  };
}
