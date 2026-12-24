// 右のパネル（デザイン）の判定。部品の種類ごとにどの見出しを出すか、幅・高さ・余白の値と欄の行き来。
// React に触れない（Node のテストで確かめる）。値の形は仕様の 12 節とスキーマの props に合わせる。

import { isObject, put, type Json, type JsonObject } from "./json.ts";

/** パネルの見出し。 */
export type Section = "content" | "layout" | "size" | "text" | "fill" | "corner" | "border" | "shadow";

/** 並べる枠（並べ方の見出しを出す）。 */
export const FRAMES = ["column", "row", "stack"] as const;
export type Frame = (typeof FRAMES)[number];

export function isFrame(type: string): type is Frame {
  return (FRAMES as readonly string[]).includes(type);
}

/** 文字の見出しを出す部品。 */
const TEXTUAL: ReadonlySet<string> = new Set(["text", "markdown", "html", "button", "textField", "toggle", "picker", "datePicker", "table"]);

/** 内容の欄 1 つ。kind は欄の形。 */
export interface ContentField {
  key: string;
  label: string;
  /**
   * text は打った文字列のまま、value は JSON として読む（配列・数。`${式}` は文字列のまま）。rows は入力欄の行数（1〜100 の整数か式）。
   * rich は何行も書ける欄に、太字・斜体・取り消し線・コード・リンクの記法を書くボタンを添える（押すと format を markdown にする。13.6 節）。
   * markdown はそれに、見出し・箇条書きのボタンを足す（13.7 節）。
   */
  kind: "text" | "icon" | "multiline" | "markdown" | "rich" | "number" | "rows" | "value" | "bool" | "color" | { options: ReadonlyArray<readonly [string, string]> };
  /** スキーマで必須（空にしても消さない）。 */
  required?: boolean;
  /** bool の欄で、書いていないときに入っているか（既定が true のもの・ほかの値で決まるもの）。無ければ切。 */
  on?: (props: JsonObject) => boolean;
  /** 埋め込み先の選び手で選べる値（写真の URL など。親が持つときだけ「選ぶ」を出す。embed.ts の PickKind）。 */
  pick?: "image" | "product" | "collection";
  /** 運営の人がふだん触らない、仕組みの欄（置き場所・見分けるキー・スクロールの様子など）。「くわしい設定」に畳む。 */
  advanced?: boolean;
  /** number の欄で、長さ（0〜10000・@space/…）でなく数の範囲を持つもの（スキーマの minimum・maximum・exclusiveMinimum・integer）。 */
  range?: NumberRange;
  /** ほかの値しだいで効く欄が、今効くか（Markdown のときだけの色など）。効かず、値も書いていなければ出さない。無ければいつも出す。 */
  shown?: (props: JsonObject) => boolean;
}

/** 文字を Markdown として読むか（式で決まるものは、読むことがあるとみなす）。 */
const readsMarkdown = (props: JsonObject): boolean => props.format === "markdown" || (typeof props.format === "string" && props.format.includes("${"));

/** bool の欄が入っているか（書いていなければ既定）。式などの読めない値は切。 */
export function isOn(field: ContentField, props: JsonObject): boolean {
  const value = props[field.key];
  return value === undefined || value === null ? field.on?.(props) === true : value === true;
}

/** 数の欄の範囲。min・max は端を含み、above は端を含まない下限。 */
export interface NumberRange {
  min?: number;
  above?: number;
  max?: number;
  integer?: boolean;
}

/** slider の min・max（-1e15〜1e15。負の数も書ける）。 */
const SLIDER_BOUND: NumberRange = { min: -1e15, max: 1e15 };
/** scrollThreshold（0〜100000）。 */
const SCROLL_THRESHOLD: NumberRange = { min: 0, max: 100000 };
/** list・grid の endThreshold・startThreshold（1〜100 の整数）。 */
const END_THRESHOLD: NumberRange = { min: 1, max: 100, integer: true };
/** grid の minColumnWidth（1 以上の長さ）。 */
const COLUMN_WIDTH: NumberRange = { min: 1, max: 10000 };

