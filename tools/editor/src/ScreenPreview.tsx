// 画面ドキュメントの簡易表示。キャンバスの枠の中で使う（編集できる画面では、押して部品を選び、つかんで動かす）。
// 仕様の既定値と組み込みのボタンの既定に合わせ、iOS・Android の見た目と端末の上下の帯を付けて描く（見た目の正は実機）。
// `${式}` は画面の state の初めの値で評価して見本として出す（sample.ts）。visible が偽の部品は描かず、list・grid・pager は items の項目ごとに template を並べる。
// 画面・ノードの data（データソース）は取得せず、取得した値を出す所には「何を出すか」の目印を出す（sample-data.ts）。
// 画像は http・https の URL だけ読み込む。

import { isAppComponent, partInfo } from "./catalog.ts";
import { slotLabel } from "./component-labels.ts";
import { blankTexts } from "./blank-component.ts";
import { isUnchosenMedia, SAMPLE_IMAGE } from "./sample-media.ts";
import { cloneElement, createContext, Fragment, useContext, useMemo, useRef, useState, type CSSProperties, type DragEvent, type HTMLAttributes, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { PagerDots } from "./PagerDots.tsx";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { MAX_SCAN_DEPTH } from "./board.ts";
import { withThemeColors, type Scheme } from "./theme.ts";
import { sampledProps, withSampledSizes } from "./preview-props.ts";
import {
  alignItemsOf,
  CANVAS_COLORS,
  CANVAS_DIVIDER,
  collectionCellStyle,
  color,
  LOOKS,
  PICKER_PLACEHOLDER_OPACITY,
  placeholder,
  px,
  sampleText,
  sharesColumnRemainder,
  show,
  stackAlignOf,
  stackTracks,
  styleOf,
  spansOf,
  inlineSpanStyle,
  SWITCH,
  M3_SWITCH,
  clipHeightOf,
  textStyleOf,
  withButtonDefaults,
  type Platform,
  type PartAttributes,
  sizeLimitsOf,
} from "./preview-style.ts";
import { gridColumns, wrapStyle } from "./preview-columns.ts";
import { startDrag, type DropHint } from "./dnd.ts";
import { ICON_PATHS } from "./icons.generated.ts";
import { PreviewNavBar } from "./PreviewNavBar.tsx";
import { VideoView } from "./VideoPreview.tsx";
import { MapPreview } from "./MapPreview.tsx";
import { cssOf, FirstFit } from "./FirstFit.tsx";
import { FitText } from "./FitText.tsx";
import { minimumScaleOf } from "./preview-fit.ts";
import { CalendarPreview } from "./CalendarPreview.tsx";
import { BarcodeView, QRCodeView } from "./CodePreview.tsx";
import { TableView } from "./TablePreview.tsx";
import { ChartView } from "./ChartPreview.tsx";
import { isInside, nodeAt, repeatsTemplate, rootOf, samePath, type Path } from "./tree.ts";
import { clickTarget, dragTarget } from "./select.ts";
import { componentViewArgs } from "./component-edit.ts";
import { embedText, readStatePath, resolve, type Scope } from "./sample.ts";
import { isHidden } from "./hidden-visible.ts";
import { readsNow, replacedNow, visibleAtSomeTime } from "./any-time.ts";
import { hiddenByPeriod } from "./period.ts";
import { dependsOnPendingData, UNKNOWN_ENV } from "./pending-visible.ts";
import { stateToShow } from "./state-to-show.ts";
import { asyncSlotOf, friendlyDataLabel, markedSampleText, pendingValue, readsInlineMarks, SAMPLE_ITEM, sampleParts, withChosenStates, withDataSources, type ChosenDataState, type SamplePart } from "./sample-data.ts";
import { useChosenStates, type ChosenStates } from "./chosen-states.ts";
import { HtmlBlocks } from "./HtmlPreview.tsx";
import { MarkdownBlocks } from "./MarkdownBlocks.tsx";
import { NO_TURNS, TextScaleContext, TurnsContext, waitsTurn } from "./preview-context.ts";
import { waitingTurn } from "./take-turns.ts";
import { scaledText, textScaleOf } from "./viewer-phone.ts";
import { inlineMarkdown } from "./inline-markdown.ts";
import { arrangedOf, type Arranged } from "./preview-repeat.ts";
import { sectionStarts } from "./preview-sections.ts";
import { componentName, componentsOf, componentTable, expandForPreview, layoutShape } from "./components.ts";
import { badge, chip, ProgressView, SliderView, SkeletonView, ConfettiView, ImageView } from "./PreviewLeaves.tsx";
import { BottomAnchoredList, StatusBar, BottomBar, ScrollPort, useOverflowsBottom, OverflowNotice, LinkHandle } from "./PreviewChrome.tsx";
import { withinScroll, keepMainSize, followWidth, followsWidth, childUnbounded, grow, fill, expands, fitFrame, stackCell, propsOf, childrenOf, sizedBySlot, slotFrame, type Axis, type Unbounded } from "./preview-layout.tsx";

/** 部品を押して選べるときの、選んでいる部品と選ぶ関数。 */
interface Selection {
  selected: Path | null;
  /** 一緒に選んでいる部品（Shift を押しながら押したもの）。 */
  others: readonly Path[];
  onSelect(path: Path, additive: boolean): void;
  hint: DropHint | null;
  /** 部品をつかんだときに載せる画面の名前（null ならつかめない）。 */
  dragScreen: string | null;
  /** 画面の木（タップしたときに画面いっぱいの包みを飛ばすのに使う）。 */
  root: Json | null;
  /** 渡すと、いちばん内側の部品をダブルクリックしたときに呼ぶ（文字をその場で直す。hit は押した要素）。true を返したら選び直さない。 */
  onEditText?: (path: Path, element: HTMLElement, hit: HTMLElement) => boolean;
}

const EDGE_SHADOW = { top: "0 -3px 0 #2b6cff", bottom: "0 3px 0 #2b6cff", left: "-3px 0 0 #2b6cff", right: "3px 0 0 #2b6cff" } as const;

const SelectionContext = createContext<Selection | null>(null);

/** エディタのキャンバスで「日時で見る」を選んでいない（env.now で決まる visible は、どれかの時刻で出るなら出す。any-time.ts）。
 * 値は、それでも描かない部品（同じ枠の別の部品と入れ替わりで、今は出ないもの）の場所。日時を選んでいれば null。 */
const AnyTimeContext = createContext<ReadonlySet<string> | null>(null);

/** エディタを開いた時刻（キャンバスの式の env.now。描くたびに変わらないよう 1 回だけ決める）。 */
const OPENED_AT = Date.now();

const PlatformContext = createContext<Platform>("ios");

/** 式から引く名前（画面の state の初めの値と、list の中の item・index）。式を見本の値で描くのに使う。 */
const ScopeContext = createContext<Scope>({});

/** テーマの色（`@color/<名前>` → 色）。式で書いた見た目の値は評価した後に置き換える（文書の写しの置き換えは字面の値だけ）。 */
/** 右の欄の async の「描く見た目」で選んだデータソースの見せ方（画面の式全体に見せる）。絵の道具では null。 */
const ChosenStatesContext = createContext<{ chosen: ChosenStates } | null>(null);

const ThemeColorsContext = createContext<ReadonlyMap<string, string>>(new Map());

/**
 * 画面の `components`（仕様 1.6 節）と部品の束の部品、外側で展開している部品の名前（循環と深さを見る）。
 * 束の部品の中で使う部品は束の中だけから探す（table も束になる）。
 */
interface Components {
  table: JsonObject;
  library: JsonObject;
  stack: readonly string[];
}

const ComponentsContext = createContext<Components>({ table: {}, library: {}, stack: [] });

/**
 * 見本で描く部品の束の部品（名前 → 定義）。画面の `components` に無い `@component/名前` をここから探す（配信の部品の束）。
 * エディタが配信から読んで渡す。
 */
export const ComponentLibraryContext = createContext<JsonObject>({});
/**
 * 1 枚の絵に撮る描画（MCP サーバの render_sdui_screen、preview-page.tsx）か。絵では、async の取得の札・点線の枠のような
 * 編集のための印を描かない（中身に重なって絵の確かめを邪魔する）。
 */
export const PictureContext = createContext(false);

/** list などで 2 つ目からの項目に並べる写しの数の上限（見本なので多くは描かない）。 */
const MAX_SAMPLE_ITEMS = 20;

/**
 * list などの 2 つ目からの項目（押せない写し）の何段の中か（0 は写しの外）。写しの中の list・grid も項目を全部描き（外の 2 つ目からの項目の中の
 * list が 1 行に縮まないように）、写しの 2 段目からの中の list・grid だけ 1 項目にする（入れ子の list で、描く数が 20 の段数乗に増えないように）。
 */
const GhostContext = createContext(0);

/** 写しの何段目から、中の list・grid を 1 項目だけ描くか。 */
const GHOST_DEPTH_SINGLE = 2;

const UnboundedContext = createContext<Unbounded>({ vertical: false, horizontal: false });

/** 文字の片を描く（取得したデータの所は目印）。 */
function Parts({ parts }: { parts: readonly SamplePart[] }): ReactNode {
  return parts.map((part, i) =>
    part.kind === "text" ? (
      part.text
    ) : part.kind === "data" ? (
      <span key={i} style={chip} title={`アプリで表示するときに「${friendlyDataLabel(part.label)}」が入る`}>
        {friendlyDataLabel(part.label)}
      </span>
    ) : (
      <span key={i} style={chip} title={`アプリで表示するときに「${friendlyDataLabel(part.name)}」が入る`}>
        {friendlyDataLabel(part.name)}
      </span>
    ),
  );
}

const tag: CSSProperties = { fontSize: 11, color: "#888", marginBottom: 4 };

function Node({ value: written, depth, path, axis, follows = false }: { value: Json | undefined; depth: number; path: Path; axis: Axis; follows?: boolean }): ReactElement | null {
  const selection = useContext(SelectionContext);
  const platform = useContext(PlatformContext);
  const colors = useContext(ThemeColorsContext);
  const outer = useContext(ScopeContext);
  const unbounded = useContext(UnboundedContext);
  const components = useContext(ComponentsContext);
  const texts = useContext(TextScaleContext);
  const turns = useContext(TurnsContext);
  // 部品の使い方（仕様 1.6 節）は、部品の body を args の見本の値で描く。中は押しても部品の使い方を選ぶ（中は部品の定義で直す）。
  const name = isObject(written) ? componentName(written.type) : null;
  // 画面の部品に無ければ束の部品（束の部品の中では table も束）。
  const source = componentTable(components.table, components.library, name);
  // 編集中は、文字がまだ空のコンポーネントに欄の呼び名を薄く出す（空のままだと見えず、押せない）。
  const blank = selection === null || name === null || !isObject(written) ? null : blankTexts(source[name], written);
  const used = blank === null || !isObject(written) ? written : { ...written, args: { ...(isObject(written.args) ? written.args : {}), ...blank } };
  const expanded = name === null || !isObject(used) ? null : expandForPreview(source, used, outer, components.stack);
  const value: Json | undefined = expanded?.body ?? written;
  // 部品の中は、画面の state・data・env と args だけが見える。
  const base = expanded?.scope ?? outer;
  // ノードに書いた data（11.1 節）は、そのノードの中から見える。
  const chosenStates = useContext(ChosenStatesContext)?.chosen ?? {};
  const scope = isObject(value) && isObject(value.data) ? { ...base, data: withChosenStates(withDataSources(base.data, value.data), chosenStates) ?? null } : base;
  const scale = isObject(value) && isObject(value.props) ? textScaleOf(resolve(value.props.textScaling, base), texts.scale, texts.full) : texts.scale;
  // visible（10 節）は null・false だけが偽。偽なら描かない（選んでいるときだけ薄く出す）。
  // 取得したデータで決まる visible は、取得の前は決められないので出しておく（どちらの見た目も編集できるように）。
  // アプリが渡す値（env の最近見た商品・カートの数・ログインなど）で決まる visible も、端末でないと決められないので出しておく。
  // そのノードの data は子孫からだけ見えるので、自分の visible・props は外側の範囲で評価する。部品の visible は使う側に書いたもの。
  // アプリの時計（env.now）で決まる visible（公開期間など）も、「日時で見る」で日時を選ぶまでは決めずに出しておく。
  // 日時を選んだら、データの条件が付いていても、期間の外の部品は出さない（period.ts）。
  const replaced = useContext(AnyTimeContext);
  const anyTime = replaced !== null;
  const now = isObject(outer.env) ? outer.env.now : undefined;
  const visible =
    isObject(written) && written.visible !== undefined
      ? isHidden(written.visible) || (!anyTime && typeof now === "number" && hiddenByPeriod(written.visible, now)) || (replaced !== null && replaced.size > 0 && replaced.has(JSON.stringify(path)) && !(selection?.selected && isInside(selection.selected, path)))
        ? false
        : waitsTurn(turns, path)
          ? false
          : pendingValue(written.visible, outer) !== null || dependsOnPendingData(written.visible, outer)
          ? true
          : anyTime && readsNow(written.visible)
            ? visibleAtSomeTime(written.visible, outer)
            : resolve(written.visible, outer)
      : true;
  const hidden = visible === null || visible === false;
  const selected = selection !== null && ((selection.selected !== null && samePath(selection.selected, path)) || selection.others.some((other) => samePath(other, path)));
  if (hidden && !selected) return null;
  // 使う側から見える env の印（UNKNOWN_ENV）は、エディタのキャンバスだけにある。
  const chosenChild = selection?.selected && selection.selected.length > path.length && isInside(selection.selected, path) ? selection.selected[path.length] : undefined;
  const childTurns = isObject(value) && Array.isArray(value.children) && outer[UNKNOWN_ENV] === true ? waitingTurn(value.children, scope, chosenChild?.slot === "children" ? (chosenChild.index ?? null) : null) : NO_TURNS;
  const rendered =
    name !== null && expanded === null ? (
      <div style={placeholder}>{`コンポーネント「${name}」を描けません（消されたか、自分の中に自分を入れています）`}</div>
    ) : (
      renderNode(value, depth, path, selection !== null && expanded === null, platform, axis, base, colors, scale, (child) => [...childTurns].some((i) => isObject(value) && Array.isArray(value.children) && value.children[i] === child) ? null : layoutShape(child, expanded === null ? components.table : source, components.library, scope), childUnbounded(value, unbounded, axis).horizontal)
    );
  // 大きさの決め方は、端末と同じく式を評価した値で見る。
  const sizes = withSampledSizes(value, base);
  const sized = rendered === null ? null : follows ? followWidth(rendered) : rendered;
  const element = sized === null ? null : withinScroll(keepMainSize(sized, sizes, axis), sizes, axis, unbounded);
  // 子の Node は ScopeContext・UnboundedContext から読むので、変わるときは包んで渡す（選ぶ印などは中の要素に付ける）。
  const inner = childUnbounded(sizes, unbounded, axis);
  const scoped = (node: ReactElement) => {
    const bounded = inner === unbounded ? node : <UnboundedContext.Provider value={inner}>{node}</UnboundedContext.Provider>;
    const withTurns = childTurns.size === 0 ? bounded : <TurnsContext.Provider value={{ parent: path, hidden: childTurns }}>{bounded}</TurnsContext.Provider>;
    const withScale = scale === texts.scale ? withTurns : <TextScaleContext.Provider value={{ scale, full: texts.full }}>{withTurns}</TextScaleContext.Provider>;
    const withScope = scope === outer ? withScale : <ScopeContext.Provider value={scope}>{withScale}</ScopeContext.Provider>;
    if (expanded === null) return withScope;
    // 部品の中の Node は選べない（パスが画面の木を指さない）。押すと外の部品の使い方が選ばれる。
    return (
      <ComponentsContext.Provider value={{ table: source, library: components.library, stack: [...components.stack, expanded.name] }}>
        <SelectionContext.Provider value={null}>{withScope}</SelectionContext.Provider>
      </ComponentsContext.Provider>
    );
  };
  if (element === null) return null;
  if (selection === null) return scoped(element);
  const edge = selection.hint !== null && samePath(selection.hint.path, path) ? selection.hint.edge : null;
  const props = element.props as { style?: CSSProperties };
  // 中が空の並べる部品は高さが 0 になり、押せず・置けないので、編集中だけ枠を出す。
  const empty = isObject(value) && Array.isArray(value.children) && value.children.length === 0;
  const dragScreen = selection.dragScreen;
  type Props = { style?: CSSProperties; onClick?: (event: MouseEvent) => void; onMouseDown?: (event: MouseEvent) => void; "data-path"?: string; draggable?: boolean; onDragStart?: (event: DragEvent) => void };
  return scoped(cloneElement(element as ReactElement<Props>, {
    "data-path": JSON.stringify(path),
    style: {
      ...props.style,
      ...(empty ? { minHeight: 32, minWidth: 32, border: "1px dashed #bbb" } : {}),
      outline: edge === "inside" ? "2px dashed #2b6cff" : selected ? "2px solid #2b6cff" : undefined,
      outlineOffset: edge === "inside" || selected ? 1 : undefined,
      ...(hidden ? { opacity: 0.35 } : blank !== null ? { opacity: 0.5 } : {}),
      boxShadow: edge !== null && edge !== "inside" ? EDGE_SHADOW[edge] : props.style?.boxShadow,
      cursor: "pointer",
    },
    onClick: (event: MouseEvent) => {
      // 内側の部品を押したら、外側の部品は選ばない。
      event.stopPropagation();
      // Figma と同じく、押すと今いる深さの部品、ダブルクリックで 1 つ内側、⌘・Ctrl でいちばん内側。Shift で足して選ぶ。
      // Shift で続けてタップしたときは、ダブルクリックとして内側へ入らない。
      const kind = event.metaKey || event.ctrlKey ? "deep" : event.detail >= 2 && !event.shiftKey ? "enter" : "click";
      const target = clickTarget(path, selection.selected, kind, selection.root);
      // いちばん内側の文字・ボタンまで入ってダブルクリックしたら、その場で文字を直す。
      if (kind === "enter" && samePath(target, path) && selection.onEditText?.(path, event.currentTarget as HTMLElement, event.target as HTMLElement) === true) return;
      selection.onSelect(target, event.shiftKey);
    },
    onMouseDown: (event: MouseEvent) => {
      // Shift+クリックで、ブラウザが画面の文字を範囲選択しないようにする。
      if (event.shiftKey) event.preventDefault();
    },
    ...(dragScreen !== null && path.length > 0
      ? {
          draggable: true,
          onDragStart: (event: DragEvent) => {
            // 内側の部品をつかんだら、外側の部品はつかまない。つかむのは、押したら選ばれる部品（Figma と同じ）。
            event.stopPropagation();
            const target = dragTarget(path, selection.selected, event.metaKey || event.ctrlKey ? "deep" : "click", selection.root, selection.others);
            if (target.length === 0) return event.preventDefault();
            const element = event.currentTarget.ownerDocument.querySelector(`[data-path='${JSON.stringify(target)}']`);
            if (element !== null && element !== event.currentTarget) event.dataTransfer.setDragImage(element, 8, 8);
            startDrag(event, { kind: "move", screen: dragScreen, path: target });
          },
        }
      : {}),
  }));
}

/** editing のときは、空いているノード 1 つの置き場所に、部品を置ける枠を出す。 */
/** picker・datePicker の見出しの文字：残りを取り、1 行に収めて末尾を … で切る。 */
const oneLine: CSSProperties = { flex: "1 1 0", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

/** [shape] は親が子の大きさで並べ方を決めるときに見る子の形（部品の使い方は body の形。components.ts の layoutShape）。[unboundedWidth] は横に上限の無い所か（wrap の row を折り返さない）。 */
function renderNode(
  value: Json | undefined,
  depth: number,
  path: Path,
  editing: boolean,
  platform: Platform,
  axis: Axis,
  scope: Scope,
  colors: ReadonlyMap<string, string>,
  scale: number,
  shape: (child: Json) => Json,
  unboundedWidth: boolean,
): ReactElement | null {
  // 文字の `${式}` は見本の値で埋めて出す（preview-style.ts の sampleText）。
  const say = (v: Json | undefined): ReactNode => (typeof v === "string" && v.includes("${") ? <Parts parts={sampleParts(v, scope)} /> : sampleText(v, scope));
  const blank = (v: Json | undefined) => sampleText(v, scope) === "";
  if (value === undefined || value === null) return null;
  if (!isObject(value) || typeof value.type !== "string") return <div style={placeholder}>描けない部品</div>;
  if (depth > MAX_SCAN_DEPTH) return <div style={placeholder}>入れ子が深すぎて描けない</div>;
  const look = LOOKS[platform];
  const raw = sampledProps(propsOf(value), scope, colors);
  const p = scaledText(value.type === "button" ? withButtonDefaults(raw, platform) : raw, scale);
  // 下限・上限は、fill の「縮んでよい」（minWidth: 0）より強い。
  const style = { ...styleOf(p), ...fill(axis, p), ...sizeLimitsOf(p) };
  // 1 行に限る文字は、値を埋めた後に描く文字で切り方を決める（preview-style.ts の singleLine）。
  const spanList = value.type === "text" ? spansOf(p) : null;
  const line = value.type === "text" ? (spanList !== null ? spanList.map((span) => sampleText(span.text, scope)).join("") : sampleText(p.text, scope)) : value.type === "button" ? sampleText(p.title, scope) : undefined;
  const text = textStyleOf(p, line);
  // row・column に並べるもの（子か、項目の数だけ繰り返した template。仕様 13 節「並びの繰り返し」）。
  const lay = (list: readonly Arranged[], draw: (child: Json, at: Path, index: number) => ReactElement | null) =>
    list.map(({ child, step, locals, copy }, i) => (
      <ArrangedChild key={i} locals={locals} copy={copy}>
        {draw(child, [...path, step], i)}
      </ArrangedChild>
    ));
  const arranged = value.type === "row" || value.type === "column" ? arrangedOf(value, p, scope) : [];
  // 並べ方を決めるときに見る、並べるものの形。繰り返しは、shape が項目ごとの子に開く。
  const shapes = repeatsTemplate(value) ? childrenOf(shape(value) as JsonObject) : childrenOf(value).map(shape);
  const kids = (list: Json[], childAxis: Axis) =>
    list.map((child, i) => <Node key={i} value={child} depth={depth + 1} path={[...path, { slot: "children", index: i }]} axis={childAxis} />);
  const sub = (name: string) =>
    value[name] === undefined || value[name] === null ? (
      editing ? (
        <div data-slot={name} data-parent={JSON.stringify(path)} style={{ ...tag, marginTop: 4, padding: 6, border: "1px dashed #bbb", borderRadius: 4 }}>
          {slotLabel(name)}（空。ここに部品を置く）
        </div>
      ) : null
    ) : (
      <div style={{ marginTop: 4 }}>
        <div style={tag}>{slotLabel(name)}</div>
        <Node value={value[name]} depth={depth + 1} path={[...path, { slot: name }]} axis={null} />
      </div>
    );
  const gap = px(p.spacing) ?? 0;
  // 入力の部品が bind で指す state の初めの値（13.1 節。見本として出す）。
  const bound = p.bind === undefined ? null : readStatePath(scope.state, resolve(p.bind, scope));
  const disabled = p.disabled === true ? { opacity: 0.4 * (style.opacity === undefined ? 1 : Number(style.opacity)) } : {};
  // 薄い文字の不透明度は、レンダラに合わせる（textField はプラットフォームの既定、picker・datePicker は両方 0.5）。
  const muted = { opacity: value.type === "textField" ? look.placeholderOpacity : PICKER_PLACEHOLDER_OPACITY };
  switch (value.type) {
    case "text": {
      // spans（13.6 節）があれば、部分ごとの見た目で順につなぐ。無くて format: markdown なら、文の中の記法を読んだ部分でつなぐ。
      // 読んだ部分の文字は値を埋め込んだ後のものなので、もう一度式として読まない。
      const spans =
        spansOf(p)?.map((span) => ({ node: say(span.text), style: span.style })) ??
        (readsInlineMarks(p, scope) ? inlineMarkdown(markedSampleText(p.text, scope)).map((s) => ({ node: s.text, style: inlineSpanStyle(s, p) })) : null);
      return (
        <FitText factor={minimumScaleOf(p)} clip={clipHeightOf(p)} style={{ ...style, ...text, ...(spans === null ? {} : { textDecoration: undefined }) }}>
          {spans === null
            ? say(p.text)
            : spans.map((span, i) => (
                <span key={i} style={span.style}>
                  {span.node}
                </span>
              ))}
        </FitText>
      );
    }
    case "markdown":
      return (
        // 文字の線は部分ごとに付ける（inlineSpanStyle）。枠にも付けると二重になる。
        <div style={{ ...style, ...text, textDecoration: undefined, display: "flex", flexDirection: "column", gap: px(p.spacing) ?? 12, ...grow(axis, p), whiteSpace: "pre-wrap" }}>
          <MarkdownBlocks text={sampleText(p.text, scope)} props={p} fontSize={typeof text.fontSize === "number" ? text.fontSize : 17} scale={scale} />
        </div>
      );
    case "html":
      return (
        <div style={{ ...style, ...text, display: "flex", flexDirection: "column", gap: px(p.spacing) ?? 12, ...grow(axis, p), whiteSpace: "pre-wrap" }}>
          <HtmlBlocks text={sampleText(p.text, scope)} props={p} fontSize={typeof text.fontSize === "number" ? text.fontSize : 17} scale={scale} />
        </div>
      );
    case "image":
      return <ImageView url={resolve(p.url, scope)} unchosen={isUnchosenMedia(p.url) || resolve(p.url, scope) === SAMPLE_IMAGE} pending={pendingValue(p.url, scope)} contentMode={p.contentMode} alt={p.alt} style={style} />;
    case "video": {
      const poster = resolve(p.poster, scope);
      // 取得した動画（写真と入れ替わりで出すことが多い）は、黒い四角でなく「まだ届いていない」絵にする。
      const pending = pendingValue(p.poster, scope) ?? ((poster ?? null) === null ? pendingValue(p.url, scope) : null);
      if (pending !== null) return <ImageView url={null} pending={pending} pendingLabel="写真・動画" contentMode={p.contentMode} alt={p.alt} style={style} />;
      return (
        <VideoView
          style={style}
          poster={typeof poster === "string" && poster !== "" ? <ImageView url={poster} contentMode={p.contentMode} alt={p.alt} style={{ width: "100%", height: "100%" }} /> : null}
        />
      );
    }
    case "map":
      return <MapPreview latitude={resolve(p.latitude, scope)} longitude={resolve(p.longitude, scope)} zoom={resolve(p.zoom, scope)} pins={resolve(p.pins, scope)} style={style} />;
    case "icon": {
      // 組み込みの名前は Material Symbols の絵で描く（iOS の端末では SF Symbols。仕様 13.5 節）。知らない名前は空き。
      const size = px(p.size) ?? 24;
      const name = resolve(p.name, scope);
      const icon = typeof name === "string" && Object.hasOwn(ICON_PATHS, name) ? ICON_PATHS[name] : undefined;
      return (
        <div style={{ ...style, flexShrink: 0 }}>
          <svg width={size} height={size} viewBox="0 -960 960 960" style={{ display: "block" }} aria-label={typeof p.alt === "string" && p.alt !== "" ? p.alt : undefined}>
            {icon && <path d={icon.path} fill={color(p.color) ?? text.color ?? "currentColor"} />}
          </svg>
        </div>
      );
    }
    case "button":
      return (
        <FitText factor={minimumScaleOf(p)} clip={clipHeightOf(p)} style={{ ...style, ...text, ...disabled }}>
          {say(p.title)}
        </FitText>
      );
    case "row":
      if (p.wrap === true) {
        // 折り返しの並び（13 節）。width が無ければ fill と同じ幅を取り、子は重ねる並べ方と同じに測る（fill は行の幅いっぱい）。spacer は描かない。
        return (
          <div
            style={{
              ...wrapStyle(p, unboundedWidth),
              columnGap: gap,
              rowGap: px(p.lineSpacing) ?? 0,
              alignItems: alignItemsOf("row", p.alignment),
              alignContent: "flex-start",
              minWidth: 0,
              ...(p.width === undefined && p.aspectRatio === undefined ? fill(axis, { width: "fill" }) : {}),
              ...style,
            }}
          >
            {lay(arranged, (child, at) => (isObject(child) && child.type === "spacer" ? null : <Node value={child} depth={depth + 1} path={at} axis={null} />))}
          </div>
        );
      }
      return (
        <div style={{ display: "flex", flexDirection: value.type, gap, alignItems: alignItemsOf(value.type, p.alignment), minWidth: 0, ...expands(value.type, p, shapes, axis), ...style }}>
          {lay(arranged, (child, at) => <Node value={child} depth={depth + 1} path={at} axis="row" />)}
          {editing && path.length === 0 && !repeatsTemplate(value) && childrenOf(value).length === 0 && (
            <div style={{ ...tag, margin: 8, pointerEvents: "none" }}>空の画面。部品をここへドラッグして置く</div>
          )}
        </div>
      );
    case "column": {
      // row の直接の子で幅の無い column は、幅が親に従う子に幅を決めさせない（13 節）。
      const content = axis === "row" && p.width === undefined && p.aspectRatio === undefined;
      return (
        <div style={{ display: "flex", flexDirection: value.type, gap, alignItems: alignItemsOf(value.type, p.alignment), minWidth: 0, ...expands(value.type, p, shapes, axis), ...style }}>
          {lay(arranged, (child, at, i) => <Node value={child} depth={depth + 1} path={at} axis="column" follows={content && followsWidth(shapes[i] ?? null)} />)}
          {editing && path.length === 0 && !repeatsTemplate(value) && childrenOf(value).length === 0 && (
            <div style={{ ...tag, margin: 8, pointerEvents: "none" }}>空の画面。部品をここへドラッグして置く</div>
          )}
        </div>
      );
    }
    case "stack":
      // 子を同じ升目に重ねる。後の子ほど上に描く（端末の ZStack・Box と同じ）。升目ごとに重なりの文脈を作り、
      // 前の子の中の position: relative（動画など）が後の子の上に出ないようにする。
      return (
        <div style={{ display: "grid", ...stackTracks(axis, p), ...stackAlignOf(p.alignment), ...style }}>
          {childrenOf(value).map((child, i) => (
            <div key={i} style={{ gridArea: "1 / 1", position: "relative", zIndex: 0, ...stackCell(shape(child)) }}>
              <Node value={child} depth={depth + 1} path={[...path, { slot: "children", index: i }]} axis={null} />
            </div>
          ))}
        </div>
      );
    case "firstFit": {
      // 子は、測る向きと交わる向きに並べる column / row に 1 つだけ置いたのと同じに描く（13 節）。
      const vertical = p.axis === "vertical";
      const line = vertical ? "row" : "column";
      return (
        <FirstFitView
          path={path}
          vertical={vertical}
          frames={childrenOf(value).map((child) => cssOf(fitFrame(line, p, shape(child), axis)))}
          style={{ display: "flex", flexDirection: line, alignItems: "flex-start", minWidth: 0, maxWidth: "100%", ...style }}
        >
          {childrenOf(value).map((child, i) => (
            <Fragment key={i}>
              <Node value={child} depth={depth + 1} path={[...path, { slot: "children", index: i }]} axis={line} />
              <i hidden data-fit-end="" />
            </Fragment>
          ))}
        </FirstFitView>
      );
    }
    case "scroll": {
      const horizontal = p.axis === "horizontal";
      // column の中の横・row の中の縦は、残りを分け合わずに中身の大きさを取り、交わる向きに広がる（13 節）。
      const crossing = (axis === "column" && horizontal) || (axis === "row" && !horizontal);
      const along = crossing ? { alignSelf: "stretch" } : { ...grow(axis, p), ...(axis !== "row" ? { ...sharesColumnRemainder(p), alignSelf: "stretch" } : {}) };
      // 子は交わる向きに alignment で揃え、枠より大きい子は大きさを保ってその向きにはみ出し、枠（padding の内側）で切る（13 節）。
      // CSS の overflow は padding の外の縁で切るので、padding を持つ外の箱の内側に、切る箱を 1 つ置く。
      const items = p.alignment === "center" ? "center" : p.alignment === "end" ? "flex-end" : "flex-start";
      return (
        <div style={{ display: "flex", flexShrink: crossing ? 0 : undefined, ...along, ...style }}>
          <ScrollPort horizontal={horizontal} items={items}>
            {/* スクロールの向きには大きさの上限が無いので、中の spacer は minLength だけを取り、fill は広がらない。 */}
            {kids(childrenOf(value), null)}
          </ScrollPort>
        </div>
      );
    }
    case "marquee": {
      // 端末では中身が横に流れ続ける（13 節）。キャンバスでは流さず、流し始めの形（中身の先頭が帯の先頭）で止めて描く。
      // 中身は横に上限なしで並べ（文字は折り返さない）、帯の外にはみ出した分は切る。
      const items = p.alignment === "start" ? "flex-start" : p.alignment === "end" ? "flex-end" : "center";
      return (
        <div style={{ ...grow(axis, p), ...style, flexShrink: 0, display: "flex", alignItems: "center", overflow: "hidden" }}>
          <div style={{ display: "flex", flexDirection: "row", gap, alignItems: items, flexShrink: 0, whiteSpace: "nowrap" }}>{kids(childrenOf(value), null)}</div>
        </div>
      );
    }
    case "panel":
      // 端末では画面の上に重ねて出し、置いた場所には場所を取らない（13 節）。キャンバスでは、bind の値が true か、
      // パネルかその中を選んでいるときだけ、開いた形を画面の上に重ねて見せる。
      return (
        <PanelView path={path} open={bound === true} edge={typeof p.edge === "string" ? p.edge : "bottom"} sheet={{ ...style, gap }}>
          {kids(childrenOf(value), "column")}
        </PanelView>
      );
    case "spacer": {
      const min = px(p.minLength) ?? 0;
      return <div style={axis === null ? { width: min, height: min } : { flex: "1 1 0", ...(axis === "row" ? { minWidth: min } : { minHeight: min }) }} />;
    }
    case "divider":
      return (
        <div style={{ ...grow(axis, p), ...style, flexShrink: 0 }}>
          <div style={{ height: px(p.thickness) ?? 1, background: color(p.color) ?? CANVAS_DIVIDER }} />
        </div>
      );
    case "confetti":
      // 端末では一度だけ舞う（13 節）。キャンバスでは、見本のスクショのテストと同じく、舞い上がった一コマで止めて描く。
      return <ConfettiView props={p} scope={scope} style={{ ...style, flexShrink: 0, ...(p.width === undefined && p.aspectRatio === undefined ? { width: 0 } : {}), ...(p.height === undefined && p.aspectRatio === undefined ? { height: 0 } : {}) }} />;
    case "barcode":
      return <BarcodeView value={resolve(p.value, scope)} color={color(p.color)} sizedWidth={p.width !== undefined || p.aspectRatio !== undefined} sizedHeight={p.height !== undefined || p.aspectRatio !== undefined} style={style} />;
    case "table":
      return <TableView props={p} text={text} style={style} grow={grow(axis, p)} bound={bound ?? undefined} />;
    case "chart":
      return <ChartView props={p} style={style} grow={grow(axis, p)} />;
    case "qrCode":
      return <QRCodeView value={resolve(p.value, scope)} color={color(p.color)} sized={p.width !== undefined || p.height !== undefined || p.aspectRatio !== undefined} style={style} />;
    case "skeleton":
      return <SkeletonView shape={resolve(p.shape, scope)} lines={resolve(p.lines, scope)} color={color(p.color)} sizedHeight={p.height !== undefined || p.aspectRatio !== undefined} sized={p.width !== undefined || p.height !== undefined || p.aspectRatio !== undefined} grow={grow(axis, p)} style={style} />;
    case "progress":
      return <ProgressView value={resolve(p.value, scope)} circle={resolve(p.shape, scope) === "circle"} color={color(p.color)} track={color(p.trackColor)} platform={platform} grow={grow(axis, p)} style={style} />;
    case "slider":
      return <SliderView props={p} bound={bound} scope={scope} platform={platform} grow={grow(axis, p)} style={{ ...style, ...disabled }} />;
    case "textField": {
      // 複数行の欄（13.1 節）は minRows 行の高さから始め、maxRows 行まで伸びる（コアの TextField と同じならし方）。
      const rows = (v: Json | undefined) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 100 ? v : undefined);
      const minRows = p.secure === true ? 1 : (rows(p.minRows) ?? 1);
      const maxRows = p.secure === true ? 1 : Math.max(rows(p.maxRows) ?? minRows, minRows);
      const rowsStyle: CSSProperties = maxRows > 1 ? { minHeight: `${minRows * 1.25}em`, maxHeight: `${maxRows * 1.25}em`, overflow: "hidden" } : { whiteSpace: "nowrap", overflow: "hidden" };
      return (
        <div style={{ ...text, ...rowsStyle, ...grow(axis, p), ...style, ...disabled }}>
          {(typeof bound === "string" && bound !== "") || typeof bound === "number" || typeof bound === "boolean" ? <span>{embedText(bound)}</span> : <span style={muted}>{say(p.placeholder) || " "}</span>}
        </div>
      );
    }
    case "toggle":
      // チェックボックス（variant: checkbox）は箱を先頭、文字を後ろに置く（仕様 13.1 節）。
      if (p.variant === "checkbox") {
        // 既定の色は iOS がアクセントの青、Android が Material 3 の primary。tint があればその色。
        const tint = color(p.tint) ?? (platform === "ios" ? "#007AFF" : "#6750A4");
        const box = platform === "ios" ? 22 : 18;
        return (
          <div style={{ display: "flex", alignItems: "flex-start", gap: platform === "ios" ? 10 : 12, ...grow(axis, p), ...style, ...disabled }}>
            <span style={{ flexShrink: 0, width: box, height: box, margin: platform === "ios" ? 0 : 3, borderRadius: platform === "ios" ? 5 : 2, boxSizing: "border-box", border: `${platform === "ios" ? 1.5 : 2}px solid ${bound === true ? tint : "#8E8E93"}`, background: bound === true ? tint : "transparent", color: "#fff", fontSize: box - 8, fontWeight: 700, lineHeight: `${box - 3}px`, textAlign: "center" }}>
              {bound === true ? "✓" : ""}
            </span>
            <span style={{ ...text, flex: "1 1 0", minWidth: 0 }}>{say(p.label)}</span>
          </div>
        );
      }
      {
        // スイッチ。tint は入れたときの地の色（iOS は既定の緑、Android は Material 3 の primary）。Android は Material 3 の形
        // （枠付きの地に小さいつまみ、入れると大きいつまみ）で描く。
        const on = bound === true;
        if (platform === "android") {
          const tint = color(p.tint) ?? M3_SWITCH.on;
          const knob = on ? M3_SWITCH.knobOn : M3_SWITCH.knobOff;
          return (
            <div style={{ display: "flex", alignItems: "center", gap: 12, ...grow(axis, p), ...style, ...disabled }}>
              <span style={{ ...text, flex: "1 1 0", minWidth: 0 }}>{say(p.label)}</span>
              <span data-switch="android" style={{ flexShrink: 0, boxSizing: "border-box", width: M3_SWITCH.width, height: M3_SWITCH.height, borderRadius: M3_SWITCH.height / 2, background: on ? tint : M3_SWITCH.off, border: on ? `2px solid ${tint}` : `2px solid ${M3_SWITCH.outline}`, position: "relative" }}>
                <span style={{ position: "absolute", top: (M3_SWITCH.height - 4 - knob) / 2, left: on ? M3_SWITCH.width - 4 - knob - 2 : 6, width: knob, height: knob, borderRadius: "50%", background: on ? "#fff" : M3_SWITCH.outline }} />
              </span>
            </div>
          );
        }
        const tint = color(p.tint) ?? SWITCH.on;
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 8, ...grow(axis, p), ...style, ...disabled }}>
            <span style={{ ...text, flex: "1 1 0", minWidth: 0 }}>{say(p.label)}</span>
            <span data-switch="ios" style={{ flexShrink: 0, width: SWITCH.width, height: SWITCH.height, borderRadius: SWITCH.height / 2, background: on ? tint : SWITCH.off, position: "relative" }}>
              <span style={{ position: "absolute", top: 2, left: on ? SWITCH.width - SWITCH.knob - 2 : 2, width: SWITCH.knob, height: SWITCH.knob, borderRadius: "50%", background: "#fff", boxShadow: "0 2px 4px rgba(0,0,0,.2)" }} />
            </span>
          </div>
        );
      }
    case "calendar":
      return <CalendarPreview props={p} bound={bound} style={{ ...grow(axis, p), ...style, ...disabled }} text={text} />;
    case "picker":
    case "datePicker": {
      // 選んでいる値の見出し（picker は options の label、datePicker は日付の文字列）。
      const options = value.type === "picker" ? resolve(p.options, scope) : null;
      const option = Array.isArray(options) && bound !== null ? options.find((o) => isObject(o) && o.value === bound) : undefined;
      const chosen = isObject(option ?? null) ? sampleText((option as JsonObject).label ?? (option as JsonObject).value, scope) : value.type === "datePicker" && typeof bound === "string" && bound !== "" ? bound : null;
      return (
        <div style={{ display: "flex", gap: 8, ...text, ...grow(axis, p), ...style, ...disabled }}>
          {/* 選んでいる文字（無ければ placeholder）は 1 行に収め、入りきらなければ末尾を … で切る（13.1 節。折り返さない）。 */}
          {chosen === null ? <span style={{ ...muted, ...oneLine }}>{say(p.placeholder) || " "}</span> : <span style={oneLine}>{chosen}</span>}
          <span>▾</span>
        </div>
      );
    }
    case "list":
    case "grid":
    case "pager":
    case "swipeCards": {
      // 取得したデータの項目（まだ無い）は、見本の項目 3 つで並べる（中の item.* は目印になる）。
      const pendingItems = pendingValue(p.items, scope);
      const items = pendingItems !== null ? [null, null, null] : resolve(p.items, scope);
      // template が無いとき（置き場所を出す）と、項目も empty も無いときは、今までどおり案内の枠で出す。
      const hasTemplate = value.template !== undefined && value.template !== null;
      if (Array.isArray(items) && hasTemplate && (items.length > 0 || (value.empty !== undefined && value.empty !== null))) {
        // 残りを分け合う指定は style で渡す（縦のスクロールの中では withinScroll が中身の大きさに戻せるように）。
        return <Collection node={value} props={p} items={items} pending={pendingItems} depth={depth} path={path} axis={axis} style={{ ...(axis === "column" ? sharesColumnRemainder(p, String(value.type)) : {}), ...style }} scope={scope} />;
      }
      return (
        <div style={{ ...placeholder, ...grow(axis, p), ...(axis === "column" ? { ...sharesColumnRemainder(p, String(value.type)), minHeight: undefined } : {}), ...style }}>
          <div style={tag} title={show(p.items)}>
            {partInfo(value.type)?.label ?? value.type}（並べるものがまだありません）
          </div>
          {sub("template")}
          {sub("empty")}
        </div>
      );
    }
    case "async":
      return <Async node={value} depth={depth} path={path} axis={axis} style={style} editing={editing} />;
    default:
      // アプリのカスタムコンポーネント。
      return (
        <div style={{ ...placeholder, ...style }}>
          <div style={tag}>{value.type}</div>
          {kids(childrenOf(value), "column")}
        </div>
      );
  }
}

