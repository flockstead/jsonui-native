// エディタが知っているコンポーネントの一覧。スキーマ（schema/sdui.schema.json）の組み込みに合わせる。
// React に触れない（判定・テストからも読む）。

import { matchesQuery, matchRank, searchWords } from "./part-words.ts";

/** 組み込みのコンポーネントの type（仕様の 13・14 節）。 */
export const BUILTIN_TYPES = [
  "text",
  "markdown",
  "html",
  "image",
  "video",
  "map",
  "icon",
  "button",
  "column",
  "row",
  "stack",
  "firstFit",
  "spacer",
  "scroll",
  "divider",
  "progress",
  "skeleton",
  "marquee",
  "panel",
  "confetti",
  "qrCode",
  "barcode",
  "table",
  "chart",
  "textField",
  "toggle",
  "picker",
  "datePicker",
  "calendar",
  "slider",
  "list",
  "grid",
  "pager",
  "swipeCards",
  "async",
] as const;

export type BuiltinType = (typeof BUILTIN_TYPES)[number];

const builtinSet: ReadonlySet<string> = new Set(BUILTIN_TYPES);

export function isBuiltin(type: string): type is BuiltinType {
  return builtinSet.has(type);
}

/**
 * アプリのカスタムコンポーネントか（組み込みでも、画面の部品の使い方 `@component/…` でもない type）。
 * 部品の使い方は子も onTap も持てない（仕様 1.6 節。書けるのは type・args・id・visible など）ので、ここに入れない。
 */
export function isAppComponent(type: string): boolean {
  return !isBuiltin(type) && !type.startsWith("@component/");
}

/** ノードを 1 つ値に持つスロット（list の template など）。 */
export const NODE_SLOTS: Readonly<Partial<Record<BuiltinType, readonly string[]>>> = {
  list: ["template", "empty", "sectionHeader", "header", "footer"],
  grid: ["template", "empty", "header", "footer"],
  pager: ["template", "empty"],
  swipeCards: ["template", "empty", "leftOverlay", "rightOverlay"],
  async: ["content", "loading", "error"],
};

/** どのコンポーネントにも書けるスタイル（仕様の 12 節）。 */
export const STYLE_PROPS = [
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
  "ignoresSafeArea",
  "backgroundIgnoresSafeArea",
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
] as const;

/** コンポーネントごとの props（スタイル以外）。編集欄の並びに使う。 */
export const COMPONENT_PROPS: Readonly<Record<BuiltinType, readonly string[]>> = {
  text: ["text"],
  markdown: ["text", "spacing", "linkColor", "codeBackground"],
  html: ["text", "spacing", "linkColor", "codeBackground"],
  image: ["url", "contentMode", "alt", "zoomable"],
  video: ["url", "poster", "autoplay", "loop", "muted", "controls", "contentMode", "alt"],
  map: ["latitude", "longitude", "zoom", "pins", "interactive", "alt"],
  icon: ["name", "size", "color", "alt"],
  button: ["title", "disabled"],
  column: ["spacing", "alignment"],
  row: ["spacing", "alignment"],
  stack: ["alignment"],
  firstFit: ["axis"],
  spacer: ["minLength"],
  scroll: ["axis", "showsIndicators", "alignment", "scrollState", "scrollThreshold"],
  divider: ["thickness", "color"],
  progress: ["value", "shape", "color", "trackColor"],
  skeleton: ["shape", "lines", "color"],
  marquee: ["speed", "direction", "spacing", "alignment"],
  panel: ["bind", "edge"],
  qrCode: ["value", "errorCorrection", "color"],
  barcode: ["value", "format", "color"],
  table: ["columns", "rows", "header", "headerColor", "rowHeader", "frozenColumns", "frozenBackground", "striped", "gridLines", "headerBackground", "stripeColor", "dividerColor", "cellPadding", "bind"],
  chart: ["variant", "items", "label", "series", "stacked", "min", "max", "showLegend", "showGrid", "valuePrefix", "valueSuffix", "alt", "gradient", "curve", "tooltip", "animate"],
  confetti: ["count", "colors", "origin", "duration", "delay", "seed", "trigger"],
  textField: ["bind", "placeholder", "keyboard", "contentType", "secure", "maxLength", "disabled", "minRows", "maxRows", "submitLabel", "autocorrect", "autocapitalize"],
  toggle: ["bind", "label", "variant", "disabled", "tint"],
  picker: ["bind", "options", "placeholder", "disabled"],
  datePicker: ["bind", "placeholder", "min", "max", "disabled"],
  calendar: ["bind", "range", "min", "max", "disabledDates", "labels", "weekStart", "locale", "today", "disabled", "tint"],
  slider: ["bind", "min", "max", "step", "range", "disabled", "tint"],
  list: ["items", "key", "axis", "anchor", "spacing", "endThreshold", "startThreshold", "section", "scrollState", "scrollThreshold", "reorder"],
  grid: ["items", "key", "columns", "minColumnWidth", "spacing", "endThreshold", "startThreshold", "scrollState", "scrollThreshold"],
  pager: ["items", "key", "bind", "showsIndicator", "indicatorColor", "indicatorActiveColor"],
  swipeCards: ["items", "key", "bind", "visibleCount", "threshold", "leftLabel", "rightLabel"],
  async: [],
};