const CONTENT: Readonly<Record<string, readonly ContentField[]>> = {
  text: [
    { key: "text", label: "文字", kind: "rich" },
    { key: "format", label: "読み方", kind: { options: [["plain", "そのまま"], ["markdown", "Markdown（太字・リンクなど）"]] } },
    { key: "linkColor", label: "リンクの色", kind: "color", shown: readsMarkdown },
    { key: "codeBackground", label: "コードの背景", advanced: true, kind: "color", shown: readsMarkdown },
  ],
  markdown: [
    { key: "text", label: "Markdown の文字", kind: "markdown" },
    { key: "spacing", label: "段落の間隔", kind: "number" },
    { key: "linkColor", label: "リンクの色", kind: "color" },
    { key: "codeBackground", label: "コードの背景", kind: "color", advanced: true },
  ],
  html: [
    { key: "text", label: "HTML の文字", kind: "multiline" },
    { key: "spacing", label: "段落の間隔", kind: "number" },
    { key: "linkColor", label: "リンクの色", kind: "color" },
    { key: "codeBackground", label: "コードの背景", kind: "color", advanced: true },
  ],
  button: [
    { key: "title", label: "ラベル", kind: "text" },
    { key: "disabled", label: "押せなくする", kind: "bool" },
  ],
  image: [
    { key: "url", label: "画像の URL", kind: "text", required: true, pick: "image" },
    { key: "contentMode", label: "合わせ方", kind: { options: [["fit", "全体を入れる"], ["fill", "枠を埋める"]] } },
    { key: "alt", label: "写真の説明（読み上げに使う）", kind: "text" },
    { key: "zoomable", label: "ピンチで拡大できる", kind: "bool" },
  ],
  video: [
    { key: "url", label: "動画の URL", kind: "text", required: true },
    { key: "poster", label: "再生前の画像の URL", kind: "text", pick: "image" },
    { key: "autoplay", label: "見えたら自動で再生（音なし）", kind: "bool" },
    { key: "loop", label: "繰り返す", kind: "bool" },
    { key: "muted", label: "音を消す", kind: "bool", on: (props) => props.autoplay === true },
    { key: "controls", label: "再生の操作を出す", kind: "bool", on: () => true },
    { key: "contentMode", label: "合わせ方", kind: { options: [["fit", "全体を入れる"], ["fill", "枠を埋める"]] } },
    { key: "alt", label: "動画の説明（読み上げに使う）", kind: "text" },
  ],
  map: [
    { key: "latitude", label: "真ん中の緯度", kind: "number", range: { min: -90, max: 90 } },
    { key: "longitude", label: "真ん中の経度", kind: "number", range: { min: -180, max: 180 } },
    { key: "zoom", label: "縮尺（0〜20）", kind: "number", range: { min: 0, max: 20 } },
    { key: "interactive", label: "指で動かせる", kind: "bool", on: () => true },
    { key: "alt", label: "読み上げの説明", kind: "text" },
  ],
  icon: [
    // 組み込みの名前（home・search・heart.fill など）のほか、アプリが登録した名前も書けるので、選択肢にしない。
    { key: "name", label: "アイコン", kind: "icon", required: true },
    { key: "size", label: "大きさ", kind: "number" },
    { key: "color", label: "色", kind: "color" },
    { key: "alt", label: "アイコンの説明（読み上げに使う）", kind: "text" },
  ],
  textField: [
    { key: "placeholder", label: "空のときの文字", kind: "text" },
    { key: "bind", label: "入れた値の置き場所", kind: "text", required: true, advanced: true },
    {
      key: "keyboard",
      label: "キーボード",
      kind: { options: [["text", "ふつう"], ["email", "メール"], ["number", "数字"], ["decimal", "小数"], ["phone", "電話"], ["url", "URL"]] },
    },
    { key: "secure", label: "伏せ字にする", kind: "bool" },
    { key: "minRows", label: "はじめの高さ（行の数。空なら 1）", kind: "rows" },
    { key: "maxRows", label: "長い文のとき、何行まで広がるか（2 以上にすると改行できる）", kind: "rows" },
    {
      key: "submitLabel",
      label: "キーボードの決定ボタン",
      kind: { options: [["done", "完了"], ["next", "次へ"], ["send", "送信"], ["search", "検索"], ["go", "移動"]] },
    },
    // autocorrect は出さない（bool の入力は「指定なし」と false を分けられない。詳細で書く）。
    {
      key: "autocapitalize",
      advanced: true,
      label: "自動の大文字（空なら欄の種類で決める）",
      kind: { options: [["none", "しない"], ["words", "単語の頭"], ["sentences", "文の頭"], ["characters", "全部"]] },
    },
    { key: "disabled", label: "入力できなくする", kind: "bool" },
  ],
  toggle: [
    { key: "label", label: "ラベル", kind: "text" },
    { key: "bind", label: "オン・オフの置き場所", kind: "text", required: true, advanced: true },
    { key: "variant", label: "見た目", kind: { options: [["switch", "スイッチ"], ["checkbox", "チェックボックス"]] } },
    { key: "tint", label: "オンの色", kind: "color" },
    { key: "disabled", label: "切り替えられなくする", kind: "bool" },
  ],
  panel: [
    { key: "bind", label: "開いているかの置き場所（true の間だけ開く）", kind: "text", required: true, advanced: true },
    { key: "edge", label: "出てくる方向", kind: { options: [["bottom", "下（シート）"], ["start", "書き始め側（引き出し）"], ["end", "書き終わり側（引き出し）"]] } },
  ],
  picker: [
    { key: "placeholder", label: "選ぶ前の文字", kind: "text" },
    { key: "bind", label: "選んだ値の置き場所", kind: "text", required: true, advanced: true },
    { key: "disabled", label: "選べなくする", kind: "bool" },
  ],
  datePicker: [
    { key: "placeholder", label: "選ぶ前の文字", kind: "text" },
    { key: "bind", label: "選んだ日の置き場所", kind: "text", required: true, advanced: true },
    { key: "disabled", label: "選べなくする", kind: "bool" },
  ],
  calendar: [
    { key: "bind", label: "選んだ日の置き場所", kind: "text", required: true, advanced: true },
    { key: "range", label: "期間（始まり〜終わり）を選ぶ", kind: "bool" },
    { key: "weekStart", label: "週の始まり", kind: { options: [["sunday", "日曜"], ["monday", "月曜"]] } },
    { key: "locale", label: "月・曜日の言語", kind: { options: [["en", "英語"], ["ja", "日本語"], ["zh-Hant", "中国語（繁体字）"], ["zh-Hans", "中国語（簡体字）"], ["ko", "韓国語"]] } },
    { key: "tint", label: "選んだ日の色", kind: "color" },
    { key: "disabled", label: "選べなくする", kind: "bool" },
  ],
  slider: [
    { key: "bind", label: "選んだ値の置き場所", kind: "text", required: true, advanced: true },
    { key: "min", label: "最小", kind: "number", range: SLIDER_BOUND },
    { key: "max", label: "最大", kind: "number", range: SLIDER_BOUND },
    { key: "step", label: "いくつずつ動かすか（空ならなめらか）", kind: "number", range: { above: 0 } },
    { key: "range", label: "範囲（下限〜上限）を選ぶ", kind: "bool" },
    { key: "tint", label: "選んだ所の色", kind: "color" },
    { key: "disabled", label: "動かせなくする", kind: "bool" },
  ],
  divider: [
    { key: "thickness", label: "太さ", kind: "number" },
    { key: "color", label: "色", kind: "color" },
  ],
  progress: [
    { key: "value", label: "進み具合（0〜1。0.5 で半分。空なら、いつ終わるか分からないときの動き続ける形）", kind: "value" },
    { key: "shape", label: "形", kind: { options: [["bar", "バー"], ["circle", "円"]] } },
    { key: "color", label: "進んだ所の色", kind: "color" },
    { key: "trackColor", label: "残りの所の色", kind: "color" },
  ],
  skeleton: [
    { key: "shape", label: "形", kind: { options: [["text", "文字の行"], ["rect", "箱"], ["circle", "丸"]] } },
    { key: "lines", label: "行の数（文字の行のとき。1〜20）", kind: "number", range: { min: 1, max: 20, integer: true } },
    { key: "color", label: "色", kind: "color" },
  ],
  firstFit: [{ key: "axis", label: "どちら向きに収まるかを見る", kind: { options: [["horizontal", "横（幅）"], ["vertical", "縦（高さ）"]] } }],
  marquee: [
    { key: "speed", label: "速さ（1 秒に進む量。空なら 30）", kind: "number", range: { above: 0, max: 1000 } },
    { key: "direction", label: "流れる向き", kind: { options: [["start", "先頭へ（左へ）"], ["end", "末尾へ（右へ）"]] } },
    { key: "spacing", label: "間隔", kind: "number" },
    { key: "alignment", label: "中の物の縦のそろえ方", kind: { options: [["start", "上"], ["center", "中央"], ["end", "下"]] } },
  ],
  qrCode: [
    { key: "value", label: "QR コードに入れる文字や URL（空なら何も描かない）", kind: "text" },
    { key: "errorCorrection", label: "汚れても読める強さ（上げるほど模様が細かくなる）", kind: { options: [["low", "低（約 7%）"], ["medium", "中（約 15%）"], ["quartile", "やや高（約 25%）"], ["high", "高（約 30%）"]] } },
    { key: "color", label: "模様の色（空なら黒）", kind: "color" },
  ],
  barcode: [
    { key: "value", label: "バーコードに入れる番号（英数字と記号 80 文字まで。空なら何も描かない）", kind: "text" },
    { key: "format", label: "種類", kind: { options: [["code128", "Code 128"]] } },
    { key: "color", label: "線の色（空なら黒）", kind: "color" },
  ],
  table: [
    { key: "columns", label: "列の見出し（左から順に。例: [\"サイズ\", \"着丈\"]）", kind: "value", required: true },
    { key: "rows", label: "行（上から順に、1 行ずつ左からのセル。例: [[\"S\", 66], [\"M\", 69]]。色や ✓ を付けるセルは {\"text\": \"¥980\", \"color\": \"#D00\"}・{\"icon\": \"check\", \"alt\": \"あり\"}）", kind: "value" },
    { key: "header", label: "見出しの行を出す", kind: "bool", on: () => true },
    { key: "headerColor", label: "見出しの文字の色", kind: "color" },
    { key: "rowHeader", label: "左の列を見出しにする（太字にする）", kind: "bool" },
    { key: "frozenColumns", label: "横に収まらないとき、左から止めておく列の数（表が横にスクロールする。空なら止めずに折り返す）", kind: "number", range: { min: 0, max: 11, integer: true } },
    { key: "frozenBackground", label: "止めた列の後ろの色（空なら画面と同じ）", kind: "color" },
    { key: "striped", label: "1 行おきに塗る", kind: "bool" },
    { key: "gridLines", label: "区切りの線", kind: { options: [["rows", "行の間"], ["all", "行と列の間"], ["none", "引かない"]] } },
    { key: "headerBackground", label: "見出しの行の色", kind: "color" },
    { key: "stripeColor", label: "1 行おきに塗る色", kind: "color" },
    { key: "dividerColor", label: "線の色", kind: "color" },
    { key: "cellPadding", label: "セルの内側の余白（空なら横 12・縦 8）", kind: "number" },
    { key: "bind", label: "並べ替えの置き場所（列に \"sortable\": true を書くと、見出しを押して並べ替えられる）", kind: "text", advanced: true },
  ],
  chart: [
    { key: "variant", label: "グラフの形", kind: { options: [["bar", "棒"], ["line", "折れ線"], ["area", "面"], ["pie", "円"], ["donut", "ドーナツ"]] } },
    { key: "items", label: "項目（例: [{\"月\": \"1月\", \"売上\": 120}]。届いたデータの配列も使える）", kind: "value", required: true },
    { key: "label", label: "項目の名前を書いた所（例: 月）", kind: "text" },
    { key: "series", label: "グラフにする値（例: [{\"name\": \"売上\", \"value\": \"売上\"}]。\"variant\": \"line\" を足した値は棒の上に線で重ねる）", kind: "value", required: true },
    { key: "stacked", label: "積み上げる", kind: "bool" },
    { key: "gradient", label: "棒・面をグラデーションで塗る", kind: "bool" },
    { key: "curve", label: "線のつなぎ方", kind: { options: [["linear", "まっすぐ"], ["smooth", "なめらか"]] } },
    { key: "tooltip", label: "押すと値を吹き出しで出す", kind: "bool" },
    { key: "animate", label: "出たときに伸ばして描く", kind: "bool" },
    { key: "min", label: "縦の目盛りの下の端（空なら自動）", kind: "number", range: {}, advanced: true },
    { key: "max", label: "縦の目盛りの上の端（空なら自動）", kind: "number", range: {}, advanced: true },
    { key: "showLegend", label: "色の説明（凡例）を出す", kind: "bool", on: (props) => props.variant === "pie" || props.variant === "donut" || (Array.isArray(props.series) && props.series.length > 1) },
    { key: "showGrid", label: "目盛りの横線を出す", kind: "bool", on: () => true },
    { key: "valuePrefix", label: "数の前に付ける文字（例: ¥）", kind: "text" },
    { key: "valueSuffix", label: "数の後ろに付ける文字（例: 円・%）", kind: "text" },
    { key: "alt", label: "読み上げの説明（空なら数を読み上げる）", kind: "text" },
  ],
  confetti: [
    { key: "count", label: "紙の枚数（1〜300。空なら 100）", kind: "number", range: { min: 1, max: 300, integer: true } },
    { key: "origin", label: "出す所", kind: { options: [["bottom", "下から打ち上げる"], ["top", "上から降らせる"]] } },
    { key: "duration", label: "続く時間（ミリ秒。1000 で 1 秒。空なら 4000）", kind: "number", range: { min: 1000, max: 10000 } },
    { key: "delay", label: "舞い始めるまで待つ時間（ミリ秒。1000 で 1 秒）", kind: "number", range: { min: 0, max: 10000 } },
    { key: "seed", label: "舞い方の番号（同じなら同じ舞い方）", kind: "number", range: { min: 0, max: 4294967295, integer: true }, advanced: true },
    { key: "trigger", label: "変わると舞わせ直す値", kind: "value", advanced: true },
  ],
  spacer: [{ key: "minLength", label: "いちばん小さい長さ", kind: "number" }],
  scroll: [
    { key: "axis", label: "向き", kind: { options: [["vertical", "縦"], ["horizontal", "横"]] } },
    { key: "showsIndicators", label: "スクロールバーを出す", kind: "bool", on: () => true },
    { key: "alignment", label: "中の物のそろえ方（横に並べるなら縦の位置、縦に並べるなら横の位置）", kind: { options: [["start", "先頭（上・左）"], ["center", "中央"], ["end", "末尾（下・右）"]] } },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量（空なら 0）", kind: "number", range: SCROLL_THRESHOLD, advanced: true },
  ],
  list: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "行を見分けるキー", kind: "text", advanced: true },
    { key: "axis", label: "向き", kind: { options: [["vertical", "縦"], ["horizontal", "横"]] } },
    { key: "spacing", label: "間隔", kind: "number" },
    { key: "endThreshold", label: "末尾の何個前で続きを読むか", kind: "number", range: END_THRESHOLD, advanced: true },
    { key: "startThreshold", label: "先頭の何個前で前のページを読むか", kind: "number", range: END_THRESHOLD, advanced: true },
    { key: "anchor", label: "並べ始める端（縦だけ）", kind: { options: [["top", "上から"], ["bottom", "下から（チャット）"]] } },
    { key: "section", label: "見出しで区切る値（縦だけ）", kind: "text", advanced: true },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量（空なら 0）", kind: "number", range: SCROLL_THRESHOLD, advanced: true },
  ],
  grid: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "行を見分けるキー", kind: "text", advanced: true },
    { key: "columns", label: "列の数", kind: "number", range: { min: 1, max: 12, integer: true } },
    { key: "minColumnWidth", label: "1 列の最小の幅（書くと、広い端末で列が増える）", kind: "number", range: COLUMN_WIDTH },
    { key: "spacing", label: "間隔", kind: "number" },
    { key: "endThreshold", label: "末尾の何個前で続きを読むか", kind: "number", range: END_THRESHOLD, advanced: true },
    { key: "startThreshold", label: "先頭の何個前で前のページを読むか", kind: "number", range: END_THRESHOLD, advanced: true },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量（空なら 0）", kind: "number", range: SCROLL_THRESHOLD, advanced: true },
  ],
  pager: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "ページを見分けるキー", kind: "text", advanced: true },
    { key: "bind", label: "今のページの置き場所", kind: "text", advanced: true },
  ],
  swipeCards: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "カードを見分けるキー", kind: "text", advanced: true },
    { key: "bind", label: "払った枚数の置き場所", kind: "text", advanced: true },
    { key: "visibleCount", label: "重ねて見せる枚数（1〜5。空なら 3）", kind: "number", range: { min: 1, max: 5, integer: true } },
    { key: "threshold", label: "どこまで動かすと決まるか（幅の何割か。空なら 0.3）", kind: "number", range: { above: 0, max: 1 } },
    { key: "leftLabel", label: "読み上げの「左へ払う」の名前", kind: "text" },
    { key: "rightLabel", label: "読み上げの「右へ払う」の名前", kind: "text" },
  ],
};

