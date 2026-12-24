// このファイルは schema/tools/gen_types.py が schema/sdui.schema.json から作る。手で書き換えない。
// サーバで画面の JSON を組み立てるときの型（仕様 17 節・#20 の試作）。

/** 評価してから読む ${式} を含む文字列。 */
export type SduiExpression = `${string}\${${string}`;

/** イベントのキー（on の後）の先頭に書ける文字。ASCII の大文字だけ（仕様 1.1 節）。 */
export type SduiUpperLetter =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W"
  | "X"
  | "Y"
  | "Z";

/**
 * アプリが登録したカスタムコンポーネント。`declare module` で足す（キーは何でもよく、値がノードの型）。
 *
 * ```ts
 * declare module "./sdui" {
 *   interface SduiAppNodes {
 *     productCard: SduiNodeBase & { type: "productCard"; props?: { productId: string } };
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface SduiAppNodes {}
export type SduiAppNode = SduiAppNodes[keyof SduiAppNodes];

/** アプリが処理する、組み込みでないアクションの type（`custom` で書けないもの）。足し方は SduiAppNodes と同じ。 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface SduiAppActions {}
export type SduiAppAction = SduiAppActions[keyof SduiAppActions];

export interface SduiDocument {
  /** スキーマの版。省略時は 1。読めない新しい版は報告して、読める範囲で読む。 */
  version?: number;
  /** 画面 State の初期値。setState で書き換える。 */
  state?: {
    [key: string]: unknown;
  } | null;
  data?: SduiDataSources;
  /** 名前付きアクション。call アクションで呼ぶ。 */
  actions?: {
    [key: string]: SduiActionList;
  } | null;
  navigation?: SduiNavigation;
  /** 画面の中で使い回す部品（仕様 1.6 節）。名前 → 定義。ノードの type に "@component/名前" と書いて使う。 */
  components?: {
    [key: string]: SduiComponentDefinition;
  } | null;
  body: SduiNode;
}

/** 画面のタイトルとナビゲーションバー（仕様の 1.4 節）。描くのはアプリのナビゲーションで、各プラットフォームの標準のバーになる。 */
export type SduiNavigation = {
  /** 画面のタイトル。${式} を書ける。null・省略はタイトル無し。 */
  title?: string | number | boolean | null;
  /** バーを出すか。visible（既定）か hidden。 */
  bar?: ("visible" | "hidden") | null;
  /** 戻るボタンを出すか。auto（既定。戻れる画面があれば出す）か hidden。押すと back アクションと同じ。 */
  back?: ("auto" | "hidden") | null;
  /** バーの背景の出し方。automatic（既定。OS・アプリの既定）・standard（いつも背景を付ける）・transparent（いつも透かす）・scrollEdge（スクロールの先頭では透かし、下がると背景を付ける）。画像をバーの下まで敷く画面で使う（style の ignoresSafeArea）。 */
  barStyle?: ("automatic" | "standard" | "transparent" | "scrollEdge") | null;
  /** タイトルの出し方。inline（既定。バーの中の小さなタイトル）・large（バーの下に大きなタイトルを出し、中身を上へスクロールするとバーの中の小さなタイトルに縮む。iOS は large title、Android は Material 3 の LargeTopAppBar）。 */
  titleDisplay?: ("inline" | "large") | null;
  /** この画面を出している間の見た目。system（既定。テーマ・骨格・端末に従う）・light・dark。中の既定の色・テーマの色・バー・タブのバー・状態バーの文字をこの見た目にする。黒い背景の 1 画面だけを暗くするときなどに使う。 */
  appearance?: ("system" | "light" | "dark") | null;
  /** 題の代わりにバーの真ん中に出す画像（ブランドのロゴなど。仕様 1.4 節）。高さはバーに収め、バーの高さは変えない。title は読み上げと、画像を出せないときの文字に使う。書くと titleDisplay は inline になる。 */
  titleImage?: {
    /** 画像の URL。${式} を書ける。空文字・null になったら title の文字を出す。 */
    url: string;
    /** 画像の幅 ÷ 高さ。 */
    aspectRatio: number;
  } | null;
  /** バーの左側のボタン（戻る・閉じるボタンがあれば、その右に並べる）。形は actions と同じで、id は actions と合わせて一意にする。 */
  leadingActions?: SduiNavigationAction[] | null;
  /** バーの右側のボタン。id が同じものは先のものを使う。 */
  actions?: SduiNavigationAction[] | null;
  /** バーの検索欄（仕様 1.4 節）。タイトルの下にいつも出す（iOS は searchable、Android は Material 3 の検索欄）。入力は textField と同じく bind に書き、その後で onChange を実行する。 */
  search?: SduiNavigationSearch | null;
} | null;

export interface SduiNavigationSearch {
  /** 入力を書く state の下のパス（state. を書かない）。${式} は書けない。 */
  bind: SduiStatePath;
  /** 空のときに出す文字。${式} を書ける。省略・null は無し。 */
  placeholder?: string | number | boolean | null;
  /** 入力のたびに（bind に書いた後で）実行する。debounceMs・concurrency は 10 節のとおり。 */
  onChange?: SduiActionList;
  /** キーボードの確定キー（検索）で実行する。 */
  onSubmit?: SduiActionList;
  /** 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にしてキーボードを下げた後に実行する。 */
  onCancel?: SduiActionList;
}

export interface SduiNavigationAction {
  /** 同じ画面の中で一意の名前。 */
  id: string;
  /** ボタンの文字。アイコンで描くときは読み上げに使う。${式} を書ける。 */
  label: string | number | boolean;
  /** アイコンの名前（share・heart.fill。schema/icons.json）。無ければ文字で描く。${式} を書ける。 */
  icon?: string | SduiUnset;
  /** バッジ（タブの badge と同じ）。1 以上の整数は数字（99 を超えたら 99+）、文字列はそのまま、true は印だけ。null・false・空文字・1 未満は出さない。${式} を書ける。 */
  badge?: string | number | boolean | null;
  onTap?: SduiActionList;
}

/** UI のノード。on で始まり 3 文字目が大文字のキーはイベント、ノードを値に持つその他のキーはスロット（async の content など）。 */
export interface SduiNodeBase {
  id?: string | null;
  children?: SduiNode[] | null;
  /** 表示するか。bool か ${式}。 */
  visible?: unknown;
  /** 縦の scroll のすぐ中の子に書くと、スクロールしても上端に貼り付く（次の貼り付く子が来ると押し出される）。bool か ${式}。読み方は visible と同じ。 */
  sticky?: unknown;
  transition?: SduiTransitionValue;
  /** 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（仕様 1.1 節「出現の動き」）。書き方は transition と同じ。どのノードにも書ける。縦・横それぞれで枠の 2 割（窓より大きい枠は窓の 2 割）が見えたら動く。同じ画面では一度動いたら繰り返さない。視差効果を減らす設定では動かさない。null は動かさない。 */
  appear?: SduiTransitionValue;
  /** 締め切りの時刻（仕様 1.1 節「締め切りのイベント」）。env.now がこの時刻に届くと onExpire を 1 度だけ走らせる。ミリ秒の数か、時差付きの日時の文字列か ${式}。onExpire が無ければ何もしない。 */
  expiresAt?: number | string | null;
  data?: SduiDataSources;
  /** 押すと開くメニュー（仕様 13 節）。button・icon だけに書ける。項目のあるメニューを持つノードの onTap・onLongPress は走らない。 */
  menu?: SduiMenuItem[] | null;
  /** 一覧の行を横に払うと出すボタン（仕様 14.1 節）。縦の list の template のルートだけで効く。 */
  swipeActions?: SduiSwipeActions;
  /** スクロールの位置に合わせて見た目を毎フレーム変える（仕様 13.9 節）。自分でスクロールする縦の scroll のすぐ中の子だけで効く。 */
  scrollEffect?: SduiScrollEffect;
  /** イベント（on + 大文字で始まるキー）。 */
  [event: `on${SduiUpperLetter}${string}`]: SduiActionList | undefined;
}

/** 部品を使うノード（仕様 1.6 節）。書けるのは type・args・id・visible・sticky・transition・appear・swipeActions・scrollEffect だけ。visible・sticky は使う側のスコープで評価する。swipeActions は使う側に書き、使う側のスコープ（list の item・index など）で評価する。 */
export interface SduiComponentUseNode {
  type: `@component/${string}`;
  /** 部品に渡す引数。値は使う側のスコープで評価し、部品の中では args.<名前> で読む。部品が宣言していない名前は報告して除く。 */
  args?: {
    [key: string]: unknown;
  } | null;
  id?: string | null;
  /** 表示するか。bool か ${式}。 */
  visible?: unknown;
  /** 縦の scroll のすぐ中の子に書くと、スクロールしても上端に貼り付く（次の貼り付く子が来ると押し出される）。bool か ${式}。読み方は visible と同じ。 */
  sticky?: unknown;
  transition?: SduiTransitionValue;
  /** 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（仕様 1.1 節「出現の動き」）。書き方は transition と同じ。どのノードにも書ける。縦・横それぞれで枠の 2 割（窓より大きい枠は窓の 2 割）が見えたら動く。同じ画面では一度動いたら繰り返さない。視差効果を減らす設定では動かさない。null は動かさない。 */
  appear?: SduiTransitionValue;
  /** 一覧の行を横に払うと出すボタン（仕様 14.1 節）。縦の list の template のルートだけで効く。 */
  swipeActions?: SduiSwipeActions;
  /** スクロールの位置に合わせて見た目を毎フレーム変える（仕様 13.9 節）。自分でスクロールする縦の scroll のすぐ中の子だけで効く。 */
  scrollEffect?: SduiScrollEffect;
}

export interface SduiTextNode extends SduiNodeBase {
  type: "text";
  props?: (SduiProps & SduiTextProps) | null;
}

export interface SduiMarkdownNode extends SduiNodeBase {
  type: "markdown";
  props?: (SduiProps & SduiMarkdownProps) | null;
}

export interface SduiHtmlNode extends SduiNodeBase {
  type: "html";
  props?: (SduiProps & SduiHtmlProps) | null;
}

export interface SduiImageNode extends SduiNodeBase {
  type: "image";
  props: (SduiProps & SduiImageProps) | null;
}

