// カルーセル（点の付いたスライド）を見分けて pager に写す（#784）。描いた箱の木だけを見る純粋な関数で、Mapper（html-import.ts）が呼ぶ。
// 見分けるのは「横にはみ出しを切り取る（または横にスクロールする）枠の中に、枠とほぼ同じ幅の子が横に隙間なく並ぶ」形。
// transform で送る帯（帯を 1 枚ずつ包む枠が何段かあってもよい）・横の scroll に並べたスライドのどちらも同じ形になる。
import type { SnapshotBox } from "./html-import.ts";
import type { JsonObject } from "./json.ts";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";

/** 位置・幅がそろっているとみなす差（px）。 */
const SLACK = 2;
/** スライドの間に許す隙間（px）。間を空けて並べるカルーセルもある。 */
const MAX_GAP = 32;
/** スライドの幅は、枠の幅のこの割合以上（隣のスライドを少し見せる形はめくる 1 ページと違うので外す）。 */
const MIN_WIDTH_RATIO = 0.9;
/** カルーセルとみなす枠の大きさの下限（px）。小さなアイコンの切り替え・飾りの線を外す。 */
const MIN_BOX_WIDTH = 200;
const MIN_BOX_HEIGHT = 40;
/** 帯を包む枠を、何段まで降りて探すか。 */
const MAX_DEPTH = 4;

const shown = (box: SnapshotBox): boolean =>
  box.style.display !== "none" && box.style.visibility !== "hidden" && box.style.visibility !== "collapse" && (box.width > 0 || box.height > 0);
const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed";

/** 枠が横のはみ出しを見せない（切り取るか、横にスクロールする）か。 */
function hidesSideways(box: SnapshotBox): boolean {
  const value = box.style["overflow-x"];
  return value === "hidden" || value === "clip" || value === "auto" || value === "scroll";
}

/**
 * カルーセルのスライド（左から順）と、スライドを並べた枠。見分けられなければ null。
 * - `box` が横のはみ出しを見せない枠で、流れの子が 1 つなら、その子へ `MAX_DEPTH` 段まで降りる（帯を包む枠）。
 * - 流れの子が 2 つ以上になった所で、どれも枠の幅の 9 割以上・枠の幅 + 2px 以下で幅がそろい、上の端がそろい、左から隙間 32px 以下で
 *   並んでいればスライドとみなす。どれかが枠の中に見えていること。
 */
export function findSlides(box: SnapshotBox): { slides: SnapshotBox[]; host: SnapshotBox } | null {
  if (!hidesSideways(box) || box.width < MIN_BOX_WIDTH || box.height < MIN_BOX_HEIGHT) return null;
  // 帯を包む枠に重ねた文字の札（absolute の「Bestseller」）は、pager にすると消える。この枠はふつうの枠にして札を重ね、中の帯の枠で pager にする。
  if (box.children.some((c) => !inFlow(c) && hasText(c) && !isDots(c))) return null;
  const found = descend(box);
  if (found === null) return null;
  const slides = withoutLoopClones(found.flow).sort((a, b) => a.x - b.x);
  const first = slides[0]!;
  const fits = (s: SnapshotBox): boolean => s.width >= box.width * MIN_WIDTH_RATIO && s.width <= box.width + SLACK;
  if (!slides.every((s) => fits(s) && Math.abs(s.width - first.width) <= SLACK && Math.abs(s.y - first.y) <= SLACK)) return null;
  for (let i = 1; i < slides.length; i++) {
    const gap = slides[i]!.x - (slides[i - 1]!.x + slides[i - 1]!.width);
    if (gap < -SLACK || gap > MAX_GAP) return null;
  }
  if (!slides.some((s) => s.x < box.x + box.width - SLACK && s.x + s.width > box.x + SLACK)) return null;
  // 中身（文字か画像）の無いスライドが混じれば外す（飾りの帯・読み込み前の骨組み）。
  if (!slides.every(hasContent)) return null;
  return { slides, host: found.host };
}

/**
 * 輪のように回すカルーセルが、端の先に置く写しのスライドか（Splide の `-clone01`・`splide__slide--clone`、Slick の `slick-cloned`、
 * Swiper の `swiper-slide-duplicate`）。名前（`tag#id.class`）の id・class の終わりが `-`・`_` に続く clone・cloned・duplicate（後に数字があってよい）のものを見る。
 * 写しを残すと、横の scroll・pager の頭に同じ札が並び、ブラウザで見えている札が右へずれる。
 */