/** その部品の内容の欄（無ければ空）。 */
export function contentFields(type: string): readonly ContentField[] {
  return Object.hasOwn(CONTENT, type) ? (CONTENT[type] as readonly ContentField[]) : [];
}

/** 今の props で出す欄（効かない欄は、値を書いてあるときだけ）。 */
export function shownFields(type: string, props: JsonObject): ContentField[] {
  return contentFields(type).filter((field) => field.shown === undefined || field.shown(props) || (Object.hasOwn(props, field.key) && props[field.key] !== null));
}

/** その部品で出す見出し（上から順）。 */
export function sectionsFor(type: string): Section[] {
  const out: Section[] = [];
  if (contentFields(type).length > 0) out.push("content");
  if (isFrame(type)) out.push("layout");
  out.push("size");
  if (TEXTUAL.has(type)) out.push("text");
  // 区切り・すき間・進み具合・スライダーは色と太さだけ（内容の欄）で足りる。
  if (type !== "divider" && type !== "spacer" && type !== "progress" && type !== "slider") out.push("fill", "corner", "border", "shadow");
  return out;
}

/** 値を書いていない（キーが無い・null）。 */
export function unset(value: Json | undefined): boolean {
  return value === undefined || value === null;
}

/** props の 1 キーを差し替えた写し（undefined はキーを消す）。キーの順は保ち、新しいキーは後ろに足す。 */
export function withProp(props: JsonObject, key: string, value: Json | undefined): JsonObject {
  const next: JsonObject = {};
  let placed = false;
  for (const [k, v] of Object.entries(props)) {
    if (k !== key) put(next, k, v);
    else if (value !== undefined) {
      put(next, k, value);
      placed = true;
    }
  }
  if (!placed && value !== undefined) put(next, key, value);
  return next;
}

