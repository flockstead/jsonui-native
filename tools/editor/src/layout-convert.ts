// Figma のノード（figma-tree.ts の素のデータ）を sdui-json-native の画面ドキュメントに変える。
// 完全な変換ではなく「たたき台」を作る。書き出せないもの・形が変わるものは警告に出す。
// Figma の API には触らない（Node のテストで確かめる）。

import type { SduiDocument, SduiNode } from "../../../schema/types/sdui.d.ts";
import { placeInMinimum } from "./layout-minimum.ts";
import type { FigmaNode, FigmaPaint, FigmaBoundLengths } from "./layout-tree.ts";

/** 変換の設定。 */
export interface ConvertOptions {
  /**
   * Figma のコンポーネント名（バリアントならコンポーネントセットの名前）→ sdui-json-native の `type`。
   * ここに無い名前でも、組み込みの部品（`BUILTIN_PROPS`）と同じ名前で、プロパティがその部品の props に合えば、その `type` にする。
   * ここに書いた対応が先に効く（プロパティは確かめない）。
   */
  components?: Record<string, string>;
  /** 一番外のノードを画面として書き出す（一番外の幅・高さを Figma の大きさでなく `fill` にする）。既定は true。 */
  screen?: boolean;
  /**
   * 書き出した各ノードに手を加える（HTML の取り込みが、リンクの押したときの動きを足すのに使う）。
   * `out` は `node` から作ったいちばん外のノード（scroll などで包んだときは包んだ側）。プラグインは使わない。
   */
  decorate?: (node: FigmaNode, out: Record<string, unknown>) => void;
}

/** 変換の警告。`path` はレイヤー名を ` / ` でつないだもの。 */
export interface ConvertWarning {
  path: string;
  message: string;
}

/** 変換の結果。 */
export interface ConvertResult {
  document: SduiDocument;
  warnings: ConvertWarning[];
}

type Props = Record<string, unknown>;
export interface OutNode {
  type: string;
  props?: Props;
  children?: OutNode[];
}

/** 親の並べ方（子の大きさ・区切り線の向きの判定に使う）。 */
type ParentKind = "column" | "row" | "free";
type Axis = "vertical" | "horizontal";

interface Context {
  path: string[];
  parent: ParentKind;
  root: boolean;
}

const MAX_LENGTH = 10000;

/** ライブラリが読める JSON の入れ子の深さ（仕様 5.5 節。オブジェクト・配列を 1 段と数える）。 */
const MAX_JSON_DEPTH = 512;

/**
 * 子をたどる Figma の木の深さの上限。枠 1 段で出力の JSON は 2 段以上深くなるので、これより深い所はどのみち読めない。
 * 再帰で呼び出しの深さを使い切らないための止め。
 */
const MAX_TREE_DEPTH = MAX_JSON_DEPTH / 2;

/** 深すぎて書き出さなかったときの警告。 */
const TOO_DEEP = `入れ子が深すぎて（JSON の ${MAX_JSON_DEPTH} 段を超える）ライブラリが読めないので、深い所の中身を書き出さなかった`;

/**
 * 対応表に書かなくても変換する組み込みの部品と、Figma のプロパティから書ける props（仕様の 13 節・13.1 節）。
 * `list` などのスロットを持つもの、`text`・`image` のように Figma のノードから直接作るものは入れない。
 * 値は props の名前 → 値の型と、必須かどうか（無いと仕様どおりに描けないもの）と、文字列の値の決まり（列挙・日付・パス・色。
 * スキーマの `$defs/<type>Props` と同じ。合わなければ props に合わないものとして中身を展開する）。
 */
