// 負の margin で親の余白へはみ出した入れ物を、親の中身の幅に収める前処理。純粋な関数（DOM に触らない）。
// よくある段組み（行に margin: 0 -15px、その中の列に padding: 0 15px）は、CSS では差し引き 0 で、列の中身は親の中身の左右にそろう。
// 取り込みは子を親の中身の幅に置くので、行のはみ出しが消えて列の余白 15px だけが残り、中身が左右 15px ずつ狭く・右へずれていた。
// はみ出しを、その下の余白で打ち消せるときだけ、箱を親の中身に収めて余白を減らす（端末でも同じ位置に描く）。
// 余白で打ち消せないはみ出し（端まで広げた画像・色の帯など、わざと親の余白へ出したもの）は触らない。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { extent } from "./html-geometry.ts";
import { border, innerWidth, px } from "./html-style.ts";
import { centeredByMargins } from "./html-min-size.ts";
import { trimBleedPadding } from "./html-bleed.ts";
import { liftBleedingScrolls } from "./html-bleed-scroll.ts";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;
const MAX_DEPTH = 512;

type Side = "left" | "right";

/** 中身の左右の端（余白・枠線の内側）。 */
function contentEdge(box: SnapshotBox, side: Side): number {
  const inset = (px(box.style[`padding-${side}`]) ?? 0) + border(box.style, side);
  return side === "left" ? box.x + inset : box.x + box.width - inset;
}

/** `child` が親の中身の端からはみ出す量（はみ出していなければ 0）。 */
function overflow(child: SnapshotBox, edge: number, side: Side): number {
  const over = side === "left" ? edge - child.x : child.x + child.width - edge;
  return over > SLACK ? over : 0;
}

/** 流れに乗った子か（absolute・fixed は親の中身に置かないので数えない）。 */
function inFlow(box: SnapshotBox): boolean {
  return box.style.position !== "absolute" && box.style.position !== "fixed";
}

/** 置き換え要素（中身を自分で描く。読み取りの REPLACED と同じ）と、入力の部品。 */
const REPLACED = ["img", "svg", "video", "audio", "canvas", "iframe", "object", "embed", "picture", "hr", "input", "textarea", "select", "button"];

/** 自分で何かを描く箱か（地の色・背景の画像・枠線・影、画像などの置き換え要素、文字）。縮めると見た目が変わる。 */
function paints(box: SnapshotBox): boolean {
  if (box.kind === "text" || box.kind === "#text") return true;
  if (REPLACED.includes(box.tag)) return true;
  const background = box.style["background-color"];
  if (background !== undefined && background !== "transparent" && !/^rgba\([^)]*,\s*0\)$/.test(background)) return true;
  const image = box.style["background-image"];
  if (image !== undefined && image !== "none") return true;
  const shadow = box.style["box-shadow"];
  if (shadow !== undefined && shadow !== "none") return true;
  return (["top", "right", "bottom", "left"] as const).some((side) => border(box.style, side) > 0);
}

/** 送る・切り取る枠か（子のはみ出しはわざと。横に送る札・窓の外の板）。 */
function scrolls(box: SnapshotBox): boolean {
  const overflowX = box.style["overflow-x"];
  return overflowX !== undefined && overflowX !== "visible";
}

/** 横に並べる枠か（flex の行・grid）。子のはみ出しは、ふつうは親が狭すぎるだけ（はみ出す横並び。横の scroll にする側が扱う）。 */
function across(box: SnapshotBox): boolean {
  const display = box.style.display ?? "block";
  if (display === "grid" || display === "inline-grid") return true;
  return (display === "flex" || display === "inline-flex") && !(box.style["flex-direction"] ?? "row").startsWith("column");
}

/**
 * 子のうち、`edge`（中身の端）からはみ出す分を打ち消しに行くものの、はみ出す量（触らないなら 0）。
 * 横に並べる枠では、枠そのものを縮めた分（`allowance`）までのはみ出しだけを数える（Bootstrap 4 以降の flex の行と余白の列）。
 * それより大きいはみ出しは、もとの枠からもはみ出していた横並びなので触らない。
 * 送る・切り取る枠でも、枠を縮めた分（`allowance`）までのはみ出しだけを数え、それより大きいもの（もとから窓の外の札）は触らない。
 */