/** 幅・高さの決め方。hug は中身に合わせる（書かない）、fill はいっぱい、fixed は数、other は式・トークンなど。 */
export type SizeMode = "hug" | "fill" | "fixed" | "other";

export function sizeModeOf(value: Json | undefined): SizeMode {
  if (unset(value)) return "hug";
  if (value === "fill") return "fill";
  if (typeof value === "number") return "fixed";
  return "other";
}

/** 決め方を変えたときの値。数にしたときは、前の数（無ければ fallback）を使う。 */
export function sizeValue(mode: SizeMode, current: Json | undefined, fallback: number): Json | undefined {
  if (mode === "hug") return undefined;
  if (mode === "fill") return "fill";
  if (mode === "fixed") return typeof current === "number" ? current : Math.round(fallback);
  return current;
}

/** 余白の欄の形。axes は左右・上下の 2 つ、sides は 4 辺、other は式・トークンなどで欄に分けられない。 */
export type PaddingParts =
  | { mode: "axes"; horizontal: Json | undefined; vertical: Json | undefined }
  | { mode: "sides"; top: Json | undefined; bottom: Json | undefined; start: Json | undefined; end: Json | undefined }
  | { mode: "other" };

const SIDE_KEYS = ["top", "bottom", "start", "end"] as const;
const PADDING_KEYS: ReadonlySet<string> = new Set(["top", "bottom", "start", "end", "horizontal", "vertical"]);

