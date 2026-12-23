// HTML の取り込み（html-import.ts）が使う、CSS の計算済みの値を sdui-json-native の値に変える純粋な関数。
// 色・グラデーション（background の linear・radial）・重ねて置いた要素の寄せ先（stack の alignment と余白）。React にも DOM にも触れない。

import { hex } from "./layout-convert.ts";
import type { FigmaNode, FigmaPaint } from "./layout-tree.ts";
import type { HtmlImportWarning, SnapshotBox, SnapshotStyle } from "./html-import.ts";
import type { JsonObject } from "./json.ts";
import { parseCssColor, type Rgba } from "./html-color.ts";
import { fail, ok, type Result } from "./result.ts";

export type { Rgba } from "./html-color.ts";

/** 計算済みの色を読む（rgb()・transparent と CSS Color 4 の color()・oklch() など。html-color.ts）。ほかの書き方は undefined。 */
export function parseColor(value: string | undefined): Rgba | undefined {
  return parseCssColor(value);
}

/** 色を sdui-json-native の `#RRGGBB`・`#RRGGBBAA` にする。 */
export function colorHex(color: Rgba): string {
  return hex(color.r, color.g, color.b, color.a);
}

/** 括弧の外にある区切りで分ける（`rgb(0, 0, 0)` の中の , で切らない）。 */
export function splitTopLevel(source: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === separator && depth === 0) {
      parts.push(source.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(source.slice(start));
  return parts.map((p) => p.trim());
}

/** グラデーションを読んだ結果。`notes` は丸めた所（知らせに出す）。 */
export type Gradient = { background: JsonObject; notes: string[]; layer?: string };
/** グラデーションを読んだ結果。 */
export type GradientResult = Result<Gradient>;

const SIDES: Record<string, string> = { top: "top", bottom: "bottom", left: "start", right: "end" };

/** 向き（度。0 が上へ、時計回り）→ 始点と終点。45 度ごとの 8 方向だけ書ける。 */
const DIRECTIONS: ReadonlyArray<[string, string]> = [
  ["bottom", "top"], ["bottomStart", "topEnd"], ["start", "end"], ["topStart", "bottomEnd"],
  ["top", "bottom"], ["topEnd", "bottomStart"], ["end", "start"], ["bottomEnd", "topStart"],
];

const MAX_COLORS = 16;

/**
 * 計算済みの `background-image` のグラデーション 1 枚を、`background` の `{linear}`・`{radial}` にする（仕様 12 節）。
 * 重ねた背景・繰り返し・px の位置・読めない色は error。向きは 45 度ごとに、放射の大きさ・形は近いものに丸めて notes に出す。
 * `aspect` は枠の幅 ÷ 高さ（斜めの角度が角から角の向きとずれるかの判定に使う）。
 * `size`（枠の大きさ）があれば、まっすぐなグラデーションの px の位置を線の長さの割合にする（0px はいつでも 0%）。
 */
export function parseGradient(value: string, aspect = 1, size?: { width: number; height: number }, layerSizes?: string): GradientResult {
  const layers = splitTopLevel(value.trim(), ",");
  if (layers.length > 1) return topOpaqueLayer(layers, layerSizes, aspect, size);
  // 層ごとの大きさの並び（`10px 10px, auto`）が渡れば、1 層でも最初の大きさが枠を覆うか確かめる（覆わなければ繰り返す背景）。
  if (layerSizes !== undefined && layerSizes.includes(",") && !COVERING_SIZE.test(splitTopLevel(layerSizes, ",")[0] || "auto")) return fail("大きさを決めた（繰り返す）背景");
  const match = /^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(value.trim());
  if (match === null) return fail(/^(?:repeating-)?conic-gradient\(/.test(value.trim()) ? "円錐のグラデーション（conic）" : "グラデーションでない背景の画像");
  if (match[1] !== undefined) return fail("繰り返すグラデーション");
  const kind = match[2] as "linear" | "radial";
  const args = splitTopLevel(match[3]!, ",");
  const notes: string[] = [];
  const out: JsonObject = {};
  // 最初の引数が色で始まらなければ、向き・形の指定。
  let first = args[0] ?? "";
  let lead = "";
  if (!/^(?:(?:rgba?|color|oklch|oklab|lab|lch)\(|transparent)/i.test(first)) {
    args.shift();
    lead = first;
    if (kind === "linear") {
      const direction = linearDirection(first, notes, aspect);
      if (direction === null) return fail(`グラデーションの向き「${first}」`);
      if (direction[0] !== "top" || direction[1] !== "bottom") {
        out.from = direction[0];
        out.to = direction[1];
      }
    } else {
      const shape = radialShape(first, notes);
      if (shape === null) return fail(`放射状のグラデーションの形「${first}」`);
      Object.assign(out, shape);
    }
  } else if (kind === "radial") {
    // 既定は真ん中の farthest-corner の楕円（角まで届く）。sdui-json-native の半径は辺に接して 0.5 なので、角まで 0.71。
    out.radius = 0.71;
  }
  const stops = colorStops(args, notes, kind === "linear" && size !== undefined ? gradientLine(lead, size) : undefined);
  if (!stops.ok) return stops;
  const { colors, stops: at } = stops.value;
  if (colors.length < 2 || colors.length > MAX_COLORS) return fail(`色が ${colors.length} 個のグラデーション（2〜${MAX_COLORS} 個だけ）`);
  const body: JsonObject = { colors };
  if (at !== undefined) body.stops = at;
  return ok({ background: { [kind]: { ...body, ...out } }, notes });
}

/** 枠を覆う大きさの層か（background-size の 1 つ。既定の auto・cover・100% 100%）。 */
const COVERING_SIZE = /^(?:auto(?: auto)?|cover|contain|100%(?: (?:100%|auto))?|auto 100%)$/;
/** グラデーションの中の色（計算済みの値の書き方）。 */
const LAYER_COLOR = /(?:rgba?|color|oklch|oklab|lab|lch|hsla?)\([^)]*\)|transparent/gi;

/** 色がみな不透明なグラデーションの層か（枠を覆えば、その下の層と background-color は見えない）。 */
function opaqueGradient(layer: string): boolean {
  if (!/^(?:repeating-)?(?:linear|radial)-gradient\(/.test(layer)) return false;
  const colors = layer.match(LAYER_COLOR) ?? [];
  return colors.length > 0 && colors.every((c) => parseColor(c)?.a === 1);
}

/**
 * 重ねた背景（上の層ほど先に書く）を、見える層 1 枚にする。CSS は層を下から順に塗るので、枠を覆う不透明な層より下の層と
 * background-color は見えない。いちばん上の不透明な層を描き、その上に重ねた透ける層（光を当てたような放射のグラデーション）は
 * 1 枚の background に重ねられないので飛ばして知らせる。不透明な層が無い・上に画像の層があるなら error（今までどおり飛ばす）。
 * 地の濃いグラデーションの上に白い文字を置いたヒーローで、地が消えて白い文字が白い地に乗っていた（#790）。
 */
function topOpaqueLayer(layers: string[], layerSizes: string | undefined, aspect: number, size?: { width: number; height: number }): GradientResult {
  const sizes = splitTopLevel((layerSizes ?? "auto").trim(), ",");
  const index = layers.findIndex((layer, i) => opaqueGradient(layer) && COVERING_SIZE.test(sizes[i % sizes.length] || "auto"));
  const above = layers.slice(0, Math.max(0, index));
  if (index < 0 || above.some((layer) => !/^(?:linear|radial)-gradient\(/.test(layer))) return fail("重ねた背景（複数のグラデーション・画像）");
  const one = parseGradient(layers[index]!, aspect, size, undefined);
  if (!one.ok) return one;
  if (above.length === 0) return ok({ ...one.value, layer: layers[index]! });
  return ok({ ...one.value, layer: layers[index]!, notes: [...one.value.notes, `重ねた背景は、枠を覆ういちばん上の不透明なグラデーションだけを描いた（その上に重ねたグラデーション ${above.length} 枚（透ける層・枠を覆わない層）は重ねられないので飛ばした）`] });
}

function linearDirection(arg: string, notes: string[], aspect: number): [string, string] | null {
  const to = /^to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?$/.exec(arg.trim());
  if (to !== null) {
    const a = to[1]!;
    const b = to[2];
    const vertical = [a, b].find((s) => s === "top" || s === "bottom");
    const horizontal = [a, b].find((s) => s === "left" || s === "right");
    const end = vertical !== undefined && horizontal !== undefined ? `${vertical}${SIDES[horizontal] === "start" ? "Start" : "End"}` : SIDES[(vertical ?? horizontal)!]!;
    const opposite: Record<string, string> = {
      top: "bottom", bottom: "top", start: "end", end: "start",
      topStart: "bottomEnd", topEnd: "bottomStart", bottomStart: "topEnd", bottomEnd: "topStart",
    };
    return [opposite[end]!, end];
  }
  const angle = /^(-?\d+(?:\.\d+)?)(deg|turn|rad|grad)$/.exec(arg.trim());
  if (angle === null) return null;
  const n = Number(angle[1]);
  const deg = angle[2] === "turn" ? n * 360 : angle[2] === "rad" ? (n * 180) / Math.PI : angle[2] === "grad" ? n * 0.9 : n;
  const normalized = ((deg % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % 8;
  if (Math.abs(normalized - Math.round(normalized / 45) * 45) > 0.5) notes.push(`グラデーションの向き ${Math.round(normalized)} 度は、45 度ごとの近い向き（${index * 45} 度）にした`);
  // 斜めの向きは角から角に結ぶので、正方形でない枠では角度が変わる。
  else if (index % 2 === 1 && Math.abs(aspect - 1) > 0.05) notes.push(`グラデーションの向き ${index * 45} 度は、角から角への向きにした（正方形でない枠では傾きが変わる）`);
  return DIRECTIONS[index]!;
}

const KEYWORDS_X: Record<string, number> = { left: 0, center: 0.5, right: 1 };
const KEYWORDS_Y: Record<string, number> = { top: 0, center: 0.5, bottom: 1 };

function radialShape(arg: string, notes: string[]): JsonObject | null {
  const [shapePart = "", position] = arg.trim().split(/\s+at\s+|^at\s+/);
  const out: JsonObject = {};
  const words = shapePart.trim() === "" ? [] : shapePart.trim().split(/\s+/);
  const size = words.find((w) => /^(?:closest|farthest)-(?:side|corner)$/.test(w)) ?? "farthest-corner";
  if (words.some((w) => /\d/.test(w))) return null;
  if (words.includes("circle")) notes.push("円のグラデーションは、枠と同じ縦横比の楕円にした");
  let cx = 0.5;
  let cy = 0.5;
  if (position !== undefined) {
    const parts = position.trim().split(/\s+/);
    const read = (word: string | undefined, keywords: Record<string, number>): number | undefined => {
      if (word === undefined) return 0.5;
      if (Object.hasOwn(keywords, word)) return keywords[word];
      const percent = /^(-?\d+(?:\.\d+)?)%$/.exec(word);
      return percent === null ? undefined : Math.min(1, Math.max(0, Number(percent[1]) / 100));
    };
    // 「top left」のように縦を先に書いたものは入れ替える。
    let [px, py] = parts;
    if (px !== undefined && Object.hasOwn(KEYWORDS_Y, px) && px !== "center" && (py === undefined || Object.hasOwn(KEYWORDS_X, py))) [px, py] = [py, px];
    const x = read(px, KEYWORDS_X);
    const y = read(py, KEYWORDS_Y);
    if (x === undefined || y === undefined || parts.length > 2) return null;
    if (x !== 0.5 || y !== 0.5) out.center = { x, y };
    cx = x;
    cy = y;
  }
  // 半径の、枠の幅・高さに対する比（CSS の楕円の大きさ）。corner は side の楕円を角まで広げたもので √2 倍。
  const pick = size.startsWith("closest") ? Math.min : Math.max;
  const factor = size.endsWith("corner") ? Math.SQRT2 : 1;
  const rx = pick(cx, 1 - cx) * factor;
  const ry = pick(cy, 1 - cy) * factor;
  if (Math.min(rx, ry) <= 0) return null;
  // sdui-json-native の半径は横・縦で同じ比なので、違うときは大きい方にして知らせる。
  if (Math.abs(rx - ry) > 0.01) notes.push(`放射状のグラデーションの大きさは、横と縦の比が違う（${rx.toFixed(2)}・${ry.toFixed(2)}）ので大きい方にした`);
  out.radius = Math.min(10, Math.round(Math.max(rx, ry) * 100) / 100);
  return out;
}

/** 色と位置の並び。位置が 1 つも無ければ等間隔（stops を書かない）。一部だけなら CSS と同じく間を等分する。 */
/** まっすぐなグラデーションの線の長さ（CSS Images 3）。向きの無い既定は上から下で高さ。読めない向きは undefined。 */
function gradientLine(direction: string, size: { width: number; height: number }): number | undefined {
  const { width: w, height: h } = size;
  const d = direction.trim();
  if (d === "" || d === "to top" || d === "to bottom") return h;
  if (d === "to left" || d === "to right") return w;
  // 角へ向かう向きは、線に直角な線が残りの 2 つの角を通る。
  if (/^to\s+(top|bottom)\s+(left|right)$|^to\s+(left|right)\s+(top|bottom)$/.test(d)) return w > 0 && h > 0 ? (2 * w * h) / Math.hypot(w, h) : undefined;
  const angle = /^(-?\d+(?:\.\d+)?)deg$/.exec(d);
  if (angle === null) return undefined;
  const a = (Number(angle[1]) * Math.PI) / 180;
  return Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
}

function colorStops(args: string[], notes: string[], line?: number): Result<{ colors: string[]; stops?: number[] }> {
  const colors: string[] = [];
  const positions: Array<number | undefined> = [];
  for (const arg of args) {
    // 位置は % か px（px は線の長さで割る。線の長さが分からなければ 0px だけ読める。12-09 の札の「0px」）。
    const match = /^((?:rgba?|color|oklch|oklab|lab|lch)\([^)]*\)|transparent)((?:\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:%|px))*)\s*(.*)$/i.exec(arg.trim());
    if (match === null) return fail(`グラデーションの色「${arg}」`);
    if (match[3] !== "") return fail(`グラデーションの位置「${match[3]}」（% と px だけ）`);
    const color = parseColor(match[1]);
    if (color === undefined) return fail(`グラデーションの色「${match[1]}」`);
    const words = (match[2] ?? "").trim().split(/\s+/).filter((s) => s !== "");
    const at: number[] = [];
    for (const word of words) {
      if (word.endsWith("%")) at.push(Number(word.slice(0, -1)) / 100);
      else if (Number(word.slice(0, -2)) === 0) at.push(0);
      else if (line !== undefined && line > 0) at.push(Number(word.slice(0, -2)) / line);
      else return fail(`グラデーションの位置「${word}」（線の長さが分からない px）`);
    }
    // 位置を 2 つ書いた色（`red 10% 20%`）は、同じ色を 2 つ並べたのと同じ。
    for (const p of at.length === 0 ? [undefined] : at) {
      colors.push(colorHex(color));
      positions.push(p);
    }
  }
  if (positions.every((p) => p === undefined)) return ok({ colors });
  const filled = [...positions];
  if (filled[0] === undefined) filled[0] = 0;
  if (filled[filled.length - 1] === undefined) filled[filled.length - 1] = 1;
  // 前より小さい位置は前に合わせる（CSS と同じ）。間の無い位置は前後を等分する。
  for (let i = 0; i < filled.length; i++) {
    if (filled[i] === undefined) {
      let j = i;
      while (filled[j] === undefined) j++;
      const from = filled[i - 1]!;
      const to = filled[j]!;
      for (let k = i; k < j; k++) filled[k] = from + ((to - from) * (k - i + 1)) / (j - i + 1);
    }
    if (i > 0 && filled[i]! < filled[i - 1]!) filled[i] = filled[i - 1];
  }
  if (filled.some((p) => p! < 0 || p! > 1)) notes.push("グラデーションの 0〜100% の外の位置は、端に寄せた");
  return ok({ colors, stops: filled.map((p) => Math.min(1, Math.max(0, Math.round(p! * 1000) / 1000))) });
}

type Rect = { x: number; y: number; width: number; height: number };

/** 重ねて置いた要素の寄せ先: 枠の中で近い辺（中央なら中央。ただし片方の辺との差が 1px 未満なら、触れているとみなしてその辺）と、その辺からの余白。はみ出した分は 0 にして overflow を立てる。 */
export function anchorOf(child: Rect, area: Rect): { alignment: string; padding: JsonObject; overflow: boolean } {
  const left = child.x - area.x;
  const right = area.x + area.width - (child.x + child.width);
  const top = child.y - area.y;
  const bottom = area.y + area.height - (child.y + child.height);
  // 近さは辺からの隔たりの大きさで比べる。枠の外へはみ出した辺は負になるので、そのまま比べると遠い方の辺に寄せてしまう
  // （高さ 0 の枠から 20px 下に置いて下へ 60px はみ出す見出しの帯を、下の辺に寄せて上へずらしていた）。
  const side = (a: number, b: number): boolean => Math.abs(a) < Math.abs(b);
  const h = Math.abs(left - right) < 2 && (Math.min(left, right) >= 1 || Math.abs(left - right) < 1) ? "center" : side(left, right) ? "start" : "end";
  const v = Math.abs(top - bottom) < 2 && (Math.min(top, bottom) >= 1 || Math.abs(top - bottom) < 1) ? "center" : side(top, bottom) ? "top" : "bottom";
  const padding: JsonObject = {};
  if (h === "start" && left > 0) padding.start = Math.round(left);
  if (h === "end" && right > 0) padding.end = Math.round(right);
  // 左右に同じだけ空けて真ん中に置いた子（left と right を両方決めた見出しなど）は、空きを左右の余白にする。中身なりの子は
  // 真ん中のままで変わらず、幅いっぱいに描く子（左揃えの文字）が層の端から始まらない。
  if (h === "center" && Math.min(left, right) >= 1) padding.start = padding.end = Math.round(Math.min(left, right));
  if (v === "top" && top > 0) padding.top = Math.round(top);
  if (v === "bottom" && bottom > 0) padding.bottom = Math.round(bottom);
  const names: Record<string, string> = {
    "top-start": "topStart", "top-center": "top", "top-end": "topEnd",
    "center-start": "start", "center-center": "center", "center-end": "end",
    "bottom-start": "bottomStart", "bottom-center": "bottom", "bottom-end": "bottomEnd",
  };
  return { alignment: names[`${v}-${h}`]!, padding, overflow: Math.min(left, right, top, bottom) < -1 };
}

// ---- スタイルの値（html-import.ts から使う） ----

export function present(value: string | undefined): boolean {
  return value !== undefined && value !== "" && value !== "none" && value !== "normal";
}

/** `12px` → 12。px 以外（計算済みのスタイルはふつう px）は undefined。 */
export function px(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  // ブラウザは大きな値を指数で書く（9999em の角丸は 3.35544e+07px）。
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)px$/i.exec(value.trim());
  return match === null ? undefined : Number(match[1]);
}

/** 枠の中身の幅（余白・枠線を除く）。 */
export function innerWidth(box: SnapshotBox): number {
  return box.width - (px(box.style["padding-left"]) ?? 0) - (px(box.style["padding-right"]) ?? 0) - border(box.style, "left") - border(box.style, "right");
}

/** 枠の中身の高さ（余白・枠線を除く）。 */
export function innerHeight(box: SnapshotBox): number {
  return box.height - (px(box.style["padding-top"]) ?? 0) - (px(box.style["padding-bottom"]) ?? 0) - border(box.style, "top") - border(box.style, "bottom");
}

export function border(style: SnapshotStyle, side: "top" | "right" | "bottom" | "left"): number {
  if (style[`border-${side}-style`] === "none" || style[`border-${side}-style`] === "hidden") return 0;
  return px(style[`border-${side}-width`]) ?? 0;
}

export function hasBox(style: SnapshotStyle): boolean {
  const filled = !clipsText(style) && (parseColor(style["background-color"])?.a ?? 0) > 0 || present(style["background-image"]);
  const padded = (["top", "right", "bottom", "left"] as const).some((side) => (px(style[`padding-${side}`]) ?? 0) > 0 || border(style, side) > 0);
  return filled || padded;
}

/** 背景を文字の形に切り抜く（background-clip: text）。背景は文字の塗りになり、枠には描かれない。 */
export function clipsText(style: SnapshotStyle): boolean {
  return style["background-clip"] === "text";
}

const CORNER_KEYS = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"] as const;

/** 角 1 つの丸み（px か %。% は短い辺に対して。楕円の 2 つ目の値は読まない）。読めなければ 0。 */
function cornerOf(box: SnapshotBox, key: (typeof CORNER_KEYS)[number]): number {
  const value = box.style[key];
  if (value === undefined) return 0;
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(value.trim());
  const r = percent !== null ? (Math.min(box.width, box.height) * Number(percent[1])) / 100 : px(value.split(/\s+/)[0]);
  return r !== undefined && r > 0 ? r : 0;
}

/**
 * 角ごとの丸み（左上・右上・右下・左下）を、CSS と同じく隣り合う 2 つの和が辺の長さを超えないように同じ割合で縮めたもの（#826）。
 * 4 隅が同じ（丸み無しを含む）なら undefined（`radius` の 1 つの値で書く）。左右は左から右へ書くページとして、左を start にする。
 */
export function corners(box: SnapshotBox): { topStart: number; topEnd: number; bottomEnd: number; bottomStart: number } | undefined {
  const [tl, tr, br, bl] = CORNER_KEYS.map((key) => cornerOf(box, key)) as [number, number, number, number];
  if (Math.abs(tl - tr) < 0.01 && Math.abs(tl - br) < 0.01 && Math.abs(tl - bl) < 0.01) return undefined;
  const ratio = (side: number, sum: number): number => (sum > side && sum > 0 ? side / sum : 1);
  const f = Math.min(ratio(box.width, tl + tr), ratio(box.width, bl + br), ratio(box.height, tl + bl), ratio(box.height, tr + br));
  const round = (r: number): number => Math.round(r * f * 100) / 100;
  return { topStart: round(tl), topEnd: round(tr), bottomEnd: round(br), bottomStart: round(bl) };
}

/** 角丸。4 隅のうちいちばん大きいもの（角ごとに違うときは、変換した後に `corners` で角ごとに書き直す）。 */
export function radius(box: SnapshotBox): number | undefined {
  let largest: number | undefined;
  for (const key of CORNER_KEYS) {
    const r = cornerOf(box, key);
    if (r > 0 && (largest === undefined || r > largest)) largest = r;
  }
  // 丸い角は短い辺の半分を超えない（ブラウザも同じに描く。999px と書く「丸いボタン」）。
  return largest === undefined ? undefined : Math.min(largest, Math.min(box.width, box.height) / 2);
}

export function opacityOf(style: SnapshotStyle): number | undefined {
  const opacity = Number.parseFloat(style.opacity ?? "1");
  return Number.isFinite(opacity) && opacity < 1 ? Math.max(0, opacity) : undefined;
}

export function textAlign(value: string | undefined): FigmaNode["textAlignHorizontal"] {
  switch (value) {
    case "center":
    case "-webkit-center":
      return "CENTER";
    case "right":
    case "end":
    case "-webkit-right":
      return "RIGHT";
    case "justify":
      return "JUSTIFIED";
    default:
      return "LEFT";
  }
}

/** 横並びの CSS の子の間（column-gap。normal は 0）。 */
export function cssGap(box: SnapshotBox): number {
  return px(box.style["column-gap"]) ?? 0;
}

/** flex の子のどれかが主軸の残りに伸びるか（flex-grow が 0 でない。snapshot は 0 を書かない）。 */
export function grows(box: SnapshotBox): boolean {
  return box.children.some((child) => child.style.position !== "absolute" && child.style.position !== "fixed" && (Number.parseFloat(child.style["flex-grow"] ?? "0") || 0) > 0);
}

/** 色の値を塗りにする（読めない色は知らせて飛ばす）。 */
export function paints(value: string | undefined, path: string[], mapper: { warnings: HtmlImportWarning[] } | null, what: string): FigmaPaint[] {
  if (value === undefined) return [];
  const color = parseColor(value);
  if (color === undefined) {
    mapper?.warnings.push({ path: path.join(" / "), message: `${what}「${value}」は読めないので飛ばした（rgb の色だけ）` });
    return [];
  }
  if (color.a === 0) return [];
  return [{ type: "SOLID", color: { r: color.r, g: color.g, b: color.b }, opacity: color.a }];
}

export function background(style: SnapshotStyle, path: string[], mapper: { warnings: HtmlImportWarning[] }): FigmaPaint[] {
  return paints(style["background-color"], path, mapper, "背景");
}
