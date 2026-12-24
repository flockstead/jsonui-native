// HTML の取り込み（html-import.ts）の Mapper の土台：集める知らせ・後から足す手直し・URL の解決・取り込みの途中の状態。
// 箱を写す本体（root・node・container など）は html-import.ts の Mapper が、この土台を継いで持つ。React にも DOM にも触れない。

import type { FigmaNode, FigmaPaint } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { clipsText, corners, paints, radius } from "./html-style.ts";
import { absoluteUrl, isRelativeUrl } from "./html-geometry.ts";
import { COLOR_FUNCTION } from "./html-color.ts";
import type { LimitContext } from "./html-limits.ts";
import type { EdgeLines } from "./html-edges.ts";
import type { HtmlImportWarning, SnapshotBox } from "./html-snapshot-types.ts";

export type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

export class MapperBase {
  readonly warnings: HtmlImportWarning[] = [];
  /** 後ろに敷く写真の層をまだ作っていない枠（背景の画像）。 */
  readonly photos = new Map<FigmaNode, { photo: { url: string; contentMode: "fill" | "fit"; gradient?: string }; path: string[] }>();
  /** 空きの無い横並びで縮められた子（root が決める）。 */
  protected shrunk = new Set<SnapshotBox>();
  /** 読み取りが要素の margin を残しているか（html-margins.ts の readsMargins。前の読み取りには無い）。 */
  protected marginsRead = false;
  /** ページの URL が分からず使えなかった相対の URL の数（画像・動画・リンク。まとめて 1 つの知らせにする）。 */
  protected readonly relative = { images: 0, videos: 0, links: 0 };
  /** 使えなかった相対の URL の最初の 1 つ（知らせの例に出す）。 */
  protected relativeExample: string | undefined;

  protected readonly base: string | undefined;

  /** アプリが登録している書体の名前（CSS の font-family の名前と同じ書き方）。並びの先頭がこの名前なら fontFamily を `@font/名前` にする。 */
  protected readonly registered: ReadonlySet<string>;

  constructor(base: string | undefined, fonts: readonly string[] = []) {
    this.base = base;
    this.registered = new Set(fonts);
  }

  /** 相対の URL をページの URL から絶対 URL にする。ページの URL が分からない相対の URL は数えて、そのまま返す（呼ぶ側が使えない URL として捨てる）。 */
  protected resolve(url: string, kind: "images" | "videos" | "links"): string {
    const resolved = absoluteUrl(url, this.base);
    if (isRelativeUrl(resolved)) {
      this.relative[kind] += 1;
      this.relativeExample ??= resolved.slice(0, 80);
    }
    return resolved;
  }

