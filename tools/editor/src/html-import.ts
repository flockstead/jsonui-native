// HTML のページ（キャンペーンなどのランディングページ）を、画面ドキュメントのたたき台に変える（#343）。
// ブラウザが描いた結果（html-snapshot.ts が読む、箱の位置と計算済みのスタイル）を Figma のノードの形に写し、
// Figma プラグインの変換（tools/figma-plugin/src/convert.ts）と警告をそのまま使う。出力は手で書いた JSON と同じ形。
// 書き出せないもの（動画・iframe・フォーム・CSS の動きなど）は黙って落とさず、警告に出す。React にも DOM にも触れない。

import { shadowOf } from "./html-shadow.ts";
import { convert, literal, type ConvertWarning } from "../../figma-plugin/src/convert.ts";
import type { FigmaNode, FigmaSizing } from "../../figma-plugin/src/figma-tree.ts";
import type { JsonObject } from "./json.ts";
import { backgroundPhoto, colorBox, photoBox } from "./html-background.ts";
import { fail } from "./result.ts";
import { background, border, clipsText, cssGap, grows, hasBox, innerHeight, innerWidth, opacityOf, parseColor, paints, parseGradient, present, px, textAlign } from "./html-style.ts";
import { iconBox } from "./html-pseudo-icon.ts";
import { CJK, CJK_ITALIC, CONTENT_TYPES, DATA_IMAGE, DATA_LIMIT, FIGMA_ONLY, KEYBOARDS, NOT_TEXT, OPENABLE, SVG, svgDataUrl, UNSUPPORTED } from "./html-tables.ts";
import { countdown, replaceText } from "./html-countdown.ts";
import { findSlides, findStrip, findTicker, fixStripItems, isDots, toMarquee, toPager, withoutLoopClones } from "./html-carousel.ts";
import { gridAlign, hugsInGrid, isGrid, overflowingGrid, packedGrid, packedInset } from "./html-grid.ts";
import { alignedColumns, bottomBarInset, bounds, clips, columnsOf, crossAlign, drawnExtent, extent, fixColumns, GAP_TOLERANCE, gapFrame, gapOf, gridCells, hugsText, naturalWidths, snugTextNode, inlineAlign, invisible, justified, mainAlign, outside, settleFills, sortBy, splitRows, isRelativeUrl, verticalGaps, wrapLineAlign, type RowLayout } from "./html-geometry.ts";

export { parseColor, px } from "./html-style.ts";
export { alignedColumns, bottomBarInset, crossAlign, gapOf, splitRows } from "./html-geometry.ts";
export { svgDataUrl } from "./html-tables.ts";
export { mergeWarnings, SNAPSHOT_STYLES, type HtmlImportResult, type HtmlImportWarning, type SnapshotBox, type SnapshotRun, type SnapshotStyle } from "./html-snapshot-types.ts";
import { toWrapRow, wrapsAsRow, wrapsRows } from "./html-wrap.ts";
import { edgeLinesOf, ruleLine, wrapWithEdgeLines } from "./html-edges.ts";
import { fitsOneLine, flexTextAlign, heldByMin, placesText } from "./html-min-size.ts";
import { fitsContent } from "./html-fit-content.ts";
import { hoistAbsolutes } from "./html-hoist.ts";
import { startAtVisibleSlide } from "./html-slide-start.ts";
import { dropFadedSlides } from "./html-fade.ts";
import { cancelShifts } from "./html-cancel-shift.ts";
import { nameImage, nameLink } from "./html-a11y.ts";
import { applyScales } from "./html-scale.ts";
import { stackOverlapRows } from "./html-overlap-row.ts";
import { flattenSolidLayers } from "./html-solid-layers.ts";
import { flowAbsoluteRows } from "./html-absolute-row.ts";
import { overlayPaddedContent } from "./html-pad-ratio.ts";
import { untabStrips } from "./html-tab-strip.ts";
import { stackGridCells } from "./html-grid-stack.ts";
import { growZeroBoxes } from "./html-zero-box.ts";
import { iconGlyph, toIcon } from "./html-icons.ts";
import { unsupportedOf } from "./html-unsupported.ts";
import { checkboxNode, labelCheckboxes, shownCheckbox } from "./html-checkbox.ts";
import { spansOf } from "./html-spans.ts";
import { FIT_SCALE, fitProps } from "./html-fit.ts";
import { becomeField, fieldFrame, fieldLook } from "./html-field.ts";
import { fontFamilyOf } from "./html-fonts.ts";
import { hangs, inlineRun, keepRunWidth } from "./html-inline-run.ts";
import { shrunkBoxes } from "./html-shrink.ts";
import { absorbNegativeMargins, marginInsets, readsMargins } from "./html-margins.ts";
import { type Rect } from "./html-mapper-base.ts";
import { OverlayMapper } from "./html-overlay-mapper.ts";
import { insetGutter, insetSides, insetMarginText } from "./html-margin-text.ts";
import { liftOverhangs } from "./html-overflow-layer.ts";
import { dropFilledGaps, marginGaps } from "./html-row-margins.ts";
import { mergeWarnings, type HtmlImportResult, type HtmlImportWarning, type SnapshotBox } from "./html-snapshot-types.ts";


/** 位置の比べで同じとみなす差（px）。小数の丸めのゆらぎを吸う。 */
const EPSILON = 1.5;

/** 読み込むファイルが HTML のページか（拡張子か MIME の型で決める。中身は見ない）。 */
export function isHtmlFile(file: { name: string; type: string }): boolean {
  return /\.html?$/i.test(file.name) || file.type === "text/html";
}

/**
 * 描いた HTML の箱の木を画面ドキュメントにする。`baseUrl` は相対の URL を解く元（無ければ読み取りが残したページの URL）。
 * `fonts` はアプリが登録している書体の名前（CSS の font-family の名前）。並びの先頭がこの名前の文字は fontFamily を `@font/名前` にする。
 */
export function htmlToDocument(root: SnapshotBox, options: { baseUrl?: string; fonts?: readonly string[] } = {}): HtmlImportResult {
  const mapper = new Mapper(options.baseUrl ?? root.baseUrl, options.fonts);
  // absolute の要素は、CSS の包含ブロック（近い position 付きの祖先）に重ねる（html-hoist.ts）。
  // そのあと、負の margin の行と余白の列のように、差し引き 0 のはみ出しを親の中身へ収める（html-margins.ts）。
  const figma = mapper.root(absorbNegativeMargins(liftOverhangs(hoistAbsolutes(growZeroBoxes(stackGridCells(startAtVisibleSlide(dropFadedSlides(flowAbsoluteRows(cancelShifts(overlayPaddedContent(untabStrips(flattenSolidLayers(stackOverlapRows(applyScales(labelCheckboxes(root))))))))))))))));
  dropFilledGaps(figma, mapper.marginGaps); // 隣の子が残りを取るなら margin のすき間は要らない（html-row-margins.ts）
  for (const { path } of mapper.photos.values()) mapper.warnings.push({ path: path.join(" / "), message: "この要素の背景の画像は取り込めないので飛ばした（画像の部品で書く）" });
  const result = convert(figma, {
    screen: true,
    decorate: mapper.decorate,
  });
  // Figma のレイヤーに向けた言い方の警告は、取り込みの側で HTML に向けた言い方で出しているので外す。
  const converted = result.warnings.filter((w: ConvertWarning) => !FIGMA_ONLY.some((head) => w.message.startsWith(head)));
  // Figma の変換の型（schema/types の生成物）は interface なので JsonObject に入らない。中身は JSON そのもの。
  const { version, body } = result.document as unknown as JsonObject;
  // ブラウザは、ページが color-scheme を書かなければ、入力欄などの既定の部品もライトで描く（地も白にしている。root）。
  // 端末がダークだと、入力欄の文字・プレースホルダーが白い地の上で白っぽくなって読めないので、画面の見た目をライトに決める（#680）。
  const navigation: JsonObject = { appearance: "light" };
  // 開閉（details）の状態は画面の state に置く。
  const document: JsonObject = { version: version ?? 1, navigation, ...(Object.keys(mapper.state).length > 0 ? { state: mapper.state } : {}), body: body ?? null };
  const transitions: HtmlImportWarning[] =
    mapper.transitions === 0 ? [] : [{ path: root.name, message: `CSS の transition は取り込めないので飛ばした（${mapper.transitions} か所。出入りの動きは transition の props で書く）` }];
  return { document, warnings: mergeWarnings([...mapper.warnings, ...converted, ...transitions, ...mapper.relativeWarning(root.name)]) };
}