/** 部品の一覧（左の「部品」タブ）に出す 1 つ。 */
export interface PartInfo {
  type: BuiltinType;
  /** 一覧に出す名前。 */
  label: string;
  /** 一覧・レイヤーの木に出す小さな印（1〜2 文字）。 */
  icon: string;
  /** 短い説明（探すときにも見る）。 */
  description: string;
}

/** 部品の一覧の並び。見出しごとにまとめる。 */
export const PART_GROUPS: ReadonlyArray<{ title: string; parts: readonly PartInfo[] }> = [
  {
    title: "よく使う",
    parts: [
      { type: "text", label: "テキスト", icon: "T", description: "文字を出す" },
      { type: "markdown", label: "Markdown", icon: "M↓", description: "見出し・箇条書きのある長い文（チャットの回答など）" },
      { type: "html", label: "HTML", icon: "<>", description: "店の管理画面などで書いた HTML の文を出す（商品の説明・お知らせなど）" },
      { type: "button", label: "ボタン", icon: "▭", description: "タップすると動く（ほかの画面を開く・送るなど）" },
      { type: "image", label: "画像", icon: "▨", description: "写真や絵を出す" },
      { type: "video", label: "動画", icon: "▶", description: "動画を流す（見えたら自動で再生もできる。同時に流れるのは 1 本だけ）" },
      { type: "qrCode", label: "QR コード", icon: "⌗", description: "文字や URL を QR コードにして出す（チケット・会員証など。明るい背景と余白を付ける）" },
      { type: "barcode", label: "バーコード", icon: "┃", description: "英数字を横に並ぶ線のバーコードにして出す（会員証・引換券など。明るい背景と余白を付ける）" },
      { type: "table", label: "表", icon: "⊟", description: "行と列のある表を出す（サイズ表・仕様・料金の比べなど。読み込んだ数や文字からも作れる）" },
      { type: "chart", label: "グラフ", icon: "📊", description: "数の並びを棒・折れ線・面・円のグラフで出す（売上の推移・アンケートの割合など。読み込んだ数や文字からも作れる）" },
      { type: "map", label: "地図", icon: "⌖", description: "真ん中と縮尺で地図を出し、ピンを立てる（ピンをタップしたときの動きも決められる）" },
      { type: "icon", label: "アイコン", icon: "★", description: "名前で選ぶ標準の絵（ホーム・検索・ハートなど）" },
      { type: "textField", label: "入力欄", icon: "⌨", description: "文字を打ってもらう" },
    ],
  },
  {
    title: "すき間・区切り",
    parts: [
      { type: "spacer", label: "すき間", icon: "↔", description: "空いた所を埋めて押し広げる" },
      { type: "divider", label: "区切り線", icon: "―", description: "細い線で区切る" },
      { type: "progress", label: "進み具合", icon: "◔", description: "バーか円で進み具合（0〜1）を出す" },
      { type: "confetti", label: "紙吹雪", icon: "✦", description: "重ねた物の上に、紙吹雪を一度だけ舞わせる（重ねる枠の中に置く。幅・高さは親いっぱい）" },
    ],
  },
  {
    title: "入力",
    parts: [
      { type: "toggle", label: "スイッチ", icon: "◐", description: "オン・オフ" },
      { type: "picker", label: "選択肢", icon: "▾", description: "いくつかから 1 つ選ぶ" },
      { type: "datePicker", label: "日付", icon: "▦", description: "日付を選ぶ" },
      { type: "calendar", label: "カレンダー", icon: "▥", description: "月の升目をその場に出して、日か期間（始まり〜終わり）を選ぶ。日ごとに料金などの小さな文字も出せる" },
      { type: "slider", label: "スライダー", icon: "⊶", description: "数や範囲（下限〜上限）を動かして選ぶ" },
    ],
  },
  {
    title: "くり返して並べる",
    parts: [
      { type: "list", label: "リスト", icon: "≣", description: "同じ形を、書いた数だけ縦か横に並べる（読み込んだ商品なども並べられる）" },
      { type: "grid", label: "グリッド", icon: "⊞", description: "写真と文字などの同じ形を、升目に並べる（読み込んだ商品なども並べられる）" },
      { type: "pager", label: "ページ送り", icon: "⇆", description: "写真などを横にめくって 1 枚ずつ見せる" },
      { type: "swipeCards", label: "払って選ぶカード", icon: "♡", description: "重ねたカードを左右に払って 1 枚ずつ選ぶ" },
    ],
  },
  {
    // Figma と同じく、並べ方は部品を置いてから「選んで Shift+A で包む」のが基本。ここは空の枠から始めたいとき用。
    title: "枠（ふつうは部品を選んで Shift+A で包む）",
    parts: [
      { type: "column", label: "縦に並べる", icon: "☰", description: "中の部品を上から下へ" },
      { type: "row", label: "横に並べる", icon: "⫼", description: "中の部品を左から右へ" },
      { type: "stack", label: "重ねる", icon: "❐", description: "中の部品を同じ場所に重ねる" },
      { type: "firstFit", label: "入るほうを出す", icon: "⇥", description: "中の部品を上から順に見て、幅に入る最初の 1 つだけを出す（入ればタブを等分、入らなければ横に流す、など）" },
      { type: "scroll", label: "スクロール", icon: "⇕", description: "はみ出す分をスクロールで見せる" },
      { type: "marquee", label: "流れる帯", icon: "⇠", description: "中の部品を横に流し続ける（お知らせ・キャンペーンの帯）" },
    ],
  },
  {
    // 置いただけでは動かず、読み込む中身や開け閉めの動きを付けて使うもの。
    title: "仕組みを付けて使うもの（開発者向け）",
    parts: [
      { type: "async", label: "読み込み", icon: "↻", description: "読み込み中・失敗・中身を出し分ける" },
      { type: "skeleton", label: "読み込み中の形", icon: "▤", description: "読み込み中に、出来上がりの形をなぞった灰色の帯・箱・丸を出す（「読み込み」の読み込み中の所に置く）" },
      { type: "panel", label: "パネル", icon: "▁", description: "画面の上に重ねて出す、下から出るシート・横から出る引き出し（タップしたときの動きで開け閉めする）" },
    ],
  },
];