type PropSpec = { kind: "string" | "boolean"; required?: true; fits?: (value: string) => boolean };
const S: PropSpec = { kind: "string" };
const B: PropSpec = { kind: "boolean" };
const oneOf = (...values: string[]): PropSpec => ({ kind: "string", fits: (value) => values.includes(value) });
const pattern = (regex: RegExp): PropSpec => ({ kind: "string", fits: (value) => regex.test(value) });
/** state の下のパス（空の段・先頭や末尾の `.` は誤り。区切りは 256 まで。スキーマの statePath）。 */
const BIND: PropSpec = { kind: "string", required: true, fits: (value) => /^[^.]+(\.[^.]+){0,255}$/u.test(value) };
/** YYYY-MM-DD（スキーマの date）。 */
const DATE = pattern(/^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/);
/** #RGB・#RGBA・#RRGGBB・#RRGGBBAA か @color/名前（スキーマの colorValue）。 */
const COLOR = pattern(/^(?:@color\/[\s\S]+|#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8}))$/);
const BUILTIN_PROPS: ReadonlyMap<string, ReadonlyMap<string, PropSpec>> = new Map(
  Object.entries({
    button: { title: { kind: "string", required: true }, disabled: B },
    textField: {
      bind: BIND,
      placeholder: S,
      keyboard: oneOf("text", "email", "number", "decimal", "phone", "url"),
      contentType: oneOf(
        "name", "givenName", "familyName", "email", "username", "password", "newPassword", "oneTimeCode",
        "phone", "postalCode", "addressLine1", "addressLine2", "city", "region", "country", "creditCardNumber",
      ),
      secure: B,
      disabled: B,
      submitLabel: oneOf("done", "next", "send", "search", "go"),
      autocorrect: B,
      autocapitalize: oneOf("none", "words", "sentences", "characters"),
    },
    toggle: { bind: BIND, label: S, disabled: B, tint: COLOR, variant: oneOf("switch", "checkbox") },
    picker: { bind: BIND, placeholder: S, disabled: B },
    datePicker: {
      bind: BIND,
      placeholder: S,
      min: DATE,
      max: DATE,
      disabled: B,
      // y・M・d・E の並びと、'…' で囲んだ文字と、英字でない文字（スキーマの datePickerProps.format）。
      format: pattern(/^(?:[^A-Za-z']|y{1,4}(?!y)|M{1,4}(?!M)|d{1,2}(?!d)|E{1,4}(?!E)|'(?:[^']|'')*'(?!'))+$/),
      locale: pattern(/^(?:[Ee][Nn]|[Jj][Aa]|[Kk][Oo]|[Zz][Hh])(?![^_-])/),
    },
    map: { interactive: B, alt: S },
    calendar: {
      bind: BIND,
      range: B,
      min: DATE,
      max: DATE,
      weekStart: oneOf("sunday", "monday"),
      locale: pattern(/^(?:[Ee][Nn]|[Jj][Aa]|[Kk][Oo]|[Zz][Hh])(?![^_-])/),
      today: DATE,
      disabled: B,
      tint: COLOR,
    },
  }).map(([type, props]): [string, ReadonlyMap<string, PropSpec>] => [type, new Map(Object.entries(props))]),
);

/** 組み込みの部品の props のうち、数・配列なので Figma のプロパティ（文字列・真偽値）からは書けないもの（仕様 13.1 節）。 */
const UNWRITABLE_PROPS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["textField", new Set(["maxLength", "minRows", "maxRows"])],
  ["picker", new Set(["options"])],
  ["calendar", new Set(["disabledDates", "labels"])],
  ["map", new Set(["latitude", "longitude", "zoom", "pins"])],
]);

/**
 * スキーマの `$defs/<type>Props` と突き合わせるテストのために、[BUILTIN_PROPS] と [UNWRITABLE_PROPS] を返す。
 * `accepts` は、その props に文字列・真偽値の値を書き出すか。
 */
export function builtinPropRules(): { type: string; name: string; required: boolean; accepts: ((value: string | boolean) => boolean) | null }[] {
  const rules: { type: string; name: string; required: boolean; accepts: ((value: string | boolean) => boolean) | null }[] = [];
  for (const [type, props] of BUILTIN_PROPS) {
    for (const [name, spec] of props) {
      const accepts = (value: string | boolean) => typeof value === spec.kind && (typeof value !== "string" || spec.fits === undefined || spec.fits(value));
      rules.push({ type, name, required: spec.required === true, accepts });
    }
    for (const name of UNWRITABLE_PROPS.get(type) ?? []) rules.push({ type, name, required: false, accepts: null });
  }
  return rules;
}

/** 組み込みの部品の名前（`type` そのものか、先頭を大文字にしたもの。ほかは完全一致）→ `type`。 */
const BUILTIN_BY_NAME: ReadonlyMap<string, string> = new Map(
  [...BUILTIN_PROPS.keys()].flatMap((type) => [
    [type, type],
    [type.charAt(0).toUpperCase() + type.slice(1), type],
  ]),
);

/** 幅・高さの下限と上限（FigmaNode と style で同じ名前）。 */
const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;

/**
 * どのコンポーネントにも書けるスタイルのキー（仕様の 12 節・15.1 節）。
 * コンポーネントのプロパティがこの名前だと、長さ・色として読まれて報告になるので書き出さない。
 */
const STYLE_KEYS: ReadonlySet<string> = new Set([
  "padding",
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "aspectRatio",
  "background",
  "cornerRadius",
  "border",
  "opacity",
  "shadow",
  "offset",
  "blur",
  "material",
  "animation",
  "typography",
  "fontSize",
  "fontWeight",
  "color",
  "textAlign",
  "maxLines",
  "minimumScaleFactor",
  "textOverflow",
  "textScaling",
  "fontFamily",
  "italic",
  "lineHeight",
  "letterSpacing",
  "textDecoration",
  "style",
  // 安全領域・読み上げ（仕様 12 節・12.1 節）。値の決まりがあるので、プロパティの値をそのまま書かない。
  "ignoresSafeArea",
  "backgroundIgnoresSafeArea",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityHidden",
  "accessibilityHeading",
  "accessibilitySelected",
]);

/** スキーマの共通の props と突き合わせるテストのために、[STYLE_KEYS] を並べて返す。 */
export function styleKeys(): string[] {
  return [...STYLE_KEYS];
}

/** スロット（`template`・`content` など）が要る組み込み（仕様 14 節）。対応表でこの type にしても、スロットは書けない。 */
const SLOTTED_TYPES: ReadonlySet<string> = new Set(["list", "grid", "pager", "swipeCards", "async"]);

/** 画面の部品（仕様 1.6 節）を使うノードの type の前置き。使うノードには props を書けず、引数は args に書く。 */
const COMPONENT_PREFIX = "@component/";

/** Figma のノードを sdui-json-native の画面ドキュメント（version 1）に変える。 */
export function convert(root: FigmaNode, options: ConvertOptions = {}): ConvertResult {
  const converter = new Converter(options);
  let body = converter.node(root, { path: [root.name], parent: "free", root: true });
  if (body !== null) {
    // ドキュメント → body で 2 段。読めない深さの所は落とす。
    const fitted = fitDepth(body, 2);
    if (fitted.cut) converter.warnTooDeep([root.name]);
    body = fitted.node;
  }
  if (body === null) {
    converter.warn([root.name], "書き出せるものが無いので、空の column にした");
  }
  const document: SduiDocument = {
    version: 1,
    body: (body ?? { type: "column" }) as SduiNode,
  };
  return { document, warnings: converter.warnings };
}

/** 文字そのものとして読ませる（`${` を式にしない。仕様の 3 節の `$${`）。 */
export function literal(text: string): string {
  return text.split("${").join("$${");
}

class Converter {
  readonly warnings: ConvertWarning[] = [];
  private readonly components: Map<string, string>;
  private readonly screen: boolean;
  private readonly decorate: ConvertOptions["decorate"];

  constructor(options: ConvertOptions) {
    this.decorate = options.decorate;
    // Map に写す（"constructor" などの名前が Object の持ち物に当たらないように）。
    this.components = new Map(Object.entries(options.components ?? {}));
    this.screen = options.screen ?? true;
  }

  warn(path: string[], message: string): void {
    this.warnings.push({ path: path.join(" / "), message });
  }

  private tooDeep = false;

  /** 深すぎて書き出さなかったことを、1 回だけ警告する。 */
  warnTooDeep(path: string[]): void {
    if (this.tooDeep) return;
    this.tooDeep = true;
    this.warn(path, TOO_DEEP);
  }

  node(node: FigmaNode, ctx: Context): OutNode | null {
    const out = this.convertNode(node, ctx);
    if (out !== null) this.decorate?.(node, out as unknown as Record<string, unknown>);
    return out;
  }

  private convertNode(node: FigmaNode, ctx: Context): OutNode | null {
    if (node.visible === false) return null;
    this.unsupported(node, ctx);
    switch (node.type) {
      case "TEXT":
        return this.text(node, ctx);
      case "RECTANGLE":
      case "ELLIPSE":
        return this.shape(node, ctx);
      case "LINE":
        return this.line(node, ctx);
      case "VECTOR":
      case "STAR":
      case "POLYGON":
      case "BOOLEAN_OPERATION":
        this.warn(ctx.path, "ベクターは画像として書き出して、image の url を埋める");
        return this.withCommon({ type: "image", props: { url: null } }, node, ctx);
      case "INSTANCE":
        return this.instance(node, ctx);
      case "FRAME":
      // コンポーネントのスロット（利用者が差し込んだ中身を持つ枠。@figma/plugin-typings の SlotNode）。#533
      case "SLOT":
      case "COMPONENT":
      case "COMPONENT_SET":
      case "GROUP":
      case "SECTION":
        return this.frame(node, ctx);
      default:
        this.warn(ctx.path, `${node.type} は書き出せないので飛ばした`);
        return null;
    }
  }

  /** sdui-json-native に無い見た目（回転・影・文字の変換・混ざった線・文字の縁取り）を警告する。 */
  private unsupported(node: FigmaNode, ctx: Context): void {
    if (node.rotation !== undefined && Math.abs(node.rotation) > 0.01) {
      this.warn(ctx.path, "回転は書き出せないので、回さずに置いた");
    }
    if (node.effects !== undefined && node.effects > 0) {
      this.warn(ctx.path, "影・ぼかし（エフェクト）は書き出せないので飛ばした");
    }
    if (node.textCase === null || (node.textCase !== undefined && node.textCase !== "ORIGINAL")) {
      this.warn(ctx.path, "大文字・小文字の変換は書き出せない（変換した後の文字を直接書く）");
    }
    if (node.textDecoration === null) {
      this.warn(ctx.path, "下線・取り消し線が混ざっているので書き出さなかった");
    } else if (node.textDecoration !== undefined && !TEXT_DECORATIONS.has(node.textDecoration)) {
      this.warn(ctx.path, `文字の線「${node.textDecoration}」は書き出せないので飛ばした`);
    } else if (node.textDecorationCustom === true && node.textDecoration !== "NONE") {
      this.warn(ctx.path, "下線・取り消し線の形（波線・点線）・色・太さ・位置は書き出せないので、文字色の実線にした");
    }
    // 文字の線（縁取り）は仕様に無い。
    if (node.type === "TEXT" && (node.strokes === null || (node.strokes ?? []).some((p) => p.visible !== false))) {
      this.warn(ctx.path, "文字の縁取り（線）は書き出せないので飛ばした");
    }
  }

  // ---- 枠（Auto Layout）----

  private frame(node: FigmaNode, ctx: Context): OutNode {
    const mode = node.layoutMode ?? "NONE";
    const scrollAxis = this.scrollAxis(node, ctx);
    let out: OutNode;
    if (mode === "VERTICAL" || mode === "HORIZONTAL") {
      out = this.linear(node, ctx, mode === "VERTICAL" ? "column" : "row", scrollAxis);
    } else {
      if (mode === "GRID") {
        this.warn(ctx.path, "グリッドの Auto Layout は書き出せないので、子を stack に重ねた");
      } else if ((node.children ?? []).some((c) => c.visible !== false)) {
        this.warn(ctx.path, "Auto Layout の無い枠は、子の位置を書き出せないので stack に重ねた（左上に置く）");
      }
      out = { type: "stack" };
      const children = this.children(node, ctx, "free");
      if (children.length > 0) out.children = children;
    }
    this.box(out, node, ctx);
    return scrollAxis === null ? out : wrapInScroll(out, scrollAxis);
  }

  /** スクロールで包むか。Figma で中身に合わせて伸びる（Hug の）向きは、はみ出さないのでスクロールしない。 */
  private scrollAxis(node: FigmaNode, ctx: Context): Axis | null {
    const overflow = node.overflowDirection ?? "NONE";
    if (overflow === "NONE") return null;
    if (overflow === "BOTH") {
      this.warn(ctx.path, "縦横の両方のスクロールは無いので、縦のスクロールにした");
    }
    const axis: Axis = overflow === "HORIZONTAL" ? "horizontal" : "vertical";
    const sizing = axis === "vertical" ? node.layoutSizingVertical : node.layoutSizingHorizontal;
    if (sizing === "HUG" && !(ctx.root && this.screen)) {
      this.warn(ctx.path, "中身に合わせて伸びる枠はスクロールしないので、scroll で包まなかった");
      return null;
    }
    return axis;
  }

  private linear(node: FigmaNode, ctx: Context, type: "column" | "row", scrollAxis: Axis | null): OutNode {
    const out: OutNode = { type };
    const props: Props = {};
    // 折り返し（Wrap）は横並びだけ（Figma も縦並びでは選べない）。行の間は counterAxisSpacing。
    const wraps = node.layoutWrap === "WRAP" && type === "row";
    if (node.layoutWrap === "WRAP" && !wraps) {
      this.warn(ctx.path, "縦並びの折り返し（Wrap）は無いので、1 列に並べた");
    }
    if (wraps) {
      props.wrap = true;
      const lineSpacing = this.length(node.counterAxisSpacing, node.bound?.counterAxisSpacing, "space", ctx, "counterAxisSpacing");
      if (lineSpacing !== undefined && lineSpacing !== 0) props.lineSpacing = lineSpacing;
      if (node.minColumnWidth !== undefined) props.minColumnWidth = node.minColumnWidth;
      else if (node.primaryAxisAlignItems === "CENTER") props.lineAlignment = "center";
      else if (node.primaryAxisAlignItems === "MAX") props.lineAlignment = "end";
    }
    const padding = this.padding(node, ctx);
    if (padding !== undefined) props.padding = padding;

    // 子の間を spacer で空ける揃え（両端・等間隔）は、間隔を書かない（Figma でも間隔は使われない）。
    const distributes = ["SPACE_BETWEEN", "SPACE_EVENLY", "SPACE_AROUND"].includes(node.primaryAxisAlignItems ?? "MIN");
    if (!distributes) {
      const spacing = this.length(node.itemSpacing, node.bound?.itemSpacing, "space", ctx, "itemSpacing");
      if (spacing !== undefined && spacing !== 0) props.spacing = spacing;
    }

    const counter = node.counterAxisAlignItems ?? "MIN";
    let alignment: string;
    if (counter === "BASELINE") {
      this.warn(ctx.path, "ベースライン揃えは無いので、中央に揃えた");
      alignment = "center";
    } else {
      alignment = counter === "MIN" ? "start" : counter === "CENTER" ? "center" : "end";
    }
    // 既定（column は start、row は center）と同じなら書かない。
    if (alignment !== (type === "column" ? "start" : "center")) props.alignment = alignment;

    // 折り返す並びの中の Fill の子は、端末では 1 行を占める（Figma では行の残りを分け合う）。描いた幅に決めて知らせる。
    // 同じ幅の列に並べるとき（minColumnWidth）は、列の幅いっぱいになるのでそのまま。
    const fills = wraps && node.minColumnWidth === undefined ? (node.children ?? []).filter((c) => c.layoutSizingHorizontal === "FILL") : [];
    if (fills.length > 0) this.warn(ctx.path, "折り返す並びの中の Fill の子は、描いた幅に決めた（行の残りを分け合う並べ方は無い）");
    const source = fills.length > 0 ? { ...node, children: (node.children ?? []).map((c) => (fills.includes(c) ? { ...c, layoutSizingHorizontal: "FIXED" as const } : c)) } : node;
    const children = this.children(source, ctx, type);
    // 行の寄せ方は lineAlignment で書いた。両端・等間隔に配る揃えは書けない（折り返す並びは spacer を描かない）。
    if (wraps && distributes) {
      this.warn(ctx.path, "折り返す並びは両端・等間隔の揃えを書けないので、先頭に寄せた");
    }
    const arranged = wraps ? children : this.arrange(node, ctx, type, children, props, scrollAxis);
    if (Object.keys(props).length > 0) out.props = props;
    if (arranged.length > 0) out.children = arranged;
    return wraps ? out : placeInMinimum(out, node, type);
  }

  /**
   * 主軸の揃え（中央・末尾・両端・等間隔）を spacer で表す。spacer と子の間に間隔が入らないよう、`props.spacing` を動かすことがある。
   * `SPACE_AROUND`（両端の空きが子の間の半分）は等分の spacer では書けないので、`SPACE_EVENLY` として書いて警告する。
   * 知らない値は先頭に寄せて警告する。
   */
  private arrange(
    node: FigmaNode,
    ctx: Context,
    type: "column" | "row",
    children: OutNode[],
    props: Props,
    scrollAxis: Axis | null,
  ): OutNode[] {
    let align: string = node.primaryAxisAlignItems ?? "MIN";
    if (!["MIN", "CENTER", "MAX", "SPACE_BETWEEN", "SPACE_EVENLY", "SPACE_AROUND"].includes(align)) {
      this.warn(ctx.path, `主軸の揃え「${align}」は分からないので、先頭に寄せた`);
      return children;
    }
    if (align === "MIN" || children.length === 0) return children;
    const screenRoot = ctx.root && this.screen;
    const mainSizing = type === "column" ? node.layoutSizingVertical : node.layoutSizingHorizontal;
    // 中身に合わせた大きさなら、揃えで位置は変わらない。
    if (mainSizing === "HUG" && !screenRoot) return children;
    const mainKey = type === "column" ? "height" : "width";
    // 主軸に fill の子があれば、Figma でも揃えは効かない（spacer を足すと残りを奪う）。
    if (children.some((c) => c.props?.[mainKey] === "fill")) return children;
    // スクロールの中では主軸の大きさに上限が無く、spacer の取り分が決まらない（仕様の 13 節）。
    if (scrollAxis === (type === "column" ? "vertical" : "horizontal")) {
      this.warn(ctx.path, "スクロールする向きの揃え（中央・末尾・両端・等間隔）は書き出せないので、先頭に寄せた");
      return children;
    }
    const spacer = (): OutNode => ({ type: "spacer" });
    if (align === "SPACE_BETWEEN") {
      return children.flatMap((c, i) => (i === 0 ? [c] : [spacer(), c]));
    }
    if (align === "SPACE_AROUND") {
      // 子が 1 つなら Figma でも中央に置かれ、見た目は同じ。
      if (children.length > 1) this.warn(ctx.path, "両端を子の間の半分だけ空ける揃え（Space around）は書き出せないので、両端も子の間と同じだけ空けた");
      align = "SPACE_EVENLY";
    }
    if (align === "SPACE_EVENLY") {
      return [...children.flatMap((c) => [spacer(), c]), spacer()];
    }
    // 間隔は spacer との間にも入るので、子をまとめた枠に移す（spacer と子の間を 0 にする）。
    let group = children;
    if (props.spacing !== undefined) {
      if (children.length > 1) {
        const inner: Props = { spacing: props.spacing };
        if (props.alignment !== undefined) inner.alignment = props.alignment;
        const crossSizing = type === "column" ? node.layoutSizingHorizontal : node.layoutSizingVertical;
        // 交差軸が中身に合わせた大きさなら、まとめた枠も同じ大きさになるので fill は要らない。
        if (crossSizing !== "HUG" || screenRoot) inner[type === "column" ? "width" : "height"] = "fill";
        group = [{ type, props: inner, children }];
      }
      delete props.spacing;
    }
    return align === "CENTER" ? [spacer(), ...group, spacer()] : [spacer(), ...group];
  }

  private children(node: FigmaNode, ctx: Context, parent: ParentKind): OutNode[] {
    const out: OutNode[] = [];
    if (ctx.path.length >= MAX_TREE_DEPTH && (node.children ?? []).some((c) => c.visible !== false)) {
      this.warnTooDeep(ctx.path);
      return out;
    }
    for (const child of node.children ?? []) {
      const path = [...ctx.path, child.name];
      if (child.visible === false) continue;
      if (parent !== "free" && child.layoutPositioning === "ABSOLUTE") {
        this.warn(path, "Auto Layout の流れから外した（絶対配置の）子は書き出せないので飛ばした");
        continue;
      }
      const converted = this.node(child, { path, parent, root: false });
      if (converted !== null) out.push(converted);
    }
    return out;
  }

  // ---- 葉 ----

  private text(node: FigmaNode, ctx: Context): OutNode {
    const props: Props = { text: literal(node.characters ?? "") };
    const typography = node.textStyle === null ? null : this.token("typography", node.textStyle, ctx);
    if (node.textStyle === null) {
      this.warn(ctx.path, "文字のスタイルが混ざっているので、大きさと太さを書いた");
    }
    if (typography !== undefined && typography !== null) {
      props.typography = typography;
    } else {
      const size = this.fontSize(node.fontSize, ctx);
      if (size !== undefined) props.fontSize = size;
      const weight = this.fontWeight(node.fontWeight, ctx);
      if (weight !== undefined && weight !== 400) props.fontWeight = weight;
    }
    const color = hidden(node.fills) ? TRANSPARENT : this.color(node.fills, ctx, "文字の色");
    if (color !== undefined) props.color = color;
    const decoration = node.textDecoration == null ? undefined : TEXT_DECORATIONS.get(node.textDecoration);
    if (decoration !== undefined && decoration !== "none") props.textDecoration = decoration;
    switch (node.textAlignHorizontal) {
      case "CENTER":
        props.textAlign = "center";
        break;
      case "RIGHT":
        props.textAlign = "end";
        break;
      case "JUSTIFIED":
        this.warn(ctx.path, "両端揃えは無いので、先頭に揃えた");
        break;
    }
    if (node.maxLines === null) {
      this.warn(ctx.path, "高さで切る省略は書き出せないので、行数を制限しなかった");
    } else if (typeof node.maxLines === "number" && node.maxLines >= 1) {
      const lines = Math.floor(node.maxLines);
      if (lines > 1000) this.warn(ctx.path, `行数 ${lines} は上限の 1000 にした`);
      props.maxLines = Math.min(1000, lines);
    }
    const out = this.withCommon({ type: "text", props }, node, ctx);
    return this.placeText(out);
  }

  /**
   * 幅のある文字の中央・末尾揃え。`textAlign` は行どうしの揃えで、1 行の文字を枠の中で動かさない（仕様の 12 節）。
   * 大きさを column に移し、その `alignment` で文字を置く。
   */
  private placeText(out: OutNode): OutNode {
    const props = out.props ?? {};
    const align = props.textAlign;
    if ((align !== "center" && align !== "end") || props.width === undefined) return out;
    const frame: Props = { alignment: align };
    for (const key of ["width", "height", ...LIMITS] as const) {
      if (props[key] !== undefined) {
        frame[key] = props[key];
        delete props[key];
      }
    }
    return { type: "column", props: frame, children: [out] };
  }

  private shape(node: FigmaNode, ctx: Context): OutNode {
    const top = topPaint(node.fills);
    const isImage = top?.type === "IMAGE";
    let out: OutNode;
    if (isImage) {
      const url = /^https?:\/\//.test(node.name) ? literal(node.name) : null;
      if (url === null) {
        this.warn(ctx.path, "画像の url が分からないので null にした（レイヤー名を https:// で始まる URL にすると、それを使う）");
      }
      out = { type: "image", props: { url, contentMode: "fill" } };
    } else {
      out = { type: "stack" };
    }
    this.box(out, node, ctx, { background: !isImage });
    if (node.type === "ELLIPSE") {
      if (Math.abs(node.width - node.height) > 0.01) {
        this.warn(ctx.path, "楕円は書き出せないので、角丸の四角にした");
      }
      setProp(out, "cornerRadius", this.clamp(Math.min(node.width, node.height) / 2, ctx));
    }
    return out;
  }

  private line(node: FigmaNode, ctx: Context): OutNode {
    const props: Props = {};
    if (ctx.parent === "row") {
      this.warn(ctx.path, "divider は横の線なので、row の中では横に伸びる（縦の区切りは幅の細い stack で書く）");
    }
    const thickness = this.length(node.strokeWeight, node.bound?.strokeWeight, "space", ctx, "線の太さ");
    if (thickness !== undefined && thickness !== 1) props.thickness = thickness;
    const color = hidden(node.strokes) ? TRANSPARENT : this.color(node.strokes, ctx, "線の色");
    if (color !== undefined) props.color = color;
    const out: OutNode = { type: "divider" };
    if (Object.keys(props).length > 0) out.props = props;
    // 線の長さ。Fill は親の幅いっぱい、それ以外は Figma の長さ。
    if (node.layoutSizingHorizontal === "FILL") {
      if (ctx.parent !== "free") setProp(out, "width", "fill");
    } else if (!(ctx.root && this.screen)) {
      setProp(out, "width", this.clamp(node.width, ctx));
    }
    this.opacity(out, node);
    return out;
  }

  private instance(node: FigmaNode, ctx: Context): OutNode | null {
    const component = node.component;
    let mapped: string | undefined;
    if (component) {
      // 対応表に書いたものが先。組み込みの名前で決めるときは、プロパティが props に合うかを確かめる。
      if (this.components.has(component.name)) {
        mapped = this.components.get(component.name);
      } else {
        const builtin = BUILTIN_BY_NAME.get(component.name);
        const mismatch = builtin === undefined ? undefined : builtinMismatch(builtin, component.properties);
        if (builtin !== undefined && mismatch !== undefined) {
          this.warn(
            ctx.path,
            `コンポーネント「${component.name}」は組み込みの ${builtin} と同じ名前だが、${mismatch}ので、中身を展開した（${builtin} にするなら対応表に書く）`,
          );
          return this.frame(node, ctx);
        }
        mapped = builtin;
      }
    }
    if (component === null || component === undefined || mapped === undefined || mapped === "") {
      if (component === null) {
        this.warn(ctx.path, "もとのコンポーネントが読めないので、中身を展開した");
      } else if (component) {
        const why = mapped === "" ? "の対応表の type が空なので" : "は対応表に無いので";
        this.warn(ctx.path, `コンポーネント「${component.name}」${why}、中身を展開した`);
      }
      return this.frame(node, ctx);
    }
    if (SLOTTED_TYPES.has(mapped)) {
      this.warn(ctx.path, `対応表の type「${mapped}」はスロット（template など）が要り、書き出せないので、中身を展開した（スロットは手で書く）`);
      return this.frame(node, ctx);
    }
    const usesComponent = mapped.startsWith(COMPONENT_PREFIX);
    const props = new Map<string, unknown>();
    for (const [key, value] of Object.entries(component.properties)) {
      const name = propertyName(key);
      // 画面の部品の引数（args）は、スタイルとして読まれないのでどの名前でも書ける。
      if (!usesComponent && STYLE_KEYS.has(name)) {
        this.warn(ctx.path, `プロパティ「${name}」はスタイルの名前と同じなので書き出さなかった（名前を変える）`);
        continue;
      }
      if (props.has(name)) {
        this.warn(ctx.path, `プロパティ「${name}」が 2 つあるので、後のものを使った`);
      }
      props.set(name, typeof value === "string" ? literal(value) : value);
    }
    if (usesComponent) {
      // 使うノードに書けるのは type・args・id などだけで、props は読まれない（仕様 1.6 節）。大きさ・不透明度は包む枠に書く。
      const use: OutNode & { args?: Record<string, unknown> } = { type: mapped };
      if (props.size > 0) use.args = Object.fromEntries(props);
      const wrapper: OutNode = { type: "stack" };
      this.size(wrapper, node, ctx);
      this.opacity(wrapper, node);
      if (wrapper.props === undefined) return use;
      wrapper.children = [use];
      return wrapper;
    }
    const out: OutNode = { type: mapped };
    if (props.size > 0) out.props = Object.fromEntries(props);
    this.size(out, node, ctx);
    // レイヤーの不透明度（無効の見た目など）は部品にしても落とさない。
    this.opacity(out, node);
    return out;
  }

  // ---- スタイル ----

  /** 大きさ・背景・角丸・枠線・不透明度。 */
  private box(out: OutNode, node: FigmaNode, ctx: Context, options: { background: boolean } = { background: true }): void {
    this.size(out, node, ctx);
    if (options.background) {
      const background = this.color(node.fills, ctx, "背景");
      if (background !== undefined) setProp(out, "background", background);
    }
    this.corner(out, node, ctx);
    this.border(out, node, ctx);
    this.opacity(out, node);
  }

  private border(out: OutNode, node: FigmaNode, ctx: Context): void {
    const visible = (node.strokes ?? []).filter((p) => p.visible !== false);
    if (visible.length === 0 && node.strokes !== null) return;
    if (node.strokeWeight === null && node.bound?.strokeWeight === undefined) {
      this.warn(ctx.path, "線の太さが辺ごとに違うので、枠線を書き出さなかった（四辺とも同じ太さだけ）");
      return;
    }
    const color = this.color(node.strokes, ctx, "枠線");
    if (color === undefined) return;
    const width = this.length(node.strokeWeight, node.bound?.strokeWeight, "space", ctx, "線の太さ");
    if (width === 0) return;
    setProp(out, "border", width === undefined || width === 1 ? { color } : { width, color });
  }

  private withCommon(out: OutNode, node: FigmaNode, ctx: Context): OutNode {
    this.size(out, node, ctx);
    this.opacity(out, node);
    return out;
  }

  private size(out: OutNode, node: FigmaNode, ctx: Context): void {
    // 画面として書き出す一番外は、端末の大きさを書かずに画面いっぱいにする。省くと中身の大きさになる（仕様 12 節）。
    // scroll で包むときは、wrapInScroll が scroll に移す。
    if (ctx.root && this.screen) {
      setProp(out, "width", "fill");
      setProp(out, "height", "fill");
      return;
    }
    const pairs = [
      ["width", node.layoutSizingHorizontal, node.width],
      ["height", node.layoutSizingVertical, node.height],
    ] as const;
    for (const [key, sizing, value] of pairs) {
      if (sizing === "FILL") {
        if (ctx.parent === "free") {
          this.warn(ctx.path, `親の Auto Layout の外なので、${key} の Fill は書き出さなかった`);
          continue;
        }
        setProp(out, key, "fill");
      } else if (sizing === "FIXED" || (sizing === undefined && node.type !== "TEXT")) {
        setProp(out, key, this.clamp(value, ctx));
      }
    }
    for (const key of LIMITS) {
      const value = node[key];
      if (value !== undefined && value > 0) setProp(out, key, this.clamp(value, ctx));
    }
  }

  private corner(out: OutNode, node: FigmaNode, ctx: Context): void {
    if (node.cornerRadius === null && node.bound?.cornerRadius === undefined) {
      this.warn(ctx.path, "角ごとに違う角丸は無いので、書き出さなかった");
      return;
    }
    const radius = this.length(node.cornerRadius, node.bound?.cornerRadius, "radius", ctx, "角丸");
    if (radius !== undefined && radius !== 0) setProp(out, "cornerRadius", radius);
  }

  private opacity(out: OutNode, node: FigmaNode): void {
    if (node.opacity !== undefined && node.opacity < 1) {
      setProp(out, "opacity", round(Math.max(0, node.opacity)));
    }
  }

  private padding(node: FigmaNode, ctx: Context): unknown {
    const side = (key: keyof FigmaBoundLengths & keyof FigmaNode) =>
      this.length(node[key] as number | undefined, node.bound?.[key], "space", ctx, key) ?? 0;
    const top = side("paddingTop");
    const bottom = side("paddingBottom");
    const start = side("paddingLeft");
    const end = side("paddingRight");
    if (top === bottom && bottom === start && start === end) return top === 0 ? undefined : top;
    const out: Props = {};
    if (top === bottom && start === end) {
      if (top !== 0) out.vertical = top;
      if (start !== 0) out.horizontal = start;
      return out;
    }
    // Figma の左右は左から右に書く前提で start / end にする。
    if (top !== 0) out.top = top;
    if (bottom !== 0) out.bottom = bottom;
    if (start !== 0) out.start = start;
    if (end !== 0) out.end = end;
    return out;
  }

  /** テーマのトークンの参照。名前が空・`${` を含む（式として読まれる）ときは警告して使わない。 */
  private token(kind: "color" | "space" | "radius" | "typography", name: string | null | undefined, ctx: Context): string | undefined {
    if (name === null || name === undefined) return undefined;
    if (name === "" || name.includes("${")) {
      this.warn(ctx.path, `「${name}」はトークンの名前に使えないので、値をそのまま書いた`);
      return undefined;
    }
    return `@${kind}/${name}`;
  }

  /** 長さ。Variable に結び付いていれば @space/・@radius/ のトークンにする。 */
  private length(
    value: number | null | undefined,
    variable: string | undefined,
    kind: "space" | "radius",
    ctx: Context,
    what: string,
  ): number | string | undefined {
    const token = this.token(kind, variable, ctx);
    if (token !== undefined) return token;
    if (value === null) {
      this.warn(ctx.path, `${what} の値が混ざっているので書き出さなかった`);
      return undefined;
    }
    if (value === undefined) return undefined;
    if (value < 0) {
      this.warn(ctx.path, `${what} が負（${round(value)}）なので 0 にした（重ねる並べ方は無い）`);
      return 0;
    }
    return this.clamp(value, ctx);
  }

  private clamp(value: number, ctx: Context): number {
    if (value > MAX_LENGTH) {
      this.warn(ctx.path, `長さ ${round(value)} は上限の ${MAX_LENGTH} にした`);
      return MAX_LENGTH;
    }
    return round(Math.max(0, value));
  }

  private fontSize(size: number | null | undefined, ctx: Context): number | undefined {
    if (size === undefined) return undefined;
    if (size === null) {
      this.warn(ctx.path, "文字の大きさが混ざっているので書き出さなかった（1 つの text は 1 つの大きさ）");
      return undefined;
    }
    if (size <= 0) {
      this.warn(ctx.path, `文字の大きさ ${size} は書けないので書き出さなかった`);
      return undefined;
    }
    if (size > 1000) {
      this.warn(ctx.path, `文字の大きさ ${round(size)} は上限の 1000 にした`);
      return 1000;
    }
    return round(size);
  }

  private fontWeight(weight: number | null | undefined, ctx: Context): number | undefined {
    if (weight === undefined) return undefined;
    if (weight === null) {
      this.warn(ctx.path, "文字の太さが混ざっているので書き出さなかった");
      return undefined;
    }
    const snapped = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
    if (snapped !== weight) {
      this.warn(ctx.path, `文字の太さ ${weight} は ${snapped} にした（100 刻みだけ）`);
    }
    return snapped;
  }

  /** 一番上の見えている塗りの色。単色でない・複数あるときは警告する。 */
  private color(paints: FigmaPaint[] | null | undefined, ctx: Context, what: string): string | undefined {
    if (paints === null) {
      this.warn(ctx.path, `${what}が混ざっているので書き出さなかった`);
      return undefined;
    }
    const visible = (paints ?? []).filter((p) => p.visible !== false);
    if (visible.length === 0) return undefined;
    if (visible.length > 1) {
      this.warn(ctx.path, `${what}の塗りが ${visible.length} 枚あるので、一番上だけを使った`);
    }
    const top = visible[visible.length - 1];
    if (top === undefined || !isSolid(top)) {
      this.warn(ctx.path, `${what}の ${top?.type ?? "?"} は書き出せないので飛ばした（単色だけ）`);
      return undefined;
    }
    const opacity = top.opacity ?? 1;
    const token = this.token("color", top.variable ?? top.style, ctx);
    if (token !== undefined) {
      if (opacity < 1) {
        this.warn(ctx.path, `${what}の不透明度 ${round(opacity)} はトークンの色に重ねられないので落とした`);
      }
      return token;
    }
    return hex(top.color.r, top.color.g, top.color.b, opacity);
  }
}

/** Figma の文字の線 → `textDecoration`（仕様 12 節）。 */
const TEXT_DECORATIONS: ReadonlyMap<string, string> = new Map([
  ["NONE", "none"],
  ["UNDERLINE", "underline"],
  ["STRIKETHROUGH", "strikethrough"],
]);

/** 透明の色。Figma で塗りの無い（見えない）線・文字に書き、sdui-json-native の既定の色で見えるようにしない。 */
const TRANSPARENT = "#00000000";

/** 塗りの並びが読めて、見える塗りが 1 枚も無いか（空・全部 `visible: false`）。並びが無い・混ざっている（null）ときは false。 */
function hidden(paints: FigmaPaint[] | null | undefined): boolean {
  return Array.isArray(paints) && paints.every((p) => p.visible === false);
}

/** JSON の入れ子の深さ（オブジェクト・配列を 1 段と数える。コアの JSON の読み方と同じ）。 */
function jsonDepth(value: unknown): number {
  if (typeof value !== "object" || value === null) return 0;
  let deepest = 0;
  for (const child of Object.values(value)) deepest = Math.max(deepest, jsonDepth(child));
  return 1 + deepest;
}

/**
 * [depth] 段目に置くノードを、JSON の入れ子が [MAX_JSON_DEPTH] に収まるように削る。深すぎる子は落とし、自分の props も
 * 収まらなければ自分ごと落とす（null）。落としたら cut。
 */
function fitDepth(node: OutNode, depth: number): { node: OutNode | null; cut: boolean } {
  if (depth - 1 + jsonDepth(node) <= MAX_JSON_DEPTH) return { node, cut: false };
  const { children, ...rest } = node;
  if (depth - 1 + jsonDepth(rest) > MAX_JSON_DEPTH) return { node: null, cut: true };
  // children は depth + 1 段目、その中の子は depth + 2 段目。
  const kept: OutNode[] = [];
  for (const child of children ?? []) {
    const fitted = fitDepth(child, depth + 2);
    if (fitted.node !== null) kept.push(fitted.node);
  }
  const out: OutNode = { ...rest };
  if (kept.length > 0) out.children = kept;
  return { node: out, cut: true };
}

/** 大きさと箱の見た目（背景・枠線・角丸・不透明度）は scroll が持ち、中身はスクロールの向きと交わる向きに広げる。 */
function wrapInScroll(out: OutNode, axis: Axis): OutNode {
  const inner: OutNode = { ...out, props: { ...out.props } };
  const scrollProps: Props = {};
  if (axis === "horizontal") scrollProps.axis = "horizontal";
  for (const key of ["width", "height", ...LIMITS, "background", "border", "cornerRadius", "opacity"] as const) {
    const value = inner.props?.[key];
    if (value !== undefined) {
      scrollProps[key] = value;
      delete inner.props?.[key];
    }
  }
  if (inner.props !== undefined) {
    inner.props[axis === "vertical" ? "width" : "height"] = "fill";
  }
  const scroll: OutNode = { type: "scroll", children: [inner] };
  if (Object.keys(scrollProps).length > 0) scroll.props = scrollProps;
  return scroll;
}

/**
 * Figma のコンポーネントのプロパティ名から、末尾の「#123:4」（文字・真偽値のプロパティに付く、同じ名前を見分ける ID）だけを落とす。
 * バリアントの名前は ID 無しで届くので、`# of tabs`・`No#1` のような `#` はそのまま残す。
 */
function propertyName(key: string): string {
  return key.replace(/#\d+:\d+$/, "");
}

/** 組み込みの部品のプロパティが props に合わないわけ（合えば undefined）。 */
function builtinMismatch(type: string, properties: Record<string, string | boolean>): string | undefined {
  const allowed = BUILTIN_PROPS.get(type);
  if (allowed === undefined) return "props が分からない";
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(properties)) {
    const name = propertyName(key);
    const spec = allowed.get(name);
    if (spec === undefined && UNWRITABLE_PROPS.get(type)?.has(name)) return `プロパティ「${name}」は数・配列の props で、Figma のプロパティからは書けない`;
    if (spec === undefined) return `プロパティ「${name}」が ${type} に無い`;
    // バリアントの値は文字列なので、bool の props をバリアントで作ると型が合わない。
    if (typeof value !== spec.kind) return `プロパティ「${name}」が${spec.kind === "boolean" ? "真偽値" : "文字列"}でない`;
    if (typeof value === "string" && spec.fits !== undefined && !spec.fits(value)) return `プロパティ「${name}」の値「${value}」が読めない`;
    seen.add(name);
  }
  for (const [name, spec] of allowed) {
    if (spec.required && !seen.has(name)) return `プロパティ「${name}」が無い`;
  }
  return undefined;
}

function setProp(out: OutNode, key: string, value: unknown): void {
  out.props = { ...out.props, [key]: value };
}

function isSolid(paint: FigmaPaint): paint is Extract<FigmaPaint, { type: "SOLID" }> {
  return paint.type === "SOLID" && "color" in paint;
}

/** 一番上の見えている塗り（Figma の fills は後ろが手前）。 */
function topPaint(paints: FigmaPaint[] | null | undefined): FigmaPaint | undefined {
  const visible = (paints ?? []).filter((p) => p.visible !== false);
  return visible[visible.length - 1];
}

/** 小数 2 桁に丸める（-0 は 0）。 */
function round(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/** 0〜1 の RGB と不透明度を #RRGGBB / #RRGGBBAA にする。 */
export function hex(r: number, g: number, b: number, alpha: number): string {
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .toUpperCase()
      .padStart(2, "0");
  const rgb = `#${byte(r)}${byte(g)}${byte(b)}`;
  return alpha >= 1 ? rgb : rgb + byte(alpha);
}