class Mapper extends OverlayMapper {
  /** 横並びの子の margin を書いた空の枠（html-row-margins.ts）。 */
  readonly marginGaps = new Set<FigmaNode>();
  root(box: SnapshotBox): FigmaNode {
    this.shrunk = shrunkBoxes(box);
    this.marginsRead = readsMargins(box);
    // ページの中身と窓を合わせた広さ（fixed は窓に、absolute はページに置くので、どちらの中でもない物を外とみなす）。
    // body の高さが窓と同じ（height: 100%）でも中身は下へ続くので、全部の箱の範囲を合わせる。
    this.capturedAt = box.capturedAt;
    const all = extent(box, true) ?? box;
    const left = Math.min(all.x, 0);
    const top = Math.min(all.y, 0);
    if (box.viewportWidth !== undefined && box.viewportHeight !== undefined) this.viewport = { x: 0, y: 0, width: box.viewportWidth, height: box.viewportHeight };
    this.page = { x: left, y: top, width: Math.max(all.x + all.width, box.viewportWidth ?? 0) - left, height: Math.max(all.y + all.height, box.viewportHeight ?? 0) - top };
    const node = this.container(box, [box.name], null);
    // 画面は縦にスクロールする（ページの高さは端末の画面に収まらない）。
    node.overflowDirection = "VERTICAL";
    // 地の色の無いページは、ブラウザでは白い地に描かれる。端末の地（Material の色・ダーク）が透けないよう、白を地にする。
    if ((node.fills ?? []).length === 0 && !present(box.style["background-image"])) node.fills = [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }];
    if (this.fixed.length > 0) {
      // fixed の要素は画面（描いたときの窓）に対して置くので、スクロールの外に重ねる。
      const viewport = { x: 0, y: 0, width: box.viewportWidth ?? box.width, height: box.viewportHeight ?? box.height };
      // 下の端に貼りつく帯（窓の幅の半分以上）があれば、その高さだけ中身の下に余白を足す（いちばん下の中身が帯に隠れないように）。
      const inset = bottomBarInset(this.fixed.map((f) => f.box), viewport);
      if (inset > 0) node.paddingBottom = (node.paddingBottom ?? 0) + inset;
      this.overlay(node, { ...box, ...viewport }, this.fixed, { height: "fill", width: "fill" });
    }
    return node;
  }

  private node(source: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode | null {
    const box = inlineRun(source) ?? source; // くっついて 1 行に並ぶ文字だけの flex の子は 1 つの文字に（html-inline-run.ts）
    const style = box.style;
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return null;
    // 描かれていない部分木（閉じた窓・メニューなど）は飛ばす。
    if (invisible(box)) return null;
    // font-size: 0 の文字は描かれていない（文字を隠す書き方）。
    // 親を 0 にして中の部分で大きさを戻す書き方（空白を消す）もあるので、部分があれば部分で決める（0 の部分は spans が落とす）。
    if ((box.kind === "text" || box.kind === "#text") && px(box.style["font-size"]) === 0 && !(box.runs ?? []).some((run) => (px(run.fontSize) ?? 0) > 0)) return null;
    // 高さ 0 の空の包み（文字も子も無い）は描かれない。枠の外（上）に置かれたものを残すと、並びの間隔に化ける（浮かせたヘッダーの中）。
    if (box.kind !== "#text" && (box.text ?? "").trim() === "" && box.height <= 0 && box.children.length === 0 && (box.y < parent.y - 1 || box.y > parent.y + parent.height + 1)) return null;
    const reason = UNSUPPORTED.get(box.tag);
    if (reason !== undefined) {
      this.warn(path, reason);
      return null;
    }
    const unsupported = unsupportedOf(box);
    for (const message of unsupported.messages) this.warn(path, message);
    if (unsupported.transition) this.transitions++;
    if (box.deadline !== undefined) this.countdown(box, path);
    if (box.tag === "form") this.warn(path, "フォームの送信は取り込めないので、中の部品だけを並べた（入力欄は textField、チェックボックスは toggle にした。送信はアプリの処理か request のアクションで書く）");
    let node: FigmaNode | null;
    const icon = iconBox(box);
    if (box.field !== undefined) node = this.field(box, path, parent);
    else if (box.kind === "text" || box.kind === "#text") {
      node = this.text(box, path, parent);
      // アイコンフォントの合字で描いた字は組み込みの icon にする（html-icons.ts）。
      const glyph = iconGlyph(box);
      if (glyph !== undefined) this.later(node, (out) => toIcon(out, glyph));
      if (glyph?.name === null) this.warn(path, `アイコンフォントの字「${box.text?.trim()}」は組み込みのアイコンに無いので、同じ大きさの空きにした（icon にアプリの絵を登録して置き換える）`);
      if (box !== source && node !== null) keepRunWidth(node, source);
    } else if (box.tag === "img") node = this.image(box, path, parent);
    else if (icon !== undefined && icon.tag === "img") node = this.photoImage(icon, path, parent, "fit"); // 疑似要素・mask のアイコン（html-pseudo-icon.ts）
    else if (icon !== undefined) node = this.container(icon, path, parent); // 箱より小さいアイコンは真ん中寄せの枠の中に
    else if (box.tag === "video") node = this.video(box, path, parent);
    else if (box.tag === "svg" && box.svg !== undefined) node = this.embeddedImage(box, box.svg, parent);
    else if (box.tag === "svg") {
      this.warn(path, SVG);
      node = { type: "VECTOR", name: box.name, width: box.width, height: box.height };
      this.size(node, box, parent, "FIXED");
    } else if (box.tag === "hr") {
      node = ruleLine(box, (color) => paints(color, [], null, "")); // 横線（html-edges.ts）
      this.size(node, box, parent, "FILL");
    } else node = this.container(box, path, parent);
    const edges = node === null ? undefined : this.edges.get(node);
    if (node !== null && edges !== undefined) {
      // 上・下の辺だけの線は、枠を包んで上下に divider を置く（html-edges.ts）。
      this.sources.set(node, box);
      // 中身なりに縮んだ 1 行の文字の札（下線のボタン）は、包みを描いた幅に決めるので、端末・プレビューの少し広い字で 2 行に折れる。
      // 1 行に限って縮めて収める（包みを中身なりにすると、中の幅いっぱいの線が親の幅まで広がる）。
      const snug = node.layoutSizingHorizontal === "HUG" ? snugTextNode(node) : null;
      if (snug !== null) {
        snug.maxLines = 1;
        this.addTextProps(snug, { minimumScaleFactor: FIT_SCALE });
      }
      node = wrapWithEdgeLines(node, edges, (color) => paints(color, path, this, "線"));
    }
    if (node !== null) this.sources.set(node, box);
    if (node !== null && box.href !== undefined && box.kind !== "#text") {
      const href = this.resolve(box.href, "links");
      if (OPENABLE.test(href)) this.later(node, (out) => nameLink(Object.assign(out, { onTap: { type: "openURL", url: literal(href) } }), box.label));
      else if (!isRelativeUrl(href)) this.warn(path, `リンク先「${box.href}」は開ける URL でないので、タップしたときの動きを付けなかった`);
    }
    if (node !== null) this.tabs(box, node, path);
    const expression = this.countdowns.get(box);
    if (node !== null && expression !== undefined) this.later(node, (out) => replaceText(out, box.text ?? "", expression));
    return node;
  }

  /** カウントダウン（#787）: 描いた数字が締め切りまでの残りと合えば、中の数字の文字を env.now からの残りの式にする。 */
  private countdown(box: SnapshotBox, path: string[]): void {
    const found = countdown(box, this.capturedAt);
    if ("reason" in found) {
      this.warn(path, `カウントダウンの締め切りはあるが、${found.reason}ので、描いたときの数字のまま固まる`);
      return;
    }
    for (const [text, expression] of found.texts) this.countdowns.set(text, expression);
    this.warn(path, "カウントダウンを、締め切りまでの残りを env.now から出す式にした（数字は 1 秒ごとに進む。0 で止まり、終わった後の表示の切り替えは取り込めない）");
  }

  /** タブ（#786）: 押すと組の state に自分の番号を書き、板は番号が合うときだけ出す。選ばれているタブの番号が state の初めの値。 */
  private tabs(box: SnapshotBox, node: FigmaNode, path: string[]): void {
    if (box.tab !== undefined) {
      const { group, index, selected } = box.tab;
      const key = `tab${group + 1}`;
      if (selected || this.state[key] === undefined) this.state[key] = selected ? index : 0;
      this.later(node, (out) => (out.onTap = { type: "setState", path: key, value: index }));
      if (index === 0) this.warn(path, "タブは押すと板を切り替える state にした（選ばれたタブの見た目は、取り込んだときのタブのまま変わらない）");
    }
    if (box.panel !== undefined) {
      const condition = `\${state.tab${box.panel.group + 1} == ${box.panel.index}}`;
      this.later(node, (out) => {
        if (out.visible === undefined) out.visible = condition;
        else this.warnings.push({ path: path.join(" / "), message: "出す条件のある板は、タブで切り替えられないので出したままにした" });
      });
    }
  }

  // ---- 葉 ----

  private text(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode {
    // ブロックの間の文字（#text）は前の読み取りでは white-space を持たないので、親の値を継ぐ（nowrap のボタンの文字が端末の字の幅で 2 行に折れていた）。
    const style = box.kind === "#text" && box.style["white-space"] === undefined && parent.style["white-space"] !== undefined ? { ...box.style, "white-space": parent.style["white-space"] } : box.style;
    const text: FigmaNode = {
      type: "TEXT",
      name: box.name,
      width: box.width,
      height: box.height,
      characters: (box.text ?? "").replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").trim(),
      fontSize: px(style["font-size"]) ?? null,
      fontWeight: Number.parseInt(style["font-weight"] ?? "400", 10) || 400,
      textAlignHorizontal: textAlign(style["text-align"]),
      fills: [],
    };
    if (box.textWidth !== undefined && box.textWidth > 0) naturalWidths.set(text, box.textWidth);
    // 文字の塗りは -webkit-text-fill-color が color より優先。透明な文字は、切り抜いた背景（自分か祖先）の色で塗る。
    const own = this.clipFillOf(box, path);
    const ink = style["-webkit-text-fill-color"] ?? style.color;
    const clear = ink !== undefined && parseColor(ink)?.a === 0;
    const clip = own ?? this.clipFill;
    text.fills = clear && clip !== null ? clip : paints(ink, path, this, "文字の色");
    const decoration = style["text-decoration-line"] ?? "none";
    if (decoration.includes("underline")) text.textDecoration = "UNDERLINE";
    else if (decoration.includes("line-through")) text.textDecoration = "STRIKETHROUGH";
    // Figma のノードに無い文字の見た目は、変換した後の text に足す（decorate）。
    const extra: JsonObject = {};
    if (style["font-style"] === "italic" || style["font-style"]?.startsWith("oblique") === true) {
      extra.italic = true;
      if (CJK.test(box.text ?? "")) this.warn(path, CJK_ITALIC);
    }
    const lineHeight = px(style["line-height"]);
    if (lineHeight !== undefined && lineHeight > 0 && lineHeight <= 1000) extra.lineHeight = lineHeight;
    const font = fontFamilyOf(style["font-family"], this.fonts, this.registered);
    if (font.named !== undefined && this.registered.has(font.named)) extra.fontFamily = `@font/${font.named}`;
    else if (font.family !== undefined) extra.fontFamily = font.family;
    if (font.warning !== undefined) this.warn(path, font.warning);
    const letterSpacing = px(style["letter-spacing"]);
    if (letterSpacing !== undefined && letterSpacing !== 0 && Math.abs(letterSpacing) <= 100) extra.letterSpacing = letterSpacing;
    if (box.runs !== undefined) {
      const spans = spansOf(box, (url) => this.resolve(url, "links"), (message) => this.warn(path, message));
      if (spans !== null) {
        extra.spans = spans.spans;
        if (spans.links) this.later(text, (out) => (out.onLink = { type: "openURL", url: "${link}" }));
      }
    }
    if (Object.keys(extra).length > 0) this.addTextProps(text, extra);
    const clamp = Number.parseInt(style["-webkit-line-clamp"] ?? "", 10);
    if (Number.isInteger(clamp) && clamp > 0) text.maxLines = clamp;
    // 1 行で「…」に省略する文字（white-space: nowrap と text-overflow: ellipsis）は 1 行に限り、描いた幅に決める。中身に合わせる幅にすると、端末では全文の 1 行に伸びて隣を押し出す（ブラウザは枠の幅で切っている）。
    const ellipsis = style["text-overflow"] === "ellipsis" && text.maxLines === undefined;
    if (ellipsis) text.maxLines = 1;
    // 折り返さない文字（white-space: nowrap・pre）は 1 行に限る。端末・プレビューで字の幅が少し広いと、ブラウザでは 1 行の短い文字
    // （ボタン・タブ・数字）が 1 字ずつ縦に折り返し、下の行まで押し下げる。改行を含む文字（pre・br）は行を数えられないのでそのまま。
    if (text.maxLines === undefined && (style["white-space"] === "nowrap" || style["white-space"] === "pre") && !(text.characters ?? "").includes("\n")) text.maxLines = 1;
    this.addTextProps(text, fitProps(style, box, text.characters ?? "", text.maxLines, ellipsis || (Number.isInteger(clamp) && clamp > 0)) ?? {}); // 1 行の文字は縮めて収める（html-fit.ts）
    // 背景・枠線・余白のある文字（ボタンのようなリンク・帯）は、枠で包んで見た目を枠に持たせる。
    // 箱の無い flex の文字の箱でも、中の 1 行の文字を寄せて描いていれば枠で包んで寄せを残す（html-min-size.ts）。
    const placed = !hasBox(style) && placesText(box);
    if (box.kind === "text" && (hasBox(style) || placed)) {
      const frame = this.frameOf(box, path);
      frame.layoutMode = "VERTICAL";
      // flex の箱は中の文字を justify-content・align-items で置く（先頭に置くときは text-align に任せる）。
      const place = flexTextAlign(style);
      frame.counterAxisAlignItems = place !== undefined && place.x !== "MIN" ? place.x : text.textAlignHorizontal === "CENTER" ? "CENTER" : text.textAlignHorizontal === "RIGHT" ? "MAX" : "MIN";
      text.layoutSizingHorizontal = "HUG";
      text.layoutSizingVertical = "HUG";
      // 文字の大きさは枠の中身（余白・枠線を除く）。枠の大きさのままだと、1 行のボタンの文字を 2 行とみなす。
      text.width = Math.max(0, innerWidth(box));
      text.height = Math.max(0, innerHeight(box));
      frame.children = [text];
      this.size(frame, box, parent, "HUG");
      // 文字の無い札（中身を後でスクリプトが入れる・飾りだけの札）は、中身なりにすると余白だけの小さな箱になるので、描いた大きさに決める。
      if ((text.characters ?? "").trim() === "" && extra.spans === undefined && frame.layoutSizingHorizontal === "HUG") {
        frame.layoutSizingHorizontal = "FIXED";
        frame.layoutSizingVertical = "FIXED";
        frame.width = box.width;
        frame.height = box.height;
      }
      // 最小の大きさで描いた札（丸いアイコンのボタン・数字の札）は、中身なりにすると字の大きさまで縮むので、その向きは描いた大きさに決める（html-min-size.ts）。
      // 高さは折れない文字（1 行に限った文字・余裕をもって 1 行に収まる文字）だけ。端末の字が広くて 2 行に折れると、決めた高さからはみ出す。
      const held = heldByMin(box);
      // CSS で幅を決めた札（width: 24px の順位の札・幅を決めたボタン）も、中身が 1 行の文字のおおよその幅よりずっと広ければ描いた幅に決める
      // （中身なりにすると字の幅まで縮む）。中身なりに縮んだ札は今までどおり（hugsText）。
      if ((held.width || (box.kind === "text" && (text.characters ?? "").trim() !== "" && !hugsText(frame))) && frame.layoutSizingHorizontal === "HUG") {
        frame.layoutSizingHorizontal = "FIXED";
        frame.width = box.width;
      }
      // 何行にも折れて描いた余白付きの文字（max-width で幅を絞った帯の文・段落）も、裸の文字と同じく描いた幅に決める。
      // 中身なりにすると、真ん中に寄せる列の中で窓の幅まで伸び、ブラウザと違う所で折れる。
      // 描いた高さが何行分でも、中身の幅の 1.5 倍に収まる見込みの短い文字（高さを決めたボタン）は除く（決めた幅で字幅の広い書体だと折れる）。
      if (frame.layoutSizingHorizontal === "HUG" && text.maxLines !== 1 && innerHeight(box) >= lineOf(style) * 1.5 && !fitsOneLine(text.characters ?? "", style, innerWidth(box) * 1.5)) {
        frame.layoutSizingHorizontal = "FIXED";
        frame.width = box.width;
        text.layoutSizingHorizontal = "FILL";
      }
      if ((held.height || (placed && place?.y !== "MIN")) && frame.layoutSizingVertical === "HUG" && (text.maxLines === 1 || fitsOneLine(text.characters ?? "", style, innerWidth(box)))) {
        frame.layoutSizingVertical = "FIXED";
        frame.height = box.height;
        if (place !== undefined) frame.primaryAxisAlignItems = place.y;
      }
      const photo = this.photoLayers(frame, box, path, parent, false);
      if (Array.isArray(photo)) this.overlay(frame, box, photo, { height: box.height });
      if (ellipsis && frame.layoutSizingHorizontal !== "FILL") {
        frame.layoutSizingHorizontal = "FIXED";
        text.layoutSizingHorizontal = "FILL";
      }
      return frame;
    }
    const opacity = opacityOf(style);
    if (opacity !== undefined) text.opacity = opacity;
    this.size(text, box, parent, "HUG");
    if (ellipsis && text.layoutSizingHorizontal === "HUG") text.layoutSizingHorizontal = "FIXED";
    // 親より狭く何行にも折れて描いた文字（max-width・左右の margin で幅を絞った段落）は、描いた幅に決める。中身なりにすると、
    // 中身なりの列では 1 行に伸び（「You pick the amount…」が 388 幅の 1 行に）、中身なりの層の中では幅が決まらず細く折れる。
    if (text.layoutSizingHorizontal === "HUG" && box.height >= lineOf(style) * 1.5) text.layoutSizingHorizontal = "FIXED";
    return text;
  }

  /** 入力欄（input・textarea）を textField に、見えているチェックボックスを toggle にする。ほかの文字を打たない種類は知らせて飛ばす。 */
  private field(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode | null {
    const field = box.field ?? {};
    const type = field.type ?? "text";
    if (type === "select") return this.picker(box, path, parent);
    if (type === "select-multiple") {
      this.warn(path, "いくつも選べる選択欄（select multiple）は取り込めないので飛ばした（toggle の並びで組み直す）");
      return null;
    }
    if (type === "checkbox" && shownCheckbox(box)) return checkboxNode(box, path, this.formBind(field.name, "check"), { state: this.state, fonts: this.fonts, registered: this.registered, later: (n, change) => this.later(n, change), warn: (p, m) => this.warn(p, m) });
    if (NOT_TEXT.has(type)) {
      const hint = /^(?:date|time|datetime-local|month|week)$/.test(type) ? "datePicker" : "toggle・picker・slider・button";
      this.warn(path, `入力欄（type="${type}"）は取り込めないので飛ばした（${hint} で組み直す）`);
      return null;
    }
    // 知らない type・空の type は、ブラウザと同じく文字の欄として読む。
    const keyboard = KEYBOARDS.get(type) ?? "text";
    const bind = this.formBind(field.name, "field");
    const props: JsonObject = { bind };
    if (field.value !== undefined && field.value !== "") {
      // 初めから入っていた文字は、画面の state の初めの値にする（bind は form.<名前>）。
      const form = (this.state.form ??= {}) as JsonObject;
      form[bind.slice("form.".length)] = field.value;
    }
    if (field.disabled !== undefined) props.disabled = true;
    if (field.readonly !== undefined) this.warn(path, "読むだけの入力欄（readonly）は無いので、打てる欄にした（打たせないなら disabled か text で書く）");
    if (field.placeholder !== undefined && field.placeholder !== "") props.placeholder = literal(field.placeholder);
    if (keyboard !== "text") props.keyboard = keyboard;
    if (type === "password") props.secure = true;
    const contentType = field.autocomplete === undefined ? undefined : CONTENT_TYPES.get(field.autocomplete.trim().toLowerCase());
    if (contentType !== undefined) props.contentType = contentType;
    const maxLength = Number.parseInt(field.maxlength ?? "", 10);
    if (Number.isInteger(maxLength) && maxLength >= 1) props.maxLength = Math.min(maxLength, 10000);
    if (type === "textarea") {
      const rows = Number.parseInt(field.rows ?? "", 10);
      const minRows = Number.isInteger(rows) && rows >= 1 ? Math.min(rows, 100) : 2;
      props.minRows = minRows;
      props.maxRows = Math.max(minRows, 2);
    }
    // 両 OS の textField は枠も地も無い素の欄なので、ページが描いた地の色・角丸・枠線・余白・文字の色と大きさを写す
    // （暗いフッターの白い丸い欄が、写さないと地に溶けて文字だけが浮いていた）。大きさは変換が書いた幅だけを残す。
    const node = fieldFrame(box, path, this);
    this.round(node, box);
    this.size(node, box, parent, "HUG");
    const look = fieldLook(box.style, this.fonts, this.registered);
    becomeField(node, "textField", { ...props, ...look }, (n, change) => this.later(n, change));
    return node;
  }

  /** 欄の bind（form.<名前>。名前が無ければ既定の名前、重なれば番号を足す）。 */
  private formBind(raw: string | undefined, fallback: string): string {
    const name = (raw ?? "").replace(/[^A-Za-z0-9_]/g, "_") || fallback;
    let bind = `form.${name}`;
    for (let n = 2; this.binds.has(bind); n++) bind = `form.${name}${n}`;
    this.binds.add(bind);
    return bind;
  }

  /**
   * 選択欄（select）を picker にする。選択肢は value と見えている文字、選んでいる値は画面の state の初めの値（bind は form.<名前>）。
   * 両 OS の picker は OS の見た目のボタン（iOS はメニュー、Android は Material の欄）なので、ページが描いた地の色・枠線・角丸・余白を写す。
   */
  private picker(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode | null {
    const field = box.field ?? {};
    const options = (box.choices ?? []).map((c): JsonObject => (c.label === c.value ? { value: c.value } : { value: c.value, label: c.label }));
    if (options.length === 0) {
      this.warn(path, "選択肢の無い選択欄は飛ばした");
      return null;
    }
    const bind = this.formBind(field.name, "choice");
    if (field.value !== undefined) {
      const form = (this.state.form ??= {}) as JsonObject;
      form[bind.slice("form.".length)] = field.value;
    }
    const props: JsonObject = { bind, options };
    if (field.disabled !== undefined) props.disabled = true;
    const node = fieldFrame(box, path, this);
    this.round(node, box);
    this.size(node, box, parent, "HUG");
    becomeField(node, "picker", props, (n, change) => this.later(n, change));
    return node;
  }

  private image(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode {
    const src = this.resolve(box.src ?? "", "images");
    // 変換は IMAGE の塗りの名前が http(s) の URL ならそれを url にする。
    const url = /^https?:\/\//i.test(src) ? src : "";
    // ページに埋めた画像（data:image/…）は、そのまま url に書く（大きすぎるものは書かずに知らせる）。
    if (DATA_IMAGE.test(src) && src.length <= DATA_LIMIT) {
      const node = this.embeddedImage(box, null, parent);
      this.later(node, (out) => nameImage(Object.assign(out, { props: { ...(out.props as JsonObject), url: src } }), box.alt));
      return node;
    }
    // 見本のアプリ（iOS の UIImage・Android の BitmapFactory）を含め、端末の画像の読み込みはふつう SVG を描けない。
    if (url !== "" && /\.svg(?:[?#]|$)/i.test(url)) this.warn(path, "SVG の画像は、アプリの画像の読み込みが SVG に対応していないと端末で出ない（PNG・WebP にするか、icon にする）");
    if (url === "" && !isRelativeUrl(src)) {
      this.warn(path, src === "" ? "画像の URL が無い" : `画像の URL「${src.slice(0, 80)}」は http・https でないので使えない（配信できる URL にする）`);
    }
    const node: FigmaNode = {
      type: "RECTANGLE",
      name: url === "" ? box.name : url,
      width: box.width,
      height: box.height,
      fills: [{ type: "IMAGE" }],
    };
    this.round(node, box);
    const opacity = opacityOf(box.style);
    if (opacity !== undefined) node.opacity = opacity;
    this.size(node, box, parent, "FIXED");
    // 画像はふつう高さを決めて置くので、縦は固定のままにする。
    node.layoutSizingVertical = "FIXED";
    this.later(node, (out) => nameImage(out, box.alt));
    return node;
  }

  /**
   * video 要素を video の部品にする（url・poster・自動再生・繰り返し・消音・操作）。描いた大きさの枠で、object-fit が cover なら埋める。
   * 後ろに敷いた動画（ヒーローの背景）も、重ねた層の中で同じに描く。http(s) でない URL は書かずに知らせる。
   */
  private video(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode {
    const node: FigmaNode = { type: "RECTANGLE", name: box.name, width: box.width, height: box.height, fills: [{ type: "IMAGE" }] };
    this.size(node, box, parent, "FIXED");
    node.layoutSizingVertical = "FIXED";
    this.round(node, box);
    const url = this.resolve(box.src ?? "", "videos");
    const media = box.media ?? {};
    const poster = this.resolve(media.poster ?? "", "images");
    if (!/^https?:\/\//i.test(url) && !isRelativeUrl(url)) this.warn(path, url === "" ? "動画の URL が無い" : `動画の URL「${url.slice(0, 80)}」は http・https でないので使えない（配信できる URL にする）`);
    this.later(node, (out) => {
      const props = (out.props ?? {}) as JsonObject;
      out.type = "video";
      props.url = /^https?:\/\//i.test(url) ? url : null;
      if (/^https?:\/\//i.test(poster)) props.poster = poster;
      else delete props.poster;
      if (media.autoplay === "true") props.autoplay = true;
      if (media.loop === "true") props.loop = true;
      if (media.muted === "true") props.muted = true;
      props.controls = media.controls === "true";
      props.contentMode = box.style["object-fit"] === "cover" ? "fill" : "fit";
      // 重ねた層の中など、親の Auto Layout の外で幅を落としたときは、層いっぱいに広げる。
      if (props.width === undefined) props.width = "fill";
      out.props = props;
    });
    return node;
  }

  /**
   * インラインの svg を、SVG の data: URL の画像にする（全体を収めて描く）。`svg` が null なら url は呼ぶ側が書く（埋めた画像）。
   * アプリの画像の読み込みが data: URL（と SVG）を読む前提（見本のアプリは読む）。
   */
  /** 背景の写真の層（#838）。img と同じに読み、contain は全体を入れる。 */
  private photoImage(box: SnapshotBox, path: string[], parent: SnapshotBox, mode: "fill" | "fit"): FigmaNode {
    const node = this.image(box, path, parent);
    if (mode === "fit") this.later(node, (out) => (out.props = { ...(out.props as JsonObject | undefined), contentMode: "fit" }));
    return node;
  }

  /**
   * 背景の写真（#838）を枠の後ろに敷く層にする。子の無い枠で写真が枠を埋めるなら、枠ごと image にして返す。
   * 写真の下の単色も写真の後ろの層にする（枠の塗りは写真より手前に描かれるので外す）。
   */
  private photoLayers(frame: FigmaNode, box: SnapshotBox, path: string[], parent: SnapshotBox, empty: boolean): FigmaNode | Array<{ box: SnapshotBox; node: FigmaNode; path: string[]; first: boolean; quiet: boolean }> | null {
    const photo = this.photos.get(frame)?.photo;
    if (photo === undefined) return null;
    this.photos.delete(frame);
    const image = photoBox(box, photo.url);
    if (empty && photo.contentMode === "fill" && photo.gradient === undefined && frame.strokes === undefined) return this.photoImage(image, path, parent, "fill");
    const items = [{ box: image, node: this.photoImage(image, [...path, "背景の画像"], box, photo.contentMode), path: [...path, "背景の画像"], first: true, quiet: true }];
    if ((frame.fills ?? []).length > 0) {
      const color = colorBox(box, box.style["background-color"] ?? "");
      items.unshift({ box: color, node: this.container(color, [...path, "背景の色"], box), path: [...path, "背景の色"], first: true, quiet: true });
      frame.fills = [];
    }
    return items;
  }

  private embeddedImage(box: SnapshotBox, svg: string | null, parent: SnapshotBox): FigmaNode {
    const node: FigmaNode = { type: "RECTANGLE", name: box.name, width: box.width, height: box.height, fills: [{ type: "IMAGE" }] };
    if (opacityOf(box.style) !== undefined) node.opacity = opacityOf(box.style); // img と同じく写す。透明（opacity: 0）の svg の地が写真と文字を覆っていた（#790）
    this.size(node, box, parent, "FIXED");
    node.layoutSizingVertical = "FIXED";
    const url = svg === null ? null : svgDataUrl(svg);
    this.later(node, (out) => {
      const props = (out.props ?? {}) as JsonObject;
      if (url !== null) props.url = url;
      props.contentMode = svg === null ? "fill" : "fit";
      out.props = props;
    });
    this.round(node, box);
    return node;
  }

  // ---- 子を並べる要素 ----

  private frameOf(box: SnapshotBox, path: string[]): FigmaNode {
    const style = box.style;
    const edges = edgeLinesOf(style);
    const frame: FigmaNode = {
      type: "FRAME",
      name: box.name,
      width: box.width,
      height: box.height,
      // 上・下の辺だけの線は、枠の外の divider にする（html-edges.ts）ので、余白に線の太さを含めない。
      paddingTop: (px(style["padding-top"]) ?? 0) + (edges?.top !== undefined ? 0 : border(style, "top")),
      paddingRight: (px(style["padding-right"]) ?? 0) + border(style, "right"),
      paddingBottom: (px(style["padding-bottom"]) ?? 0) + (edges?.bottom !== undefined ? 0 : border(style, "bottom")),
      paddingLeft: (px(style["padding-left"]) ?? 0) + border(style, "left"),
      fills: clipsText(style) ? [] : background(style, path, this),
    };
    this.round(frame, box);
    // 枠を覆う写真（background-image: url(…)）は、子を並べる要素（container）が後ろに敷く層にする。上に重ねたグラデーションは枠の背景に書く。
    const photo = clipsText(style) ? null : backgroundPhoto(style["background-image"], style["background-size"]);
    if (photo !== null && !photo.ok) this.warn(path, `${photo.error}は取り込めないので飛ばした（画像の部品で書く）`);
    else if (photo !== null) this.photos.set(frame, { photo: photo.value, path });
    const image = photo === null ? style["background-image"] : photo.ok ? photo.value.gradient : undefined;
    if (present(image) && !clipsText(style)) {
      const sized = photo === null && style["background-size"] !== undefined && !style["background-size"].includes(",") && !/^(?:auto(?: auto)?|100% 100%|cover)$/.test(style["background-size"]);
      const read: ReturnType<typeof parseGradient> = sized ? fail("大きさを決めた（繰り返す）背景") : parseGradient(image!, box.height > 0 ? box.width / box.height : 1, box, photo === null ? style["background-size"] : undefined);
      if (!read.ok) {
        this.warn(path, `${read.error}は取り込めないので飛ばした（background の linear・radial、または画像の部品で書く）`);
      } else {
        const gradient = read.value;
        for (const note of gradient.notes) this.warn(path, note);
        const under = parseColor(style["background-color"]);
        if (under !== undefined && under.a > 0 && /rgba\([^)]*,\s*0?\.\d+\)|transparent/.test(gradient.layer ?? image!)) {
          this.warn(path, "透ける色のあるグラデーションの下の単色は描けないので、グラデーションだけにした");
        }
        if (path.length === 1) this.warn(path, "画面の背景のグラデーションは、ページの長さでなく画面の高さに描く（スクロールしても動かない）");
        // Figma のノードの塗りは単色だけなので、変換した後の枠の background に書く（下の単色より手前に描かれるので置き換える）。
        this.later(frame, (out) => (out.props = { ...(out.props as JsonObject | undefined), background: gradient.background }));
      }
    }
    const opacity = opacityOf(style);
    if (opacity !== undefined) frame.opacity = opacity;
    const shadow = shadowOf(style["box-shadow"]);
    for (const note of shadow.notes) this.warn(path, note);
    if (shadow.shadow !== null) this.later(frame, (out) => (out.props = { ...(out.props as JsonObject | undefined), shadow: shadow.shadow }));
    else if (present(style["box-shadow"]) && shadow.notes.length === 0) frame.effects = 1;
    const widths = (["top", "right", "bottom", "left"] as const).map((side) => border(style, side));
    if (edges !== null) this.edges.set(frame, edges);
    else if (widths.some((w) => w > 0)) {
      const sides = (["top", "right", "bottom", "left"] as const).filter((side) => border(style, side) > 0);
      if (sides.some((side) => (style[`border-${side}-style`] ?? "none") !== "solid")) {
        this.warn(path, "実線でない枠線（点線・破線など）は取り込めないので、実線にした");
      }
      if (sides.some((side) => style[`border-${side}-color`] !== style[`border-${sides[0]!}-color`])) {
        this.warn(path, "辺ごとに違う色の枠線は取り込めないので、1 つの色にした");
      }
      if (widths.every((w) => Math.abs(w - widths[0]!) < 0.01)) {
        frame.strokes = paints(style[`border-${sides[0]!}-color`], path, this, "枠線");
        frame.strokeWeight = widths[0]!;
      } else {
        this.warn(path, "辺ごとに違う枠線（片側だけの線など）は取り込めないので飛ばした（区切りは divider で書く）");
      }
    }
    return frame;
  }

  /**
   * 動く部品を JsonUI の部品にする（#784・#785。見分けは html-carousel.ts）。カルーセル（枠と同じ幅のスライドが横に並ぶ）と、1 行ずつ縦に送る
   * お知らせの帯は pager、同じ中身を繰り返して横に流れる帯は marquee。子はそれぞれ変換し、変換した後に組み替える。
   * 子が 2 つ未満しか描けなければ null（ふつうの枠として写す）。
   */
  private moving(box: SnapshotBox, path: string[], parent: SnapshotBox): FigmaNode | null {
    const slides = findSlides(box);
    if (slides !== null) return this.pagerOf(box, path, parent, slides.slides, slides.host, true, "カルーセル", "自動で送る動き・前後の矢印は取り込めない");
    const ticker = findTicker(box);
    if (ticker !== null) return this.pagerOf(box, path, parent, ticker.rows, ticker.host, false, "縦に送るお知らせの帯", "縦に自動で送る動きは無いので、横にめくる");
    const strip = findStrip(box);
    if (strip === null) return null;
    const items = strip.items.map((item) => ({ box: item, node: this.node(item, [...path, item.name], strip.host) })).filter((it): it is { box: SnapshotBox; node: FigmaNode } => it.node !== null);
    if (items.length === 0) return null;
    fixStripItems(items); // 札の幅は描いた幅（html-carousel.ts）
    const nodes = items.map((it) => it.node);
    const frame = this.frameOf(box, path);
    frame.layoutMode = "HORIZONTAL";
    frame.children = nodes;
    this.size(frame, box, parent, "HUG");
    const spacing = gapOf(strip.items, "x");
    this.later(frame, (out) => toMarquee(out, spacing));
    this.warn(path, "同じ中身を繰り返して横に流れる帯を、1 周ぶんの marquee にした（速さ・向きは既定）");
    return frame;
  }

  private pagerOf(box: SnapshotBox, path: string[], parent: SnapshotBox, pages: SnapshotBox[], host: SnapshotBox, dots: boolean, what: string, note: string): FigmaNode | null {
    const nodes = pages.map((page) => this.node(page, [...path, page.name], host)).filter((n): n is FigmaNode => n !== null);
    if (nodes.length < 2) return null;
    const frame = this.frameOf(box, path);
    frame.layoutMode = "VERTICAL";
    frame.children = nodes;
    this.size(frame, box, parent, "HUG");
    frame.layoutSizingVertical = "FIXED";
    frame.height = box.height;
    if (dots) this.carousels.add(box);
    const height = Math.max(...pages.map((s) => s.height));
    this.later(frame, (out) => {
      const count = toPager(out, height, dots);
      this.warnings.push({ path: path.join(" / "), message: `${what}を ${count} ページの pager にした（${note}）` });
    });
    return frame;
  }

  private container(box: SnapshotBox, path: string[], parent: SnapshotBox | null): FigmaNode {
    const carousel = parent === null ? null : this.moving(box, path, parent);
    if (carousel !== null) return carousel;
    const frame = this.frameOf(box, path);
    const outerClip = this.clipFill;
    this.clipFill = this.clipFillOf(box, path) ?? outerClip;
    // 上下を切り取る枠（縦に送るお知らせの帯など）では、上下の窓の外にある子孫は描かれていない。scroll・auto は送れば見えるので切らない。
    const outerClipY = this.clipY;
    const cutY = parent !== null && (box.style["overflow-y"] === "hidden" || box.style["overflow-y"] === "clip");
    const ownClipY = cutY ? { top: Math.max(box.y, outerClipY?.top ?? -Infinity), bottom: Math.min(box.y + box.height, outerClipY?.bottom ?? Infinity), hidden: 0 } : null;
    if (ownClipY !== null) this.clipY = ownClipY;
    const outerAnchored = this.anchoredInClip;
    const placed = box.style.position !== undefined && box.style.position !== "static";
    this.anchoredInClip = ownClipY !== null ? placed : this.clipY !== null && (outerAnchored || placed);
    /** 左右の窓の外へ追い出したので飛ばした文字の数（ボタンの中で text-indent で左へ追い出した読み上げ用の文字など）。 */
    let hiddenX = 0;
    // 開閉の番号は文書の順（外の details が先）にする。
    const detailsKey = box.details !== undefined && box.children[0]?.tag === "summary" ? `details${++this.detailsCount}` : undefined;
    if (detailsKey !== undefined) this.state[detailsKey] = box.details === "open";
    let kids: Array<{ box: SnapshotBox; node: FigmaNode }> = [];
    /** 流れから外して重ねる子（absolute はこの枠に、fixed は画面に重ねる）。 */
    const overlays: Array<{ box: SnapshotBox; node: FigmaNode; path: string[]; first?: boolean; quiet?: boolean }> = [];
    // 輪のように回すカルーセルの写しのスライドは取り込まない（写しを除いた札だけを並べる）。
    const children = withoutLoopClones(box.children);
    if (children.length < box.children.length) this.warn(path, "カルーセルが輪のように回すための写しのスライドは取り込まなかった");
    for (const child of children) {
      const childPath = [...path, child.name];
      const hidden = child.style.display === "none" || child.style.visibility === "hidden" || child.style.visibility === "collapse" || invisible(child);
      // 閉じた開閉（details）の見出しが描かれていなければ（大きさ 0）、中身は開けないので取り込まない。読み取りは開いて中身を読むので、
      // 中身の包みの大きさ（引き出しのメニューの高さ）だけが残り、ヘッダーに大きな空きができていた。
      if (box.details === "closed" && child === children[1] && children[0]?.tag === "summary" && children[0].width <= 0 && children[0].height <= 0) continue;
      // 切り取る枠の中のはみ出しは数えない（引っ込めたメニューの横の板が窓に重なっていても見えない）。
      const drawn = drawnExtent(child);
      // fixed は窓に置くので、窓の外へ送った要素（transform で横へ引っ込めたカートの引き出しなど）も見えていない。
      const area = child.style.position === "fixed" ? (this.viewport ?? this.page) : this.page;
      if (!hidden && (child.style.position === "fixed" || child.style.position === "absolute") && area !== null && drawn !== null && outside(drawn, area)) {
        // 画面の外に置いた要素（「本文へスキップ」のリンクなど）は見えていないので飛ばす（中の知らせも出さない）。
        this.warn(childPath, `画面の外に置いた ${child.style.position} の要素は見えていないので飛ばした`);
        continue;
      }
      const positioned = child.style.position === "fixed" || child.style.position === "absolute";
      const clipY = this.clipY;
      // absolute の子も、包含ブロックが窓の中（窓の枠そのものか、その中の position の付いた箱）なら窓で切り取られる（縦に送る候補の語の列）。
      const clippedHere = !positioned || (child.style.position === "absolute" && this.anchoredInClip);
      if (!hidden && clippedHere && clipY !== null && drawn !== null && (drawn.y + drawn.height <= clipY.top + EPSILON || drawn.y >= clipY.bottom - EPSILON)) {
        clipY.hidden += 1;
        continue;
      }
      // 左右を切り取る枠（overflow-x: hidden・clip）の、じかの文字が窓の外にあれば描かれていない。祖先の窓までは見ない
      // （横に送るスライドの見えていない札の文字は、送れば見えるので残す。pager・横の scroll にする側が扱う）。
      if (!hidden && (child.kind === "text" || child.kind === "#text") && parent !== null && clips(box) && drawn !== null && (drawn.x + drawn.width <= box.x + EPSILON || drawn.x >= box.x + box.width - EPSILON)) {
        hiddenX += 1;
        continue;
      }
      // absolute・fixed は切り取る枠の外の箱に対して置くことがあるので、確かめない側に倒す（見えている物を落とさない）。
      if (positioned && !clippedHere) this.clipY = null;
      const node = this.node(child, childPath, box);
      this.clipY = clipY;
      if (node === null) continue;
      if (child.style.position === "fixed") this.fixed.push({ box: child, node, path: childPath });
      else if (child.style.position === "absolute") overlays.push({ box: child, node, path: childPath, first: kids.length === 0 });
      else kids.push({ box: child, node });
    }
    if (kids.some((k) => this.carousels.has(k.box))) {
      // pager は自分で点を描くので、カルーセルの隣（重ねた層も）のページ送りの点の列は取り込まない。
      const keep = (k: { box: SnapshotBox }): boolean => !isDots(k.box) || (this.warn([...path, k.box.name], "ページ送りの点は、pager の点にした"), false);
      kids = kids.filter(keep);
      overlays.splice(0, overlays.length, ...overlays.filter(keep));
    }
    this.clipFill = outerClip;
    this.clipY = outerClipY;
    this.anchoredInClip = outerAnchored;
    if (hiddenX > 0) this.warn(path, "枠の左右からはみ出して隠れている文字は取り込まなかった");
    if (ownClipY !== null && ownClipY.hidden > 0) this.warn(path, "枠の上下からはみ出して隠れている子は取り込まなかった（縦に送るお知らせの帯などの動きは取り込めない）");
    const photo = parent === null ? null : this.photoLayers(frame, box, path, parent, kids.length === 0 && overlays.length === 0);
    if (photo !== null && !Array.isArray(photo)) return photo;
    if (photo !== null) overlays.unshift(...photo);
    if (overlays.length > 0) this.overlay(frame, box, overlays, { height: box.height });
    if (detailsKey !== undefined && kids[0]?.box.tag === "summary") {
      // 開閉: 見出しを押すと state の値を反転し、中身は値が真のときだけ出す。
      const key = detailsKey;
      const summary = kids[0];
      if (summary.box.href !== undefined) this.warn([...path, summary.box.name], "開閉の見出しのリンクは、押すと開閉するので開かない");
      // ブラウザの開閉の印（▶・▼）を、見出しの頭に state で切り替える文字として足す（list-style: none の見出しには足さない）。
      // list-style-type が none（既定の値として読まない）なら、印は描かれていない。
      const marker = summary.box.style.display === "list-item" && summary.box.style["list-style-type"] !== undefined ? `\${state.${key} ? '▼' : '▶'} ` : null;
      this.later(summary.node, (out) => {
        out.onTap = { type: "setState", path: key, value: `\${!state.${key}}` };
        if (marker === null) return;
        const props = out.props as JsonObject | undefined;
        if (out.type === "text" && props !== undefined && Array.isArray(props.spans)) props.spans = [{ text: marker }, ...props.spans];
        else if (out.type === "text" && props !== undefined && typeof props.text === "string") props.text = `${marker}${props.text}`;
        else this.warnings.push({ path: [...path, summary.box.name].join(" / "), message: "開閉の印（▶・▼）は、枠の付いた見出しには足せないので飛ばした" });
      });
      const content = kids[1];
      if (content !== undefined) this.later(content.node, (out) => (out.visible = `\${state.${key}}`));
    }
    if (parent !== null && this.overflowing(frame, box, kids, path) && clips(box)) {
      // 切り取る枠では、窓に少しでも入る子だけを残す。
      kids = kids.filter((k) => k.box.x < box.x + box.width - EPSILON && k.box.x + k.box.width > box.x + EPSILON);
    }
    const flex = box.style.display === "flex" || box.style.display === "inline-flex";
    const direction = box.style["flex-direction"] ?? "row";
    // 横並びは描いた順（左から）に並べる。order・row-reverse で、文書の順と見える順が違うことがある（右に置いたサムネイルなど）。
    // 縦並びは、逆向き（column-reverse）か order のある子がいるときだけ、上から描いた順にする（負の margin で重ねた子の順を変えない）。
    if (flex && direction.startsWith("row")) kids = sortBy(kids, "x");
    else if (flex && (direction.endsWith("reverse") || kids.some((k) => (k.box.style.order ?? "0") !== "0"))) kids = sortBy(kids, "y");
    let rows: Array<Array<{ box: SnapshotBox; node: FigmaNode }>>;
    if (flex && box.style["flex-wrap"] !== "wrap" && box.style["flex-wrap"] !== "wrap-reverse") {
      // 折り返さない横並びの子は 1 行に並ぶので、上下に重なる。描いた位置で上下に分かれる子（負の margin・relative で
      // 動かした見出しなど）は、横に並べると端末で隣の部品の幅を押し縮めるので、描いた位置のとおりに積む（#703）。
      rows = direction.startsWith("row") ? (splitRows(kids).length > 1 ? splitRows(kids) : [kids]) : kids.map((k) => [k]);
    } else {
      rows = splitRows(kids);
    }
    if (direction.endsWith("reverse") && flex) {
      this.warn(path, "逆向きの並び（*-reverse）は、見えている順に並べ直した");
    }
    if (wrapsAsRow(box, rows)) {
      // 折り返す横並び: 子を 1 つの折り返す row に流す（行は端末が決め直す）。
      toWrapRow(frame, box, rows);
    } else if (rows.length <= 1 && kids.length > 1) {
      // 1 行に横に並ぶ。
      frame.layoutMode = "HORIZONTAL";
      // 左右に重なる子（グリッドで同じ列に縦に積んだもの）は、縦に積む枠にまとめる。
      const columns = flex ? kids.map((k) => [k]) : columnsOf(kids);
      const cells = columns.map((column) => (column.length === 1 ? column[0]! : this.column(column, box)));
      frame.children = cells.map((k) => k.node);
      frame.itemSpacing = gapOf(cells.map((k) => k.box), "x");
      // 1 つの子にだけ付いた margin のすき間は、残りを取る空の枠で書く（html-row-margins.ts）。
      const extras = flex ? marginGaps(cells, frame.itemSpacing) : [];
      if (extras.some((extra) => extra > 0)) {
        const last = cells[cells.length - 1]!.box;
        const reachesEnd = Math.abs(last.x + last.width - (box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right"))) <= 1.5;
        frame.children = frame.children.flatMap((child, i) => {
          const extra = extras[i - 1] ?? 0;
          if (extra === 0) return [child];
          // 子が中身の右の端まで届いていれば、残りを取る空きにする（auto の margin は読み取りでは使った px なので指定の px と見分けられない。
          // 描いた幅では同じで、文字の幅が違う端末でも並びが端からはみ出さない）。届いていなければ幅の決まった空き。
          const gap: FigmaNode = { ...gapFrame(0), width: Math.max(0, extra - (frame.itemSpacing ?? 0)), layoutSizingHorizontal: reachesEnd ? "FILL" : "FIXED" };
          this.later(gap, (out) => delete (out.props as JsonObject | undefined)?.height);
          this.marginGaps.add(gap);
          return [gap, child];
        });
      }
      // 横の scroll（はみ出す grid）は、セルを描いた幅に決めてあるのでそのまま。
      if (isGrid(box) && frame.overflowDirection !== "HORIZONTAL") this.gridRow(cells, box, parent);
      frame.counterAxisAlignItems = crossAlign(kids.map((k) => k.box), box, "y");
      const justify = flex ? mainAlign(box.style["justify-content"], direction.endsWith("reverse")) : isGrid(box) ? gridAlign(cells.map((k) => k.box), box) : inlineAlign(cells.map((k) => k.box), box);
      // 伸びる子があるか、空きが無いなら、揃えは位置を変えないので先頭に寄せる（両端揃えのまま書くと子の間の間隔が消える）。
      frame.primaryAxisAlignItems = justify !== "MIN" && (grows(box) || !justified(cells.map((k) => k.box), innerWidth(box), cssGap(box))) ? "MIN" : justify;
      // 真ん中寄せでも、描いた子が末尾に寄っていれば末尾に寄せる（読み取りに入らない見えない子が左の空きを取っている、カードの「＋ ADD」）。
      if (frame.primaryAxisAlignItems === "CENTER" && crossAlign([bounds(cells.map((k) => k.box))], box, "x") === "MAX") frame.primaryAxisAlignItems = "MAX";
    } else if (rows.every((row) => row.length === 1)) {
      frame.layoutMode = "VERTICAL";
      // 左右に margin を取った何行もの文字は、余白を持つ枠で包む（真ん中に置く枠の中で中身なりになって折れ方が変わらないように）。
      // 左だけ・左右に margin を取った block（余白）も包む。子みなに共通の分は下で枠の余白にする（marginInsets）ので、その残りだけ。
      const shared = marginInsets(box, kids.map((k) => k.box), this.marginsRead);
      frame.children = rows.map((row) => insetSides(row[0]!.box, insetGutter(row[0]!.box, insetMarginText(row[0]!.box, row[0]!.node, box), box, shared.left), box, shared));
      frame.itemSpacing = gapOf(rows.map((row) => row[0]!.box), "y");
      const gaps = verticalGaps(rows.map((row) => row[0]!.box));
      if (gaps.length > 0 && Math.max(...gaps) - Math.min(...gaps) > GAP_TOLERANCE) {
        // すき間がそろわない（見出しの margin と、くっついて並ぶ開閉など）なら、間隔を 0 にし、すき間を高さの決まった空の枠で書く。
        // いちばん多いすき間で全部を空けると、くっついていた所が離れる。
        frame.itemSpacing = 0;
        frame.children = frame.children.flatMap((child, i) => {
          if (i === 0 || gaps[i - 1]! === 0) return [child];
          const gap = gapFrame(gaps[i - 1]!);
          // 幅は書かない（中身の無い枠なので 0 になる）。
          this.later(gap, (out) => delete (out.props as JsonObject | undefined)?.width);
          return [gap, child];
        });
      }
      frame.counterAxisAlignItems = crossAlign(kids.map((k) => k.box), box, "x");
      frame.primaryAxisAlignItems = flex && direction.startsWith("column") ? mainAlign(box.style["justify-content"], direction.endsWith("reverse")) : "MIN";
      // 表の行（tr）のように、横に並ぶ行を縦に積んで列がそろうなら、列の幅をそろえる。
      const lines = frame.children.map((child) => (child.layoutMode === "HORIZONTAL" ? (child.children ?? []) : []));
      const cells = lines.map((line) => line.map((cell) => this.sources.get(cell)));
      if (cells.every((line) => line.every((c) => c !== undefined)) && alignedColumns(cells as SnapshotBox[][])) {
        for (const line of lines) fixColumns(line);
      }
    } else {
      // グリッド・表・折り返す横並び: 行ごとに横の枠を作って縦に積む。
      frame.layoutMode = "VERTICAL";
      frame.itemSpacing = gapOf(rows.map((row) => bounds(row.map((k) => k.box))), "y");
      frame.counterAxisAlignItems = "MIN";
      // 行の中で左右に重なる子（grid の名前の領域で、隣の列が何行にもまたがるので 1 行にまとまった、同じ列に縦に積んだ子）は、縦に積む枠にまとめる。
      const lines = flex ? rows : rows.map((row) => columnsOf(row).map((column) => (column.length === 1 ? column[0]! : this.column(column, box))));
      const columns = alignedColumns(lines.map((row) => sortBy(row, "x").map((k) => k.box)));
      const widest = Math.max(...lines.map((row) => bounds(row.map((k) => k.box)).width));
      const grid = isGrid(box);
      // 横の scroll にした枠（列が枠の右へはみ出す grid）は、セルを描いた幅に決めてある（overflowing）ので、行は中身なりに並べる。
      const sideways = frame.overflowDirection === "HORIZONTAL";
      frame.children = lines.map((row, i) => {
        const sorted = sortBy(row, "x");
        const area = bounds(row.map((k) => k.box));
        const line: FigmaNode = {
          type: "FRAME",
          name: `${box.name} の ${i + 1} 行目`,
          width: area.width,
          height: area.height,
          layoutMode: "HORIZONTAL",
          itemSpacing: gapOf(sorted.map((k) => k.box), "x"),
          counterAxisAlignItems: "MIN",
          layoutSizingHorizontal: sideways ? "HUG" : "FILL",
          layoutSizingVertical: "HUG",
          children: sorted.map((k) => k.node),
        };
        if (sideways) return line;
        // 行の中で同じ幅に分けたセル（グリッドの 1fr）は、等分に伸ばす。いちばん広い行より短い行（グリッドの最後の行の残り）は、
        // 等分に伸ばすと 1 つのセルが何列分にも広がるので、伸ばさずに左から並べる（中の幅いっぱいは下の settleFills が描いた幅に決める）。
        const short = area.width < widest - EPSILON;
        if (grid) {
          this.gridRow(sorted, box, parent, { short });
        } else if (!short && sorted.length > 1 && sorted.every((k) => Math.abs(k.box.width - sorted[0]!.box.width) < EPSILON)) {
          for (const k of sorted) k.node.layoutSizingHorizontal = "FILL";
        } else if (columns && !short) {
          fixColumns(sorted.map((k) => k.node));
        }
        settleFills(line, this.rowLayout(box));
        line.primaryAxisAlignItems = wrapLineAlign(sorted.map((k) => k.box), box);
        return line;
      });
      // 寄せた grid（justify-content: center・end）は、行を左から並べ、列の組の左の端までの空きを余白にする（html-grid.ts）。
      frame.paddingLeft = (frame.paddingLeft ?? 0) + packedInset(box);
    }
    if (kids.length > 0) {
      // 上下の空きは描いた位置から決める（子の margin・高さを決めたヒーロー部分の空きも、余白として残す）。
      const area = bounds(kids.map((k) => k.box));
      // 上・下の辺だけの線は枠の外の divider にするので、その太さは空きに数えない（html-edges.ts）。
      const edge = this.edges.get(frame);
      frame.paddingTop = Math.max(frame.paddingTop ?? 0, Math.round(area.y - box.y - (edge?.top?.width ?? 0)));
      const own = frame.paddingBottom ?? 0;
      frame.paddingBottom = Math.max(own, Math.round(box.y + box.height - (area.y + area.height) - (edge?.bottom?.width ?? 0)));
      // 左右も、子の margin の空き（真ん中に寄せた幅の決まった入れ物など）を余白に足す（html-margins.ts）。
      const inset = frame.layoutMode === "VERTICAL" ? marginInsets(box, kids.map((k) => k.box), this.marginsRead) : { left: 0, right: 0 };
      frame.paddingLeft = (frame.paddingLeft ?? 0) + inset.left;
      frame.paddingRight = (frame.paddingRight ?? 0) + inset.right;
      const content = box.details !== undefined ? kids[1] : undefined;
      if (content !== undefined && content.box.tag === "div" && frame.paddingBottom > own) {
        // 開閉の中身の下の空き（中の margin）は中身の側に持たせ、閉じたときに空きが残らないようにする。
        content.node.paddingBottom = (content.node.paddingBottom ?? 0) + frame.paddingBottom - own;
        frame.paddingBottom = own;
      }
    }
    settleFills(frame, this.rowLayout(box, parent)); // 横並びの中の、中身に合わせる幅の子の中の「幅いっぱい」を直す（子はもう大きさが決まっている）。
    if (parent !== null) {
      this.size(frame, box, parent, "HUG");
      // 横の scroll は、中身に合わせて伸びる幅では回らないので、描いた幅に決める。
      if (frame.overflowDirection === "HORIZONTAL" && frame.layoutSizingHorizontal === "HUG") frame.layoutSizingHorizontal = "FIXED";
      // 中身の無い枠（色の帯・余白）は、描いた高さを残す。
      if (kids.length === 0 && box.height > 0) frame.layoutSizingVertical = "FIXED";
      // 幅も描いた幅を残す（進み具合の棒・色の帯は中身が無いので、中身に合わせると幅 0 で消える）。
      if (kids.length === 0 && box.width > 0 && frame.layoutSizingHorizontal === "HUG") frame.layoutSizingHorizontal = "FIXED";
      // 中身より広く描いた枠（CSS の width・min-width・flex-basis で幅を決めた箱、真ん中に置いたアイコンの台など）も描いた幅を残す。
      // 中身に合わせると、台が中身の幅まで縮み、横に並ぶ隣が左へずれる。
      if (kids.length > 0 && frame.layoutSizingHorizontal === "HUG" && innerWidth(box) - bounds(kids.map((k) => k.box)).width > EPSILON) frame.layoutSizingHorizontal = "FIXED";
      // 両端・等間隔に配る横並び（子の間に空きを配った形）も、中身に合わせると空きが消えて子が寄るので描いた幅を残す。残りを取る子（縮められた子）を持つ横並びも、幅が無いと子が縮まない。
      if (frame.layoutMode === "HORIZONTAL" && frame.layoutSizingHorizontal === "HUG" && ((frame.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_") || kids.some((k) => this.shrunk.has(k.box)))) frame.layoutSizingHorizontal = "FIXED";
    }
    return frame;
  }

  /**
   * grid の 1 行だけの並び（2 つに分けたボタンの組など）のセルの幅。右の端まで届く同じ幅のセル（1fr 1fr）は等分に伸ばし、
   * ほかは列の幅に固めて右の端まで届くセルだけ残りを取る（何行もある grid と同じ）。中身なりにすると、セルが文字の幅まで縮む。
   */
  private gridRow(all: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, box: SnapshotBox, parent: SnapshotBox | null, rows?: { short: boolean }): void {
    // 列いっぱいに伸びないセル（中身なりの列・justify-self で寄せた札）は、中身に合わせたまま（html-grid.ts）。
    const cells = all.filter((k) => !hugsInGrid(k.box, box, parent, rows === undefined));
    if (cells.length === 0) return;
    const right = box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right");
    const last = cells[cells.length - 1]!;
    // 何行もある grid（rows）の行は、そろった幅のセルが 2 つ以上なら等分に伸ばす（最後の短い行は除く）。1 行だけの grid は右の端まで届くときだけ。
    // 寄せた grid の列は伸びない（列の組が中身の幅に届かない）ので等分に伸ばさない。
    const even = !packedGrid(box) && cells.length === all.length && cells.every((k) => Math.abs(k.box.width - cells[0]!.box.width) < EPSILON);
    if (even && (rows === undefined ? last.box.x + last.box.width >= right - EPSILON : !rows.short && cells.length > 1)) {
      for (const k of cells) k.node.layoutSizingHorizontal = "FILL";
    } else {
      gridCells(cells, right);
    }
  }

  /** 同じ列に縦に積んだ子を、中身に合わせる縦の枠にまとめる（`columnsOf`）。 */
  private column(items: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, parent: SnapshotBox): { box: SnapshotBox; node: FigmaNode } {
    const area = bounds(items.map((k) => k.box));
    const node: FigmaNode = { type: "FRAME", name: `${parent.name} の列`, width: area.width, height: area.height, layoutMode: "VERTICAL", itemSpacing: gapOf(items.map((k) => k.box), "y"), counterAxisAlignItems: "MIN", layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", children: items.map((k) => k.node) };
    this.drawn.set(node, area);
    return { box: { ...parent, ...area, name: node.name, children: items.map((k) => k.box) }, node };
  }

  /**
   * 子が枠の右からはみ出すか（カルーセル・横に流れる帯・横に回すメニュー）。はみ出すなら、子を縮めずに描いた幅に決めて横の scroll にする
   * （縮めると文字が 1 字ずつ縦に並ぶ）。枠が切り取る（overflow-x: hidden・clip）なら、見えている子だけを残す（呼ぶ側）。
   */
  private overflowing(frame: FigmaNode, box: SnapshotBox, kids: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, path: string[]): boolean {
    const end = box.x + box.width;
    const scrolls = box.style["overflow-x"] === "auto" || box.style["overflow-x"] === "scroll";
    const flex = (box.style.display === "flex" || box.style.display === "inline-flex") && !(box.style["flex-direction"] ?? "row").startsWith("column");
    // 縦に積む flex の子は、行の高さがはみ出して重なっていても 1 行ではない（大きな「%」の下に「OFF」を置く列など）。
    const oneRow = kids.length > 1 && (flex || !(box.style.display ?? "").endsWith("flex")) && (flex ? box.style["flex-wrap"] !== "wrap" && box.style["flex-wrap"] !== "wrap-reverse" : splitRows(kids).length === 1);
    // 回した札（transform で 45° 回した矢印のアイコン。拡大は除く）は、外接の箱が元の箱より少し広がるだけなので、自分の幅の 1/4 までのはみ出しは数えない
    // （行末の矢印が 1〜2px 出ただけで、アコーディオンの見出しが横の scroll になっていた）。
    const turned = (k: { box: SnapshotBox }): boolean => !scrolls && !clips(box) && rotated(k.box.style.transform) && k.box.x + k.box.width <= end + EPSILON + k.box.width / 4;
    const over = kids.filter((k) => k.box.x + k.box.width > end + EPSILON && !turned(k));
    if (over.length === 0 || (!scrolls && !clips(box) && hangs(kids, end))) return false;
    // 縦に積む枠では、左から始まって右へ大きくはみ出す横並びの子（カルーセルの帯。何行もある grid も、列は描いた幅のまま右へはみ出す）があるときだけ。動いて左へずれた流れる帯
    // （transform で左へ送った途中を描いたもの）は、枠の 2 倍以上の幅なら左からはみ出していても帯とみなす。
    // 全幅の帯（負の margin）・真ん中で切り取る画像のような、少しはみ出す 1 つの子は今までどおり。
    const strip = (k: { box: SnapshotBox }): boolean =>
      (k.box.x >= box.x - EPSILON || k.box.width >= box.width * 2) && k.box.x + k.box.width > end + 8 && k.box.children.length > 1 && (isGrid(k.box) || wrapsRows(k.box) || splitRows(k.box.children.map((c) => ({ box: c }))).length === 1);
    if (!scrolls && !oneRow && !over.some(strip) && !overflowingGrid(box)) return false;
    for (const k of kids) {
      // 文字は中身の幅のまま（横の scroll の中は幅を絞らないので縮まない）。描いた幅に決めると、端末の字の幅が少し広いだけで 2 行に折れる。
      if (k.node.type === "TEXT") {
        k.node.layoutSizingHorizontal = "HUG";
        continue;
      }
      k.node.layoutSizingHorizontal = "FIXED";
      k.node.width = k.box.width;
    }
    if (clips(box)) this.warn(path, "枠からはみ出して隠れている子は、見えている分だけを横の scroll に残した（流れる帯・カルーセルの動きは取り込めない）");
    frame.overflowDirection = "HORIZONTAL";
    return true;
  }

  /** 横並びの枠 `box` を描いたときの形（中身の幅・子の描いた箱）。 */
  private rowLayout(box: SnapshotBox, parent: SnapshotBox | null = null): RowLayout {
    const distributes = (box.style["justify-content"] ?? "").includes("space-");
    const growing = (n: FigmaNode): boolean => (Number.parseFloat(this.sources.get(n)?.style["flex-grow"] ?? "0") || 0) > 0;
    const row = (box.style.display ?? "").endsWith("flex") && !(box.style["flex-direction"] ?? "row").startsWith("column");
    return { inner: innerWidth(box), boxOf: (n) => this.sources.get(n) ?? this.drawn.get(n), grows: growing, row, wraps: (box.style.display ?? "").startsWith("inline-") || fitsContent(box, parent), inline: (n) => (this.sources.get(n)?.style.display ?? "").startsWith("inline-"), ...(distributes ? { distribute: { grows: grows(box), gap: cssGap(box) } } : {}) };
  }

  /** 親の中の大きさの決め方。親の中身の幅いっぱいなら FILL、そうでなければ `otherwise`。 */
  private size(node: FigmaNode, box: SnapshotBox, parent: SnapshotBox, otherwise: FigmaSizing): void {
    const inner = innerWidth(parent);
    // 空きの無い横並びで縮められた子（「…」に省略する文字など）は、残りを取る幅にする（#841）。
    node.layoutSizingHorizontal = box.width >= inner - EPSILON || this.shrunk.has(box) ? "FILL" : otherwise;
    node.layoutSizingVertical = otherwise === "FIXED" ? "FIXED" : "HUG";
  }
}

/** transform が回転を含むか（matrix の b・c が 0 でない）。拡大・移動だけなら false。 */
function rotated(transform: string | undefined): boolean {
  const m = /^matrix\(([^)]*)\)$/.exec(transform ?? "");
  if (m === null) return false;
  const [, b, c] = m[1]!.split(",").map((v) => Number.parseFloat(v));
  return Math.abs(b ?? 0) > 1e-3 || Math.abs(c ?? 0) > 1e-3;
}

/** 文字の 1 行の高さ（line-height、無ければ字の大きさの 1.2 倍）。 */
function lineOf(style: SnapshotBox["style"]): number {
  const size = px(style["font-size"]) ?? 16;
  return Math.max(px(style["line-height"]) ?? 0, size * 1.2);
}