/** row・column に並べる 1 つ。繰り返した項目には item・index を見せ、2 つ目からは押せない写しにする（並びの箱を増やさないように、枠は display: contents）。 */
function ArrangedChild({ locals, copy, children }: { locals: JsonObject | null; copy: boolean; children: ReactNode }): ReactElement {
  const inner = useContext(ScopeContext);
  const ghost = useContext(GhostContext);
  if (locals === null) return <>{children}</>;
  const cell = <ScopeContext.Provider value={{ ...inner, ...locals }}>{children}</ScopeContext.Provider>;
  if (!copy) return cell;
  return (
    <SelectionContext.Provider value={null}>
      <GhostContext.Provider value={ghost + 1}>
        <div style={{ display: "contents", pointerEvents: "none" }}>{cell}</div>
      </GhostContext.Provider>
    </SelectionContext.Provider>
  );
}

/**
 * items が配列の list・grid・pager。項目ごとに template を item・index で描く（14.1・14.3 節）。
 * 1 つ目の項目だけが選べる・置ける本物の template で、2 つ目からは押せない写し（パスが同じなので選ぶ印が重ならないように）。
 * 項目が無ければ empty を描く。pager は今のページ（点を押したらそのページ、無ければ bind の値、それも無ければ 0）だけを描き、点を重ねる。
 */
