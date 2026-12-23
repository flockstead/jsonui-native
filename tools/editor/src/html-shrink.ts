// HTML 取り込み：横並びで縮められた子を見分ける（#841）。純粋な関数だけ（DOM・Figma に触らない）。
//
// CSS の flex の横並びは、中身が入りきらないと子を縮める（flex-shrink の既定は 1）。1 行で「…」に省略する文字
// （text-overflow: ellipsis）は、その縮められた子の典型で、描いた幅は「中身の幅」でなく「残りの幅」。描いた幅に
// 決めると、端末・プレビューで字の幅が少し違うだけで隣の文字（日付・件数）が押し縮められて縦に折り返す。
// そこで、空きの無い横並びの中で縮められる子が 1 つだけなら、その子を残りを取る幅（fill）にする。縮められる子は、
// 「…」に省略する文字・縮めて 1 行に収める大きな文字（html-fit.ts）か、それを 1 つだけ含む空きの無い横並び（著者名＋日付の行など）。1 つの子を包むだけの枠（リンクの a）は通り抜ける。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, cssGap, px } from "./html-style.ts";
import { bigLine } from "./html-fit.ts";

const EPSILON = 1.5;

/** 折り返さない flex の横並びか。 */
function isRow(box: SnapshotBox): boolean {
  const s = box.style;
  return (s.display === "flex" || s.display === "inline-flex") && !(s["flex-direction"] ?? "row").startsWith("column") && s["flex-wrap"] !== "wrap" && s["flex-wrap"] !== "wrap-reverse";
}

/** 流れの中で描かれる子（absolute・fixed・隠れたもの・幅 0 を除く）。 */
function flowKids(box: SnapshotBox): SnapshotBox[] {
  return box.children.filter((c) => c.style.position !== "absolute" && c.style.position !== "fixed" && c.style.display !== "none" && c.style.visibility !== "hidden" && c.width > 0);
}

/** 子が中の幅いっぱいに並び、空きが無いか（左右の端に届く。間を空けて端に寄せる space-* と中央寄せは除く）。 */
function full(box: SnapshotBox, kids: SnapshotBox[]): boolean {
  if (kids.length === 0) return false;
  const left = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  const right = box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right");
  const reaches = Math.min(...kids.map((k) => k.x)) <= left + EPSILON && Math.max(...kids.map((k) => k.x + k.width)) >= right - EPSILON;
  if (!reaches || !/^space-|center/.test(box.style["justify-content"] ?? "")) return reaches;
  // 間を空けて端に寄せる・真ん中に寄せる並びは、子と gap で中が埋まっているときだけ（空きが無いので、寄せ方は効いていない）。
  const gap = cssGap(box);
  return kids.reduce((sum, k) => sum + k.width, 0) + gap * (kids.length - 1) >= right - left - EPSILON;
}

/**
 * 字より広く描いた 1 行の左揃えの文字か（width: 100% の札が隣の子のぶん縮められた形。開閉の見出しの「HELP」と右端の「+」）。
 * 中身なりにすると、空きの無い並びの残りが右の子の後ろに回り、右端の子が文字のすぐ後ろに来る。
 */
function wideText(box: SnapshotBox): boolean {
  if (box.kind !== "text" || box.textWidth === undefined) return false;
  // 描いた幅は左右の余白・枠を含む（余白付きの札は字の幅＋余白で、縮められていない）。中身なりより縮まない箱（min-width: fit-content など）も除く。
  const edges = (px(box.style["padding-left"]) ?? 0) + (px(box.style["padding-right"]) ?? 0) + border(box.style, "left") + border(box.style, "right");
  if (box.width <= box.textWidth + edges + 8 || /(?:fit|max)-content/.test(box.style["min-width"] ?? "")) return false;
  const size = px(box.style["font-size"]) ?? 16;
  const line = Math.max(px(box.style["line-height"]) ?? 0, size * 1.2);
  return box.height < line * 1.5 && /^(?:left|start)?$/.test(box.style["text-align"] ?? "");
}

/** 1 行で「…」に省略する文字か。 */
function ellipsis(box: SnapshotBox): boolean {
  return box.kind === "text" && box.style["text-overflow"] === "ellipsis" && (box.style["white-space"] === "nowrap" || box.style["white-space"] === "pre");
}

/** 空きの無い横並びの中で縮められた子の集まり。取り込みはこの子を残りを取る幅にする。 */
export function shrunkBoxes(root: SnapshotBox): Set<SnapshotBox> {
  const out = new Set<SnapshotBox>();
  const memo = new Map<SnapshotBox, SnapshotBox | null>();
  /** 空きの無い横並びの中の、ただ 1 つの縮められる子（無いか 2 つ以上なら null）。 */
  const shrunk = (box: SnapshotBox): SnapshotBox | null => {
    const known = memo.get(box);
    if (known !== undefined) return known;
    let found: SnapshotBox | null = null;
    const kids = flowKids(box);
    if (isRow(box)) {
      const candidates = full(box, kids) ? kids.filter((k) => ellipsis(k) || bigLine(k) || wideText(k) || shrunk(k) !== null) : [];
      if (candidates.length === 1) found = candidates[0]!;
    } else if (kids.length === 1 && box.kind === "element" && !(box.style.display ?? "block").includes("grid") && full(box, kids) && shrunk(kids[0]!) !== null) {
      // 1 つの子を包むだけの枠（リンクの a・span）は通り抜ける（中の行が縮められるなら、包む枠ごと縮められる）。
      found = kids[0]!;
    }
    memo.set(box, found);
    return found;
  };
  const walk = (box: SnapshotBox): void => {
    const found = shrunk(box);
    if (found !== null) out.add(found);
    for (const child of box.children) walk(child);
  };
  walk(root);
  return out;
}