export interface SduiVideoNode extends SduiNodeBase {
  type: "video";
  props: (SduiProps & SduiVideoProps) | null;
}

export interface SduiIconNode extends SduiNodeBase {
  type: "icon";
  props: (SduiProps & SduiIconProps) | null;
}

export interface SduiButtonNode extends SduiNodeBase {
  type: "button";
  props?: (SduiProps & SduiButtonProps) | null;
}

export interface SduiColumnNode extends SduiNodeBase {
  type: "column";
  props?: (SduiProps & SduiLinearProps) | null;
  /** props.items の数だけ繰り返して並べるノード。中の式は item・index を読める。書いたときは children を書かない（仕様 13 節「並びの繰り返し」）。 */
  template?: SduiNode | null;
}

export interface SduiRowNode extends SduiNodeBase {
  type: "row";
  props?: (SduiProps & SduiRowProps) | null;
  /** props.items の数だけ繰り返して並べるノード。中の式は item・index を読める。書いたときは children を書かない（仕様 13 節「並びの繰り返し」）。 */
  template?: SduiNode | null;
}

export interface SduiStackNode extends SduiNodeBase {
  type: "stack";
  props?: (SduiProps & SduiStackProps) | null;
}

export interface SduiFirstFitNode extends SduiNodeBase {
  type: "firstFit";
  props?: (SduiProps & SduiFirstFitProps) | null;
}

export interface SduiSpacerNode extends SduiNodeBase {
  type: "spacer";
  props?: (SduiProps & SduiSpacerProps) | null;
}

export interface SduiScrollNode extends SduiNodeBase {
  type: "scroll";
  props?: (SduiProps & SduiScrollProps) | null;
}

export interface SduiDividerNode extends SduiNodeBase {
  type: "divider";
  props?: (SduiProps & SduiDividerProps) | null;
}

export interface SduiProgressNode extends SduiNodeBase {
  type: "progress";
  props?: (SduiProps & SduiProgressProps) | null;
}

export interface SduiSkeletonNode extends SduiNodeBase {
  type: "skeleton";
  props?: (SduiProps & SduiSkeletonProps) | null;
}

export interface SduiMarqueeNode extends SduiNodeBase {
  type: "marquee";
  props?: (SduiProps & SduiMarqueeProps) | null;
}

export interface SduiConfettiNode extends SduiNodeBase {
  type: "confetti";
  props?: (SduiProps & SduiConfettiProps) | null;
}

export interface SduiQrCodeNode extends SduiNodeBase {
  type: "qrCode";
  props?: (SduiProps & SduiQrCodeProps) | null;
}

export interface SduiBarcodeNode extends SduiNodeBase {
  type: "barcode";
  props?: (SduiProps & SduiBarcodeProps) | null;
}

export interface SduiTableNode extends SduiNodeBase {
  type: "table";
  props: (SduiProps & SduiTableProps) | null;
  onRowTap?: SduiActionList;
}

export interface SduiChartNode extends SduiNodeBase {
  type: "chart";
  props: (SduiProps & SduiChartProps) | null;
}

export interface SduiTextFieldNode extends SduiNodeBase {
  type: "textField";
  props: (SduiProps & SduiTextFieldProps) | null;
  /** 欄からフォーカスが外れたときに実行する。確定キーで外れたときは onSubmit の後（仕様 13.1 節）。 */
  onBlur?: SduiActionList;
}

export interface SduiToggleNode extends SduiNodeBase {
  type: "toggle";
  props: (SduiProps & SduiToggleProps) | null;
}

export interface SduiPanelNode extends SduiNodeBase {
  type: "panel";
  props: (SduiProps & SduiPanelProps) | null;
}

export interface SduiPickerNode extends SduiNodeBase {
  type: "picker";
  props: (SduiProps & SduiPickerProps) | null;
}

export interface SduiDatePickerNode extends SduiNodeBase {
  type: "datePicker";
  props: (SduiProps & SduiDatePickerProps) | null;
}

export interface SduiCalendarNode extends SduiNodeBase {
  type: "calendar";
  props: (SduiProps & SduiCalendarProps) | null;
}

export interface SduiMapNode extends SduiNodeBase {
  type: "map";
  props?: (SduiProps & SduiMapProps) | null;
  onPinTap?: SduiActionList;
}

export interface SduiSliderNode extends SduiNodeBase {
  type: "slider";
  props: (SduiProps & SduiSliderProps) | null;
}

export interface SduiListNode extends SduiNodeBase {
  type: "list";
  props?: (SduiProps & SduiListProps) | null;
  template: SduiNode;
  empty?: SduiNode | null;
  /** props.section で区切ったかたまりの見出し。かたまりの先頭の項目の item・index で描き、スクロールしても上端に貼り付く（仕様 14.1 節）。 */
  sectionHeader?: SduiNode | null;
  /** 並びの先頭（項目より前）に 1 つ置くノード。項目と一緒にスクロールし、grid では全部の列にまたがる。項目が無いときは empty の上に置く（仕様 14.1 節）。 */
  header?: SduiNode | null;
  /** 並びの末尾（項目より後）に 1 つ置くノード。続きを読んでいる間の印などに使う（visible に data.<名前>.loadingMore）。項目が無いときは empty の下に置く（仕様 14.1 節）。 */
  footer?: SduiNode | null;
}

export interface SduiPagerNode extends SduiNodeBase {
  type: "pager";
  props?: (SduiProps & SduiPagerProps) | null;
  template: SduiNode;
  empty?: SduiNode | null;
}

export interface SduiSwipeCardsNode extends SduiNodeBase {
  type: "swipeCards";
  props?: (SduiProps & SduiSwipeCardsProps) | null;
  template: SduiNode;
  /** カードを全部払い終えた・項目が無いときに描く（仕様 14.4 節）。 */
  empty?: SduiNode | null;
  /** いちばん上のカードを左へ動かしている間、カードの上に重ねる絵。払い切る所に近づくほど濃くなる（仕様 14.4 節）。 */
  leftOverlay?: SduiNode | null;
  /** 右へ動かしている間に重ねる絵（leftOverlay と同じ）。 */
  rightOverlay?: SduiNode | null;
  onSwipeLeft?: SduiActionList;
  onSwipeRight?: SduiActionList;
}

export interface SduiGridNode extends SduiNodeBase {
  type: "grid";
  props?: (SduiProps & SduiGridProps) | null;
  template: SduiNode;
  empty?: SduiNode | null;
  /** 並びの先頭（項目より前）に 1 つ置くノード。項目と一緒にスクロールし、grid では全部の列にまたがる。項目が無いときは empty の上に置く（仕様 14.1 節）。 */
  header?: SduiNode | null;
  /** 並びの末尾（項目より後）に 1 つ置くノード。続きを読んでいる間の印などに使う（visible に data.<名前>.loadingMore）。項目が無いときは empty の下に置く（仕様 14.1 節）。 */
  footer?: SduiNode | null;
}

export interface SduiAsyncNode extends SduiNodeBase {
  type: "async";
  source: string;
  content: SduiNode;
  loading?: SduiNode | null;
  error?: SduiNode | null;
}

export type SduiNode =
  | SduiComponentUseNode
  | SduiTextNode
  | SduiMarkdownNode
  | SduiHtmlNode
  | SduiImageNode
  | SduiVideoNode
  | SduiIconNode
  | SduiButtonNode
  | SduiColumnNode
  | SduiRowNode
  | SduiStackNode
  | SduiFirstFitNode
  | SduiSpacerNode
  | SduiScrollNode
  | SduiDividerNode
  | SduiProgressNode
  | SduiSkeletonNode
  | SduiMarqueeNode
  | SduiConfettiNode
  | SduiQrCodeNode
  | SduiBarcodeNode
  | SduiTableNode
  | SduiChartNode
  | SduiTextFieldNode
  | SduiToggleNode
  | SduiPanelNode
  | SduiPickerNode
  | SduiDatePickerNode
  | SduiCalendarNode
  | SduiMapNode
  | SduiSliderNode
  | SduiListNode
  | SduiPagerNode
  | SduiSwipeCardsNode
  | SduiGridNode
  | SduiAsyncNode
  | SduiAppNode;

/** 部品の束（SduiComponentLibrary.parse で読む。仕様 1.6 節「部品の束」）。いくつもの画面で使う部品を画面とは別に配る。画面の components に無い名前の "@component/名前" は束の部品を展開する。 */
export interface SduiComponentLibrary {
  /** 束の版。省略時は 1。 */
  version?: number;
  /** 名前 → 定義（画面の components と同じ形）。束の部品の中で使う部品は、束の中だけから探す。 */
  components?: {
    [key: string]: SduiComponentDefinition;
  } | null;
}

/** 部品の引数 1 つの種類（仕様 1.6 節の argTypes）。 */
export interface SduiComponentArgType {
  /** 値の種類。choice は options から選ぶ。image・url は URL、screen は画面の名前（navigate の route）、product・collection はアプリの決めた商品・コレクションの名前（文字列）。 */
  type: "text" | "number" | "boolean" | "choice" | "color" | "image" | "url" | "screen" | "product" | "collection";
  /** エディタの欄に出す名前。 */
  label?: string;
  /** エディタの欄に添える説明。 */
  description?: string;
  /** 値が要るか。既定は false。真なら、既定値も渡した値も空（null・空文字）の所を検査が知らせる。 */
  required?: boolean;
  /** choice の選択肢（[値, 呼び名] の並び）。 */
  options?: string[][];
  /** number の下限（この値を含む）。 */
  min?: number;
  /** number の上限（この値を含む）。 */
  max?: number;
}

/** 画面の components の部品の定義（仕様 1.6 節）。使う所に body を展開する。 */
export interface SduiComponentDefinition {
  /** 受け取る引数の名前と既定値。使う側が書かなかった引数は既定値になる（既定値の ${} は評価しない）。 */
  args?: {
    [key: string]: unknown;
  } | null;
  /** 引数の種類の宣言（引数の名前 → 宣言）。エディタが欄を出し、公開前の検査が渡した値を確かめるのに使う。描画には効かない。 */
  argTypes?: {
    [key: string]: SduiComponentArgType;
  } | null;
  /** 部品の中身。ルートは部品にできず（ほかのノードで包む）、visible・sticky・swipeActions は使う側に書く。 */
  body: SduiNode;
}

