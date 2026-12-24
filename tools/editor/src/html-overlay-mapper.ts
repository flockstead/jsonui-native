// HTML の取り込み（html-import.ts）の Mapper の、流れから外した子（absolute・fixed）を枠の上に重ねる部分。
// 箱を写す本体は html-import.ts の Mapper が、この層を継いで持つ。React にも DOM にも触れない。
import { convert } from "./layout-convert.ts";
import type { FigmaNode } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { anchorOf } from "./html-style.ts";
import { FIGMA_ONLY } from "./html-tables.ts";
import { shareRow, stretchedPanel, stretchedRow, textSide } from "./html-stretch.ts";
import { clips, emptyLayer } from "./html-geometry.ts";
import { FrameMapper } from "./html-frame-mapper.ts";
import { applyLimits } from "./html-limits.ts";
import { flowLayerZ, insertByZ, zIndexOf } from "./html-z-order.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 長さの上限（schema/sdui.schema.json の lengthValue の maximum）。 */
const MAX_LENGTH = 10000;

/** 近い辺に寄せた置き方を、上の辺からの距離で置き直す（横の寄せ方はそのまま）。 */
function fromTop(anchor: ReturnType<typeof anchorOf>, top: number): ReturnType<typeof anchorOf> {
  const horizontal = anchor.alignment.endsWith("Start") || anchor.alignment === "start" ? "Start" : anchor.alignment.endsWith("End") || anchor.alignment === "end" ? "End" : "";
  const padding: JsonObject = { ...anchor.padding };
  delete padding.bottom;
  delete padding.top;
  if (Math.round(top) > 0) padding.top = Math.round(top);
  return { ...anchor, alignment: horizontal === "" ? "top" : `top${horizontal}`, padding };
}

/** 文字より広い箱に左（右）揃えで描いた文字は、近い辺でなく揃えの側の辺に寄せる（html-stretch.ts の textSide。縦の寄せ方はそのまま）。 */
function sideOfText(anchor: ReturnType<typeof anchorOf>, box: SnapshotBox, node: FigmaNode, area: SnapshotBox): ReturnType<typeof anchorOf> {
  const side = textSide(box, node);
  if (side === null) return anchor;
  const vertical = anchor.alignment.startsWith("top") ? "top" : anchor.alignment.startsWith("bottom") ? "bottom" : "";
  const padding: JsonObject = { ...anchor.padding };
  delete padding.start;
  delete padding.end;
  const gap = side === "start" ? box.x - area.x : area.x + area.width - (box.x + box.width);
  if (Math.round(gap) > 0) padding[side] = Math.round(gap);
  const word = side === "start" ? "Start" : "End";
  return { ...anchor, alignment: vertical === "" ? side : `${vertical}${word}`, padding };
}

export class OverlayMapper extends FrameMapper {
  /** 中身なりの幅の枠に重ねた層を足した stack の、流れの子（外で幅いっぱいにされたら、一緒に幅いっぱいにする）。 */
  private readonly hugFlows = new WeakSet<object>();

