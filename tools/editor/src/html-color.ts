// CSS の計算済みの色を、sRGB の 0〜1 の成分に読む純粋な関数（HTML の取り込み）。
// ブラウザは rgb() のほかに、CSS Color 4 の書き方（color(srgb …)・color(display-p3 …)・oklch()・oklab()・lab()・lch()）を
// 計算済みの値として返す（color-mix() や、ページが新しい色で書いたとき）。読めないと地の色が落ち、白い文字が白い地に乗る（#790）。
// sRGB の外の色（広い色域）は、sRGB の 0〜1 に切り詰める（端末の sdui-json-native の色は #RRGGBBAA）。

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** 関数の形の色（文字の形に切り抜いた背景のグラデーションから色を切り出すのに使う。transparent は数えない）。 */
export const COLOR_FUNCTION = /(?:rgba?|color|oklch|oklab|lab|lch)\([^()]*\)/gi;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** 数か % か none。`percent` は 100% に当たる値。読めなければ NaN。 */
function num(token: string | undefined, percent: number): number {
  if (token === undefined) return Number.NaN;
  if (token === "none") return 0;
  if (token.endsWith("%")) return (Number(token.slice(0, -1)) / 100) * percent;
  if (token.endsWith("deg")) return Number(token.slice(0, -3));
  return Number(token);
}

/** sRGB の伝達関数（線形 → ガンマ）。 */
function gamma(c: number): number {
  const sign = c < 0 ? -1 : 1;
  const abs = Math.abs(c);
  return sign * (abs <= 0.0031308 ? 12.92 * abs : 1.055 * abs ** (1 / 2.4) - 0.055);
}

/** sRGB のガンマ → 線形（display-p3 も同じ伝達関数）。 */
function linear(c: number): number {
  const sign = c < 0 ? -1 : 1;
  const abs = Math.abs(c);
  return sign * (abs <= 0.04045 ? abs / 12.92 : ((abs + 0.055) / 1.055) ** 2.4);
}

/** 線形 sRGB を 0〜1 のガンマの sRGB にする。 */
function fromLinear(r: number, g: number, b: number, a: number): Rgba {
  return { r: clamp01(gamma(r)), g: clamp01(gamma(g)), b: clamp01(gamma(b)), a: clamp01(a) };
}

/** XYZ（D65）→ 線形 sRGB。 */
function xyzToLinear(x: number, y: number, z: number): [number, number, number] {
  return [
    3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z,
    -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z,
    0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z,
  ];
}

/** OKLab → 線形 sRGB。 */
function oklabToLinear(l: number, a: number, b: number): [number, number, number] {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** CIE Lab（D50）→ XYZ（D65、Bradford で白色点を合わせる）。 */
function labToXyzD65(l: number, a: number, b: number): [number, number, number] {
  const e = 216 / 24389;
  const k = 24389 / 27;
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = (fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k) * 0.3457 / 0.3585;
  const y = l > k * e ? fy ** 3 : l / k;
  const z = (fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k) * (1 - 0.3457 - 0.3585) / 0.3585;
  return [
    0.9554734527042182 * x - 0.023098536874261423 * y + 0.0632593086610217 * z,
    -0.028369706963208136 * x + 1.0099954580058226 * y + 0.021041398966943008 * z,
    0.012314001688319899 * x - 0.020507696433477912 * y + 1.3303659366080753 * z,
  ];
}

/** display-p3 の線形 → XYZ（D65）。 */
function p3ToXyz(r: number, g: number, b: number): [number, number, number] {
  return [
    0.4865709486482162 * r + 0.26566769316909306 * g + 0.1982172852343625 * b,
    0.2289745640697488 * r + 0.6917385218365064 * g + 0.079286914093745 * b,
    0 * r + 0.04511338185890264 * g + 1.043944368900976 * b,
  ];
}

/**
 * 計算済みの色を読む。`rgb()`・`rgba()`（カンマ・空白・/ の透明度）、`transparent`、`color(srgb | srgb-linear | display-p3 …)`、
 * `oklab()`・`oklch()`・`lab()`・`lch()`。ほかの書き方（名前の色・hwb など、計算済みの値には出ないもの）は undefined。
 */
export function parseCssColor(value: string | undefined): Rgba | undefined {
  if (value === undefined) return undefined;
  const v = value.trim().toLowerCase();
  if (v === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const match = /^([a-z-]+)\(([^()]*)\)$/.exec(v);
  if (match === null) return undefined;
  const [main = "", alphaPart] = match[2]!.split("/").map((s) => s.trim());
  const alpha = alphaPart === undefined ? 1 : num(alphaPart, 1);
  const parts = main.split(/[\s,]+/).filter((s) => s !== "");
  const fn = match[1]!;
  let out: Rgba | undefined;
  if (fn === "rgb" || fn === "rgba") {
    // rgba(r, g, b, a) の 4 つ目は透明度。
    const a = parts.length === 4 && alphaPart === undefined ? num(parts[3], 1) : alpha;
    const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255) / 255);
    out = { r: clamp01(r!), g: clamp01(g!), b: clamp01(b!), a: clamp01(a) };
    if (parts.length < 3 || parts.length > 4) return undefined;
  } else if (fn === "color") {
    const [space, ...rest] = parts;
    if (rest.length !== 3) return undefined;
    const [r, g, b] = rest.map((p) => num(p, 1)) as [number, number, number];
    if (space === "srgb") out = { r: clamp01(r), g: clamp01(g), b: clamp01(b), a: clamp01(alpha) };
    else if (space === "srgb-linear") out = fromLinear(r, g, b, alpha);
    else if (space === "display-p3") out = fromLinear(...xyzToLinear(...p3ToXyz(linear(r), linear(g), linear(b))), alpha);
    else return undefined;
  } else if (fn === "oklab" || fn === "oklch") {
    if (parts.length !== 3) return undefined;
    const l = num(parts[0], 1);
    let a: number;
    let b: number;
    if (fn === "oklab") {
      a = num(parts[1], 0.4);
      b = num(parts[2], 0.4);
    } else {
      const c = num(parts[1], 0.4);
      const h = (num(parts[2], 1) * Math.PI) / 180;
      a = c * Math.cos(h);
      b = c * Math.sin(h);
    }
    out = fromLinear(...oklabToLinear(l, a, b), alpha);
  } else if (fn === "lab" || fn === "lch") {
    if (parts.length !== 3) return undefined;
    const l = num(parts[0], 100);
    let a: number;
    let b: number;
    if (fn === "lab") {
      a = num(parts[1], 125);
      b = num(parts[2], 125);
    } else {
      const c = num(parts[1], 150);
      const h = (num(parts[2], 1) * Math.PI) / 180;
      a = c * Math.cos(h);
      b = c * Math.sin(h);
    }
    out = fromLinear(...xyzToLinear(...labToXyzD65(l, a, b)), alpha);
  } else {
    return undefined;
  }
  return [out.r, out.g, out.b, out.a].every(Number.isFinite) ? out : undefined;
}
