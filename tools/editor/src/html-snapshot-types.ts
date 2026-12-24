// HTML の取り込みの入り口と出口の型（ブラウザが描いた箱の木・警告・結果）。html-import.ts が使い、html-import.ts から読み直せるようにする。
import type { JsonObject } from "./json.ts";

/** html-snapshot.ts が読む計算済みのスタイルの名前（CSS のプロパティ名）。 */
export const SNAPSHOT_STYLES = [
  "display", "position", "visibility", "opacity",
  "flex-direction", "flex-wrap", "justify-content", "align-items", "row-gap", "column-gap",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "background-color", "background-image", "background-size", "background-clip", "z-index",
  "color", "-webkit-text-fill-color", "font-family", "font-size", "font-weight", "font-style", "text-align", "text-decoration-line", "line-height", "letter-spacing", "list-style-type", "-webkit-line-clamp", "text-overflow",
  "box-shadow", "text-shadow", "filter", "backdrop-filter", "transform", "animation-name", "transition-duration",
  "overflow-x", "overflow-y", "object-fit", "order", "flex-grow", "white-space", "grid-template-columns", "grid-template-rows", "min-width", "min-height", "max-width", "max-height",
] as const;

export type SnapshotStyle = Partial<Record<(typeof SNAPSHOT_STYLES)[number], string>>;

/**
 * ブラウザが描いた要素 1 つ。位置はページの左上から（CSS の px）。
 * - `text`: 中身が文字だけ（インラインの要素を含む）の要素。`text` に見えている文字（innerText）。
 * - `#text`: ブロックの間に直に書かれた文字のかたまり。
 * - そのほか: 子を並べる要素、または画像などの置き換え要素（`tag` で分ける）。
 */