export function paddingParts(value: Json | undefined): PaddingParts {
  if (unset(value)) return { mode: "axes", horizontal: undefined, vertical: undefined };
  if (typeof value === "number" || (typeof value === "string" && value.startsWith("@"))) return { mode: "axes", horizontal: value, vertical: value };
  if (!isObject(value) || Object.keys(value).some((key) => !PADDING_KEYS.has(key))) return { mode: "other" };
  const get = (key: string): Json | undefined => (unset(value[key]) ? undefined : value[key]);
  if (SIDE_KEYS.some((key) => get(key) !== undefined)) {
    // 辺の指定が horizontal / vertical に勝つ（仕様の 12 節）。書いていない辺は、軸の指定から埋める。
    return { mode: "sides", top: get("top") ?? get("vertical"), bottom: get("bottom") ?? get("vertical"), start: get("start") ?? get("horizontal"), end: get("end") ?? get("horizontal") };
  }
  return { mode: "axes", horizontal: get("horizontal"), vertical: get("vertical") };
}

/** 欄から余白の値に戻す。なるべく短い形（4 辺同じなら数 1 つ）にする。何も無ければ undefined（書かない）。 */
export function paddingFrom(parts: PaddingParts, original: Json | undefined): Json | undefined {
  if (parts.mode === "other") return original;
  const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);
  if (parts.mode === "axes") {
    const { horizontal, vertical } = parts;
    if (horizontal === undefined && vertical === undefined) return undefined;
    if (same(horizontal, vertical)) return horizontal;
    const out: JsonObject = {};
    if (horizontal !== undefined) put(out, "horizontal", horizontal);
    if (vertical !== undefined) put(out, "vertical", vertical);
    return out;
  }
  const { top, bottom, start, end } = parts;
  if (top === undefined && bottom === undefined && start === undefined && end === undefined) return undefined;
  if (same(top, bottom) && same(start, end)) return paddingFrom({ mode: "axes", horizontal: start, vertical: top }, original);
  const out: JsonObject = {};
  for (const [key, value] of [["top", top], ["bottom", bottom], ["start", start], ["end", end]] as const) if (value !== undefined) put(out, key, value);
  return out;
}

