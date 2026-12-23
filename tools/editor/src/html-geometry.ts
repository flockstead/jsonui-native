// HTML の取り込み（#343）の、箱の位置と見え方の判定（純粋な関数）。実際のページで崩れた所（#666）を見分ける。

import type { FigmaCounterAlign, FigmaNode, FigmaPrimaryAlign } from "./layout-tree.ts";
import type { SnapshotBox } from "./html-import.ts";
import { border, px } from "./html-style.ts";
import type { JsonObject } from "./json.ts";

type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

/** scheme を省いた URL（`//host/path`）は https として読む（配信されるページはふつう https）。それ以外はそのまま。 */
export function withScheme(url: string): string {
  return url.startsWith("//") ? `https:${url}` : url;
}

/**
 * 相対の URL（`/images/a.jpg`・`img/a.png`・`?v=1`）を、ページの URL `base`（http・https）から絶対 URL にする（#814）。
 * scheme の付いた URL・`#…` だけのリンク（ページの中への移動）・空はそのまま。`base` が無い・読めないときもそのまま（呼ぶ側が捨てて知らせる）。
 */
export function absoluteUrl(url: string, base: string | undefined): string {
  const schemed = withScheme(url.trim());
  if (schemed === "" || schemed.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(schemed) || base === undefined || !/^https?:\/\//i.test(base)) return schemed;
  try {
    return new URL(schemed, base).href;
  } catch {
    return schemed;
  }
}

/** scheme の無い相対の URL か（`#…` だけのリンクと空は除く）。 */
export function isRelativeUrl(url: string): boolean {
  const v = withScheme(url.trim());
  return v !== "" && !v.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(v);
}

/** 描かれていない部分木か（箱も子孫もすべて大きさ 0、幅か高さが 0 で切り取る枠、1px 四方で切り取る読み上げ用の枠）。 */
export function invisible(box: SnapshotBox): boolean {
  // 幅か高さが 0 で、その向きのはみ出しを切り取る枠も、中身は見えない（閉じた窓・メニュー）。
  // overflow の片方が hidden・scroll・auto なら、書いていない（visible の）もう片方は auto になって切り取る。clip は相手を変えない。
  const ox = box.style["overflow-x"];
  const oy = box.style["overflow-y"];
  const cut = (own: string | undefined, other: string | undefined): boolean =>
    own === "hidden" || own === "clip" || own === "scroll" || own === "auto" || (own === undefined && (other === "hidden" || other === "scroll" || other === "auto"));
  if ((box.width <= 0 && cut(ox, oy)) || (box.height <= 0 && cut(oy, ox))) return true;
  // 読み上げだけに残す書き方（1px 四方で切り取る。visually-hidden・sr-only）も、画面には描かれない。
  if (box.width <= 1 && box.height <= 1 && (cut(ox, oy) || cut(oy, ox))) return true;
  return box.width <= 0 && box.height <= 0 && box.children.every(invisible);
}

/** 枠が、はみ出した子を切り取るか（overflow-x: hidden・clip）。 */
export function clips(box: SnapshotBox): boolean {
  const overflow = box.style["overflow-x"];
  return overflow === "hidden" || overflow === "clip";
}

/** 箱と子孫の、大きさのある箱を合わせた範囲（どれも大きさ 0 なら null）。`flowOnly` なら absolute・fixed の子孫は数えない。 */
export function extent(box: SnapshotBox, flowOnly = false): Rect | null {
  let out: Rect | null = box.width > 0 || box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
  for (const child of box.children) {
    if (flowOnly && (child.style.position === "absolute" || child.style.position === "fixed")) continue;
    const inner = extent(child, flowOnly);
    if (inner === null) continue;
    if (out === null) out = inner;
    else {
      const x = Math.min(out.x, inner.x);
      const y = Math.min(out.y, inner.y);
      out = { x, y, width: Math.max(out.x + out.width, inner.x + inner.width) - x, height: Math.max(out.y + out.height, inner.y + inner.height) - y };
    }
  }
  return out;
}

/**
 * 箱と子孫の、画面に描かれうる範囲（どれも大きさ 0 なら null）。はみ出しを切り取る枠（overflow が visible 以外）の子孫は、
 * その枠の中だけを数える。画面の外へ引っ込めたメニューの、横に並んだ 2 段目の板が窓に重なっていても、切り取られて見えない。
 */
export function drawnExtent(box: SnapshotBox): Rect | null {
  const own: Rect | null = box.width > 0 || box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
  let inner: Rect | null = null;
  for (const child of box.children) {
    const r = drawnExtent(child);
    if (r !== null) inner = inner === null ? r : union(inner, r);
  }
  if (inner === null) return own;
  // overflow の片方が visible 以外なら、書いていない（visible の）もう片方も切り取る（auto になる）。clip は相手を変えない。
  const ox = box.style["overflow-x"];
  const oy = box.style["overflow-y"];
  const cuts = (v: string | undefined): boolean => v !== undefined && v !== "visible";
  const cutX = cuts(ox) || (cuts(oy) && oy !== "clip");
  const cutY = cuts(oy) || (cuts(ox) && ox !== "clip");
  if (cutX) {
    const x = Math.max(inner.x, box.x);
    const right = Math.min(inner.x + inner.width, box.x + box.width);
    if (right <= x) return own;
    inner = { ...inner, x, width: right - x };
  }
  if (cutY) {
    const y = Math.max(inner.y, box.y);
    const bottom = Math.min(inner.y + inner.height, box.y + box.height);
    if (bottom <= y) return own;
    inner = { ...inner, y, height: bottom - y };
  }
  return own === null ? inner : union(own, inner);
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** 箱が area の外に完全に出ているか（辺が触れるだけでも外）。 */
export function outside(box: Rect, area: Rect): boolean {
  return box.x + box.width <= area.x || box.y + box.height <= area.y || box.x >= area.x + area.width || box.y >= area.y + area.height;
}

/**
 * 横に並べる枠の中の、中身に合わせる幅（HUG）の子に、幅いっぱい（FILL）の孫があれば直す（#680）。仕様では、横並びの中の HUG の枠の
 * 幅いっぱいの孫は、ほかの子に合わせる側になるか（column）、主軸の残りを全部取る（row）。どちらも端末（iOS・Android）では、ロゴの画像が
 * 幅 0 で消えたり、隣の部品が細い列に押し込まれて 1 字ずつ縦に並んだりする（Web のプレビューは CSS の 100% で描くので崩れない）。
 * - 幅いっぱいの孫の中に文字があるなら、子を幅いっぱいにする（文字の列は残りの幅に広がって折り返すのが元の形）。ただし描いたときに
 *   横並びの残りの幅を取っていなかったなら、子を描いた幅に決める（`takesRest`）。
 * - ほか（ロゴの画像を包む枠など）は、孫を描いた幅に決める（孫の `width` は描いた幅のまま持っている）。
 * 縦に積む枠の中の HUG の枠は、端末でも親の幅いっぱいに広がるだけで崩れないので、そのままにする（端末の幅に合わせて伸びる形を残す）。
 */
export function settleFills(frame: FigmaNode, layout?: RowLayout): void {
  if (frame.layoutMode !== "HORIZONTAL" && frame.layoutMode !== "VERTICAL") return;
  const vertical = frame.layoutMode === "VERTICAL";
  /** この直しの前から残りを取る子（伸びる・縮められた・枠いっぱいの子）。 */
  const filled0 = (frame.children ?? []).some((k) => k.layoutSizingHorizontal === "FILL");
  /** 横並びで、中に文字の「幅いっぱい」を持つ中身なりの子のうち、残りを取る子（#848）。 */
  const rest = vertical ? new Set<FigmaNode>() : restTakers(frame, layout, filled0);
  for (const child of frame.children ?? []) {
    // 横並びの中で描いた幅に決めた札でも、中身なりに縮んだ 1 行の文字の札なら中身なりにする（折り返す横並びのフッターのリンク）。
    if (!vertical && child.layoutSizingHorizontal === "FIXED" && layout?.grows?.(child) !== true && snugText(child)) continue;
    if (child.layoutSizingHorizontal !== "HUG") continue;
    const filled = fillsInside(child);
    if (filled.length === 0) continue;
    // 中身なりに縮んだ 1 行の文字の札（文字を描いた幅と枠の中身の幅が同じ）は、どの並びの中でも中身なりにする（snugText）。
    if (layout?.grows?.(child) !== true && snugText(child)) continue;
    // 1 行の短い文字だけのタグ・札（行の中身の半分まで）は、文字を中身なりにする。描いた幅に決めると、端末・プレビューの字が
    // ブラウザより少し広いだけで、札の中で 1 字ずつ折れる（「Pytho / n」）。長い文字は今までどおり（1 行に伸びて隣を押し出す）。
    const drawn = layout?.boxOf(child);
    if (layout !== undefined && drawn !== undefined && drawn.width <= layout.inner / 2 && hugSingleLineTexts(child, false, layout.distribute !== undefined && !layout.distribute.grows)) continue;
    // 横並び（子が 1 つで縦に積む枠にした CSS の横並びも）にただ 1 つの、伸びない子が中身の幅より狭い（右に空きがある）なら、CSS でも中身なりの幅で、
    // 位置は揃えが決める。隣を押し出す心配が無いので、1 行の文字だけの子は中身なりにする（写真のカードの下の「→ 一覧へ」のリンク）。
    // 左・右に寄せる縦並びの中の、地の色・枠線の無い、左揃えの 1 行の文字だけの子も同じ（中身なりにしても文字の位置は変わらない）。
    // どちらも描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで 2 行に折れる。真ん中に寄せる列・札は下の判定と #821 のまま。
    const lone = (!vertical || layout?.row === true) && (frame.children ?? []).length === 1 && layout?.grows?.(child) !== true;
    const plain = vertical && layout?.row !== true && frame.counterAxisAlignItems !== "CENTER" && !pill(child) && leftAligned(child);
    // 中身なりの幅の横並び（inline-flex の「女性向け・男性向け」のリンクの組）は、伸びない子がみな中身なりの幅。1 行の文字だけの子は中身なりにする
    // （描いた幅の行に残りを取る子を置くと、端末・プレビューの字が少し広いだけで 2 行に折れる）。子の箱も中身なりなので、文字の揃えは問わない
    // （真ん中に寄せた札と同じ扱い。中の枠をみな inline の箱とみなす）。
    if (!vertical && layout?.wraps === true && layout.distribute === undefined && layout.grows?.(child) !== true && hugSingleLineTexts(child, true, true, () => true)) continue;
    if ((lone || plain) && layout !== undefined && drawn !== undefined && drawn.width < layout.inner - GEOMETRY_EPSILON && hugSingleLineTexts(child, false, true)) continue;
    if (vertical && frame.counterAxisAlignItems === "CENTER" && !sameWidthPills(frame, child, layout) && hugSingleLineTexts(child, true, false, layout?.inline)) continue;
    if (vertical) {
      // 中央に寄せる列の中の、中央揃えの文字だけの包み（地の色・枠線・画像の無い枠）は、枠いっぱいに伸びても見た目は同じ（文字は真ん中のまま）。
      // 描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで 1 行の文字が折れる（「ブラックフライ / デー」）。
      if (frame.counterAxisAlignItems === "CENTER" && centeredText(child)) continue;
      // 縦に積む枠の中で枠より狭く描いた子（align-items: center で中身なりに縮んだカード、inline-block のボタン、width を決めた箱）は、
      // 描いた幅に決める（#821）。中身なりのままだと、中の「幅いっぱい」の子が端末で使える幅まで広がり、子が枠いっぱいに伸びる。
      // 一括変換の 30 ページでは、こうした子のほとんどは左右の margin でなく、子・祖先の幅の決め方で狭かった。
      child.layoutSizingHorizontal = "FIXED";
      continue;
    }
    if (filled.some(hasText)) {
      // この子を包む枠が横並びの中の HUG なら、その枠も文字を含むので、1 つ上の段で同じく幅いっぱいになる。
      // 描いたときに残りの幅を取っていなかった子（星の評価・幅の決まったカード）は、子を描いた幅に決め、中の幅いっぱいは残す
      // （中身なりにすると、端末では文字が 1 行に伸びて隣の子を押し出す）。
      child.layoutSizingHorizontal = rest.has(child) ? "FILL" : "FIXED";
    } else {
      for (const k of filled) k.layoutSizingHorizontal = "FIXED";
    }
  }
}

/**
 * 横並びの中で、中に文字の「幅いっぱい」を持つ中身なりの子のうち、残りを取る子（#848）。端末では、こうした子はどれも残りを分け合うので、
 * 2 つ以上を残りを取る幅にすると、いいねの数とアイコンの組と著者名の組のように描いた幅の違う子が等分に広がり、中身がずれる。
 * - ほかの子がもとから残りを取る（伸びる・縮められた・枠いっぱい）か、描いたときに残りを取っていない（`takesRest`）なら、どれも取らない
 * - 描いた幅がそろう子か、どれも CSS で伸びる子（flex-grow）なら、等分の列なのでみな取る
 * - そろわなければ、いちばん広く描いた子だけが取る（残りを取って広がった子）
 */
function restTakers(frame: FigmaNode, layout: RowLayout | undefined, filled0: boolean): Set<FigmaNode> {
  const candidates = (frame.children ?? []).filter((child) => {
    if (child.layoutSizingHorizontal !== "HUG" || !fillsInside(child).some(hasText)) return false;
    const drawn = layout?.boxOf(child);
    return !(layout !== undefined && drawn !== undefined && drawn.width <= layout.inner / 2 && hugSingleLineTexts(child, false, layout.distribute !== undefined && !layout.distribute.grows));
  });
  if (candidates.length === 0 || filled0 || !takesRest(frame, layout)) return new Set();
  const widths = candidates.map((child) => layout?.boxOf(child)?.width ?? child.width ?? 0);
  if (widths.every((w) => Math.abs(w - widths[0]!) <= 1.5) || candidates.every((child) => layout?.grows?.(child) === true)) return new Set(candidates);
  return new Set([candidates[widths.indexOf(Math.max(...widths))]!]);
}

/** 横並びの枠を描いたときの形（`takesRest` が残りの幅を測るのに使う）。 */
export type RowLayout = {
  /** 枠の中身の幅（余白・枠線を除く）。 */
  inner: number;
  /** 子の描いた箱。分からなければ undefined。 */
  boxOf: (node: FigmaNode) => Rect | undefined;
  /** 両端・等間隔の揃え（justify-content: space-*）なら、子のどれかが伸びるか（flex-grow が 0 でない）と、CSS の子の間（column-gap）。 */
  distribute?: { grows: boolean; gap: number };
  /** 子が CSS で残りを分け合うか（flex-grow が 0 でない）。分からなければ undefined。 */
  grows?: (node: FigmaNode) => boolean;
  /** CSS で横に並べる枠（display: flex で flex-direction が row）か。子が 1 つで縦に積む枠にした横並びを見分ける。 */
  row?: boolean;
  /** 子孫の枠が CSS で中身なりの幅になる inline の箱（inline-block・inline-flex など）か。分からなければ undefined。 */
  inline?: (node: FigmaNode) => boolean;
  /** 枠そのものが CSS で中身なりの幅になる inline の箱（inline-flex など）か。 */
  wraps?: boolean;
};

/** 横に並ぶ子の間のどこかが、CSS の子の間（`gap`）より広いか（揃えで空きを子の間に配った形）。 */
export function spread(boxes: readonly Rect[], gap: number): boolean {
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  return sorted.some((b, i) => i > 0 && b.x - (sorted[i - 1]!.x + sorted[i - 1]!.width) > gap + 4);
}

/**
 * 横並びの主軸の揃え（justify-content）が、描いた形に効いていたか。子が残りの幅を取って空きが無ければ（端から端までが中身の幅に届き、
 * 子の間も CSS の間隔のまま）、どの揃えでも位置は同じなので先頭に寄せた形で書く（両端揃えのまま書くと、子の間の間隔が消える）。
 */
export function justified(boxes: readonly Rect[], inner: number, gap: number): boolean {
  if (boxes.length === 0) return false;
  const span = Math.max(...boxes.map((b) => b.x + b.width)) - Math.min(...boxes.map((b) => b.x));
  return inner - span > 4 || spread(boxes, gap);
}

/**
 * 横並びの子が、描いたときに主軸の残りの幅を取っていたか。描いた位置で測る：子を並べた端から端までが枠の中身の幅に届いていなければ、
 * どの子も残りを取っていない（届いていれば、両端揃えのすき間も含めて、幅いっぱいの子が残りを取る形で書ける）。形が分からなければ、
 * 取っていたとみなす（今までどおり）。
 */
function takesRest(frame: FigmaNode, layout: RowLayout | undefined): boolean {
  if (layout === undefined) return true;
  const boxes = (frame.children ?? []).map((k) => layout.boxOf(k));
  if (boxes.some((b) => b === undefined)) return true;
  const drawn = boxes as Rect[];
  // 両端・等間隔の揃えで、どの子も伸びず、子の間が CSS の間隔より広いなら、端まで届いた形は揃えが空きを配ったもので、
  // どの子も残りを取っていない（子の間が CSS の間隔のままなら空きは無く、今までどおり残りを取っていたとみなす）。
  if (layout.distribute !== undefined && !layout.distribute.grows && spread(drawn, layout.distribute.gap)) return false;
  const span = Math.max(...drawn.map((b) => b.x + b.width)) - Math.min(...drawn.map((b) => b.x));
  return layout.inner - span <= 4;
}

/**
 * 中身に合わせる枠の中で、幅いっぱいに伸びる子孫。中身に合わせる枠を通り抜けて探す（孫より深い所の幅いっぱいも、端末では
 * 間の枠ごと横並びの残りの幅を全部取るので。#703）。幅を決めた枠の中は、その枠の幅で止まるので探さない。
 */
export function fillsInside(node: FigmaNode): FigmaNode[] {
  return (node.children ?? []).flatMap((k) => (k.layoutSizingHorizontal === "FILL" ? [k] : k.layoutSizingHorizontal === "HUG" ? fillsInside(k) : []));
}

/** 地の色・枠線のある枠か（タグ・札の形）。 */
function pill(node: FigmaNode): boolean {
  return (node.fills ?? []).some((f) => f.visible !== false) || ((node.strokes ?? []).length > 0 && (node.strokeWeight ?? 0) > 0);
}

/** `node` か子孫の枠に、CSS で中身なりの幅になる inline の箱があるか。 */
function hasInline(node: FigmaNode, inline: (node: FigmaNode) => boolean): boolean {
  return node.type === "FRAME" && (inline(node) || (node.children ?? []).some((k) => hasInline(k, inline)));
}

/** 子孫の文字がみな左揃え（真ん中・右揃えでない）か。 */
function leftAligned(node: FigmaNode): boolean {
  return node.type === "TEXT" ? node.textAlignHorizontal !== "CENTER" && node.textAlignHorizontal !== "RIGHT" : (node.children ?? []).every(leftAligned);
}

/** 子孫の文字の数。 */
function countTexts(node: FigmaNode): number {
  return node.type === "TEXT" ? 1 : (node.children ?? []).reduce((n, k) => n + countTexts(k), 0);
}

/** 1 行の文字か（描いた高さが字の大きさの 2 倍に届かない。行の高さはふつう字の大きさの 1〜1.8 倍）。 */
export function singleLine(node: FigmaNode, anyAlign = false): boolean {
  if (node.type !== "TEXT" || typeof node.fontSize !== "number" || node.fontSize <= 0 || node.height >= node.fontSize * 2) return false;
  // 中央・右に揃えた文字は、枠が文字より広い（幅をそろえたボタンの列）ことがあるので外す（読み取りの文字の箱は要素の幅で、字の幅ではない）。
  return anyAlign || node.textAlignHorizontal === undefined || node.textAlignHorizontal === "LEFT";
}

/**
 * 縦に積む枠の中で、`child` と同じ幅に描いた札（地の色・枠線のある子）がほかにもあるか（幅をそろえたボタンを縦に並べた組）。
 * そろえた組を中身なりにすると、ボタンごとに幅が変わるので変えない。
 */
function sameWidthPills(frame: FigmaNode, child: FigmaNode, layout?: RowLayout): boolean {
  const width = (n: FigmaNode): number => layout?.boxOf(n)?.width ?? n.width ?? 0;
  const shaped = (n: FigmaNode): boolean => pill(n) || fillsInside(n).some(pill);
  return (frame.children ?? []).some((k) => k !== child && shaped(k) && Math.abs(width(k) - width(child)) <= 1.5);
}

/**
 * タグ・札（地の色か枠線のある枠）の中の 1 行の文字だけが幅いっぱいなら、その鎖を中身なり（HUG）にする（変えたら true）。
 * CSS のタグはふつう中身なりの幅で、描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで札の中で 1 字ずつ折れる
 * （「Pytho / n」）。地の色の無い枠（幅を決めた列の中の見出し）は、枠が文字より広いことがあるので変えない。
 * `centered` は、子を真ん中に置く縦の枠の中の子を見るとき。真ん中揃えの 1 行の文字なら、枠が文字より広くても中身なりにして
 * 見た目が変わらない（真ん中に置いた文字は真ん中のまま）ので、地の色の無い枠も変える。描いた幅に決めると、端末・プレビューの字
 * （Web フォントが無い）がブラウザより広いだけで、真ん中に置いた見出し・ボタンの文字が 2 行に折れる。
 */
export function hugSingleLineTexts(node: FigmaNode, centered = false, spaced = false, inline?: (node: FigmaNode) => boolean): boolean {
  const chain: FigmaNode[] = [];
  // 真ん中に置くとき、中の文字を inline の箱（inline-block のボタンなど）が包むなら、箱は文字の幅に縮むので、文字の揃えは見た目に効かない
  // （左揃えのままの「NEW ARRIVALS」のボタン）。真ん中揃えでなくても中身なりにしてよい。
  const wrapped = centered && inline !== undefined && hasInline(node, inline);
  // `spaced` は、両端・等間隔に配る横並び（justify-content: space-*、伸びる子なし）の子を見るとき。CSS では中身なりの幅で、位置は揃えが決めるので、
  // 地の色の無い枠でも中身なりにしてよい（「$28」の値段を描いた幅に決めると、端末の字が少し広いだけで「$2 / 8」と折れる）。
  let shaped = pill(node) || centered || spaced;
  // 真ん中に置くときは、真ん中揃えで「…」に省略しない文字だけ（省略する文字は描いた幅で切るので、中身なりにすると親の幅まで伸びる）。
  const line = (f: FigmaNode): boolean => (centered ? singleLine(f, true) && (wrapped || f.textAlignHorizontal === "CENTER") && f.maxLines === undefined : singleLine(f));
  const ok = (frame: FigmaNode): boolean =>
    fillsInside(frame).every((f) => {
      if (line(f)) return chain.push(f) > 0;
      if (f.type !== "FRAME") return false;
      shaped ||= pill(f);
      chain.push(f);
      // 幅いっぱいの札の中の文字が、もう中身なり（1 行）なら、札を中身なりにするだけでよい。
      // 文字の無い幅を決めた飾り（評価の星の列などの絵）だけを持つ幅いっぱいの枠は、中身なりにしても飾りの幅のまま（文字の幅を決めない）。
      if (fillsInside(f).length === 0) return (f.children ?? []).length > 0 && (f.children ?? []).every((k) => (line(k) && k.layoutSizingHorizontal !== "FILL") || (k.layoutSizingHorizontal === "FIXED" && !hasText(k)));
      return ok(f);
    });
  // タグは文字が 1 つ（リンクを縦に積んだ列などは、幅を決めた列なので変えない）。
  if (fillsInside(node).length === 0 || !ok(node) || !shaped || countTexts(node) !== 1) return false;
  // 真ん中に置く札（ボタン）は、中身が文字のおおよその幅に近いときだけ（中身なりに縮んだボタン）。CSS で幅を決めた広いボタン
  // （min-width の CTA）は、中身なりにすると文字の幅まで縮むので変えない。地の色の無い見出しは、縮んでも見た目が変わらない。
  if (centered && [node, ...chain].some((f) => f.type === "FRAME" && pill(f) && !hugsText(f))) return false;
  for (const f of chain) f.layoutSizingHorizontal = "HUG";
  return true;
}

/**
 * 文字（TEXT）を読み取りが描いた幅（`SnapshotBox.textWidth`）。取り込みが文字を作るときに入れる（前の読み取りには無いので入らない）。
 */
export const naturalWidths = new WeakMap<FigmaNode, number>();

/**
 * 1 行の文字だけを包む枠の鎖で、どの枠の中身の幅も文字を描いた幅と同じ（中身なりに縮んだ札・ボタン・リンク）なら、鎖を中身なりにする（変えたら true）。
 * CSS で中身なりの幅（inline-block・flex の子・fit-content のボタン）なので、中身なりにしても見た目は変わらない。描いた幅に決めると、
 * 端末・プレビューの字（Web の書体が無い）がブラウザより少し広いだけで 2 行に折れる。文字を描いた幅が分からなければ false。
 */
export function snugText(node: FigmaNode): boolean {
  const chain = snugChain(node);
  if (chain === null) return false;
  for (const f of chain) f.layoutSizingHorizontal = "HUG";
  return true;
}

/** `snugText` に当たる鎖の中の文字（鎖の幅は変えない）。当たらなければ null。 */
export function snugTextNode(node: FigmaNode): FigmaNode | null {
  return snugChain(node)?.at(-1) ?? null;
}

/** `snugText` の鎖（外の枠から文字まで）。当たらなければ null。 */
function snugChain(node: FigmaNode): FigmaNode[] | null {
  const frames: FigmaNode[] = [];
  let text: FigmaNode | undefined;
  for (let n: FigmaNode | undefined = node; n !== undefined; ) {
    if (n.type === "TEXT") {
      text = n;
      break;
    }
    if (n.type !== "FRAME" || (n.children ?? []).length !== 1) return null;
    frames.push(n);
    n = n.children?.[0];
  }
  const natural = text === undefined ? undefined : naturalWidths.get(text);
  // 枠が文字を描いた幅まで縮んでいるので、文字の揃え（真ん中・右）は見た目に効かない。
  // 1 行に限った文字（nowrap・縮めて収める文字）は、描いた幅のままなら字を縮めて収まるので変えない（中身なりにすると並びからはみ出す）。
  if (text === undefined || natural === undefined || text.maxLines !== undefined || !singleLine(text, true)) return null;
  // 枠の中身の幅から、さらに内側の枠の左右の余白も引く（余白を中の枠が持つボタン：外の枠は文字＋中の余白の幅に縮んでいる）。
  let inner = 0;
  const fits = [...frames].reverse().every((f) => {
    inner += (f.paddingLeft ?? 0) + (f.paddingRight ?? 0);
    return f.width - inner <= natural + SNUG_SLACK;
  });
  return fits ? [...frames, text] : null;
}

/** `snugText` の許し（px。文字の行の箱と要素の中身の幅の丸めの違い）。 */
const SNUG_SLACK = 2;

/**
 * 札 `frame` の中身の幅が、中の 1 行の文字のおおよその幅（全角 1 字、ほかは 0.6 字、空白は 0.3 字。字間は数えない）の 1.5 倍＋8 までか。
 * 読み取りは文字の箱を要素の幅で持ち字の幅を持たないので、字数から見積もる（中身なりに縮んだボタンか、幅を決めたボタンかの見分け）。
 */
export function hugsText(frame: FigmaNode): boolean {
  const text = (function find(n: FigmaNode): FigmaNode | undefined {
    return n.type === "TEXT" ? n : (n.children ?? []).map(find).find((k) => k !== undefined);
  })(frame);
  if (text === undefined || typeof text.fontSize !== "number") return false;
  // 読み取りが文字を描いた幅を持つなら、それで見る（見積もりより確か）。
  const natural = naturalWidths.get(text);
  if (natural !== undefined) return frame.width - (frame.paddingLeft ?? 0) - (frame.paddingRight ?? 0) <= natural * 1.1 + 4;
  let ems = 0;
  for (const ch of text.characters ?? "") ems += /\s/.test(ch) ? 0.3 : (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.6;
  const inner = frame.width - (frame.paddingLeft ?? 0) - (frame.paddingRight ?? 0);
  return inner <= ems * text.fontSize * 1.5 + 8;
}

/**
 * 中央揃えの 1 行の文字と、地の色・枠線の無い枠だけでできているか（文字を 1 つ以上含む。何行もの文字は、伸ばすと折り返す所が変わる）。
 * 「…」に省略する文字（maxLines）は外す（描いた幅で切っているので、伸ばすと省略する所が変わる）。
 */
function centeredText(node: FigmaNode): boolean {
  const plain = (n: FigmaNode): boolean =>
    n.type === "TEXT" ? n.textAlignHorizontal === "CENTER" && n.maxLines === undefined && typeof n.fontSize === "number" && n.height < n.fontSize * 2 : n.type === "FRAME" && !pill(n) && (n.children ?? []).every(plain);
  return plain(node) && hasText(node);
}

/** 文字を含むか（自分か子孫が TEXT）。 */
function hasText(node: FigmaNode): boolean {
  return node.type === "TEXT" || (node.children ?? []).some(hasText);
}

/**
 * 横に並ぶ子を、左右に重なるものごとにまとめる（左から順）。CSS のグリッドで 2 行にまたがる左の枠と、右に縦に積んだ 2 つ（見出しと一覧）
 * のような形は、1 行に見えても右の 2 つが同じ列にある。まとめずに横に並べると、右の 2 つが横に並んで幅が足りなくなる（#680）。
 */
export function columnsOf<T extends { box: Rect }>(items: readonly T[]): T[][] {
  const sorted = [...items].sort((a, b) => a.box.x - b.box.x);
  const columns: T[][] = [];
  let right = Number.NEGATIVE_INFINITY;
  for (const item of sorted) {
    const current = columns[columns.length - 1];
    // 1px までの重なりは、隣り合う枠の丸めとみなす。
    if (current !== undefined && item.box.x < right - 1) {
      current.push(item);
      right = Math.max(right, item.box.x + item.box.width);
    } else {
      columns.push([item]);
      right = item.box.x + item.box.width;
    }
  }
  return columns.map((column) => column.sort((a, b) => a.box.y - b.box.y));
}

/**
 * 重ねる層が何も描かない枠か（子も塗りも線も影も無い column・row・stack）。取り込めない飾り（CSS のグラデーションの網など）を包んでいた
 * absolute の枠は、描いたときの高さだけを持つ空の枠になり、端末で中身が縮むとその高さの空白が残る（#680）。
 */
export function emptyLayer(node: unknown): boolean {
  if (node === null || typeof node !== "object") return false;
  const n = node as JsonObject;
  if (n.type !== "column" && n.type !== "row" && n.type !== "stack") return false;
  if (Array.isArray(n.children) && n.children.length > 0) return false;
  const props = (n.props ?? {}) as JsonObject;
  return !["background", "border", "shadow", "material", "gradient"].some((key) => props[key] !== undefined && props[key] !== null);
}

/** 位置がそろっているとみなす差（px）。html-import.ts の EPSILON と同じ。 */
const GEOMETRY_EPSILON = 1.5;

/** 並んだ箱の間のすき間（いちばん多いもの。負は 0）。Figma の Auto Layout の間隔は 1 つなので代表を選ぶ。 */
export function gapOf(boxes: readonly Rect[], axis: "x" | "y"): number {
  if (boxes.length < 2) return 0;
  const gaps: number[] = [];
  for (let i = 1; i < boxes.length; i++) {
    const prev = boxes[i - 1]!;
    const next = boxes[i]!;
    const gap = axis === "x" ? next.x - (prev.x + prev.width) : next.y - (prev.y + prev.height);
    gaps.push(Math.max(0, Math.round(gap)));
  }
  const counts = new Map<number, number>();
  for (const g of gaps) counts.set(g, (counts.get(g) ?? 0) + 1);
  // いちばん多いすき間。同じ数なら小さい方（決定的にする）。
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
}

/** どの行も同じ数のセルで、列ごとに左端と幅がそろっているか（表・グリッドの列）。 */
export function alignedColumns(rows: readonly (readonly Rect[])[]): boolean {
  const first = rows[0];
  if (first === undefined || rows.length < 2 || first.length < 2) return false;
  return rows.every((row) => row.length === first.length && row.every((b, j) => Math.abs(b.x - first[j]!.x) < GEOMETRY_EPSILON && Math.abs(b.width - first[j]!.width) < GEOMETRY_EPSILON));
}

export function sortBy<T extends { box: Rect }>(items: readonly T[], axis: "x" | "y"): T[] {
  return [...items].sort((a, b) => a.box[axis] - b.box[axis]);
}

export function bounds(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * 窓の下の端に貼りつく fixed の帯の高さと下の端までのすき間（四捨五入。無ければ 0）。帯とみなすのは、下の端から 1.5px 以内まで届き（はみ出してもよい）、
 * 上の端が窓の下半分にあり、幅が窓の半分以上で、見えている（大きさのある）箱。複数あればいちばん高いもの。
 */
export function bottomBarInset(boxes: readonly Rect[], viewport: { width: number; height: number }): number {
  let inset = 0;
  for (const b of boxes) {
    if (b.width <= 0 || b.height <= 0 || viewport.height <= 0) continue;
    if (b.y + b.height < viewport.height - GEOMETRY_EPSILON || b.y < viewport.height / 2 || b.width < viewport.width / 2) continue;
    // 窓の下へはみ出した帯（JS でスクロールに合わせて出す帯など）も、重ねるときは下の端に収めるので、帯の高さを余白にする。
    inset = Math.max(inset, b.height + Math.max(0, viewport.height - (b.y + b.height)));
  }
  return Math.round(inset);
}

/** 縦に積んだ箱の、上下のすき間（負は 0、四捨五入）。 */
export function verticalGaps(boxes: readonly Rect[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < boxes.length; i++) gaps.push(Math.max(0, Math.round(boxes[i]!.y - (boxes[i - 1]!.y + boxes[i - 1]!.height))));
  return gaps;
}

/** 列のそろった表の 1 行: 列の幅を描いたときの幅に決め、最後の列で残りを取る（列が行をまたいでそろう）。 */
export function fixColumns(cells: readonly FigmaNode[]): void {
  cells.forEach((cell, j) => {
    cell.layoutSizingHorizontal = j === cells.length - 1 ? "FILL" : "FIXED";
  });
}

/**
 * grid の 1 行のセルの幅を決める。セルは描いた幅（列の幅）に固め、中身の右の端（`right`）まで届くセルだけ残りを取る（fr の列）。
 * 最後の行が短い（列が埋まらない）ときも、セルは列の幅のまま左から並ぶ。
 */
export function gridCells(cells: ReadonlyArray<{ box: Rect; node: FigmaNode }>, right: number): void {
  for (const cell of cells) {
    if (cell.box.x + cell.box.width >= right - GEOMETRY_EPSILON) {
      cell.node.layoutSizingHorizontal = "FILL";
    } else {
      cell.node.layoutSizingHorizontal = "FIXED";
      cell.node.width = cell.box.width;
    }
  }
}

/**
 * CSS の justify-content を、主軸の揃えにする（分からない値は先頭）。`reverse`（row-reverse・column-reverse）では、flex-start・flex-end と
 * 既定（normal）が主軸の向きで逆になる（start・end・left・right は書く向きで決まるので変わらない）。
 */
export function mainAlign(justify: string | undefined, reverse = false): FigmaPrimaryAlign {
  // safe・unsafe は、はみ出したときの扱いだけなので外す。Chromium は flex-end を flow-end と返すことがある。
  const value = justify?.replace(/^(?:un)?safe\s+/, "");
  switch (value) {
    case "center":
      return "CENTER";
    case "flex-end":
    case "flow-end":
      return reverse ? "MIN" : "MAX";
    case "end":
    case "right":
      return "MAX";
    case "space-between":
      return "SPACE_BETWEEN";
    case "space-evenly":
      return "SPACE_EVENLY";
    case "space-around":
      return "SPACE_AROUND";
    case "start":
    case "left":
      return "MIN";
    default:
      return reverse ? "MAX" : "MIN";
  }
}

/**
 * 上から順に、縦に重ならない行に分ける（同じ行 = 前の行の下端より上から始まる）。
 * 行の高さ（line-height）のはみ出しで上下の箱が少しだけ重なるのは別の行とみなす。許す重なりは、
 * 重なる 2 つのうち低い方の高さの 2 割（1.5px〜4px）。
 */
export function splitRows<T extends { box: Rect }>(items: readonly T[]): T[][] {
  const sorted = [...items].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const rows: T[][] = [];
  let bottom = Number.NEGATIVE_INFINITY;
  // 下端を決めた箱の高さ（重なりの許しを決める）
  let bottomHeight = 0;
  for (const item of sorted) {
    const current = rows[rows.length - 1];
    const slack = Math.max(GEOMETRY_EPSILON, Math.min(4, 0.2 * Math.min(item.box.height, bottomHeight)));
    if (current !== undefined && item.box.y < bottom - slack) {
      current.push(item);
      if (item.box.y + item.box.height > bottom) {
        bottom = item.box.y + item.box.height;
        bottomHeight = item.box.height;
      }
    } else {
      rows.push([item]);
      bottom = item.box.y + item.box.height;
      bottomHeight = item.box.height;
    }
  }
  return rows;
}

/** そろっているとみなすすき間の差（px）。文字の行の高さの丸めで 1〜2 px ずれる。 */
export const GAP_TOLERANCE = 2;

/** すき間を空けるだけの、高さの決まった空の枠。 */
export function gapFrame(height: number): FigmaNode {
  return { type: "FRAME", name: "すき間", width: 0, height, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED", children: [] };
}

/** 交差軸の揃え。子がみな中央なら CENTER、みな末尾なら MAX、ほかは MIN。 */
export function crossAlign(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y"): FigmaCounterAlign {
  const drawn = alignOf(boxes, parent, axis, false);
  // CSS は margin の外側の箱を揃えるので、描いた箱で揃いが見えなければ margin を含めて比べ直す（margin-left の付いた真ん中寄せの項目が先頭寄せと読まれていた）。
  // 負の margin（親の余白へのはみ出し）は html-margins.ts が扱うので数えない。
  // 先に描いた箱で見るのは、auto の margin（読み取りでは使った px）で寄せた箱が、margin を含めると幅いっぱいになって揃えが消えるため。
  if (drawn === "MAX" && gutters(boxes, parent, axis)) return alignOf(boxes, parent, axis, true);
  return drawn !== "MIN" ? drawn : alignOf(boxes, parent, axis, true);
}

/**
 * 末尾に揃って見える子がみな `leadingGutter`（左の余白）か。block の中の幅 auto の子に margin-left を付けた形は、
 * 右端が親の右端に付くので末尾寄せに見えるが揃えではない（margin-left: auto で右へ寄せた形と読み取りでは見分けられないが、余白のほうがずっと多い）。
 */
function gutters(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y"): boolean {
  if (axis !== "x") return false;
  const loose = boxes.filter((b) => b.width < innerSize(parent) - GEOMETRY_EPSILON);
  return loose.length > 0 && loose.every((b) => "style" in b && leadingGutter(b as SnapshotBox, parent));
}

function innerSize(parent: SnapshotBox): number {
  return parent.width - (px(parent.style["padding-left"]) ?? 0) - (px(parent.style["padding-right"]) ?? 0) - border(parent.style, "left") - border(parent.style, "right");
}

/**
 * flex・grid でない枠 `parent` の子 `box` が、左だけに正の margin を取り、margin を含めると枠の中身の幅いっぱいか（左の余白を付けた block）。
 * 返すのは margin-left（違えば 0）。
 */
export function leadingGutter(box: SnapshotBox, parent: SnapshotBox): number {
  if (/flex|grid/.test(parent.style.display ?? "block")) return 0;
  const before = px(box.style["margin-left"]) ?? 0;
  const after = px(box.style["margin-right"]) ?? 0;
  if (!(before > 0) || after > 0) return 0;
  const start = parent.x + (px(parent.style["padding-left"]) ?? 0) + border(parent.style, "left");
  if (Math.abs(box.x - before - start) >= GEOMETRY_EPSILON || Math.abs(box.width + before - innerSize(parent)) >= GEOMETRY_EPSILON) return 0;
  return before;
}

function alignOf(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y", withMargins: boolean): FigmaCounterAlign {
  if (boxes.length === 0) return "MIN";
  const start = axis === "x" ? parent.x + (px(parent.style["padding-left"]) ?? 0) + border(parent.style, "left") : parent.y + (px(parent.style["padding-top"]) ?? 0) + border(parent.style, "top");
  const size = axis === "x"
    ? parent.width - (px(parent.style["padding-left"]) ?? 0) - (px(parent.style["padding-right"]) ?? 0) - border(parent.style, "left") - border(parent.style, "right")
    : parent.height - (px(parent.style["padding-top"]) ?? 0) - (px(parent.style["padding-bottom"]) ?? 0) - border(parent.style, "top") - border(parent.style, "bottom");
  const [before, after] = axis === "x" ? (["margin-left", "margin-right"] as const) : (["margin-top", "margin-bottom"] as const);
  const margin = (b: Rect, side: typeof before | typeof after): number => {
    const value = withMargins && "style" in b ? px((b as SnapshotBox).style[side]) : undefined;
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  };
  const lead = (b: Rect): number => (axis === "x" ? b.x : b.y) - margin(b, before) - start;
  const extent = (b: Rect): number => (axis === "x" ? b.width : b.height) + margin(b, before) + margin(b, after);
  // 交差軸いっぱいの子は揃えに関わらない。
  const loose = boxes.filter((b) => extent(b) < size - GEOMETRY_EPSILON);
  if (loose.length === 0) return "MIN";
  if (loose.every((b) => Math.abs(lead(b)) < GEOMETRY_EPSILON)) return "MIN";
  if (loose.every((b) => Math.abs(lead(b) + extent(b) / 2 - size / 2) < GEOMETRY_EPSILON)) return "CENTER";
  if (loose.every((b) => Math.abs(lead(b) + extent(b) - size) < GEOMETRY_EPSILON)) return "MAX";
  return "MIN";
}

/**
 * 折り返す横並び（flex-wrap の flex）を行ごとに分けたときの、1 行の中の寄せ。`justify-content: center`・`flex-end` は、
 * 行ごとに中身を真ん中・右に寄せる（最後の短い行も）。描いた位置がその寄せに合う行だけ寄せる（合わなければ先頭）。
 * 両端揃え（space-*）は行ごとに空きが違うので書かない。flex でない枠は `inlineAlign`。
 */
export function wrapLineAlign(boxes: readonly Rect[], parent: SnapshotBox): FigmaPrimaryAlign {
  if (boxes.length === 0 || !(parent.style.display ?? "").endsWith("flex") || (parent.style["flex-direction"] ?? "row").startsWith("column")) return inlineAlign(boxes, parent);
  const wanted = mainAlign(parent.style["justify-content"], (parent.style["flex-direction"] ?? "row").endsWith("reverse"));
  if (wanted !== "CENTER" && wanted !== "MAX") return "MIN";
  return crossAlign([outerBounds(boxes)], parent, "x") === wanted ? wanted : "MIN";
}

/**
 * 子の並びの範囲を、左端の子の margin-left と右端の子の margin-right（正のものだけ）まで広げた箱。
 * flex の行は margin の外側の箱を寄せるので、項目みなに margin-left を付けた真ん中寄せの行は、描いた箱では margin の半分ずれて見える。
 */
function outerBounds(boxes: readonly Rect[]): Rect {
  const area = bounds(boxes);
  const margin = (b: Rect, side: "margin-left" | "margin-right"): number => {
    const value = "style" in b ? px((b as SnapshotBox).style[side]) : undefined;
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  };
  const first = boxes.reduce((m, b) => (b.x < m.x ? b : m));
  const last = boxes.reduce((m, b) => (b.x + b.width > m.x + m.width ? b : m));
  const left = margin(first, "margin-left");
  return { x: area.x - left, y: area.y, width: area.width + left + margin(last, "margin-right"), height: area.height };
}

/**
 * flex・grid でない枠の中で横に並ぶ inline の行の揃え（text-align）。text-align が中央・右で、行が実際にそこに描かれているときだけ
 * CENTER・MAX、ほかは MIN（行が中身の幅いっぱいなら揃えは位置を変えない）。
 */
export function inlineAlign(boxes: readonly Rect[], parent: SnapshotBox): FigmaPrimaryAlign {
  const display = parent.style.display ?? "block";
  if (boxes.length === 0 || /flex|grid|table/.test(display)) return "MIN";
  const align = parent.style["text-align"];
  const wanted = align === "center" || align === "-webkit-center" ? "CENTER" : align === "right" || align === "end" || align === "-webkit-right" ? "MAX" : "MIN";
  if (wanted === "MIN") return "MIN";
  // inline-block の margin も行の中身なので、margin の外側の箱で比べる（項目みなに margin-left を付けた真ん中寄せのリンクの並び）。
  return crossAlign([outerBounds(boxes)], parent, "x") === wanted ? wanted : "MIN";
}

/** transform が回転を含むか（matrix の b・c が 0 でない）。拡大・移動だけなら false。 */
export function rotated(transform: string | undefined): boolean {
  const m = /^matrix\(([^)]*)\)$/.exec(transform ?? "");
  if (m === null) return false;
  const [, b, c] = m[1]!.split(",").map((v) => Number.parseFloat(v));
  return Math.abs(b ?? 0) > 1e-3 || Math.abs(c ?? 0) > 1e-3;
}