export function isLoopClone(box: SnapshotBox): boolean {
  return /[-_](?:clone|cloned|duplicate)\d*(?=[.#]|$)/i.test(box.name);
}

/** 写しでない兄弟がいるときだけ写しを外した子（写しだけの並びは、名前の付け方の違いとみなして残す）。 */
export function withoutLoopClones(children: readonly SnapshotBox[]): SnapshotBox[] {
  const originals = children.filter((c) => !isLoopClone(c));
  return originals.length > 0 && originals.length < children.length ? originals : [...children];
}

/** 中身があるか（自分か子孫が文字・画像・動画・SVG）。 */
function hasContent(box: SnapshotBox): boolean {
  return hasText(box) || box.tag === "img" || box.tag === "video" || box.tag === "svg" || (box.style["background-image"] ?? "none") !== "none" || box.children.some(hasContent);
}

/** 文字を含むか（自分か子孫が文字）。 */
function hasText(box: SnapshotBox): boolean {
  return ((box.kind === "text" || box.kind === "#text") && (box.text ?? "").trim() !== "") || box.children.some(hasText);
}

/** ページ送りの点の列か（文字の無い、24px 以下でそろった大きさの子が 2 つ以上横に並ぶ）。点そのものを包む枠が 1 段あってもよい。 */
export function isDots(box: SnapshotBox): boolean {
  const flow = box.children.filter((c) => shown(c) && inFlow(c));
  if (flow.length === 1 && flow[0]!.children.length >= 2) return isDots(flow[0]!);
  if (flow.length < 2 || hasText(box)) return false;
  const first = flow[0]!;
  return flow.every((c) => c.width <= 24 && c.height <= 24 && Math.abs(c.width - first.width) <= SLACK && Math.abs(c.height - first.height) <= SLACK && Math.abs(c.y - first.y) <= SLACK);
}

/**
 * 変換した枠（子が変換したスライド）を pager にする。中身の同じスライド（無限に回すために前後に足した写し）は 1 枚にまとめる。
 * pager は `items` に番号の列を持ち、`template` に全部のスライドを重ね、今の番号のスライドだけを出す（スライドごとに形が違うため）。
 * 高さは数で決める（画面のいちばん外が縦の scroll なので。仕様 14.3 節）。枠の飾り（背景・余白）は外の枠に残す。
 */
export function toPager(out: Record<string, unknown>, height: number, showsIndicator = true): number {
  const children = Array.isArray(out.children) ? (out.children as JsonObject[]) : [];
  const seen = new Set<string>();
  const slides: JsonObject[] = [];
  for (const child of children) {
    const key = JSON.stringify(child);
    if (seen.has(key)) continue;
    seen.add(key);
    slides.push(child);
  }
  const pages = slides.map((slide, i): JsonObject => {
    // スライドは枠の幅（描いた 390px）なので、端末の幅のページいっぱいにする。中身なり（width なし）のスライドも同じ
    // （中身なりのままだと、中の幅いっぱいの子（折り返す商品カードの行）の幅が決まらず、ページより広く描かれる）。
    const filled = { ...slide, props: { ...((slide.props ?? {}) as JsonObject), width: "fill" } };
    const page: JsonObject = slide.visible === undefined ? filled : { type: "column", props: { width: "fill" }, children: [filled] };
    page.visible = `\${index == ${i}}`;
    return page;
  });
  const pager: JsonObject = {
    type: "pager",
    props: { items: slides.map((_, i) => i), width: "fill", height: Math.round(height * 100) / 100, ...(showsIndicator ? {} : { showsIndicator: false }) },
    template: { type: "stack", props: { width: "fill", height: "fill", alignment: "topStart" }, children: pages },
  };
  out.type = "column";
  out.children = [pager];
  const props = (out.props ?? {}) as JsonObject;
  delete props.spacing;
  delete props.alignment;
  out.props = props;
  return slides.length;
}

/** 中身の形の印（タグ・文字・画像の URL・子の印）。同じ中身の写しを見分ける。 */
function signature(box: SnapshotBox): string {
  return `${box.tag}|${(box.text ?? "").trim()}|${box.src ?? ""}|${box.svg === undefined ? "" : box.svg.length}[${box.children.filter(shown).map(signature).join(",")}]`;
}

/** 流れの子が 1 つの間、`MAX_DEPTH` 段まで降りて、流れの子が 2 つ以上ある枠とその子を返す。 */
function descend(box: SnapshotBox): { host: SnapshotBox; flow: SnapshotBox[] } | null {
  let host = box;
  for (let depth = 0; depth <= MAX_DEPTH; depth++) {
    const visible = host.children.filter(shown);
    // 流れの子が無ければ absolute の子を見る（Flickity は帯もスライドも absolute にして transform で横に並べる）。
    const inFlowKids = visible.filter(inFlow);
    const flow = inFlowKids.length > 0 ? inFlowKids : visible.filter((c) => c.style.position === "absolute");
    if (flow.length === 1) {
      host = flow[0]!;
      continue;
    }
    return flow.length < 2 ? null : { host, flow };
  }
  return null;
}

/**
 * 印の並びのいちばん短い繰り返しの長さ（繰り返していなければ null）。最後の 1 周は途中で切れていてよいが、1 周の半分（切り上げ）以上は
 * 写しが続くこと（「a b a」のような偶然の一致を外す）。
 */
function period(keys: readonly string[]): number | null {
  for (let p = 1; p + Math.ceil(p / 2) <= keys.length; p++) {
    if (keys.every((key, i) => i + p >= keys.length || key === keys[i + p])) return p;
  }
  return null;
}

/**
 * 横に流れる帯（marquee）の 1 周ぶんの子（左から順）。見分けられなければ null。横のはみ出しを切り取る（hidden・clip）幅 200px 以上の枠の中で、
 * 横 1 列に並ぶ子が枠からはみ出し、同じ中身の並びを 2 回以上繰り返している（途切れずに流すための写し）こと。繰り返していない帯は、
 * 指で回す横の並び（今までどおり横の scroll）と見分けられないので外す。
 */
export function findStrip(box: SnapshotBox): { items: SnapshotBox[]; host: SnapshotBox } | null {
  const overflow = box.style["overflow-x"];
  if ((overflow !== "hidden" && overflow !== "clip") || box.width < MIN_BOX_WIDTH) return null;
  const found = descend(box);
  if (found === null) return null;
  const items = [...found.flow].sort((a, b) => a.x - b.x);
  // 1 列（どの子も上下に重なる）に並ぶこと。
  const top = Math.max(...items.map((b) => b.y));
  const bottom = Math.min(...items.map((b) => b.y + b.height));
  if (top >= bottom) return null;
  const last = items[items.length - 1]!;
  if (last.x + last.width - items[0]!.x <= box.width + SLACK) return null;
  if (!items.every(hasContent)) return null;
  const p = period(items.map(signature));
  return p === null ? null : { items: items.slice(0, p), host: found.host };
}

/**
 * 1 行ずつ縦に送るお知らせの帯（ticker）の行（窓に見えていた行から、上の外の行を後ろへ回した順）。見分けられなければ null。上下のはみ出しを切り取る（hidden・clip）幅 200px 以上・
 * 高さ 16px 以上の枠の中で、枠と同じ高さ（±2px）・同じ左端の子が、上から隙間なく 2 つ以上並ぶこと。
 */
export function findTicker(box: SnapshotBox): { rows: SnapshotBox[]; host: SnapshotBox } | null {
  const overflow = box.style["overflow-y"];
  if ((overflow !== "hidden" && overflow !== "clip") || box.width < MIN_BOX_WIDTH || box.height < 16) return null;
  const found = descend(box);
  if (found === null) return null;
  const rows = [...found.flow].sort((a, b) => a.y - b.y);
  const first = rows[0]!;
  if (!rows.every((r) => Math.abs(r.height - box.height) <= SLACK && Math.abs(r.x - first.x) <= SLACK && hasContent(r))) return null;
  for (let i = 1; i < rows.length; i++) {
    if (Math.abs(rows[i]!.y - (rows[i - 1]!.y + rows[i - 1]!.height)) > SLACK) return null;
  }
  // 窓に見えている行から始める（帯を transform で上へ送った途中を描いたとき、窓の上の外の行は見えていない）。上の外の行は後ろへ回す。
  // 送りの途中を描いて窓に 2 行かかるときは、窓との重なりがいちばん大きい行（同じなら上の行）。
  const overlap = (r: SnapshotBox): number => Math.min(r.y + r.height, box.y + box.height) - Math.max(r.y, box.y);
  const visible = rows.reduce((best, r, i) => (overlap(r) > overlap(rows[best]!) + 0.01 ? i : best), 0);
  if (overlap(rows[visible]!) <= SLACK) return null;
  return { rows: [...rows.slice(visible), ...rows.slice(0, visible)], host: found.host };
}

/** 変換した枠（子が変換した 1 周ぶんの子）を marquee にする。子の間は `spacing`。枠の飾り（背景・余白）は残す。 */
export function toMarquee(out: Record<string, unknown>, spacing: number): void {
  const props = { ...((out.props ?? {}) as JsonObject) };
  delete props.alignment;
  delete props.spacing;
  delete props.height;
  if (spacing > 0) props.spacing = spacing;
  out.type = "marquee";
  out.props = props;
}

/**
 * 流れる帯の札の幅を、描いた幅に決める。帯は中身なりの幅で横に流れるので、残りを取る幅（FILL）は決まらず、
 * 幅の決まった札（width: 250px の li）の中で幅いっぱいの画像は、中身なりの札（HUG）の中では幅 0 か画像の高さなりに潰れていた。
 * 札そのものが FILL か、HUG で FILL の子を持つときだけ、描いた幅の FIXED にする（文字だけの札は中身なりのまま）。
 */
export function fixStripItems(items: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>): void {
  for (const { box, node } of items) {
    const sizing = node.layoutSizingHorizontal ?? "FIXED";
    if (sizing === "FILL" || (sizing === "HUG" && (node.children ?? []).some((child) => child.layoutSizingHorizontal === "FILL"))) {
      node.layoutSizingHorizontal = "FIXED";
      node.width = box.width;
    }
  }
}