function Collection({ node, props, items, pending = null, depth, path, axis, style, scope, ...rest }: { node: JsonObject; props: JsonObject; items: Json[]; pending?: string | null; depth: number; path: Path; axis: Axis; style: CSSProperties; scope: Scope } & PartAttributes): ReactElement {
  const unboundedWidth = childUnbounded(node, useContext(UnboundedContext), axis).horizontal;
  const ghost = useContext(GhostContext);
  const editing = useContext(SelectionContext) !== null;
  // ページ送りの点を押して見ているページ（JSON には書かない）。
  const [turned, setTurned] = useState<number | null>(null);
  // 項目の中は、このノードの data も見える範囲（Node が ScopeContext で渡す）。items・bind は外側の範囲（scope）で読む。
  const inner = useContext(ScopeContext);
  const gap = px(props.spacing) ?? 0;
  // 取得したデータの項目を、見本の項目で並べているときの札。
  const mark = pending !== null && <span style={badge} title={`アプリで表示するときに「${friendlyDataLabel(pending)}」を並べる`}>{`${friendlyDataLabel(pending)}（見本）`}</span>;
  const horizontal = node.type === "list" && props.axis === "horizontal";
  const frame: CSSProperties = { overflow: "hidden", position: "relative", ...grow(axis, props), ...style };
  // 横の list の項目は縮めない（はみ出した分は枠で切る。実機では横にスクロールする）。
  const cellStyle = collectionCellStyle(String(node.type), horizontal);
  const item = (index: number, copy: boolean) => {
    const cell = (
      <ScopeContext.Provider value={{ ...inner, item: items[index] ?? null, index, [SAMPLE_ITEM]: pending !== null }}>
        <Node value={node.template} depth={depth + 1} path={[...path, { slot: "template" }]} axis={null} />
      </ScopeContext.Provider>
    );
    return copy ? (
      <SelectionContext.Provider key={index} value={null}>
        <GhostContext.Provider value={ghost + 1}>
          <div style={{ pointerEvents: "none", ...cellStyle }}>{cell}</div>
        </GhostContext.Provider>
      </SelectionContext.Provider>
    ) : (
      <div key={index} style={cellStyle}>
        {cell}
      </div>
    );
  };
  // 頭と末尾（14.1 節）。項目の一時スコープは持たず、並びの外と同じスコープで描く。grid では全部の列にまたがる。
  const edge = (slot: "header" | "footer") =>
    node[slot] === undefined ? null : (
      <div key={slot} style={node.type === "grid" ? { gridColumn: "1 / -1" } : cellStyle}>
        <Node value={node[slot]} depth={depth + 1} path={[...path, { slot }]} axis={null} />
      </div>
    );
  if (items.length === 0) {
    // 項目が無いときは empty の上に header、下に footer（14.1 節）。
    return (
      <div {...rest} style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap, ...frame }}>
        {edge("header")}
        <Node value={node.empty} depth={depth + 1} path={[...path, { slot: "empty" }]} axis={null} />
        {edge("footer")}
      </div>
    );
  }
  if (node.type === "swipeCards") {
    // いちばん上のカード（bind の値。無ければ 0）と、その下に重なる 2 枚目の縁だけを描く。払い終えていれば empty（14.4 節）。
    const bound = props.bind === undefined ? null : readStatePath(scope.state, resolve(props.bind, scope));
    const top = typeof bound === "number" && Number.isInteger(bound) ? Math.min(Math.max(bound, 0), items.length) : 0;
    if (top >= items.length) {
      return (
        <div {...rest} style={frame}>
          <Node value={node.empty} depth={depth + 1} path={[...path, { slot: "empty" }]} axis={null} />
        </div>
      );
    }
    return (
      <div {...rest} style={frame}>
        {top + 1 < items.length && <div style={{ position: "absolute", inset: 0, transform: "translateY(12px) scale(0.95)", borderRadius: 16, background: "rgba(127,127,127,.25)", pointerEvents: "none" }} />}
        <div style={{ position: "relative", height: "100%" }}>{item(top, false)}</div>
        {mark}
      </div>
    );
  }
  if (node.type === "pager") {
    const bound = props.bind === undefined ? null : readStatePath(scope.state, resolve(props.bind, scope));
    const wanted = turned ?? (typeof bound === "number" && Number.isInteger(bound) ? bound : 0);
    const page = Math.min(Math.max(wanted, 0), items.length - 1);
    return (
      <div {...rest} style={frame}>
        {item(page, false)}
        {mark}
        {props.showsIndicator !== false && items.length > 1 && (
          <PagerDots count={Math.min(items.length, MAX_SAMPLE_ITEMS)} page={page} active={color(props.indicatorActiveColor) ?? "#5F6368"} idle={color(props.indicatorColor) ?? "#C8C8C8"} onTurn={editing ? setTurned : null} />
        )}
      </div>
    );
  }
  // 選べる本物は、template が見える最初の項目（visible が item で決まり、1 つ目で隠れるときも選べるように）。写しの 2 段目からの中では 1 項目だけ。
  const template = node.template;
  const visibleAt = (i: number) => {
    if (!isObject(template) || template.visible === undefined || pending !== null) return true;
    const v = resolve(template.visible, { ...inner, item: items[i] ?? null, index: i });
    return v !== null && v !== false;
  };
  const limit = Math.min(items.length, ghost >= GHOST_DEPTH_SINGLE ? 1 : MAX_SAMPLE_ITEMS);
  let real = 0;
  while (real < limit - 1 && !visibleAt(real)) real++;
  // 縦の list の見出し（section・sectionHeader）は、かたまりの先頭の項目の item・index で描く。選べる本物は最初の見出しだけ。
  const starts = node.type === "list" && !horizontal && node.sectionHeader !== undefined ? sectionStarts(items.slice(0, limit), props.section) : null;
  const heading = (index: number) => {
    const cell = (
      <ScopeContext.Provider value={{ ...inner, item: items[index] ?? null, index, [SAMPLE_ITEM]: pending !== null }}>
        <Node value={node.sectionHeader} depth={depth + 1} path={[...path, { slot: "sectionHeader" }]} axis={null} />
      </ScopeContext.Provider>
    );
    return index === 0 ? (
      <div key={`h${index}`} style={cellStyle}>
        {cell}
      </div>
    ) : (
      <SelectionContext.Provider key={`h${index}`} value={null}>
        <GhostContext.Provider value={ghost + 1}>
          <div style={{ pointerEvents: "none", ...cellStyle }}>{cell}</div>
        </GhostContext.Provider>
      </SelectionContext.Provider>
    );
  };
  const shown = [edge("header"), ...Array.from({ length: limit }, (_, i) => [starts?.has(i) ? heading(i) : null, item(i, i !== real)]).flat(), edge("footer")];
  // 自分でスクロールする縦の list・grid の印。MCP の絵の道具が pages で送る（枠は切るだけなので、送るのは scrollTop で）。描かなかった項目の数も添える。
  const scrolls = { "data-sdui-scroll": "vertical", "data-sdui-shown": String(limit), "data-sdui-more": String(items.length - limit) };
  if (node.type === "grid") {
    return (
      <div {...scrolls} {...rest} style={{ display: "grid", gridTemplateColumns: gridColumns(props, unboundedWidth), gap, alignContent: "start", alignItems: "start", ...frame }}>
        {shown}
        {mark}
      </div>
    );
  }
  if (node.type === "list" && !horizontal && props.anchor === "bottom") {
    return (
      <BottomAnchoredList {...rest} gap={gap} frame={frame} mark={mark}>
        {shown}
      </BottomAnchoredList>
    );
  }
  return (
    <div {...(horizontal ? {} : scrolls)} {...rest} style={{ display: "flex", flexDirection: horizontal ? "row" : "column", alignItems: horizontal ? "flex-start" : "stretch", gap, ...frame }}>
      {shown}
      {mark}
    </div>
  );
}