const partByType: ReadonlyMap<string, PartInfo> = new Map(PART_GROUPS.flatMap((group) => group.parts.map((part) => [part.type, part] as const)));

/** 部品の一覧の情報。アプリのカスタムコンポーネントなど、一覧に無い type は null。 */
export function partInfo(type: string): PartInfo | null {
  return partByType.get(type) ?? null;
}

/** 名前を見ても何をするのか分かりにくい部品。選んだときに、右の欄に説明を添える。 */
const EXPLAINED: ReadonlySet<string> = new Set(["firstFit", "async", "skeleton", "panel", "spacer", "scroll", "marquee", "confetti", "swipeCards"]);

/** 右の欄に添える部品の説明。名前で分かる部品は null。 */
export function partNote(type: string): string | null {
  return EXPLAINED.has(type) ? (partInfo(type)?.description ?? null) : null;
}

/** 部品を探す（名前・type・説明・ほかの言い方に、打った言葉がすべて含まれるもの）。 */
export function searchParts(query: string): PartInfo[] {
  return PART_GROUPS.flatMap((group) => group.parts).filter((part) => matchesQuery(`${part.label} ${part.type} ${part.description} ${searchWords("part", part.type)}`, query)).sort((a, b) => matchRank(a.label, query) - matchRank(b.label, query));
}
