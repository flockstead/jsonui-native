// Figma のノードを、変換に要るものだけ抜き出した素のデータ。
// プラグインの本体（code.ts）が Figma の SceneNode から作り、変換（convert.ts）はこれだけを読む。
// Figma の API に触らないので、Node のテストで変換を確かめられる。

/** 0〜1 の RGB（Figma の RGB と同じ）。 */
export interface FigmaColor {
  r: number;
  g: number;
  b: number;
}

/** 塗り・線の 1 枚。`variable` は色に結び付けた Variable の名前、`style` は塗りのスタイルの名前（Variable が優先）。 */
export type FigmaPaint =
  | { type: "SOLID"; color: FigmaColor; opacity?: number; visible?: boolean; variable?: string | null; style?: string | null }
  | { type: "IMAGE"; visible?: boolean }
  | { type: string; visible?: boolean };

/** Auto Layout の主軸の揃え。 */
export type FigmaPrimaryAlign = "MIN" | "CENTER" | "MAX" | "SPACE_BETWEEN" | "SPACE_EVENLY" | "SPACE_AROUND";
/** Auto Layout の交差軸の揃え。 */
export type FigmaCounterAlign = "MIN" | "CENTER" | "MAX" | "BASELINE";
/** Auto Layout の中での大きさの決め方。 */
export type FigmaSizing = "FIXED" | "HUG" | "FILL";

/** 長さのプロパティに結び付けた Variable の名前（キーは Figma の boundVariables と同じ）。 */
export interface FigmaBoundLengths {
  paddingTop?: string;
  paddingBottom?: string;
  paddingLeft?: string;
  paddingRight?: string;
  itemSpacing?: string;
  counterAxisSpacing?: string;
  cornerRadius?: string;
  strokeWeight?: string;
}

/** 変換に渡すノード。Figma の値が混在（figma.mixed）のときは `null` にする。 */
export interface FigmaNode {
  /** Figma の type（FRAME・TEXT・RECTANGLE・INSTANCE など）。 */
  type: string;
  name: string;
  visible?: boolean;
  width: number;
  height: number;
  opacity?: number;
  /** 回転（度）。 */
  rotation?: number;
  /** 見えているエフェクト（影・ぼかし）の数。 */
  effects?: number;

  /** Auto Layout。NONE・省略は絶対配置。 */
  layoutMode?: "NONE" | "HORIZONTAL" | "VERTICAL" | "GRID";
  layoutWrap?: "NO_WRAP" | "WRAP";
  paddingTop?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  paddingRight?: number;
  itemSpacing?: number;
  /** 折り返す並び（layoutWrap が WRAP）の行の間。 */
  counterAxisSpacing?: number;
  /** 折り返す並びを、この幅以上で入るだけの同じ幅の列に並べる（row の minColumnWidth）。Figma には無い。HTML の取り込みが書く。 */
  minColumnWidth?: number;
  primaryAxisAlignItems?: FigmaPrimaryAlign;
  counterAxisAlignItems?: FigmaCounterAlign;
  /** 親の Auto Layout の中での大きさの決め方。 */
  layoutSizingHorizontal?: FigmaSizing;
  layoutSizingVertical?: FigmaSizing;
  /**
   * 幅・高さの下限と上限（Figma の同じ名前のプロパティ。余白・枠線を含む）。HTML の取り込みが使う。プラグインはまだ読まない。
   */
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  /** 親の Auto Layout の流れから外して置いたもの。 */
  layoutPositioning?: "AUTO" | "ABSOLUTE";
  /** はみ出したときにスクロールさせる向き（プロトタイプの設定）。 */
  overflowDirection?: "NONE" | "HORIZONTAL" | "VERTICAL" | "BOTH";

  fills?: FigmaPaint[] | null;
  strokes?: FigmaPaint[] | null;
  strokeWeight?: number | null;
  cornerRadius?: number | null;
  bound?: FigmaBoundLengths;

  /** TEXT の文字。 */
  characters?: string;
  fontSize?: number | null;
  /** 100〜900。 */
  fontWeight?: number | null;
  textAlignHorizontal?: "LEFT" | "CENTER" | "RIGHT" | "JUSTIFIED";
  /** 文字のスタイルの名前（@typography/ にする）。 */
  textStyle?: string | null;
  /** 文字を省略する行数（textTruncation が ENDING のとき）。行数の無い（高さで切る）省略は null。 */
  maxLines?: number | null;
  /** 大文字・小文字の変換（ORIGINAL 以外は書き出せない）。 */
  textCase?: string | null;
  /** 下線・取り消し線（NONE 以外は書き出せない）。 */
  textDecoration?: string | null;
  /** 下線・取り消し線の形（波線・点線）・色・太さ・位置が既定でない（書き出せない）。 */
  textDecorationCustom?: boolean;

  /** INSTANCE のもとのコンポーネント。バリアントならコンポーネントセットの名前。 */
  component?: { name: string; properties: Record<string, string | boolean> } | null;

  children?: FigmaNode[];
}