/** async の出し分け（13 節）。キャンバスでどれを描くか。 */
const ASYNC_SLOTS = [["content", "取得後"], ["loading", "読み込み中"], ["error", "失敗"]] as const;

type AsyncSlot = (typeof ASYNC_SLOTS)[number][0];

/**
 * async。取得した後の見た目（content）を描き、取得したデータの所であることを点線の枠で示す。
 * 編集できる画面では、右の欄（async を選んだとき）の切り替えで読み込み中・失敗の見た目も描ける（中の部品を選んでいれば、その見た目を
 * 描く）。キャンバスの上には切り替え・札を置かない（中身に重なって邪魔なため）。
 */
function Async({ node, depth, path, axis, style, editing, ...rest }: { node: JsonObject; depth: number; path: Path; axis: Axis; style: CSSProperties; editing: boolean } & HTMLAttributes<HTMLDivElement>): ReactElement {
  const selection = useContext(SelectionContext);
  const selected = selection?.selected ?? null;
  // 選んでいる部品が loading・error の中なら、その見た目を描く（レイヤーから選んだときに見えるように）。
  const inside = selected !== null && selected.length > path.length && samePath(selected.slice(0, path.length), path) ? selected[path.length] : undefined;
  const insideSlot = inside !== undefined && "slot" in inside ? ASYNC_SLOTS.find(([slot]) => slot === inside.slot)?.[0] : undefined;
  const source = typeof node.source === "string" ? node.source : "…";
  // 取得の様子（絵の道具が渡した読み込み中・失敗。エディタではいつも success）が中身以外なら、そのスロットを描く（14.2 節）。
  const scope = useContext(ScopeContext);
  const known = isObject(scope.data) ? scope.data[source] : undefined;
  const phase = isObject(known) ? asyncSlotOf(known) : "content";
  // 右の欄で選んだ見せ方は画面の data に重ねてあるので、phase がそのまま選んだスロットになる。
  const slot = insideSlot ?? phase;
  // 枠を持たない async は、描いているスロットの中身を親の並びに直接置いたものとして大きさを決める（14.2 節）。
  const through = sizedBySlot(node, slot);
  const unbounded = useContext(UnboundedContext);
  const frame = through === null ? {} : slotFrame(through, axis, unbounded);
  const picture = useContext(PictureContext);
  if (picture) {
    return (
      <div {...rest} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0, ...grow(axis, propsOf(node)), ...style, ...frame }}>
        {node[slot] !== undefined && node[slot] !== null ? <Node value={node[slot]} depth={depth + 1} path={[...path, { slot }]} axis={axis} /> : null}
      </div>
    );
  }
  return (
    // Node が付ける選ぶ印・押す・つかむ（data-path・onClick・draggable など）は、外の div に渡す。選ぶ印が無いときは点線の枠。
    <div
      {...rest}
      style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0, ...grow(axis, propsOf(node)), ...style, ...frame, outline: style.outline ?? "1px dashed rgba(43,108,255,.45)", outlineOffset: style.outlineOffset ?? -1 }}
    >
      {node[slot] !== undefined && node[slot] !== null ? (
        <Node value={node[slot]} depth={depth + 1} path={[...path, { slot }]} axis={axis} />
      ) : editing ? (
        <div data-slot={slot} data-parent={JSON.stringify(path)} style={{ ...placeholder, minHeight: 40, paddingTop: 28 }}>
          {slot === "content" ? "取得した後に出す部品をここへ置く" : "空（アプリの既定の見た目）。部品を置くと変えられる"}
        </div>
      ) : null}
    </div>
  );
}