/** 折り返しの並び（row の wrap）と、そのときだけ効くキー（13 節）。 */
export const WRAP_KEYS: readonly string[] = ["wrap", "lineSpacing", "minColumnWidth", "lineAlignment"];

/** 折り返しを切る（`on` が偽。そのときだけ効くキーも外す）・入れる。 */
export function withWrap(props: JsonObject, on: boolean): JsonObject {
  return on ? withProp(props, "wrap", true) : WRAP_KEYS.reduce((rest, key) => withProp(rest, key, undefined), props);
}

/** 1 列の最小の幅を変える。書くと行の寄せ方は効かないので外す（同じ幅の列が行を埋める）。 */
export function withMinColumn(props: JsonObject, value: Json | undefined): JsonObject {
  const next = withProp(props, "minColumnWidth", value);
  return value === undefined ? next : withProp(next, "lineAlignment", undefined);
}

/**
 * 並べる枠の種類を変える。row ⇄ column は揃え・間隔をそのまま使う。
 * 重ねる（stack）との間は、形の違う揃え（名前）と、重ねるに無い間隔を外す（`${式}` の揃えはどちらでも書けるので残す）。
 */
export function switchFrame(node: JsonObject & { type: string }, type: Frame): JsonObject {
  const next: JsonObject = {};
  const crossing = (node.type === "stack") !== (type === "stack");
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") put(next, key, type);
    else if (key === "props" && isObject(value)) {
      // 折り返し（wrap と、その中の決めごと）は横に並べる（row）だけのもの（13 節）。
      const linear = type === "row" ? value : withWrap(value, false);
      if (!crossing) put(next, key, linear);
      else {
        const keep = isExpression(linear.alignment);
        put(next, key, withProp(keep ? linear : withProp(linear, "alignment", undefined), "spacing", type === "stack" ? undefined : linear.spacing));
      }
    } else put(next, key, value);
  }
  return next;
}

