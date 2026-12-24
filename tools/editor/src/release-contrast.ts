// 公開の前の検査のうち、文字・アイコンの色が、すぐ後ろに塗った地の色とほとんど同じで見えないものを見つける純粋な関数
// （release-check.ts から呼ぶ）。
//
// 見本のスクショのテストは「地に溶けた文字・アイコン」を絵で見つけるが、配信する画面には絵が無い。テーマを渡したときだけ、
// text・icon・button の props.color を、いちばん近い祖先（自分を含む）の props.background と比べ、見本のスクショのテストの
// 「見分けられる色」（ContrastCheck.distinguishable）と同じ決まりで見分けられなければ知らせる：明るさの比（WCAG のコントラスト比）が
// 1.5 未満で、赤・緑・青のどれの差も 48（0〜255）以下。テーマの明るい色・暗い色の両方で比べる（appearance が light / dark ならその片方）。
// 誤って知らせないよう、決まらないものは見ない：
// - 色・地はトークン（`@color/名前`）か `#RRGGBB`・`#RRGGBBAA`（透けた色は後ろの地に重ねて比べる。透けた地の後ろが分からなければ見ない）。
//   グラデーション・式の地は見ない。
// - 色が式なら、分かれ道が返す文字の定数（`?`・`:`・`??` のすぐ後ろ）を 1 つずつ比べる（地は式でないときだけ）。
// - stack の 2 つ目からの子と、重ねる差し込み口（leftOverlay・rightOverlay）の中は、後ろに何が描かれるか分からないので見ない。
// - 色を書いていない（既定の色）・祖先に地が無い（窓の色が分からない）ものは見ない。opacity は見ない（下げるだけなので）。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { NODE_SLOTS } from "./release-types.ts";

export interface ContrastIssue {
  path: string;
  message: string;
  /** 片方の見た目でだけ見えないとき、その見た目。両方（か、使う見た目の全部）なら null。 */
  mode: "light" | "dark" | null;
}

/** これより比が小さく、色の差も [MAX_CHANNEL_DIFF] 以下なら「見分けられない」（文字の読みやすさの基準 4.5 ではなく、溶けているかだけ）。 */
export const MIN_CONTRAST = 1.5;
/** 赤・緑・青のどれかの差（0〜255）がこれを超えれば、比が小さくても見分けられる（色相の違う同じ明るさの色）。 */
export const MAX_CHANNEL_DIFF = 48;

type Rgba = { r: number; g: number; b: number; a: number };
type Modes = { light: Rgba | null; dark: Rgba | null };
/** 地の色の候補（どれも透けていない）。1 つなら分かっている色、2 つなら透けた地を黒と白に重ねた両端。null は分からない。 */
type Ground = readonly Rgba[] | null;
type Grounds = { light: Ground; dark: Ground };

const MAX_DEPTH = 256;
const BRANCH_LITERAL = /(?:\?\??|:)\s*(['"])([^'"]*)\1/g;
/** 後ろに何が重なるか分からない差し込み口。 */
const OVERLAY_SLOTS = new Set(["leftOverlay", "rightOverlay"]);

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

function parseHex(value: string): Rgba | null {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value.trim());
  if (m === null) return null;
  const hex = m[1] ?? "";
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: m[2] === undefined ? 1 : parseInt(m[2], 16) / 255 };
}

/** 色 [value] が、アプリの使う見た目（ライト・ダーク）の全部で決まるか。テーマに無い名前・片方だけの色は決まらない。 */
export function resolvesColor(value: string, theme: Json): boolean {
  if (!isObject(theme)) return false;
  const found = resolve(value, isObject(theme.colors) ? theme.colors : {});
  return found !== null && usedModes(theme).every((mode) => found[mode] !== null);
}

/** アプリの使う見た目。テーマの appearance が light・dark ならその 1 つ、ほかは両方。 */
function usedModes(theme: JsonObject): Array<"light" | "dark"> {
  return theme.appearance === "light" || theme.appearance === "dark" ? [theme.appearance] : ["light", "dark"];
}

/** トークンか #RRGGBB を、明るい・暗い色にする。読めないものは null。 */
function resolve(value: string, colors: Readonly<Record<string, Json>>): Modes | null {
  const token = /^@color\/(.+)$/.exec(value);
  if (token === null) {
    const rgba = parseHex(value);
    return rgba === null ? null : { light: rgba, dark: rgba };
  }
  const entry = colors[token[1] ?? ""];
  if (typeof entry === "string") {
    const rgba = parseHex(entry);
    return rgba === null ? null : { light: rgba, dark: rgba };
  }
  if (!isObject(entry)) return null;
  const light = typeof entry.light === "string" ? parseHex(entry.light) : null;
  const dark = typeof entry.dark === "string" ? parseHex(entry.dark) : null;
  return light === null && dark === null ? null : { light, dark };
}

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (c: Rgba): number => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);