/** 遷移を付けられる部品か（onTap を起こす button と、アプリのカスタムコンポーネント）。 */
function linkable(node: JsonObject & { type: string }): boolean {
  return node.type === "button" || isAppComponent(node.type);
}

/** キャンバスの描き方: 見た目（ライト・ダーク）と、テーマの色（`@color/<名前>` → 色）。 */
export interface CanvasLook {
  scheme: Scheme;
  colors: ReadonlyMap<string, string>;
  /** 「日時で見る」で選んだ日時（エポックからのミリ秒）。あれば式の env.now に入れて描く。null（エディタで選んでいない）なら、
   * env.now で決まる visible はどれかの時刻で出るなら出す。書かない（MCP の絵など）なら今までどおり env.now は無いものとして描く。 */
  now?: number | null;
  /** 文字を何倍にして描くか（スマホの「文字の大きさ」の設定。viewer-phone.ts）。書かなければ 1。 */
  text?: number;
  /** 画面の枠の大きさ（viewer-phone.ts）。書かなければ標準。 */
  frame?: { width: number; height: number };
}

const DEFAULT_CANVAS: CanvasLook = { scheme: "light", colors: new Map() };

/**
 * 画面ドキュメント（`body` を持つ）か、ノード単体の JSON を表示する。
 * `onSelect` を渡すと、部品を押して選べる（選んでいる部品に枠を付ける）。パスは根（body）から数える。
 * `hint` で置く場所の印を、`dragScreen` で部品のドラッグを足す（編集できる画面だけ）。
 */