/** `${式}` の文字列か。 */
export function isExpression(value: Json | undefined): boolean {
  return typeof value === "string" && value.includes("${");
}

/**
 * 長さの欄に書ける値か（0〜10000 の数・テーマの @space/名前・@radius/名前・式。スキーマの lengthValue）。
 * 打ちかけの「@」「@space/」や、打ち間違いの「@color/…」は手元に持ったまま書かない。
 */
export function isLength(value: Json | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= 10000;
  return typeof value === "string" && (/^@(?:space|radius)\/[\s\S]+/.test(value) || isExpression(value));
}

/** 1 列の最小の幅（minColumnWidth）の欄に書ける値か（1 以上の長さ）。 */
export function isColumnWidth(value: Json | undefined): boolean {
  return isLength(value) && (typeof value !== "number" || value >= 1);
}

/** 範囲の中の数か、式か。 */
export function inRange(range: NumberRange, value: Json | undefined): boolean {
  if (typeof value !== "number") return isExpression(value);
  if (!Number.isFinite(value)) return false;
  if (range.integer === true && !Number.isInteger(value)) return false;
  if (range.min !== undefined && value < range.min) return false;
  if (range.above !== undefined && value <= range.above) return false;
  return range.max === undefined || value <= range.max;
}

/** 数の内容の欄の門番。範囲を持つ欄はその範囲、持たない欄は長さ（isLength）。 */
export function numberGate(field: ContentField): (value: Json | undefined) => boolean {
  const range = field.range;
  return range === undefined ? isLength : (value) => inRange(range, value);
}