export interface SnapshotBox {
  tag: string;
  /** レイヤー名・警告の場所に使う短い名前（`section.hero` など）。 */
  name: string;
  kind: "element" | "text" | "#text";
  x: number;
  y: number;
  width: number;
  height: number;
  style: SnapshotStyle;
  text?: string;
  /**
   * 文字（`text`・`#text`）を描いた幅（行の箱の左端から右端まで、CSS の px）。要素の幅（width）は文字より広いことがあり、
   * 中身なりに縮んだ札か幅を決めた札かを見分けるのに使う。前の読み取りには無い。
   */
  textWidth?: number;
  /** チェックボックスだけ：取り込みの前処理（html-checkbox.ts）が結んだ、箱のすぐ後ろの見出しの文字の箱。 */
  checkboxLabel?: SnapshotBox;
  /**
   * CSS に書いた幅の決め方（描いた幅からは見分けられないもの）。`width` は、px で決めた幅（fixed）か割合の幅（ratio）。flex の横並びの子は
   * flex-basis があればそれで見る。`centerLimit` は、左右の margin が auto（親の真ん中に置く）の箱の max-width（px。余白・枠線を含む）。
   * `minColumn` は 1 列の最小の幅（px）で、grid なら repeat(auto-fit・auto-fill, minmax(…)) の下限、折り返す flex の伸びる子なら flex-basis
   * （余白・枠線を含む）。`columnsAt` は、もっと広い画面での grid の列の数（`width` は、メディアクエリで列の数が変わりうる画面の幅）。前の読み取り・読めないブラウザには無い。
   */
  written?: { width?: "fixed" | "ratio"; centerLimit?: number; minColumn?: number; columnsAt?: Array<{ width: number; count: number }> };
  /** 画像の URL（img の currentSrc・src・遅れて読む data-src）。 */
  src?: string;
  /** インラインの svg を、それだけで描ける文字列にしたもの（大きすぎれば無い）。 */
  svg?: string;
  /**
   * 文字も子も無い要素が疑似要素・mask で見せるアイコンの絵（src は URL か data:、tint は mask を塗る色）。
   * 疑似要素が要素より小さく描かれていれば、その大きさ（width・height。要素の真ん中に置く）。
   */
  icon?: { src: string; tint?: string; width?: number; height?: number };
  alt?: string;
  /** a 要素のリンク先（この要素か、文字がまるごと入った a）。 */
  href?: string;
  /**
   * a 要素の読み上げの名前（aria-label・title、無ければ見えない文字も含めた中の文字。200 文字まで）。取り込みが、押せるノードに
   * 見える文字も alt も無いときだけ accessibilityLabel に写す。
   */
  label?: string;
  /** 文字の中に、まわりと違う見た目の部分（太字・色・リンクなど）があるか。 */
  mixed?: boolean;
  /** 文字の中のリンクの数（文字がまるごと 1 つのリンクのときは数えない）。 */
  inlineLinks?: number;
  /** 文字の部分ごとの見た目（mixed か inlineLinks のときだけ）。値は計算済みのスタイル。 */
  runs?: SnapshotRun[];
  /** details 要素。子は [summary, 中身の枠]。開いていたか閉じていたか。 */
  details?: "open" | "closed";
  /** タブ（role="tab"）の組の番号・組の中の番号・選ばれているか。 */
  tab?: { group: number; index: number; selected: boolean };
  /** タブで切り替える板（role="tabpanel"）の組の番号・組の中の番号。選ばれていない板も出して読んでいる。 */
  panel?: { group: number; index: number };
  /** カウントダウンの締め切り（エポックからの ms）。data 属性・time の datetime の、時差の付いた日時かエポックの数。 */
  deadline?: number;
  /** body だけ: ページを読んだ時刻（エポックからの ms）。カウントダウンの数字を締め切りと突き合わせる。 */
  capturedAt?: number;
  /** body だけ: 相対の URL（画像・動画・リンク）を解く基準のページの URL（http・https。分からなければ無い）。 */
  baseUrl?: string;
  /** body だけ: 描いたときの窓の幅・高さ（fixed の要素を置く基準）。 */
  viewportWidth?: number;
  viewportHeight?: number;
  /** video 要素のポスター（poster）と、再生の属性（autoplay・loop・muted・controls・playsinline。あれば "true"）。url は src。 */
  media?: Record<string, string>;
  /** 入力欄（input・textarea）の属性。選択欄（select）は type が "select"、value が選んでいる選択肢の value。 */
  field?: Record<string, string>;
  /** 選択欄（select）の選択肢（value と見えている文字。1,000 個まで）。 */
  choices?: Array<{ value: string; label: string }>;
  children: SnapshotBox[];
}

/** 文字の部分 1 つ。`text` が "\n" の部分は改行（見た目を持たない）。 */
export interface SnapshotRun {
  text: string;
  fontWeight?: string;
  color?: string;
  fontStyle?: string;
  fontSize?: string;
  decoration?: string;
  /** 部分の後ろの塗り（まわりの要素より内側の、いちばん内側の背景）。 */
  background?: string;
  href?: string;
}

export interface HtmlImportWarning {
  path: string;
  message: string;
}

export interface HtmlImportResult {
  document: JsonObject;
  warnings: HtmlImportWarning[];
}

/**
 * 同じ場所・同じ中身の警告を 1 つにまとめ、数を添える（表のセルごとに同じ警告が並ばないように）。順は最初に出た順。
 */
export function mergeWarnings(warnings: readonly HtmlImportWarning[]): HtmlImportWarning[] {
  const counts = new Map<string, { warning: HtmlImportWarning; count: number }>();
  for (const w of warnings) {
    const key = JSON.stringify([w.path, w.message]);
    const seen = counts.get(key);
    if (seen === undefined) counts.set(key, { warning: w, count: 1 });
    else seen.count++;
  }
  return [...counts.values()].map(({ warning, count }) => (count === 1 ? warning : { path: warning.path, message: `${warning.message}（${count} か所）` }));
}