/** コンポーネントのプロパティ。どの値にも ${式} を書ける。ここに挙げたスタイルはどのコンポーネントにも書ける（仕様の 12 節）。null は指定なし。 */
export interface SduiProps {
  padding?: SduiLengthValue | {
    top?: SduiLengthValue;
    bottom?: SduiLengthValue;
    start?: SduiLengthValue;
    end?: SduiLengthValue;
    horizontal?: SduiLengthValue;
    vertical?: SduiLengthValue;
  };
  width?: SduiLengthValue | "fill";
  height?: SduiLengthValue | "fill";
  minWidth?: SduiLengthValue;
  maxWidth?: SduiLengthValue;
  minHeight?: SduiLengthValue;
  maxHeight?: SduiLengthValue;
  aspectRatio?: number | SduiUnset;
  background?: SduiBackgroundValue;
  cornerRadius?: SduiCornerRadiusValue;
  border?: {
    width?: SduiLengthValue;
    color: SduiColorValue;
  } | SduiUnset;
  opacity?: number | SduiUnset;
  shadow?: SduiShadowValue;
  offset?: SduiOffsetValue;
  animation?: SduiAnimationValue;
  /** 背景と中身を枠の中でぼかす量（0〜100。ぼかしの標準偏差はこの半分）。Android 11 以前はぼかさない（仕様の 8 節）。 */
  blur?: number | SduiUnset;
  /** 背景の下に敷くすりガラス。後ろを透かしてぼかす（Android は半透明の塗りで近づける。仕様の 8 節）。 */
  material?: ("ultraThin" | "thin" | "regular" | "thick") | SduiUnset;
  /** 安全領域（状態バー・ナビゲーションバー・下の帯）を無視して広げる辺。top・bottom・all。画像を状態バーの下まで敷くのに使う。画面の端に接するノード（body・scroll・list など）に書く（仕様の 12 節）。 */
  ignoresSafeArea?: ("top" | "bottom" | "all") | SduiUnset;
  /** 塗り（background・material）だけを安全領域の外まで広げる辺。top・bottom・all。中身と枠は動かさない（固定のヘッダーの塗りを状態バーの下まで広げるのに使う）。角丸・blur・opacity を書いたノードは広げない（仕様の 12 節）。 */
  backgroundIgnoresSafeArea?: ("top" | "bottom" | "all") | SduiUnset;
  /** テーマの文字の組み合わせ（@typography/名前）。fontSize・fontWeight を書けばそちらが勝つ（仕様の 15 節）。 */
  typography?: `@typography/${string}` | SduiUnset;
  fontSize?: number | SduiUnset;
  fontWeight?: ("ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black") | number | SduiUnset;
  color?: SduiTextColorValue;
  textAlign?: ("start" | "center" | "end") | SduiUnset;
  maxLines?: number | SduiUnset;
  /** maxLines の行に入りきらない文字を、字の大きさをこの割合まで縮めて入れる（仕様の 12 節）。 */
  minimumScaleFactor?: number | SduiUnset;
  /** 入りきらない文字の切り方（仕様の 12 節）。ellipsis は末尾を …、clip は … を付けずに入る行だけを描く。 */
  textOverflow?: ("ellipsis" | "clip") | SduiUnset;
  /** 利用者の文字の大きさの設定に従う範囲（仕様の 12 節）。system は設定のとおり、fixed は拡大しない、数は標準の大きさの何倍までか。子孫の文字にも効く。 */
  textScaling?: ("system" | "fixed") | number | SduiUnset;
  /** 書体（仕様の 12 節）。system・serif・monospace・rounded、またはアプリが登録した @font/名前。 */
  fontFamily?: ("system" | "serif" | "monospace" | "rounded") | string | SduiUnset;
  italic?: boolean | SduiUnset;
  /** 行の高さ（pt / sp）。 */
  lineHeight?: number | SduiUnset;
  /** 文字の間隔（pt / sp）。負で詰める。 */
  letterSpacing?: number | SduiUnset;
  textDecoration?: ("none" | "underline" | "strikethrough") | SduiUnset;
  /** 読み上げる名前（仕様の 12.1 節）。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む。 */
  accessibilityLabel?: string | SduiUnset;
  /** 押したときに起きることの説明。button だけで使う（仕様の 12.1 節）。 */
  accessibilityHint?: string | SduiUnset;
  /** true なら、ノードと子孫を読み上げない。ほかの読み上げの指定より勝つ（仕様の 12.1 節）。 */
  accessibilityHidden?: boolean | SduiUnset;
  /** true なら見出しとして読む（仕様の 12.1 節）。 */
  accessibilityHeading?: boolean | SduiUnset;
  /** true なら選択中として読む（チップ・タブ風のボタンなど。仕様の 12.1 節）。 */
  accessibilitySelected?: boolean | SduiUnset;
  /** 名前付きのスタイル（テーマの styles）の @style/名前、またはその配列（null は飛ばす）。テーマの defaults の後に、前から順に props の下に重ね、後ろが勝つ（仕様の 15.1 節）。 */
  style?: SduiStyleReference | (SduiStyleReference | SduiUnset)[] | SduiUnset;
}

export interface SduiTextProps {
  text?: (string | number | boolean) | SduiUnset;
  /** 部分ごとに装飾した文字（仕様の 13 節）。書けば text の代わりに、部分を順につないで描く。1000 個まで。 */
  spans?: (SduiTextSpan | null)[] | SduiUnset;
  /** 文字の読み方（仕様の 13.6 節）。markdown なら、text の文の中の記法（**太字**・*斜体*・~~取り消し~~・`コード`・[文字](URL)）だけを読む。見出し・箇条書きは作らない。${} で埋め込んだ値は記法として読まない。spans と一緒には書かない（spans を描く）。 */
  format?: ("plain" | "markdown") | SduiUnset;
  /** format: markdown のリンクの色。 */
  linkColor?: SduiColorValue;
  /** format: markdown の文の中のコードの後ろの塗り。 */
  codeBackground?: SduiColorValue;
}

/** Markdown の文字（仕様の 13.7 節）。見出し・段落・箇条書き・コード・区切り線・強調・取り消し線・リンクを描く。リンクを押すとノードの onLink を、一時スコープ link に URL の文字列を入れて実行する。 */
export interface SduiMarkdownProps {
  text?: string | (number | boolean) | SduiUnset;
  spacing?: SduiLengthValue;
  linkColor?: SduiColorValue;
  codeBackground?: SduiColorValue;
}

/** HTML の文字（仕様の 13.7.1 節）。段落・見出し・太字・斜体・下線・取り消し線・箇条書き・引用・コード・区切り線・表・リンク・画像を、OS の文字と画像で描く（スクリプト・フォーム・埋め込みは動かさず、知らないタグは中の文字だけを描く）。リンクを押すとノードの onLink を、一時スコープ link に URL の文字列を入れて実行する。 */
export interface SduiHtmlProps {
  text?: string | (number | boolean) | SduiUnset;
  spacing?: SduiLengthValue;
  linkColor?: SduiColorValue;
  codeBackground?: SduiColorValue;
}

/** text の spans の 1 つ。見た目の指定が無いものは、ノードの文字の見た目のまま。link を持つ部分は、押すとノードの onLink を、一時スコープ link にその値を入れて実行する。 */
export interface SduiTextSpan {
  text?: (string | number | boolean) | SduiUnset;
  fontSize?: number | SduiUnset;
  fontWeight?: ("ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black") | number | SduiUnset;
  color?: SduiColorValue;
  backgroundColor?: SduiColorValue;
  italic?: boolean | SduiUnset;
  fontFamily?: ("system" | "serif" | "monospace" | "rounded") | string | SduiUnset;
  textDecoration?: ("none" | "underline" | "strikethrough") | SduiUnset;
  /** リンクの値（null 以外の何でも）。ライブラリは URL として開かず、onLink の link に渡す。 */
  link?: unknown;
}

export interface SduiImageProps {
  url: string | SduiUnset;
  contentMode?: ("fit" | "fill") | SduiUnset;
  alt?: string | SduiUnset;
  /** その場でピンチ・ダブルタップで拡大できるか（仕様 13 節）。既定は false。 */
  zoomable?: boolean | SduiUnset;
}

/** 動画（仕様 13 節）。枠は image と同じく width・height・aspectRatio で決める。再生できるまでは poster を出す。画面の中で同時に再生するのは 1 本だけ（仕様 13 節「動画の再生」）。 */
export interface SduiVideoProps {
  url: string | SduiUnset;
  /** 再生できるまで出す画像の URL。 */
  poster?: string | SduiUnset;
  /** 画面に半分以上見えたら自動で再生するか。既定は false。 */
  autoplay?: boolean | SduiUnset;
  /** 終わったら初めから繰り返すか。既定は false。 */
  loop?: boolean | SduiUnset;
  /** 音を消すか。省略時は autoplay と同じ。 */
  muted?: boolean | SduiUnset;
  /** OS の標準の再生の操作を出すか。既定は true。 */
  controls?: boolean | SduiUnset;
  contentMode?: ("fit" | "fill") | SduiUnset;
  alt?: string | SduiUnset;
}

/** アイコン（仕様の 13 節）。name は組み込みの名前（schema/icons.json。塗りつぶし版は末尾に .fill）か、アプリが登録した名前。 */
export interface SduiIconProps {
  name: string | SduiUnset;
  size?: SduiLengthValue;
  color?: SduiTextColorValue;
  alt?: string | SduiUnset;
}

export interface SduiButtonProps {
  title?: (string | number | boolean) | SduiUnset;
  disabled?: boolean | SduiUnset;
}

export interface SduiLinearProps {
  /** template を繰り返す項目。100 個まで（仕様 13 節「並びの繰り返し」）。 */
  items?: unknown[] | SduiUnset;
  /** 項目を見分けるキーのパス（list の key と同じ）。 */
  key?: SduiPath | null;
  spacing?: SduiLengthValue;
  alignment?: ("start" | "center" | "end") | SduiUnset;
}