  relativeWarning(path: string): HtmlImportWarning[] {
    const { images, videos, links } = this.relative;
    if (images + videos + links === 0) return [];
    const parts = [images > 0 ? `画像 ${images}` : "", videos > 0 ? `動画 ${videos}` : "", links > 0 ? `リンク ${links}` : ""].filter((p) => p !== "").join("・");
    return [{ path, message: `ページの URL が分からないので、相対の URL（${parts}。例「${this.relativeExample ?? ""}」）を使えなかった（ページの head に <base href="https://…/"> を入れて取り込み直すと、そこから解く）` }];
  }
  /**
   * Figma のノードに無いもの（タップしたときの動き・斜体・spans・入力欄・開閉）を、変換した後のノードに足す手直し。
   * `out` は変換が作ったいちばん外のノード。
   */
  readonly decorations = new Map<FigmaNode, Array<(out: Record<string, unknown>) => void>>();
  /** 画面の state の初めの値（details の開閉）。 */
  readonly state: JsonObject = {};
  /** 写したノードのもとの箱（列の位置を比べるのに使う）。 */
  protected readonly sources = new Map<FigmaNode, SnapshotBox>();
  /** 縦にまとめた列（`column`）の描いた範囲。横並びの残りの幅を測るのに使う。 */
  protected readonly drawn = new Map<FigmaNode, Rect>();
  /** 大きさの上下限・折り返しを写す後始末（html-limits.ts の applyLimits）に渡すもの。 */
  readonly limits: LimitContext = { boxOf: (node) => this.sources.get(node), later: (node, change) => this.later(node, change) };
  protected detailsCount = 0;
  /** ページを読んだ時刻（body の capturedAt）と、カウントダウンの文字を置き換える式。 */
  protected capturedAt: number | undefined;
  protected readonly countdowns = new Map<SnapshotBox, string>();
  /** fixed の要素（画面に重ねる）。 */
  protected readonly fixed: Array<{ box: SnapshotBox; node: FigmaNode; path: string[] }> = [];
  /** 変換の decorate（重ねる子を別に変換するときにも使う）。 */
  readonly decorate = (node: FigmaNode, out: Record<string, unknown>): void => {
    // 幅のある中央・末尾揃えの文字は、変換が大きさを column に移して包む（convert の placeText）。文字への足し算（行の高さ・spans・リンク）は中の text に。
    const children = out.children;
    const target = node.type === "TEXT" && out.type === "column" && Array.isArray(children) && children.length === 1 && (children[0] as Record<string, unknown>).type === "text" ? (children[0] as Record<string, unknown>) : out;
    for (const change of this.decorations.get(node) ?? []) change(target);
  };
  protected readonly binds = new Set<string>();
  protected readonly fonts = new Set<string>(); // 知らせを出した書体（同じ書体の知らせを重ねない）
  /** ページ（body と窓を合わせた広さ）。画面の外に置いた要素を見分ける。 */
  protected page: Rect | null = null;
  /** 描いたときの窓（fixed の要素はこの中に置く）。窓の大きさが分からなければ null。 */
  protected viewport: Rect | null = null;
  /** 文字の形に切り抜いた背景（background-clip: text）の代わりの文字の色。子孫の透明な文字に塗る。 */
  protected clipFill: FigmaPaint[] | null = null;
  /** 上下を切り取る祖先の枠（overflow-y: hidden・clip）の、見える上下の範囲と、その外で飛ばした子の数。 */
  protected clipY: { top: number; bottom: number; hidden: number } | null = null;
  /** 上下を切り取る枠の中に、absolute の子の包含ブロック（position の付いた箱）があるか（あれば absolute の子も窓で切り取られる）。 */
  protected anchoredInClip = false;
  /** 上・下の辺だけの線を持つ枠（node が包んで divider を置く）。 */
  protected readonly edges = new Map<FigmaNode, EdgeLines>();
  /** pager に写したカルーセルの枠（隣のページ送りの点の列を取り込まないため）。 */
  protected readonly carousels = new Set<SnapshotBox>();
  /** CSS の transition を持つ要素の数（ホバーの動きなどで数が多いので、知らせは 1 件にまとめる）。 */
  transitions = 0;

  protected later(node: FigmaNode, change: (out: Record<string, unknown>) => void): void {
    const list = this.decorations.get(node);
    if (list === undefined) this.decorations.set(node, [change]);
    else list.push(change);
  }

  /** 変換した後の text の props に足す（枠で包んだときは中の text に）。 */
  protected addTextProps(node: FigmaNode, props: JsonObject): void {
    this.later(node, (out) => {
      if (out.type !== "text") return;
      const merged: JsonObject = { ...(out.props as JsonObject | undefined), ...props };
      if (props.spans !== undefined) delete merged.text;
      out.props = merged;
    });
  }

  /** 文字の形に切り抜いた背景を、グラデーションの真ん中の色（単色ならその色）にして知らせる。切り抜かないなら null。 */
  protected clipFillOf(box: SnapshotBox, path: string[]): FigmaPaint[] | null {
    if (!clipsText(box.style)) return null;
    const stops = (box.style["background-image"] ?? "").match(COLOR_FUNCTION) ?? [];
    const fill = stops.length > 0 ? paints(stops[Math.floor(stops.length / 2)], path, this, "文字の色") : paints(box.style["background-color"], path, this, "文字の色");
    this.warn(path, "文字の形に切り抜いた背景（background-clip: text）は取り込めないので、背景の真ん中の色の文字にした");
    return fill;
  }

  /** 角丸を付ける。角ごとに違えば、変換した後の cornerRadius を角ごとのオブジェクトにする。 */
  protected round(node: FigmaNode, box: SnapshotBox): void {
    const r = radius(box);
    if (r !== undefined) node.cornerRadius = r;
    const each = corners(box);
    if (each === undefined) return;
    const value: JsonObject = {};
    for (const [key, v] of Object.entries(each)) if (v > 0) value[key] = v;
    this.later(node, (out) => (out.props = { ...(out.props as JsonObject | undefined), cornerRadius: value }));
  }

  protected warn(path: string[], message: string): void {
    this.warnings.push({ path: path.join(" / "), message });
  }
}