function reach(parent: SnapshotBox, child: SnapshotBox, edge: number, side: Side, allowance: number): number {
  if (!inFlow(child)) return 0;
  const over = overflow(child, edge, side);
  if (over === 0) return 0;
  // 送る・切り取る枠では、もとから出ていた子（わざと窓の外に置いた札）は触らない。枠を縮めた分（allowance）だけ出る子は、縮めたせいなので打ち消しに行く。
  if (scrolls(parent)) return over <= allowance + SLACK ? over : 0;
  return across(parent) && over > allowance + SLACK ? -1 : over;
}

/** absolute・fixed の子が、`side` の側で `amount` 縮めた箱の外へ出るか（縮めると枠の中へ押し込まれる）。 */
function strandsOverlay(box: SnapshotBox, side: Side, amount: number): boolean {
  const outer = side === "left" ? box.x + amount : box.x + box.width - amount;
  return box.children.some((child) => !inFlow(child) && child.width > 0 && (side === "left" ? child.x < outer - SLACK : child.x + child.width > outer + SLACK));
}

/** `box` を `side` の側で `amount` 縮めても、中身の描く位置が変わらないか（余白か、子の余白で打ち消せるか）。 */
function absorbable(box: SnapshotBox, side: Side, amount: number, depth: number): boolean {
  if (depth > MAX_DEPTH || paints(box) || strandsOverlay(box, side, amount)) return false;
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  if (padding >= amount - SLACK) return true;
  // 余白で打ち消せないのに自分の幅ほど縮めることはない（窓の外まで並ぶ横送りの札。差し引き 0 のはみ出しではない）。
  if (amount >= box.width - SLACK) return false;
  // 余白で足りないぶんは、縮めた後の中身の端からはみ出す子が、それぞれ自分の下で打ち消す。
  const edge = shifted(box, side, amount);
  return box.children.every((child) => {
    const over = reach(box, child, edge, side, amount - padding);
    return over === 0 || (over > 0 && absorbable(child, side, over, depth + 1));
  });
}

/** `side` の側で `amount` 縮めた後の、中身の端。 */
function shifted(box: SnapshotBox, side: Side, amount: number): number {
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  const edge = contentEdge(box, side);
  const rest = Math.max(0, padding - amount);
  return side === "left" ? edge - padding + rest + amount : edge + padding - rest - amount;
}

/** `box` を `side` の側で `amount` 縮め、余白を減らした箱を返す（打ち消せることは absorbable で確かめてある）。 */
function shrink(box: SnapshotBox, side: Side, amount: number, depth: number): SnapshotBox {
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  const rest = Math.max(0, padding - amount);
  const resized: SnapshotBox = {
    ...box,
    x: side === "left" ? box.x + amount : box.x,
    width: Math.max(0, box.width - amount),
    style: padding > 0 ? { ...box.style, [`padding-${side}`]: `${rest}px` } : box.style,
  };
  return { ...resized, children: fit(resized, side, depth, Math.max(0, amount - padding)) };
}