/** 透けた色を地に重ねた色。 */
const over = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
  a: 1,
});

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** 地の色を、その後ろの地に重ねた色。透けていて後ろが分からなければ、後ろが黒のときと白のときの両方。 */
function onGround(ground: Rgba | null, behind: Ground | undefined): Ground {
  if (ground === null) return null;
  return ground.a === 1 ? [ground] : (behind ?? [BLACK, WHITE]).map((under) => over(ground, under));
}

/** WCAG のコントラスト比（1〜21）。 */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const a = luminance(over(fg, bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** スクショのテストの ContrastCheck.distinguishable と同じ決まりで、地の上の色を見分けられるか。 */
export function distinguishable(fg: Rgba, bg: Rgba): boolean {
  const top = over(fg, bg);
  const diff = Math.max(Math.abs(top.r - bg.r), Math.abs(top.g - bg.g), Math.abs(top.b - bg.b)) * 255;
  return diff > MAX_CHANNEL_DIFF || contrastRatio(fg, bg) >= MIN_CONTRAST;
}

/** 色の書き方から、比べる色の文字（式なら分かれ道の文字の定数）。 */
function colorLiterals(value: Json | undefined): string[] {
  if (typeof value !== "string" || value === "") return [];
  if (!value.includes("${")) return [value];
  return [...value.matchAll(BRANCH_LITERAL)].map((m) => m[2] ?? "").filter((s) => s !== "" && !s.includes("${"));
}

/**
 * 画面ドキュメント（か部品の束）の中で、地に溶けて見えない文字・アイコンの色を返す。theme はテーマ（colors と appearance を読む）。
 * [ratio] を渡すと、溶けているかでなく、明るさの比がそれより小さい色を返す（読みやすい色を選ぶのに使う）。
 */
export function checkContrast(document: Json, theme: Json, ratio?: number): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  const seen = (fg: Rgba, bg: Rgba) => (ratio === undefined ? distinguishable(fg, bg) : contrastRatio(fg, bg) >= ratio);
  if (!isObject(theme)) return issues;
  const colors = isObject(theme.colors) ? theme.colors : {};
  const modes = usedModes(theme);

  /** 地（自分の background か、祖先から受けた地）。null は分からない。 */
  const ownBackground = (node: Readonly<Record<string, Json>>, inherited: Grounds | null): Grounds | null => {
    const props = isObject(node.props) ? node.props : {};
    const bg = props.background;
    if (bg === undefined || bg === null) return inherited;
    if (typeof bg !== "string" || bg.includes("${")) return null;
    const own = resolve(bg, colors);
    return own === null ? null : { light: onGround(own.light, inherited?.light), dark: onGround(own.dark, inherited?.dark) };
  };

  const checkNode = (node: Readonly<Record<string, Json>>, path: string, bg: Grounds | null): void => {
    if (bg === null || !isObject(node.props)) return;
    if (node.type !== "text" && node.type !== "icon" && node.type !== "button") return;
    for (const literal of colorLiterals(node.props.color)) {
      const fg = resolve(literal, colors);
      if (fg === null) continue;
      // 候補のどれかで見分けられるなら知らせない（間違って知らせない）。
      const unseen = modes.flatMap((mode) => {
        const f = fg[mode];
        const b = bg[mode];
        return f === null || b === null || b.some((ground) => seen(f, ground)) ? [] : [{ mode, best: Math.max(...b.map((ground) => contrastRatio(f, ground))) }];
      });
      const first = unseen[0];
      if (first === undefined) continue;
      // どちらの見た目でも見えないときは、見た目を言わない（片方だけの問題に見えてしまう）。
      const mode = unseen.length < modes.length ? first.mode : null;
      const where = mode !== null ? `（${mode === "light" ? "明るい" : "暗い"}テーマ）` : "";
      issues.push({
        path: `${path}/props/color`,
        message: `色 ${literal} が後ろの地とほとんど同じで見えない${where}（明るさの比 ${first.best.toFixed(2)}・色の差も小さい）。文字・アイコンの色か地の色を変える`,
        mode,
      });
    }
  };

  const visit = (value: Json, path: string, bg: Grounds | null, depth: number): void => {
    if (depth > MAX_DEPTH || !isObject(value)) return;
    const here = typeof value.type === "string" ? ownBackground(value, bg) : bg;
    if (typeof value.type === "string") checkNode(value, path, here);
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (key === "children" && Array.isArray(child)) {
        // stack の 2 つ目からの子は、前の子の上に重なる（後ろが地とは限らない）。
        child.forEach((item, i) => visit(item as Json, `${at}/${i}`, value.type === "stack" && i > 0 ? null : here, depth + 1));
      } else if (OVERLAY_SLOTS.has(key)) {
        visit(child as Json, at, null, depth + 1);
      } else if (NODE_SLOTS.has(key)) {
        visit(child as Json, at, here, depth + 1);
      }
    }
  };

  if (!isObject(document)) return issues;
  if (isObject(document.body)) visit(document.body, "/body", null, 0);
  if (isObject(document.components)) {
    for (const [name, component] of Object.entries(document.components)) {
      if (isObject(component) && isObject(component.body)) visit(component.body, `/components/${pointerKey(name)}/body`, null, 0);
    }
  }
  return issues;
}