/** firstFit の箱。選んでいる部品のある候補は、入らなくても見せる（隠れたままでは直せない）。 */
function FirstFitView({ path, vertical, ...rest }: { path: Path; vertical: boolean; frames: Array<Record<string, string>>; children: ReactNode; style: CSSProperties; [attribute: string]: unknown }): ReactElement {
  const selected = useContext(SelectionContext)?.selected ?? null;
  const unbounded = useContext(UnboundedContext);
  const step = selected !== null && selected.length > path.length && samePath(selected.slice(0, path.length), path) ? selected[path.length] : undefined;
  const forced = step?.slot === "children" && "index" in step && typeof step.index === "number" ? step.index : null;
  return <FirstFit {...rest} horizontal={!vertical} unbounded={vertical ? unbounded.vertical : unbounded.horizontal} forced={forced} />;
}

/** パネルの開いた形。選ぶ印・タップしたときの処理など、外から足された属性は覆い（いちばん外の箱）に付ける。 */
function PanelView({
  path,
  open,
  edge,
  sheet,
  children,
  style,
  ...rest
}: {
  path: Path;
  open: boolean;
  edge: string;
  sheet: CSSProperties;
  children: ReactNode;
  style?: CSSProperties;
  [attribute: string]: unknown;
}): ReactElement | null {
  const selection = useContext(SelectionContext);
  const platform = useContext(PlatformContext);
  const inside = (other: Path | null) => other !== null && other.length >= path.length && samePath(other.slice(0, path.length), path);
  const chosen = selection !== null && (inside(selection.selected) || selection.others.some(inside));
  if (!open && !chosen) return null;
  const bottom = edge !== "start" && edge !== "end";
  return (
    <div
      {...rest}
      style={{
        ...style,
        position: "absolute",
        inset: 0,
        zIndex: 4,
        display: "flex",
        flexDirection: bottom ? "column" : "row",
        justifyContent: edge === "start" ? "flex-start" : "flex-end",
        background: "rgba(0,0,0,.32)",
      }}
    >
      {/* 地の色・角・幕は OS の標準に近づけた見本（仕様 13 節「画面の中に重ねるパネル」）。 */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          boxSizing: "border-box",
          background: "Canvas",
          overflow: "hidden",
          ...(bottom
            ? { width: "100%", maxHeight: `calc(100% - ${LOOKS[platform].statusBarHeight}px)`, borderRadius: "16px 16px 0 0" }
            : { height: "100%", width: "min(320px, max(0px, 100% - 56px))", paddingTop: LOOKS[platform].statusBarHeight }),
        }}
      >
        {/* 下から出るシートは、上端から 48 が掴むところ。中身はその下から始める。 */}
        {bottom && (
          <div style={{ flexShrink: 0, height: 48, display: "flex", justifyContent: "center", paddingTop: 8, boxSizing: "border-box" }}>
            <div style={{ width: 36, height: 5, borderRadius: 3, background: "rgba(127,127,127,.5)" }} />
          </div>
        )}
        {/* 中身は column と同じに縦に並べ、書き始め側に寄せる。ノードのスタイルは中身の枠に掛かる。 */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", minHeight: 0, alignSelf: "flex-start", width: "100%", boxSizing: "border-box", ...sheet }}>{children}</div>
      </div>
    </div>
  );
}