export interface SduiRowProps {
  /** template を繰り返す項目。100 個まで（仕様 13 節「並びの繰り返し」）。 */
  items?: unknown[] | SduiUnset;
  /** 項目を見分けるキーのパス（list の key と同じ）。 */
  key?: SduiPath | null;
  spacing?: SduiLengthValue;
  alignment?: ("start" | "center" | "end") | SduiUnset;
  wrap?: boolean | SduiUnset;
  lineSpacing?: SduiLengthValue;
  /** wrap のときの、行の幅の中での行の寄せ方。既定 start。minColumnWidth があれば効かない（仕様 13 節「折り返しの並び」）。 */
  lineAlignment?: ("start" | "center" | "end") | SduiUnset;
  /** wrap のときの 1 列の最小の幅。子を同じ幅の列に並べ、列の数は幅で変わる（子の数まで。仕様 13 節「折り返しの並び」）。 */
  minColumnWidth?: SduiColumnWidthValue;
}

export interface SduiStackProps {
  alignment?: ("topStart" | "top" | "topEnd" | "start" | "center" | "end" | "bottomStart" | "bottom" | "bottomEnd") | SduiUnset;
}

export interface SduiFirstFitProps {
  /** 入るかを見る向き。既定は horizontal。 */
  axis?: ("horizontal" | "vertical") | SduiUnset;
}

export interface SduiSpacerProps {
  minLength?: SduiLengthValue;
}

export interface SduiScrollProps {
  axis?: ("vertical" | "horizontal") | SduiUnset;
  showsIndicators?: boolean | SduiUnset;
  alignment?: ("start" | "center" | "end") | SduiUnset;
  scrollState?: SduiScrollState;
  scrollThreshold?: SduiScrollThreshold;
  /** 上に重ねた固定のヘッダーの高さ（pt / dp）。貼り付く子（sticky）・scrollTo で止める位置・scrollState の section の線を、上端からこれだけ下げる。自分でスクロールする縦の scroll だけで効く。既定 0（仕様 13 節）。 */
  stickyInset?: SduiLengthValue;
}

/** スクロールの様子 {scrolled, direction} を書く state の下のパス（state. を書かない）。scroll は上端に来ている節の id の section も書く。自分でスクロールする縦の scroll・list・grid だけが書く（仕様 13.8 節）。 */
export type SduiScrollState = SduiBind | null;

/** scrollState の scrolled を真にする位置（pt / dp）。既定 0（仕様 13.8 節）。 */
export type SduiScrollThreshold = number | SduiUnset;

/** 入力を書く state の下のパス（state. を書かない。仕様の 13.1 節）。template の中では ${式} で組み立てられる。 */
export type SduiBind = SduiStatePath | SduiExpression;

export interface SduiTextFieldProps {
  bind: SduiBind;
  placeholder?: (string | number | boolean) | SduiUnset;
  keyboard?: ("text" | "email" | "number" | "decimal" | "phone" | "url") | SduiUnset;
  contentType?: ("name" | "givenName" | "familyName" | "email" | "username" | "password" | "newPassword" | "oneTimeCode" | "phone" | "postalCode" | "addressLine1" | "addressLine2" | "city" | "region" | "country" | "creditCardNumber") | SduiUnset;
  secure?: boolean | SduiUnset;
  maxLength?: number | SduiUnset;
  disabled?: boolean | SduiUnset;
  /** 最初に見せる行数（1〜100）。省略は 1（仕様の 13.1 節）。 */
  minRows?: number | SduiUnset;
  /** 伸びる行数の上限（minRows 以上、100 まで）。2 以上で複数行。省略は minRows。 */
  maxRows?: number | SduiUnset;
  /** キーボードの確定キーの種類。複数行で省略すると確定キーは改行になる。 */
  submitLabel?: ("done" | "next" | "send" | "search" | "go") | SduiUnset;
  /** 自動修正を効かせるか。省略は、文を打つ欄（keyboard が text で、secure でなく、contentType がメール・ユーザー名・パスワード・ワンタイムコード・カード番号・郵便番号でない）なら true、ほかは false。secure では常に false（仕様の 13.1 節）。 */
  autocorrect?: boolean | SduiUnset;
  /** 自動の大文字化。省略は、文を打つ欄なら sentences、ほかは none（仕様の 13.1 節）。 */
  autocapitalize?: ("none" | "words" | "sentences" | "characters") | SduiUnset;
}

export interface SduiPanelProps {
  /** 開いているか（bool）を読み書きする state の下のパス。利用者が閉じると false を書いてから onDismiss を実行する（仕様 13 節）。 */
  bind: SduiBind;
  /** 出てくる辺。bottom（下から出るシート。既定）・start・end（書き始め側・書き終わり側から出る引き出し）。 */
  edge?: ("bottom" | "start" | "end") | SduiUnset;
}

export interface SduiToggleProps {
  bind: SduiBind;
  label?: (string | number | boolean) | SduiUnset;
  disabled?: boolean | SduiUnset;
  /** オンのときのスイッチ（チェックボックスならチェックの箱）の色（仕様の 13.1 節）。省略は OS の既定。 */
  tint?: SduiColorValue;
  /** 見た目。switch（既定。文字を先頭、スイッチを末尾）か checkbox（箱を先頭、文字を後ろ）（仕様の 13.1 節）。 */
  variant?: ("switch" | "checkbox") | SduiUnset;
}

export interface SduiSliderProps {
  /** 値を書く state の下のパス。range が偽なら数、真なら [下限, 上限]（仕様の 13.1 節）。 */
  bind: SduiBind;
  /** 選べる最小の値（-1e15〜1e15）。省略は 0。 */
  min?: number | SduiUnset;
  /** 選べる最大の値（min 以上、1e15 まで）。省略は 1。 */
  max?: number | SduiUnset;
  /** 刻み（min から数える）。省略は刻まない。 */
  step?: number | SduiUnset;
  /** true なら下限と上限の 2 つのつまみで範囲を選ぶ。 */
  range?: boolean | SduiUnset;
  disabled?: boolean | SduiUnset;
  /** 選んだ所（つまみまでの溝）の色。省略は OS の既定。 */
  tint?: SduiColorValue;
}

export interface SduiPickerProps {
  bind: SduiBind;
  /** 選択肢（仕様の 13.1 節）。value は選んだときに bind に書く値で、前の選択肢と式の == で等しいものは読まない。label が無ければ value を文字にして出す。 */
  options?: {
    value: string | number | boolean;
    label?: string | number | boolean | null;
  }[] | SduiUnset;
  placeholder?: (string | number | boolean) | SduiUnset;
  disabled?: boolean | SduiUnset;
}

/** 時刻とタイムゾーンを持たない日付 YYYY-MM-DD（グレゴリオ暦。年は 0001〜9999）。暦に無い日（2 月 30 日など）はスキーマでは断らないが、読むときに報告する。 */
export type SduiDate = string;

export interface SduiDatePickerProps {
  bind: SduiBind;
  placeholder?: (string | number | boolean) | SduiUnset;
  min?: SduiDate | SduiUnset;
  max?: SduiDate | SduiUnset;
  disabled?: boolean | SduiUnset;
  /** 選んでいる日の出し方（例: "M月d日(E)"）。y（1〜4 文字）・M（1〜4）・d（1〜2）・E（1〜4）と、'…' で囲んだ文字（'' は ' 1 つ）と、英字でない文字。読めなければ YYYY-MM-DD で出す（仕様の 13.1 節）。${式} でも書ける。 */
  format?: string | SduiExpression | SduiUnset;
  /** format の月・曜日の名前の言語。ja・en・zh-Hant（zh-TW・zh-HK・zh-MO も）・zh-Hans（ほかの zh）・ko（ja-JP・en_US のような地域つきも可。大文字小文字は区別しない）。省略時は en。端末に合わせるときは ${env.locale}。 */
  locale?: string | SduiExpression | SduiUnset;
}

/** その場に出す月のカレンダー（仕様の 13.1 節）。押した日を bind に書き、その後で onChange を実行する。 */
export interface SduiCalendarProps {
  bind: SduiBind;
  /** true なら始まりと終わりの 2 日を選ぶ。bind の値は {"start": "YYYY-MM-DD", "end": "YYYY-MM-DD" か null}。省略時は false（bind の値は "YYYY-MM-DD"）。 */
  range?: boolean | SduiUnset;
  min?: SduiDate | SduiUnset;
  max?: SduiDate | SduiUnset;
  /** 選べない日の配列（1000 個まで）。データソースの値から ${…} でも渡せる。 */
  disabledDates?: (SduiDate | SduiExpression)[] | SduiUnset;
  /** 日ごとの小さな文字（料金・満席など）。日付 YYYY-MM-DD → 文字（1000 個まで）。 */
  labels?: {} | SduiUnset;
  /** 週の始まりの曜日。省略時は sunday。 */
  weekStart?: ("sunday" | "monday") | SduiUnset;
  /** 月・曜日の名前の言語。datePicker の locale と同じ（省略時は en）。 */
  locale?: string | SduiExpression | SduiUnset;
  /** 今日の印を付ける日。省略時は端末の今日（端末のタイムゾーン）。 */
  today?: SduiDate | SduiUnset;
  disabled?: boolean | SduiUnset;
  /** 選んだ日の色（仕様の 13.1 節）。省略は OS の既定。 */
  tint?: SduiColorValue;
}

/** 地図とピン（仕様 13 節「地図」）。枠は image と同じく width・height・aspectRatio で決める。描くのはアプリの地図のプロバイダで、無ければピンを置いた代わりの絵。ピンを押すとノードの onPinTap（item・index を読める）。 */
export interface SduiMapProps {
  /** 真ん中の緯度。省略時は 0。 */
  latitude?: number | SduiUnset;
  /** 真ん中の経度。省略時は 0。 */
  longitude?: number | SduiUnset;
  /** 縮尺（Web メルカトルの段。1 増えると 2 倍に拡大）。省略時は 14。 */
  zoom?: number | SduiUnset;
  /** ピンの配列（500 個まで）。データソースの値から ${…} でも渡せる。 */
  pins?: ({
    latitude: number | SduiExpression;
    longitude: number | SduiExpression;
    /** ピンの名前（読み上げ・地図の上の文字）。省略時は Pin。 */
    title?: string | null;
    /** ピンの色。省略時は #EA4335。 */
    tint?: SduiColorValue;
  } | SduiExpression)[] | SduiUnset;
  /** 指で動かす・拡大できるか。省略時は true。 */
  interactive?: boolean | SduiUnset;
  /** 地図全体の読み上げの説明。省略時は Map。 */
  alt?: string | SduiUnset;
}