/** 親 `box` の中身からはみ出す子のうち、打ち消せるものを収めた子の列を返す（変わらなければ同じ配列）。 */
function fit(box: SnapshotBox, side: Side, depth: number, allowance: number): SnapshotBox[] {
  if (depth > MAX_DEPTH) return box.children;
  const edge = contentEdge(box, side);
  let changed = false;
  const children = box.children.map((child) => {
    const amount = reach(box, child, edge, side, allowance);
    const next = amount > 0 && absorbable(child, side, amount, depth + 1) ? shrink(child, side, amount, depth + 1) : visit(child, side, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? children : box.children;
}

function visit(box: SnapshotBox, side: Side, depth: number): SnapshotBox {
  if (box.children.length === 0 || box.kind === "text" || box.kind === "#text") return box;
  // 収めていない枠の中では、横に並べる枠の子のはみ出しは数えない（allowance 0）。
  const children = fit(box, side, depth, 0);
  return children === box.children ? box : { ...box, children };
}

/**
 * 親の中身の左右からはみ出した入れ物（負の margin の行など）を、はみ出しをその下の余白で打ち消せるときだけ、親の中身に収める。
 * 入力は変えず、変わった所だけ作り直した木を返す。
 */
export function absorbNegativeMargins(root: SnapshotBox): SnapshotBox {
  // 先に、余白を margin で打ち消しただけの箱（にじみの余白）を中身の大きさにする（html-bleed.ts）。
  // 最後に、余白で打ち消せずに残った張り出し（窓の端まで出した横に送る列）を、親の余白を兄弟へ移して張り出したまま置く（html-bleed-scroll.ts）。
  return liftBleedingScrolls(release(visit(visit(trimBleedPadding(root), "left", 0), "right", 0), 0));
}

/**
 * 流れに乗った子がみな、負の margin で `side` の余白を越えて枠の縁まで出ている（下の余白で打ち消せなかった段組みの行）なら、その余白を 0 にした枠。
 * 子が余白を覆うので、余白を外しても見た目は同じ。外さないと、取り込みは子を親の中身の幅に置くので、地の色の帯の中の 3 つ割りの列が左右の余白の分だけ狭くなる。
 */
function released(box: SnapshotBox, side: Side): SnapshotBox {
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  const kids = box.children.filter(inFlow);
  if (padding <= SLACK || kids.length === 0 || box.kind === "text" || box.kind === "#text" || across(box) || scrolls(box)) return box;
  const edge = side === "left" ? box.x + border(box.style, side) : box.x + box.width - border(box.style, side);
  const reaches = (k: SnapshotBox): boolean => k.width > 0 && (side === "left" ? k.x <= edge + SLACK : k.x + k.width >= edge - SLACK) && (px(k.style[`margin-${side}`]) ?? 0) < 0;
  return kids.every(reaches) ? { ...box, style: { ...box.style, [`padding-${side}`]: "0px" } } : box;
}

function release(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  const self = released(released(box, "left"), "right");
  let changed = self !== box;
  const children = box.children.map((child) => {
    const next = release(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...self, children } : box;
}

/**
 * 縦に積む枠の子として、左右の margin の分だけ中身の端から離れて置かれる、幅いっぱいになるブロックか。
 * 置き換え要素（画像など）・表は中身なりの幅で、離れて見えるのは寄せ方なので数えない（取り込みは描いた幅と寄せ方で書く）。
 */
/** 行の中に置く箱の display（`marginInsets` が 1 つだけの子として margin を見るもの）。 */
const INLINE_BOXES = ["inline-block", "inline-flex", "inline-grid", "inline-table"];

/** 行を左（書き始め）に寄せる枠か。 */
function startAligned(box: SnapshotBox): boolean {
  return ["left", "start", "-webkit-left", undefined].includes(box.style["text-align"]);
}

function blockLevel(box: SnapshotBox): boolean {
  if (box.kind === "#text" || REPLACED.includes(box.tag)) return false;
  const display = box.style.display ?? "block";
  return ["block", "flex", "grid", "list-item", "flow-root"].includes(display);
}

/**
 * 縦に積む枠（ブロックの流れ）で、流れに乗った子がみな中身の左（右）の端から離れているときの、その空き（左右の margin）。
 * 取り込みは子を枠の中身の幅に置くので、空きを枠の余白に足して同じ位置に描く。子の margin は前の読み取り（保存した snapshot）に無いので、描いた位置から決める。
 * flex の縦並びは、中央に寄せる（align-items）と子が中身なりの幅で離れて見えるので、伸ばす（stretch・normal）ときだけ数える。
 * 読み取りが margin を残しているとき（`marginsRead`）は、margin の無い 1 行の文字の子があれば、空きをその子の margin（0）までに抑える。
 * 伸ばす縦並びでも中身なりの幅で狭い文字（`width: fit-content` の商品名のリンクなど）は margin 0 で右が空き、空きを余白にすると
 * 字幅の広い書体で折れる。何行もの文字・入れ物は幅を指定して狭いこともあるので（`width: calc(100% - 24px)`）、描いた位置のまま。
 */
export function marginInsets(box: SnapshotBox, kids: readonly SnapshotBox[], marginsRead = false): { left: number; right: number } {
  const none = { left: 0, right: 0 };
  const display = box.style.display ?? "block";
  if (display === "flex" || display === "inline-flex") {
    const align = box.style["align-items"] ?? "normal";
    if (!(box.style["flex-direction"] ?? "row").startsWith("column") || (align !== "normal" && align !== "stretch")) return none;
  } else if (!["block", "list-item", "flow-root"].includes(display)) return none;
  const flow = kids.filter((kid) => inFlow(kid) && kid.width > 0);
  if (flow.length === 0) return none;
  // 1 つだけの行の中の箱（inline-grid・inline-flex・inline-block の横送りの帯など）は、左寄せの行なら左の margin の分だけ離れて置かれる。
  // 右の空きは行の残りなので数えない（margin-right の分だけ）。入力の部品（checkbox の既定の margin など）は部品の側で決めるので見ない。margin を読んでいない snapshot では、行の頭の空白と区別できないので見ない。
  const lone = flow.length === 1 && marginsRead && !REPLACED.includes(flow[0]!.tag) && INLINE_BOXES.includes(flow[0]!.style.display ?? "") && startAligned(box);
  if (!lone && !flow.every(blockLevel)) return none;
  // 子の箱だけでなく、流れに乗った子孫の範囲で決める（入れ物の中から全幅の帯・画像がはみ出していれば、空きは無い）。
  const areas = flow.map((kid) => extent(kid, true) ?? kid);
  let left = Math.min(...areas.map((r) => r.x)) - contentEdge(box, "left");
  let right = contentEdge(box, "right") - Math.max(...areas.map((r) => r.x + r.width));
  if (marginsRead) {
    left = Math.min(left, ...flow.map((kid) => marginLimit(kid, "left", innerWidth(box))));
    right = Math.min(right, ...flow.map((kid) => marginLimit(kid, "right", innerWidth(box))));
  }
  if (lone) right = Math.min(right, Math.max(0, px(flow[0]!.style["margin-right"]) ?? 0));
  return { left: left > SLACK ? Math.round(left) : 0, right: right > SLACK ? Math.round(right) : 0 };
}

/** 読み取りが要素の margin を残しているか（どこかの箱に margin-* がある。前の読み取り・保存した snapshot には無い）。 */
export function readsMargins(root: SnapshotBox): boolean {
  const stack: SnapshotBox[] = [root];
  for (let seen = 0; stack.length > 0 && seen < 100_000; seen++) {
    const box = stack.pop();
    if (box === undefined) break;
    if ((["margin-top", "margin-right", "margin-bottom", "margin-left"] as const).some((key) => box.style[key] !== undefined)) return true;
    stack.push(...box.children);
  }
  return false;
}

/** `marginInsets` の空きの上限：margin があればその値、margin の無い 1 行の切り取らない文字なら 0（中身なりの幅で狭い）、それ以外は上限なし。 */
function marginLimit(kid: SnapshotBox, side: Side, room: number): number {
  // 幅の上限（max-width）で決まり真ん中に置いた箱の左右は、余白でなく使わなかった残り（html-limits.ts が上限と揃えで書く）。
  if (centeredByMargins(kid, room)) return 0;
  const margin = px(kid.style[`margin-${side}`]);
  if (margin !== undefined) return Math.max(0, margin);
  // 切り取る文字（overflow・省略）は幅を決めて置いているので数えない。
  if (kid.kind !== "text" || scrolls(kid) || kid.style["text-overflow"] === "ellipsis") return Infinity;
  const fontSize = px(kid.style["font-size"]) ?? 16;
  const lineHeight = px(kid.style["line-height"]) ?? fontSize * 1.2;
  return kid.height < lineHeight * 1.5 ? 0 : Infinity;
}