/** 色の欄に書ける値か（#RGB・#RGBA・#RRGGBB・#RRGGBBAA・@color/名前・式。スキーマの colorValue）。打ちかけの「#2E」などは手元に持ったまま書かない。 */
export function isColor(value: Json | undefined): boolean {
  if (typeof value !== "string") return false;
  return /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value) || /^@color\/[\s\S]+/.test(value) || isExpression(value);
}

/** 余白の 4 辺を左右・上下にまとめられるか（まとめても値が変わらない）。 */
export function canMergeSides(parts: PaddingParts): boolean {
  if (parts.mode !== "sides") return true;
  return JSON.stringify(parts.top) === JSON.stringify(parts.bottom) && JSON.stringify(parts.start) === JSON.stringify(parts.end);
}

/** 色の選び器で選んだ #RRGGBB に、元の値の透明度（#RRGGBBAA・#RGBA の AA）を付け直す。 */
export function keepAlpha(picked: string, original: Json | undefined): string {
  const color = picked.toUpperCase();
  if (typeof original !== "string" || !/^#[0-9A-Fa-f]+$/.test(original)) return color;
  const hex = original.slice(1);
  if (hex.length === 8) return color + hex.slice(6).toUpperCase();
  if (hex.length === 4) return color + (hex.slice(3) + hex.slice(3)).toUpperCase();
  return color;
}

/** 重ねる枠の揃え（3×3 の格子の順。左上から右へ）。 */
export const STACK_ALIGNMENTS = ["topStart", "top", "topEnd", "start", "center", "end", "bottomStart", "bottom", "bottomEnd"] as const;
/** 縦・横に並べる枠の揃え。 */
export const LINEAR_ALIGNMENTS = ["start", "center", "end"] as const;

/** 太さの名前（スキーマの順）と、パネルに出す呼び名。 */
export const FONT_WEIGHTS: ReadonlyArray<readonly [string, string]> = [
  ["ultraLight", "極細"],
  ["thin", "細"],
  ["light", "やや細"],
  ["regular", "標準"],
  ["medium", "中"],
  ["semibold", "中太"],
  ["bold", "太字"],
  ["heavy", "極太"],
  ["black", "最太"],
];

/** 色の欄の見本に使える 16 進（#RRGGBB）。読めなければ null（見本は斜線にする）。 */
export function swatchOf(value: Json | undefined): string | null {
  if (typeof value !== "string" || !/^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value)) return null;
  const hex = value.slice(1);
  if (hex.length <= 4) return `#${[...hex.slice(0, 3)].map((c) => c + c).join("")}`.toUpperCase();
  return `#${hex.slice(0, 6)}`.toUpperCase();
}