export interface SduiListProps {
  items?: unknown[] | SduiUnset;
  key?: SduiPath | null;
  /** 項目を見出しで区切る値の、項目の中のパス（date など）。続く項目で値が同じ間を 1 つのかたまりにし、スロット sectionHeader を上端に貼り付ける。縦の list だけ（仕様 14.1 節）。 */
  section?: SduiPath | null;
  axis?: ("vertical" | "horizontal") | SduiUnset;
  /** 並べ始める端。bottom は下端から見せ、下端にいる間は項目が増えても・キーボードが出ても下端に付いたままにする（チャット・コメント欄）。縦の list だけ。既定 top（仕様 14.1 節）。 */
  anchor?: ("top" | "bottom") | SduiUnset;
  spacing?: SduiLengthValue;
  /** 末尾から何個以内の項目が描かれたら onEndReached を実行するか。既定 5（仕様 14.1 節）。 */
  endThreshold?: number | SduiUnset;
  /** 先頭から何個以内の項目が描かれたら onStartReached を実行するか。既定 5（仕様 14.1 節）。 */
  startThreshold?: number | SduiUnset;
  scrollState?: SduiScrollState;
  scrollThreshold?: SduiScrollThreshold;
  /** 行を長押しして指で動かし、並べ替える。離すと新しい並びの配列を bind に書き、onReorder を実行する。見出しで区切らない縦の list だけ（仕様 14.1 節）。 */
  reorder?: {
    /** 並べ替えた後の配列を書く state の下のパス。items と同じ配列を指す。 */
    bind: SduiBind;
    /** 読み上げの「上へ移動」「下へ移動」の言語。既定 en。 */
    locale?: string | SduiExpression | SduiUnset;
  } | SduiUnset;
}

export interface SduiGridProps {
  items?: unknown[] | SduiUnset;
  key?: SduiPath | null;
  columns?: number | SduiUnset;
  /** 1 列の最小の幅。列の数を grid の幅から決める（columns は使わない。仕様 14.1 節）。 */
  minColumnWidth?: SduiColumnWidthValue;
  spacing?: SduiLengthValue;
  /** 末尾から何個以内の項目が描かれたら onEndReached を実行するか。既定 5（仕様 14.1 節）。 */
  endThreshold?: number | SduiUnset;
  /** 先頭から何個以内の項目が描かれたら onStartReached を実行するか。既定 5（仕様 14.1 節）。 */
  startThreshold?: number | SduiUnset;
  scrollState?: SduiScrollState;
  scrollThreshold?: SduiScrollThreshold;
}

export interface SduiPagerProps {
  items?: unknown[] | SduiUnset;
  key?: SduiPath | null;
  bind?: SduiBind | null;
  showsIndicator?: boolean | SduiUnset;
  indicatorColor?: SduiColorValue;
  indicatorActiveColor?: SduiColorValue;
}

export interface SduiSwipeCardsProps {
  items?: unknown[] | SduiUnset;
  key?: SduiPath | null;
  /** いちばん上のカードの番号（0 から。払い終えた枚数）を読み書きする state の下のパス（仕様 14.4 節）。 */
  bind?: SduiBind | null;
  /** 重ねて描く枚数（いちばん上を含む）。既定 3。 */
  visibleCount?: number | SduiUnset;
  /** 払い切ったとみなす横の動き（カードの幅に対する割合）。既定 0.3。 */
  threshold?: number | SduiUnset;
  /** 読み上げで左へ払う操作の名前。既定 Swipe left。 */
  leftLabel?: (string | number | boolean) | SduiUnset;
  /** 読み上げで右へ払う操作の名前。既定 Swipe right。 */
  rightLabel?: (string | number | boolean) | SduiUnset;
}

export interface SduiDividerProps {
  thickness?: SduiLengthValue;
  color?: SduiColorValue;
}

export interface SduiProgressProps {
  /** 進み具合（0〜1）。null・省略なら終わりの見えない形（仕様 13 節）。 */
  value?: number | SduiUnset;
  /** 形。bar（既定）・circle。style は名前付きのスタイル（15.1 節）なので別のキーにする。 */
  shape?: ("bar" | "circle") | SduiUnset;
  color?: SduiColorValue;
  trackColor?: SduiColorValue;
}

export interface SduiSkeletonProps {
  /** 形。text（文字の行の帯。既定）・rect（角の丸い箱）・circle（丸）。仕様 13 節。 */
  shape?: ("text" | "rect" | "circle") | SduiUnset;
  /** 文字の行の数（1〜20。既定 1。text のときだけ使う）。 */
  lines?: number | SduiUnset;
  color?: SduiColorValue;
}

/** 文字・アイコンの色（仕様の 12 節）。色、または background と同じグラデーション {linear: {colors, stops, from, to}}・{radial: {colors, stops, center, radius}}（文字・アイコンの枠全体に掛ける。グラデーションで塗れない部品は最初の色で描く）。 */
export type SduiTextColorValue = SduiBackgroundValue;

export interface SduiMarqueeProps {
  /** 流れる速さ（pt / dp 毎秒。0 より大きく 1000 以下。既定 30）。仕様 13 節。 */
  speed?: number | SduiUnset;
  /** 中身が進む向き。start（書き始めの端へ。既定）・end。書字方向に従う。 */
  direction?: ("start" | "end") | SduiUnset;
  spacing?: SduiLengthValue;
  /** 子の縦方向の揃え（row と同じ。既定 center）。 */
  alignment?: ("start" | "center" | "end") | SduiUnset;
}

export interface SduiConfettiProps {
  /** 片の数（1 以上 300 以下の整数。既定 100）。仕様 13 節。 */
  count?: number | SduiUnset;
  /** 片の色（1 以上 16 以下。片ごとに選ぶ。既定は黄・赤・青・緑・紫・白）。 */
  colors?: SduiColorValue[] | SduiUnset;
  /** どこから出すか。bottom（枠の下の 3 か所から打ち上げる。既定）・top（枠の上から降らせる）。 */
  origin?: ("bottom" | "top") | SduiUnset;
  /** 舞い始めてから消え終わるまで（ミリ秒。1000 以上 10000 以下。既定 4000）。 */
  duration?: number | SduiUnset;
  /** 出てから舞い始めるまで（ミリ秒。0 以上 10000 以下。既定 0）。 */
  delay?: number | SduiUnset;
  /** 乱数の種（既定 0）。同じ種なら両 OS で同じ舞い方になる。 */
  seed?: number | SduiUnset;
  /** 変わると舞わせ直す値（何でもよい。既定 null）。 */
  trigger?: unknown;
}

export interface SduiQrCodeProps {
  /** 符号にする文字（UTF-8 のバイトモード）。空なら何も描かない。誤り訂正の段階の上限（low 2953・medium 2331・quartile 1663・high 1273 バイト）を超えると報告して何も描かない。仕様 13 節。 */
  value?: (string | number | boolean) | SduiUnset;
  /** 誤り訂正の段階（既定 medium）。上げるほど汚れに強く、升目が細かくなる。 */
  errorCorrection?: ("low" | "medium" | "quartile" | "high") | SduiUnset;
  /** 黒の升目の色（既定は黒）。白の升目は塗らない（後ろが透ける）。 */
  color?: SduiColorValue;
}

export interface SduiBarcodeProps {
  /** 符号にする文字（ASCII の表示できる文字 U+0020〜U+007E を 1〜80 文字）。空なら何も描かない。それ以外の文字・長すぎる値は報告して何も描かない。仕様 13 節。 */
  value?: (string | number | boolean) | SduiUnset;
  /** バーコードの種類（既定 code128。今はこれだけ）。 */
  format?: "code128" | SduiUnset;
  /** 線の色（既定は黒）。隙間は塗らない（後ろが透ける）。 */
  color?: SduiColorValue;
}

/** 数の並びのグラフ（仕様 13 節「グラフ」）。棒・折れ線・面・円・ドーナツ。幅は親いっぱい、高さは書かなければ 200。軸の範囲と目盛りは値からきりのよい値に決める。 */
export interface SduiChartProps {
  /** グラフの種類（既定 bar）。 */
  variant?: ("bar" | "line" | "area" | "pie" | "donut") | SduiUnset;
  /** 項目（200 まで）。オブジェクトの配列で、label と series の value のパスで名前と値を引く。データソースの値から ${…} でも渡せる。 */
  items?: ({
    [key: string]: unknown;
  } | SduiExpression)[] | SduiUnset;
  /** 項目の名前を引くパス（month、date.label）。横の軸・円の凡例に出す。 */
  label?: SduiPath | SduiUnset;
  /** 系列（1〜8）。{name, value, color}。円・ドーナツは 1 つ目だけを使う。 */
  series: {
    /** 凡例・読み上げの名前。 */
    name?: (string | number | boolean) | SduiUnset;
    /** 項目の値（数）を引くパス（sales）。 */
    value: SduiPath | SduiExpression;
    /** 系列の色（既定は決まった 8 色を順に）。 */
    color?: SduiColorValue;
    /** この系列の描き方（既定はグラフの variant）。棒と線を 1 つのグラフに重ねる（複合グラフ）ときに書く。円・ドーナツでは使わない。 */
    variant?: ("bar" | "line" | "area") | SduiUnset;
  }[] | SduiExpression;
  /** 棒・線・面を系列の順に積み上げるか（既定 false）。 */
  stacked?: boolean | SduiUnset;
  /** 縦の軸の下端（省略時は値から。棒・面は 0 を含める）。 */
  min?: number | SduiUnset;
  /** 縦の軸の上端（省略時は値から）。min より大きくする。 */
  max?: number | SduiUnset;
  /** 凡例を出すか（既定は円か系列が 2 つ以上なら true）。 */
  showLegend?: boolean | SduiUnset;
  /** 目盛りの横の線を出すか（既定 true）。 */
  showGrid?: boolean | SduiUnset;
  /** 目盛り・読み上げの値の前に付ける文字（¥ など）。 */
  valuePrefix?: (string | number | boolean) | SduiUnset;
  /** 目盛り・読み上げの値の後ろに付ける文字（% など）。 */
  valueSuffix?: (string | number | boolean) | SduiUnset;
  /** 読み上げの説明（省略時は「名前: 値」を並べたもの）。 */
  alt?: (string | number | boolean) | SduiUnset;
  /** 棒・面をグラデーションで塗るか（既定 false）。棒は値の端から下端へ、面は上から下へ薄くする。 */
  gradient?: boolean | SduiUnset;
  /** 線・面の線のつなぎ方（既定 linear）。smooth は値を飛び越えないなめらかな曲線。 */
  curve?: ("linear" | "smooth") | SduiUnset;
  /** 押す・横になぞると、その項目の名前と値を吹き出しで出すか（既定 false）。同じ項目をもう一度押すと消す。 */
  tooltip?: boolean | SduiUnset;
  /** 出たときに、棒を伸ばし・線を引き・円を回して描くか（既定 false。0.7 秒。視差効果を減らす設定では動かさない）。 */
  animate?: boolean | SduiUnset;
}