  /**
   * 流れから外した子を、枠の上に重ねる（変換した後の枠を stack で包む）。子はそれぞれ別に変換し、
   * 近い辺（中央なら中央）に alignment で寄せ、辺からの距離を余白にする。stack の大きさは描いたときの大きさに決める
   * （重ねた子を枠いっぱいに広げて寄せるため。中身に合わせて伸びる高さにはならない）。
   */
  protected overlay(frame: FigmaNode, area: SnapshotBox, items: Array<{ box: SnapshotBox; node: FigmaNode; path: string[]; first?: boolean; quiet?: boolean }>, size: { height: number | "fill"; width?: "fill" }): void {
    const layers: JsonObject[] = [];
    const back: JsonObject[] = [];
    /** 後ろに敷いた層に absolute の子があるか（枠の地の画像から作った層は枠の地の一部なので数えない）。 */
    let behindChild = false;
    let behindPhoto = false;
    const backZ: number[] = [];
    // 手前の層も z-index の小さい順に重ねる（同じなら書いた順）。CSS は位置指定の兄弟を z-index の順に描くので、先に書いた z-index 100 の文字の層が、
    // 後に書いた z-index 1 の背景の動画の層に覆われないようにする。
    const frontZ: number[] = [];
    // 流れの子がみな z-index を持つ位置指定の箱なら、それより小さい z-index の層は流れの子の後ろに敷く（html-z-order.ts）。
    const flowZ = flowLayerZ(area);
    for (const item of items) {
      // 後ろに敷く層：z-index が負のもの、または流れの子より前に書いた、枠を覆う z-index 0 以下の層（ヒーローの背景の動画・画像など）。
      const z = zIndexOf(item.box);
      const covers = item.box.width >= area.width * 0.9 && item.box.height >= area.height * 0.9;
      const behind = z < 0 || (item.first === true && covers && !(z > 0)) || (flowZ !== null && z < flowZ);
      // 長さの上限（スキーマの 10000）より高い枠（ページ全体の包みなど）は、層の高さを書けないので、上の辺からの距離で置き、層は中身なりの高さにする
      // （包む stack の既定の揃えは topStart なので、層は枠の上の辺から並ぶ）。
      const tall = typeof size.height === "number" && size.height > MAX_LENGTH;
      const anchor = sideOfText(tall ? fromTop(anchorOf(item.box, area), item.box.y - area.y) : anchorOf(item.box, area), item.box, item.node, area);
      if (tall && item.box.y - area.y > MAX_LENGTH) {
        this.warn(item.path, `${item.box.style.position} の要素は、枠の上の辺から ${Math.round(item.box.y - area.y)} 下にあり、長さの上限（${MAX_LENGTH}）を超えるので取り込まなかった`);
        continue;
      }
      const height = size.height === "fill" ? "" : "。重ねた枠の高さは描いたときの高さに決めた（端末で中身が伸びるとずれる）";
      const placed = tall ? `枠が長さの上限（${MAX_LENGTH}）より高いので、上の辺からの距離で（${anchor.alignment}）重ねた（端末で上の中身が伸びるとずれる）` : `近い辺（${anchor.alignment}）に寄せて重ねた`;
      if (item.quiet !== true) this.warn(item.path, `${item.box.style.position} の位置決めは、${placed}${anchor.overflow ? "（枠からはみ出した分は枠の中に収めた）" : ""}${tall ? "" : height}`);
      // 左右に張った横並び（2 つ並べたボタンの行）は、層いっぱいにして左右の空きを余白にする（html-stretch.ts）。
      const row = stretchedRow(item.box, item.node, area);
      if (row !== null) shareRow(item.node);
      // 両端へ配る横並びを持つ板（浮かせたヘッダーの帯）も、同じく層いっぱいにして左右の空きを余白にする。
      const inset = row ?? stretchedPanel(item.box, item.node, area);
      if (inset !== null) item.node.layoutSizingHorizontal = "FILL";
      applyLimits(item.node, this.limits);
      const converted = convert(item.node, { screen: false, decorate: this.decorate });
      if (emptyLayer(converted.document.body)) continue;
      // 重ねた要素のいちばん外が幅いっぱい（幅 100% の包み）なら、重ねる層（幅いっぱいの stack）いっぱいにする。単独で変換すると親が無いので
      // Fill を落とし、中身なりの枠の中で幅いっぱいの子（背景の動画・画像）が幅 0 になって消える。
      // Figma の変換の型（schema/types の生成物）は interface なので JsonObject に入らない。中身は JSON そのもの。
      const body = converted.document.body as unknown as JsonObject | null;
      const filled = new Set<string>();
      if (body !== null && typeof body === "object") {
        const bodyProps = { ...((body.props ?? {}) as JsonObject) };
        if (item.node.layoutSizingHorizontal === "FILL" && bodyProps.width === undefined) (bodyProps.width = "fill"), filled.add("width");
        if (item.node.layoutSizingVertical === "FILL" && bodyProps.height === undefined) (bodyProps.height = "fill"), filled.add("height");
        // 中身なりの幅の層の中に幅いっぱいの子があると、子の幅が決まらず端末・プレビューで余白だけの幅に潰れる（丸いボタンを置いた包みの中の
        // 幅いっぱいの枠）。absolute の箱の幅は描いたときに決まっているので、その幅に決める。
        if (bodyProps.width === undefined && item.node.layoutSizingHorizontal === "HUG" && Array.isArray(body.children) && body.children.some((c) => c !== null && typeof c === "object" && ((c as JsonObject).props as JsonObject | undefined)?.width === "fill")) {
          bodyProps.width = Math.round(item.box.width * 100) / 100;
          filled.add("drawn");
        }
        if (filled.size > 0) body.props = bodyProps;
        if (filled.has("width")) this.fillOverlayFlow(body);
      }
      for (const w of converted.warnings) {
        if (FIGMA_ONLY.some((head) => w.message.startsWith(head))) continue;
        if (w.path === item.node.name && [...filled].some((key) => w.message === `親の Auto Layout の外なので、${key} の Fill は書き出さなかった`)) continue;
        this.warnings.push({ path: [...item.path.slice(0, -1), w.path].join(" / "), message: w.message });
      }
      const props: JsonObject = tall ? { width: "fill", alignment: anchor.alignment } : { width: "fill", height: size.height, alignment: anchor.alignment };
      const padding: JsonObject = inset !== null && inset > 0 ? { ...anchor.padding, start: inset, end: inset } : anchor.padding;
      if (Object.keys(padding).length > 0) props.padding = padding;
      // Figma の変換の型（schema/types の生成物）は interface なので JsonObject に入らない。中身は JSON そのもの。
      const layer: JsonObject = { type: "stack", props, children: [converted.document.body as unknown as JsonObject] };
      if (behind) insertByZ(back, backZ, layer, z);
      // fixed の層はページのどこからでも集めるので、自分の z-index は祖先の重ねの中だけの順のことがある。書いた順のままにする。
      else insertByZ(layers, frontZ, layer, item.box.style.position === "fixed" ? 0 : z);
      if (behind && item.quiet !== true) behindChild = true;
      if (behind && item.quiet === true) behindPhoto = true;
    }
    this.later(frame, (whole) => {
      // 画面のいちばん外はスクロールなので、absolute はスクロールの中身に重ねる（一緒にスクロールする）。fixed はスクロールの外。
      const children = whole.children;
      const out = whole.type === "scroll" && size.height !== "fill" && Array.isArray(children) && children[0] !== null && typeof children[0] === "object" ? (children[0] as Record<string, unknown>) : whole;
      const flow: Record<string, unknown> = { ...out };
      for (const key of Object.keys(out)) delete out[key];
      const flowProps = { ...(flow.props as JsonObject | undefined) };
      const stackProps: JsonObject = {};
      // 大きさは包む stack に移し、中の枠は stack いっぱいにする。出す条件も stack に移す。
      if (size.width === "fill" || flowProps.width !== undefined) {
        stackProps.width = size.width ?? flowProps.width ?? null;
        flowProps.width = "fill";
        // 幅の上限も包む stack に移す（中の枠に残すと、重ねる層だけが上限を越えて広がる）。
        if (flowProps.maxWidth !== undefined) {
          stackProps.maxWidth = flowProps.maxWidth;
          delete flowProps.maxWidth;
        }
      } else {
        // 幅が中身なりの枠では、重ねる層を枠の幅に決める（fill だと外の stack が親いっぱいに広がる）。
        for (const layer of [...back, ...layers]) (layer.props as JsonObject).width = Math.round(area.width * 100) / 100;
      }
      if (size.height === "fill") {
        stackProps.height = "fill";
        flowProps.height = "fill";
      }
      // 透明さも包む stack に移す（中の枠だけ透明にすると、重ねた子（透明な吹き出しの閉じるボタン）だけが見えて残る）。
      if (flowProps.opacity !== undefined) {
        stackProps.opacity = flowProps.opacity;
        delete flowProps.opacity;
      }
      // 後ろに敷いた absolute の子があれば、枠の地は包む stack に移す（CSS では枠の地の上に absolute の子が描かれる。中の枠に
      // 残すと、地の色が後ろの層（ヒーローの動画・写真）を隠し、白い文字が白い地に乗る）。角丸は地の形なので stack にも写す。
      // 枠の地の画像から作った層（写真の上のグラデーションを枠の地に残す）は、地の重なりの順のままにする。
      if (behindChild && !behindPhoto && flowProps.background !== undefined) {
        stackProps.background = flowProps.background;
        delete flowProps.background;
        if (flowProps.cornerRadius !== undefined) stackProps.cornerRadius = flowProps.cornerRadius;
      }
      // はみ出しを切る角丸の枠は、重ねた層も角丸で切る（写真を absolute で敷いた角丸のカード）。中の枠にも残し、枠線の形を保つ。
      if (clips(area) && flowProps.cornerRadius !== undefined) stackProps.cornerRadius = flowProps.cornerRadius;
      flow.props = flowProps;
      out.type = "stack";
      if (Object.keys(stackProps).length > 0) out.props = stackProps;
      if (flow.visible !== undefined) {
        out.visible = flow.visible;
        delete flow.visible;
      }
      out.children = [...back, flow, ...layers];
      if (stackProps.width === undefined) this.hugFlows.add(flow);
    });
  }

  /** 中身なりの幅で重ねた枠（`overlay`）を、外で幅いっぱいにしたとき、流れの子と重ねる層も幅いっぱいにする（枠の幅の中で真ん中に置いた文字などが左に寄らないように）。 */
  protected fillOverlayFlow(stack: JsonObject): void {
    if (stack.type !== "stack" || !Array.isArray(stack.children)) return;
    const flow = stack.children.find((c) => c !== null && typeof c === "object" && this.hugFlows.has(c as object)) as JsonObject | undefined;
    if (flow === undefined) return;
    for (const child of stack.children) {
      if (child === null || typeof child !== "object") continue;
      const c = child as JsonObject;
      const props = { ...((c.props ?? {}) as JsonObject) };
      if (c === flow ? props.width === undefined : typeof props.width === "number") props.width = "fill";
      c.props = props;
    }
  }
}