export function ScreenPreview({
  document,
  selected = null,
  others = [],
  onSelect,
  hint = null,
  dragScreen = null,
  platform = "ios",
  canvas = DEFAULT_CANVAS,
  onWrapInScroll,
  onEditText,
  env = null,
  bare = false,
  fragment = false,
}: {
  document: Json | null;
  /** 上の帯を描かない（アプリが帯なしで全体に重ねる起動画面）。 */
  bare?: boolean;
  /** 画面でなく部品 1 つの見本として、端末の上下の帯・はみ出しの注意なしで描く。 */
  fragment?: boolean;
  selected?: Path | null;
  /** 一緒に選んでいる部品。 */
  others?: readonly Path[];
  /** additive は Shift を押しながら押したか（選んでいる部品に足す・外す）。 */
  onSelect?: (path: Path, additive: boolean) => void;
  hint?: DropHint | null;
  /** 渡すと部品をドラッグでき、この画面の名前と根からのパスを載せる。 */
  dragScreen?: string | null;
  /** どちらのプラットフォームの見た目で描くか。端末の上下の帯も付ける。 */
  platform?: Platform;
  /** 描く見た目（ライト・ダーク）と、テーマの色（`@color/<名前>` → 色）。 */
  canvas?: CanvasLook;
  /** 渡すと、根が画面の下にはみ出したときの注意に「スクロールにする」を付け、押すと呼ぶ。 */
  onWrapInScroll?: () => void;
  /** 式の `env` に入れる値（MCP の絵の道具が渡す。無ければ env を読む式は目印で描く）。 */
  env?: Json | null;
  /** 渡すと、文字・ボタンをダブルクリックしたときに呼ぶ（その場で直す。true を返したら選び直さない）。 */
  onEditText?: (path: Path, element: HTMLElement, hit: HTMLElement) => boolean;
}): ReactElement {
  const container = useRef<HTMLDivElement>(null);
  const safeArea = useRef<HTMLDivElement>(null);
  // テーマの色を置き換えた写しを描く（選ぶ・置く場所のパスは同じ。保存する JSON は変えない）。
  const shown = useMemo(() => (document === null ? null : withThemeColors(document, canvas.colors)), [document, canvas.colors]);
  // 描くデータソースの見せ方は、右の欄の async の「描く見た目」で選ぶ（画面ごと）。
  const chosen = useChosenStates(onSelect === undefined ? null : dragScreen);
  const chosenStates = useMemo(() => ({ chosen }), [chosen]);
  const written = useContext(ComponentLibraryContext);
  // 束の部品も、画面と同じくテーマの色を置き換えて描く。
  const library = useMemo(() => {
    if (Object.keys(written).length === 0) return written;
    const replaced = withThemeColors({ components: written }, canvas.colors);
    return isObject(replaced) && isObject(replaced.components) ? replaced.components : written;
  }, [written, canvas.colors]);
  const textScale = useMemo(() => ({ scale: canvas.text ?? 1, full: canvas.text ?? 1 }), [canvas.text]);
  const overflows = useOverflowsBottom(safeArea, shown);
  const replaced = useMemo(() => replacedNow(isObject(shown) && "body" in shown ? (shown.body ?? null) : shown, OPENED_AT), [shown]);
  if (document === null || shown === null) return <div style={{ padding: 16, color: "#888" }}>中身を読めていません</div>;
  const body = isObject(shown) && "body" in shown ? shown.body : shown;
  const palette = CANVAS_COLORS[canvas.scheme][platform];
  // 部品の中身の写し（component-edit.ts）なら、args に宣言した既定値を見本として入れる。
  const args = componentViewArgs(document);
  const plain: Scope = {
    state: isObject(shown) && shown.state !== undefined ? shown.state : null,
    data: (isObject(shown) ? withChosenStates(withDataSources(undefined, shown.data), chosen) : undefined) ?? null,
    ...(args === undefined ? {} : { args }),
    // エディタで日時を選んでいなければ、開いた時刻で描く（残り時間が「終了しました」にならないように。visible は AnyTimeContext で別に決める）。
    ...(env !== null ? { env } : canvas.now === undefined ? {} : { env: { now: canvas.now ?? OPENED_AT }, [UNKNOWN_ENV]: true }),
  };
  // エディタで選んでいる部品が state しだいで隠れていれば（タブの 2 つ目の中身など）、それが出る様子で描く。
  const scope: Scope = onSelect === undefined ? plain : { ...plain, state: stateToShow(body ?? null, selected, plain) };
  const found = rootOf(document);
  const target = selected === null || found === null ? null : nodeAt(found.node, selected);
  const content = (
    <div ref={container} data-platform={platform} style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column", fontFamily: LOOKS[platform].fontFamily, color: palette.foreground, background: palette.background, colorScheme: canvas.scheme, ["--sdui-fg" as string]: palette.foreground, ["--sdui-divider" as string]: palette.divider, WebkitFontSmoothing: "antialiased" } as CSSProperties}>
      {!fragment && <StatusBar platform={platform} />}
      {!bare && !fragment && <PreviewNavBar document={shown} platform={platform} scope={scope} />}
      {/* 安全な領域。body はこの左上から置く（アプリの画面と同じ）。 */}
      <div ref={safeArea} style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: "column", alignItems: "flex-start", overflow: "hidden" }}>
        <Node value={body} depth={0} path={[]} axis={null} />
      </div>
      {/* はみ出しの注意は、安全な領域の下の端に重ねる（切る箱の中に置くと、はみ出した中身と一緒に測ってしまう）。 */}
      {overflows && !fragment && <OverflowNotice onWrap={onWrapInScroll} />}
      {!fragment && <BottomBar platform={platform} />}
      {onSelect !== undefined && dragScreen !== null && selected !== null && others.length === 0 && target !== null && linkable(target) && (
        <LinkHandle container={container} path={selected} screen={dragScreen} version={document} platform={platform} />
      )}
    </div>
  );
  return (
    <PlatformContext.Provider value={platform}>
      <ThemeColorsContext.Provider value={canvas.colors}>
      <TextScaleContext.Provider value={textScale}>
      <ScopeContext.Provider value={scope}>
      <ChosenStatesContext.Provider value={onSelect === undefined ? null : chosenStates}>
      <ComponentsContext.Provider value={{ table: componentsOf(shown), library, stack: [] }}>
      <AnyTimeContext.Provider value={env === null && canvas.now === null ? replaced : null}>
        {onSelect === undefined ? content : <SelectionContext.Provider value={{ selected, others, onSelect, hint, dragScreen, root: found?.node ?? null, onEditText }}>{content}</SelectionContext.Provider>}
      </AnyTimeContext.Provider>
      </ComponentsContext.Provider>
      </ChosenStatesContext.Provider>
      </ScopeContext.Provider>
      </TextScaleContext.Provider>
      </ThemeColorsContext.Provider>
    </PlatformContext.Provider>
  );
}