/** 表の文字の太さ（fontWeight と同じ書き方）。 */
export type SduiTableFontWeight = ("ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black") | number | SduiUnset;

/** 見た目付きのセル（仕様 13 節「表」のセルの見た目）。比べ表の ✓・×、値下げ前の価格の取り消し線、在庫の色分けなど。 */
export interface SduiTableCell {
  /** 文字（text と同じ読み方）。 */
  text?: (string | number | boolean) | SduiUnset;
  /** 文字の前に置くアイコンの名前（icon と同じ名前）。大きさは文字の 1.2 倍、色は文字の色。 */
  icon?: string | SduiUnset;
  /** 文字とアイコンの色（既定は列の color、それも無ければノードの文字の色）。 */
  color?: SduiColorValue;
  /** セルの塗り（行・列の塗りの上に重ねる）。 */
  background?: SduiColorValue;
  /** 文字の太さ（既定は列の fontWeight、それも無ければノードの太さ）。 */
  fontWeight?: SduiTableFontWeight;
  /** 文字の線（値下げ前の価格の取り消し線など）。 */
  textDecoration?: ("none" | "underline" | "strikethrough") | SduiUnset;
  /** 読み上げの文（アイコンだけのセルを「あり」と読ませるなど）。書けば文字の代わりに読む。 */
  alt?: string | SduiUnset;
}

/** 行と列のある表（仕様 13 節「表」）。セルは文字か、アイコン・色・塗り・太さ・線の付いたセル {text, icon, …}。幅は親いっぱい（上限の無い横の中では中身の幅）、高さは中身。列の幅は中身から決め、余りを中身の幅に比例して足す。ノードの onRowTap は、データの行を押したときに、その行（item。JSON に書いた行のまま）と rows の中の番号（index）で実行する。 */
export interface SduiTableProps {
  /** 列（1〜12）。文字（数・bool も）は見出しだけの列、オブジェクトは {title, align, width, key, color, background, fontWeight, sortable}。 */
  columns: ((string | number | boolean) | {
    /** 見出しの文字。 */
    title?: (string | number | boolean) | SduiUnset;
    /** セルと見出しの文字の横の揃え（既定 start）。 */
    align?: ("start" | "center" | "end") | SduiUnset;
    /** 固定の幅（セルの余白を含む）。省略時は中身から決める。 */
    width?: SduiLengthValue;
    /** オブジェクトの行で、この列のセルを引くパス（size、stock.count）。 */
    key?: SduiPath | SduiUnset;
    /** 列の文字の色（見出しは headerColor が勝つ。セルの color が勝つ）。 */
    color?: SduiColorValue;
    /** 列の塗り（見出しの行を含む。おすすめの列を目立たせるなど）。行の塗りの上、セルの塗りの下に重ねる。 */
    background?: SduiColorValue;
    /** 列のデータのセルの文字の太さ（見出しは semibold のまま。セルの fontWeight が勝つ）。 */
    fontWeight?: SduiTableFontWeight;
    /** 見出しを押してこの列で並べ替えられるか（表の bind があるときだけ押せる。既定 false）。 */
    sortable?: boolean | SduiUnset;
  })[] | SduiExpression;
  /** 行（500 まで）。値の配列（列の順にセル）か、列の key で引くオブジェクト。データソースの値から ${…} でも渡せる。 */
  rows?: (((string | number | boolean | null) | SduiTableCell)[] | {
    [key: string]: unknown;
  } | SduiExpression)[] | SduiUnset;
  /** 見出しの行を出すか（既定 true）。 */
  header?: boolean | SduiUnset;
  /** 見出しの行の文字の色（既定は列の color、それも無ければノードの文字の色）。 */
  headerColor?: SduiColorValue;
  /** 横に収まらないとき、表が自分で横にスクロールし、書き始め側のこの数の列を止めておく（既定 0 で止めず、列を縮めて折り返す）。列の数より少なくする。 */
  frozenColumns?: number | SduiUnset;
  /** 止めた列の下に敷く地（既定はプラットフォームの画面の地の色）。スクロールした列が透けないように。 */
  frozenBackground?: SduiColorValue;
  /** 並べ替えの状態 {column, descending}（column は sortable の列の番号）を読み書きする state の下のパス。sortable の列の見出しを押すと、同じ列なら向きを裏返し、ほかの列なら小さい順を書いてから onChange を実行する。null なら並べ替えない（仕様 13 節「表」）。 */
  bind?: SduiBind;
  /** 1 列目を見出しの列にするか（データの行の 1 列目を semibold にし、行の見出しとして読み上げる。既定 false）。 */
  rowHeader?: boolean | SduiUnset;
  /** 1 行おきに stripeColor で塗るか（既定 false）。 */
  striped?: boolean | SduiUnset;
  /** 区切りの線。rows は行の間（既定）、all は行と列の間、none は引かない。 */
  gridLines?: ("rows" | "all" | "none") | SduiUnset;
  /** 見出しの行の塗り（既定 #7676801F）。 */
  headerBackground?: SduiColorValue;
  /** 縞の行の塗り（既定 #7676800F）。 */
  stripeColor?: SduiColorValue;
  /** 区切りの線の色（既定はプラットフォームの既定。divider と同じ）。 */
  dividerColor?: SduiColorValue;
  /** セルの内側の余白（padding と同じ書き方。既定は横 12・縦 8）。 */
  cellPadding?: SduiLengthValue | {
    top?: SduiLengthValue;
    bottom?: SduiLengthValue;
    start?: SduiLengthValue;
    end?: SduiLengthValue;
    horizontal?: SduiLengthValue;
    vertical?: SduiLengthValue;
  };
}

/** 背景（仕様の 12 節）。色、線形のグラデーション {linear: {colors, stops, from, to}}、または放射状のグラデーション {radial: {colors, stops, center, radius}}。 */
export type SduiBackgroundValue = SduiColorValue | {
  /** 中心から外へ色を変える。形は枠と同じ縦横比の楕円で、半径は枠の幅・高さ × radius。 */
  radial: {
    colors: SduiColorValue[];
    stops?: number[] | SduiUnset;
    /** 中心。9 点の名前か {x, y}（0〜1。x は書き始めの辺から）。既定 center。 */
    center?: ("topStart" | "top" | "topEnd" | "start" | "center" | "end" | "bottomStart" | "bottom" | "bottomEnd") | {
      x?: number | SduiUnset;
      y?: number | SduiUnset;
    } | SduiUnset;
    /** 半径の、枠の幅・高さに対する割合（0 より大きく 10 以下。既定 0.5）。 */
    radius?: number | SduiUnset;
  };
} | {
  linear: {
    colors: SduiColorValue[];
    stops?: number[] | SduiUnset;
    from?: ("topStart" | "top" | "topEnd" | "start" | "center" | "end" | "bottomStart" | "bottom" | "bottomEnd") | SduiUnset;
    to?: ("topStart" | "top" | "topEnd" | "start" | "center" | "end" | "bottomStart" | "bottom" | "bottomEnd") | SduiUnset;
  };
};

/** スタイルの値が変わったときの動き（仕様の 12 節）。省略したキーは既定値（duration 300・curve easeInOut）。null は動かさない。 */
export type SduiAnimationValue = {
  duration?: SduiDurationValue;
  curve?: SduiCurveValue;
} | SduiUnset;

/** 動きの長さ（ミリ秒）。 */
export type SduiDurationValue = number | SduiUnset;

/** 速さの変わり方。spring はばね（duration はばねの周期）。 */
export type SduiCurveValue = ("easeInOut" | "easeIn" | "easeOut" | "linear" | "spring") | SduiUnset;

/** visible が変わって出入りするときの動き（仕様の 1.1 節）。column・row・stack・scroll の子で効く。名前だけか {type, edge, duration, curve}。null は動かさない。 */
export type SduiTransitionValue = ("fade" | "slide" | "scale") | {
  type: "fade" | "slide" | "scale";
  edge?: ("top" | "bottom" | "start" | "end") | SduiUnset;
  duration?: SduiDurationValue;
  curve?: SduiCurveValue;
} | SduiUnset;

/** 枠の外側に落とす影（仕様の 12 節）。数の意味は Figma のドロップシャドウと同じ。省略したキーは既定値（color #00000040・blur 4・x 0・y 4）。null は影なし。 */
export type SduiShadowValue = {
  color?: SduiColorValue;
  blur?: number | SduiUnset;
  x?: number | SduiUnset;
  y?: number | SduiUnset;
} | SduiUnset;

/** 描く位置のずらし（仕様の 12 節）。並びの大きさ・位置は変えず、描く所・押せる所・読み上げの枠だけを動かす。x の正は書き終わり側、y の正は下。省略したキーは 0。 */
export type SduiOffsetValue = {
  x?: number | SduiUnset;
  y?: number | SduiUnset;
} | SduiUnset;

/** 指定なし（null）か、評価してから読む ${式}。 */
export type SduiUnset = null | SduiExpression;

/** アプリの骨格のドキュメント（SduiAppDocument.parse で読む。仕様の 18 節）。下のタブの並び・名前・アイコン・各タブの最初の画面・バッジを、画面ドキュメントとは別の JSON で決める。 */
export interface SduiApp {
  version?: number | null;
  /** 最初に選ぶタブの id。省略・null は最初のタブ。 */
  initialTab?: string | null;
  /** アプリ全体（タブのバーと画面）の見た目。省略・null はテーマの appearance に従う（仕様の 18 節）。 */
  appearance?: "system" | "light" | "dark" | null;
  /** アプリが使うテーマの名前（仕様の 18 節）。配信の名前付きテーマ（/v1/themes/<名前>）を指し、テーマを取って渡すのはアプリ。省略・null はホストの既定のテーマ。 */
  theme?: string | null;
  /** 下のタブのバーの色（仕様の 18 節）。色は #RGB・#RGBA・#RRGGBB・#RRGGBBAA か、テーマの @color/名前（描く見た目の色で引く）。省略は OS の既定。 */
  tabBar?: {
    /** 選んでいるタブのアイコンと文字の色。 */
    tint?: `@color/${string}` | `#${string}` | null;
    /** バーの背景の色。 */
    background?: `@color/${string}` | `#${string}` | null;
  } | null;
  /** 上のバー（画面のタイトルのバー）の色（仕様の 18 節）。色は tabBar と同じ書き方。省略は OS の既定（ボタン・題は見た目の向きに合った OS の色）。 */
  navigationBar?: {
    /** バーの背景の色。 */
    background?: `@color/${string}` | `#${string}` | null;
    /** バーのボタン（戻る・閉じる・actions）の色。画面の中のボタンには伝わらない。 */
    tint?: `@color/${string}` | `#${string}` | null;
    /** 題の文字の色。 */
    title?: `@color/${string}` | `#${string}` | null;
  } | null;
  /** タブを切り替えるときの動き（仕様の 18 節）。standard（既定）はその OS の標準（Android は Material のフェードスルー、iOS はすぐ切り替える）、none は動かさない。 */
  tabTransition?: "standard" | "none" | null;
  links?: SduiLinks;
  tabs: {
    /** アプリの中で一意の名前。 */
    id: string;
    /** タブの名前（${式} を書ける。式の env はアプリが渡す）。 */
    label: string | number | boolean;
    /** アイコンの名前（仕様の 13.5 節）。 */
    icon?: string | null;
    /** 選んでいるときのアイコンの名前。省略なら icon + .fill が組み込みにあればそれ、無ければ icon。 */
    selectedIcon?: string | null;
    /** アイコンの画像（絵の形だけを使い、名前のアイコンと同じ色で塗る）。取るのはアプリ。取れるまで・取れないときは icon の絵で描くので、icon も書く。 */
    iconImage?: {
      /** 画像の URL。 */
      url: string;
      /** 選んでいるときの画像の URL。省略なら url。 */
      selectedUrl?: string | null;
    } | null;
    /** タブの最初の画面の route（navigate の route と同じ）。 */
    route: string;
    /** 最初の画面の params（env.route に入る）。 */
    params?: unknown;
    /** バッジ。1 以上の整数は数字（99 を超えたら 99+）、文字列はそのまま、true は印だけ。null・false・空文字・1 未満は出さない。${式} を書ける。 */
    badge?: string | number | boolean | null;
  }[];
}

/** URL から開く画面の対応表（SduiDeepLinks.parse で読む。アプリの骨格の links。仕様の 18.2 節）。書いた順に当て、最初に当たった対応の route・params・presentation で開く。 */
export type SduiLinks = {
  /** URL のパスのパターン。/ で始め、/ で区切る。区切りは文字（%XX のパーセントエンコード可）か、区切り全体の {名前}（英字か _ で始まり、英数字と _）。同じ名前は 1 回だけ。? と # は書けない。 */
  pattern: string;
  /** 開く画面の route（navigate の route と同じ）。 */
  route: string;
  /** 開く画面の params のひな形。文字列の中の {名前} を、パスで取った値かクエリの値に置き換える（文字列がちょうど {名前} で値が無ければ null、一部なら空文字）。 */
  params?: unknown;
  /** 開き方。省略・null は push。 */
  presentation?: "push" | "modal" | "sheet" | "root" | null;
}[] | null;

/** アプリのテーマ（SduiTheme.parse で読む。仕様の 15 節）。props の @color/・@space/・@radius/・@typography/・@style/ が参照する。値の null は無いもの。 */
export type SduiTheme = {
  /** 端末のライト・ダークに合わせる（system。既定）か、どちらかに固定する（light・dark。世界観を 1 つの見た目で出すアプリ向け）か（仕様の 15.3 節）。 */
  appearance?: "system" | "light" | "dark" | null;
  /** @color/名前 → 色。{light, dark} と書くと、描く見た目で色を選ぶ（仕様の 15.3 節）。 */
  colors?: {
    [key: string]: `#${string}` | {
      light: `#${string}`;
      dark: `#${string}`;
    } | null;
  } | null;
  spaces?: {
    [key: string]: number | null;
  } | null;
  radii?: {
    [key: string]: number | null;
  } | null;
  typography?: {
    [key: string]: {
      fontSize?: number | null;
      fontWeight?: ("ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black" | null) | number;
    } | null;
  } | null;
  /** @style/名前 → 12 節のスタイルのキーだけのオブジェクト（仕様の 15.1 節）。 */
  styles?: {
    [key: string]: {
      padding?: SduiLengthValue | {
        top?: SduiLengthValue;
        bottom?: SduiLengthValue;
        start?: SduiLengthValue;
        end?: SduiLengthValue;
        horizontal?: SduiLengthValue;
        vertical?: SduiLengthValue;
      };
      width?: SduiLengthValue | "fill";
      height?: SduiLengthValue | "fill";
      minWidth?: SduiLengthValue;
      maxWidth?: SduiLengthValue;
      minHeight?: SduiLengthValue;
      maxHeight?: SduiLengthValue;
      aspectRatio?: number | SduiUnset;
      background?: SduiBackgroundValue;
      cornerRadius?: SduiCornerRadiusValue;
      border?: {
        width?: SduiLengthValue;
        color: SduiColorValue;
      } | SduiUnset;
      opacity?: number | SduiUnset;
      shadow?: SduiShadowValue;
      offset?: SduiOffsetValue;
      animation?: SduiAnimationValue;
      blur?: number | SduiUnset;
      material?: ("ultraThin" | "thin" | "regular" | "thick") | SduiUnset;
      ignoresSafeArea?: ("top" | "bottom" | "all") | SduiUnset;
      backgroundIgnoresSafeArea?: ("top" | "bottom" | "all") | SduiUnset;
      /** テーマの文字の組み合わせ（@typography/名前）。fontSize・fontWeight を書けばそちらが勝つ（仕様の 15 節）。 */
      typography?: `@typography/${string}` | SduiUnset;
      fontSize?: number | SduiUnset;
      fontWeight?: ("ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black") | number | SduiUnset;
      color?: SduiTextColorValue;
      textAlign?: ("start" | "center" | "end") | SduiUnset;
      maxLines?: number | SduiUnset;
      /** maxLines の行に入りきらない文字を、字の大きさをこの割合まで縮めて入れる（仕様の 12 節）。 */
      minimumScaleFactor?: number | SduiUnset;
      /** 入りきらない文字の切り方（仕様の 12 節）。ellipsis は末尾を …、clip は … を付けずに入る行だけを描く。 */
      textOverflow?: ("ellipsis" | "clip") | SduiUnset;
      /** 利用者の文字の大きさの設定に従う範囲（仕様の 12 節）。system は設定のとおり、fixed は拡大しない、数は標準の大きさの何倍までか。子孫の文字にも効く。 */
      textScaling?: ("system" | "fixed") | number | SduiUnset;
      /** 書体（仕様の 12 節）。system・serif・monospace・rounded、またはアプリが登録した @font/名前。 */
      fontFamily?: ("system" | "serif" | "monospace" | "rounded") | string | SduiUnset;
      italic?: boolean | SduiUnset;
      /** 行の高さ（pt / sp）。 */
      lineHeight?: number | SduiUnset;
      /** 文字の間隔（pt / sp）。負で詰める。 */
      letterSpacing?: number | SduiUnset;
      textDecoration?: ("none" | "underline" | "strikethrough") | SduiUnset;
    } | null;
  } | null;
  /** type → いつも先に重ねる名前付きのスタイル（@style/名前 かその配列。仕様の 15.1 節）。type のキーがあれば、組み込みの既定（15.2 節。button の標準の塗りのボタン）の代わりになる。空の配列なら何も重ねない。 */
  defaults?: {
    [key: string]: SduiStyleReference | SduiStyleReference[] | null;
  } | null;
} | null;

/** 名前付きのスタイルの参照 @style/名前（仕様の 15.1 節）。 */
export type SduiStyleReference = `@style/${string}`;

/** 角丸の半径。長さなら 4 つの角に同じ値、オブジェクトなら角ごと（左右は書字方向。書かない角は 0。仕様の 12 節）。 */
export type SduiCornerRadiusValue = SduiLengthValue | {
  topStart?: SduiLengthValue;
  topEnd?: SduiLengthValue;
  bottomStart?: SduiLengthValue;
  bottomEnd?: SduiLengthValue;
};

/** 長さ（iOS は pt、Android は dp）。0〜10000、またはテーマの @space/名前・@radius/名前（仕様の 15 節）。 */
export type SduiLengthValue = number | (`@space/${string}` | `@radius/${string}`) | SduiUnset;

/** 1 列の最小の幅（iOS は pt、Android は dp）。1〜10000、またはテーマの @space/名前・@radius/名前。 */
export type SduiColumnWidthValue = number | (`@space/${string}` | `@radius/${string}`) | SduiUnset;

/** #RGB・#RGBA・#RRGGBB・#RRGGBBAA、またはテーマの @color/名前（仕様の 15 節）。 */
export type SduiColorValue = `@color/${string}` | `#${string}` | SduiUnset;

/** 名前付きのデータソース。結果は data.<名前> に { status, value, error } で入る（式から見える名前）。ノードに書いたものはそのノードの子孫からだけ見え、内側が優先（仕様の 11.1 節）。 */
export type SduiDataSources = {
  [key: string]: SduiDataSource;
} | null;

export interface SduiDataSource {
  /** アプリの Fetcher に渡すリクエストの記述。中の ${} は評価してから渡す。ライブラリは中身を解釈しない。 */
  request: unknown;
  load?: "onAppear" | "manual";
  reloadOn?: string[];
  /** 取得前の value。 */
  initial?: unknown;
  /** 購読型の取得（アプリの Fetcher が値を流し続ける）で値が届いたときの扱い。replace は差し替え、append は今の値に足す（配列は後ろにつなぎ、文字列は連結する。新しい取得の最初の値は initial から足し直す。paging とは一緒に使えない。仕様 11.4 節）。1 回きりの取得はどちらでも差し替え。 */
  mode?: "replace" | "append";
  /** mode が append のときに残す項目の数（配列）・コードポイントの数（文字列）。超えたら古い側から捨てる。 */
  limit?: number;
  /** 表示中に、前の取得が終わってからこの秒数ごとに取得し直す（5〜86400。範囲の外は範囲に収めて報告。続けて失敗したら間隔を 2・4・8 倍に延ばす。仕様 11.3 節）。${式} も書け、取得が終わるたびと時が来たときに評価し直す（null・0 以下なら止める。お届け済みの注文の配送状況など）。 */
  refreshInterval?: number | SduiUnset;
  /** 続きのページを足す取り方（loadMore。仕様 11.2 節）。パスは 1 ページ分の応答の中のパス。request の ${page.cursor}・${page.index} で次のページを指す。 */
  paging?: {
    /** 項目の配列のパス。空文字なら応答そのものが配列。 */
    items: string;
    /** 次のページを指す値のパス（page.cursor に入る）。 */
    cursor?: SduiPath | null;
    /** 続きがあるかの真偽のパス。無ければ空のページが来るまで続きがあるとみなす。 */
    hasMore?: SduiPath | null;
    /** 続きのページを足す向き。append は今の項目の後ろ、prepend は前（チャットの古いメッセージを上へ読み返す一覧）。 */
    direction?: "append" | "prepend" | null;
  } | null;
}

/** ドット区切りのパス（form.email、items.0.done）。 */
export type SduiPath = string;

/** 入力・スクロールが書く state の下のパス。区切りは setState と同じく 256 まで（仕様 9 節・13.1 節）。 */
export type SduiStatePath = string;

/** アクション 1 つ・アクションの配列・{ do, finally } のどれか。 */
export type SduiActionList = null | SduiAction | SduiAction[] | ({
  do: null | SduiAction | SduiAction[];
  finally?: null | SduiAction | SduiAction[];
  concurrency?: "drop" | "replace";
  debounceMs?: number;
} | {
  do?: null | SduiAction | SduiAction[];
  finally: null | SduiAction | SduiAction[];
  concurrency?: "drop" | "replace";
  debounceMs?: number;
});

/** alert のボタン。cancel は 1 つの alert に 1 つまで（alert の buttons で確かめる）。 */
export interface SduiAlertButton {
  label: {};
  role?: "default" | "cancel" | "destructive" | null;
  onTap?: SduiActionList;
}

/** スクロールの位置に合わせて子の見た目を毎フレーム変える効果（仕様 13.9 節）。効くのは自分でスクロールする縦の scroll のすぐ中の子だけ。位置は state に書かない。部品を使うノードに書くと中身のルートのものに代わる。ほかのキーは読まない。 */
export type SduiScrollEffect = {
  /** 中身を先頭より手前へ引っ張った分だけ、下の辺の中央を中心に大きくする（引き伸ばし）。効くのは最初の子だけ。 */
  stretch?: boolean | null;
  /** 上へ送った量に掛けて子を下へずらす割合（視差）。0.5 なら中身の半分の速さで動く。 */
  parallax?: number | null;
  /** 上へ送った量に合わせ、子の高さの分で透明にしていく。 */
  fade?: boolean | null;
} | null;

/** 一覧の行を横に払うと出すボタン（仕様 14.1 節）。効くのは縦の list の template のルート（行）だけで、ほかの所では書いても何もしない。ボタンは menu の項目と同じ形で、行の端に近い方から JSON の順に並べる。ほかのキーは読まない。 */
export type SduiSwipeActions = {
  /** 行の始まりの側（左から右の言語では左）から払い出すボタン。 */
  leading?: SduiMenuItem[] | null;
  /** 行の終わりの側（左から右の言語では右）から払い出すボタン。 */
  trailing?: SduiMenuItem[] | null;
  /** 端まで払い切ったら、その側の先頭のボタンを実行するか。 */
  fullSwipe?: boolean | null;
} | null;

/** button・icon の menu の項目（仕様 13 節）と、一覧の行を払うと出すボタン（swipeActions）。label は ${} を書ける。 */
export interface SduiMenuItem {
  label: {};
  icon?: string | null;
  role?: "default" | "destructive" | null;
  onTap?: SduiActionList;
}

export interface SduiActionBase {}

export interface SduiSetStateAction extends SduiActionBase {
  type: "setState";
  path: SduiPath | SduiExpression;
  value?: unknown;
}

export interface SduiReloadAction extends SduiActionBase {
  type: "reload";
  source: string;
}

export interface SduiLoadMoreAction extends SduiActionBase {
  type: "loadMore";
  source: string;
}

export interface SduiRequestAction extends SduiActionBase {
  type: "request";
  /** アプリの Fetcher に渡すリクエストの記述（データソースの request と同じ）。 */
  request: {};
  onSuccess?: SduiActionList;
  onFailure?: SduiActionList;
}

export interface SduiNavigateAction extends SduiActionBase {
  type: "navigate";
  route: {};
  params?: unknown;
  presentation?: "push" | "modal" | "sheet" | "root" | null;
  detents?: ("medium" | "large")[] | null;
  /** 画面の移り方（仕様 1.3 節）。standard（既定）は OS の標準、none は動かさない、fade はクロスフェード。push・modal のときだけ読む。戻るときは開いたときの逆（指に付いて動く OS の戻る操作は OS の動きのまま）。 */
  transition?: "standard" | "none" | "fade" | null;
  /** 開いた画面が back の result で値を返したときに、この画面で実行する列（一時スコープの result で値を読む。仕様 1.5 節）。root では走らないので、空の列か null だけ。 */
  onResult?: SduiActionList;
}

export interface SduiOpenURLAction extends SduiActionBase {
  type: "openURL";
  url: {};
}

export interface SduiBackAction extends SduiActionBase {
  type: "back";
  /** 開いた側の navigate の onResult に返す値（式を含む JSON。null も値。書かなければ値を返さない。仕様 1.5 節）。 */
  result?: unknown;
}

export interface SduiTrackAction extends SduiActionBase {
  type: "track";
  name: {};
  params?: unknown;
}

export interface SduiCallAction extends SduiActionBase {
  type: "call";
  name: string;
  args?: unknown;
}

export interface SduiIfAction extends SduiActionBase {
  type: "if";
  condition: unknown;
  then?: SduiActionList;
  else?: SduiActionList;
}

export interface SduiCustomAction extends SduiActionBase {
  type: "custom";
  name: string;
  params?: unknown;
  onSuccess?: SduiActionList;
  onFailure?: SduiActionList;
}

export interface SduiAlertAction extends SduiActionBase {
  type: "alert";
  title: {};
  message?: unknown;
  style?: "alert" | "actionSheet" | null;
  buttons?: SduiAlertButton[] | null;
}

export interface SduiToastAction extends SduiActionBase {
  type: "toast";
  message: {};
}

export interface SduiShareAction extends SduiActionBase {
  type: "share";
  text?: unknown;
  url?: unknown;
}

export interface SduiCopyAction extends SduiActionBase {
  type: "copy";
  text: {};
}

export interface SduiHapticAction extends SduiActionBase {
  type: "haptic";
  style?: "light" | "medium" | "success" | "warning" | "error" | null;
}

export interface SduiOpenSettingsAction extends SduiActionBase {
  type: "openSettings";
}

export interface SduiRequestReviewAction extends SduiActionBase {
  type: "requestReview";
}

export interface SduiFocusAction extends SduiActionBase {
  type: "focus";
  /** フォーカスを移す textField のノードの id（${} で組み立てられる）。null ならフォーカスを外してキーボードを下げる（仕様の 9 節）。 */
  id: string | null;
}

export interface SduiScrollToAction extends SduiActionBase {
  type: "scrollTo";
  /** 動かす scroll・list・grid の id。 */
  target: string;
  /** 先頭（top）か末尾（bottom）。横の並びでは左端・右端。 */
  to?: "top" | "bottom" | null;
  /** scroll のすぐ中の子の id、list・grid の項目のキー（key で引いた値）。文字列か数値。${式} を書ける。 */
  key?: unknown;
  /** key の先を、並びの枠のどこに合わせるか。start は先頭の側、center は真ん中（端まで動ききる項目は端で止まる）。既定 start。key のときだけ効く。 */
  align?: "start" | "center" | null;
  /** 動きを付けるか。 */
  animated?: boolean | null;
}

export interface SduiSwipeCardAction extends SduiActionBase {
  type: "swipeCard";
  /** 払う swipeCards の id（書いたとおりの文字列で引く）。 */
  target: string;
  /** 払う向き（画面の向き。書字方向で入れ替えない）。 */
  direction: "left" | "right";
}

export type SduiAction =
  | SduiSetStateAction
  | SduiReloadAction
  | SduiLoadMoreAction
  | SduiRequestAction
  | SduiNavigateAction
  | SduiOpenURLAction
  | SduiBackAction
  | SduiTrackAction
  | SduiCallAction
  | SduiIfAction
  | SduiCustomAction
  | SduiAlertAction
  | SduiToastAction
  | SduiShareAction
  | SduiCopyAction
  | SduiHapticAction
  | SduiOpenSettingsAction
  | SduiRequestReviewAction
  | SduiFocusAction
  | SduiScrollToAction
  | SduiSwipeCardAction
  | SduiAppAction;

/** SwiftUI / Jetpack Compose の両方で共有する画面ドキュメント（スキーマ v1）。仕様は docs/spec/schema-v1.md。ノード単体（旧形式）も body として読む。 */
export type SduiScreen = SduiDocument | SduiNode;
