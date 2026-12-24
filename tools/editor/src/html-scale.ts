// 拡大・縮小の transform の前処理（純粋な関数。DOM に触らない）。
// 作り込んだ型のページは、決まった大きさ（例えば 374×460）で組んだ部品を transform: scale() で枠の大きさへ縮めて置くことがある。
// 描いた箱（位置と大きさ）は縮めた後の値だが、計算済みのスタイル（文字の大きさ・余白・角丸など）は縮める前の値のままなので、
// 取り込みが縮める前の文字の大きさで描き、小さな札の名前が 2 倍の大きさで「…」に切れていた。
// 上下左右とも同じ割合の拡大・縮小（回転・傾きなし）なら、その要素と子孫の長さのスタイルに割合を掛け、transform は移動だけを残す。
import type { SnapshotBox, SnapshotRun, SnapshotStyle } from "./html-snapshot-types.ts";

/** 木をたどる深さの上限。 */
const MAX_DEPTH = 512;
/** 1 と同じとみなす割合の差。 */
const SAME = 0.001;
/** 読む割合の範囲（これより小さい・大きいものは見せない仕掛けか、読み違い）。 */
const MIN_SCALE = 0.05;
const MAX_SCALE = 20;

/** 自分の座標で決まる長さ（自分の transform で縮む）。 */
const OWN_LENGTHS = [
  "font-size", "line-height", "letter-spacing",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "row-gap", "column-gap", "min-width", "min-height", "max-width", "max-height",
] as const satisfies ReadonlyArray<keyof SnapshotStyle>;
/** 親の座標で決まる長さ（自分の transform では縮まず、祖先の transform で縮む）。 */
const PARENT_LENGTHS = ["margin-top", "margin-right", "margin-bottom", "margin-left"] as const satisfies ReadonlyArray<keyof SnapshotStyle>;

/** 上下左右とも同じ割合の拡大・縮小の transform の割合と移動。それ以外（回転・傾き・縦横で違う割合・3D・無し）は null。 */
export function uniformScale(transform: string | undefined): { scale: number; tx: number; ty: number } | null {
  if (transform === undefined) return null;
  const m = /^matrix\(([^)]*)\)$/.exec(transform.trim());
  if (m === null) return null;
  const v = m[1]!.split(",").map((s) => Number(s.trim()));
  if (v.length !== 6 || !v.every(Number.isFinite)) return null;
  const [a, b, c, d, tx, ty] = v as [number, number, number, number, number, number];
  if (b !== 0 || c !== 0 || Math.abs(a - d) > SAME || a < MIN_SCALE || a > MAX_SCALE || Math.abs(a - 1) <= SAME) return null;
  return { scale: a, tx, ty };
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** px の長さ（"12px"・"-3.5px"）に割合を掛ける。px でない値（normal・auto・% など）はそのまま。 */
function scaled(value: string | undefined, factor: number): string | undefined {
  if (value === undefined) return undefined;
  const m = /^(-?\d+(?:\.\d+)?(?:e-?\d+)?)px$/.exec(value.trim());
  return m === null ? value : `${round(Number(m[1]) * factor)}px`;
}

function scaleStyle(style: SnapshotStyle, own: number, outer: number): SnapshotStyle {
  const out: SnapshotStyle = { ...style };
  if (own !== 1) for (const key of OWN_LENGTHS) if (style[key] !== undefined) out[key] = scaled(style[key], own);
  if (outer !== 1) for (const key of PARENT_LENGTHS) if (style[key] !== undefined) out[key] = scaled(style[key], outer);
  return out;
}

const scaleRuns = (runs: SnapshotRun[] | undefined, factor: number): SnapshotRun[] | undefined =>
  runs === undefined || factor === 1 ? runs : runs.map((run) => (run.fontSize === undefined ? run : { ...run, fontSize: scaled(run.fontSize, factor) ?? run.fontSize }));

/**
 * 同じ名前の兄弟が違う transform を持つ札（カルーセルで今の札だけ大きく、隣の札を縮めて見せる飾り）は、縮みを動きの途中の見た目とみなして当てない。
 * 札を pager などに置き換えると、どの札も同じ大きさで描くので。
 */
const effect = (box: SnapshotBox, siblings: readonly SnapshotBox[]): boolean =>
  siblings.some((other) => other !== box && other.name === box.name && (other.style.transform ?? "none") !== (box.style.transform ?? "none"));

function visit(box: SnapshotBox, outer: number, depth: number, siblings: readonly SnapshotBox[]): SnapshotBox {
  if (depth > MAX_DEPTH) return box;
  const transform = effect(box, siblings) ? null : uniformScale(box.style.transform);
  const own = transform === null ? outer : outer * transform.scale;
  let changed = false;
  const children = box.children.map((child) => {
    const next = visit(child, own, depth + 1, box.children);
    if (next !== child) changed = true;
    return next;
  });
  if (own === 1 && outer === 1 && !changed) return box;
  let style = own === 1 && outer === 1 ? box.style : scaleStyle(box.style, own, outer);
  // 移動だけを残す（transform は absolute の子の包含ブロックを決めるので、外さずに移動だけの形にする）。
  if (transform !== null) style = { ...style, transform: `matrix(1, 0, 0, 1, ${transform.tx}, ${transform.ty})` };
  const runs = scaleRuns(box.runs, own);
  const { centerLimit: limit, minColumn, columnsAt, ...kept } = box.written ?? {};
  // 列の数が変わる画面の幅（columnsAt）は、縮めた箱の幅とそのまま比べられないので外す。
  const written =
    box.written === undefined || own === 1
      ? {}
      : { written: { ...kept, ...(limit === undefined ? {} : { centerLimit: round(limit * own) }), ...(minColumn === undefined ? {} : { minColumn: round(minColumn * own) }) } };
  return { ...box, style, ...(runs === undefined ? {} : { runs }), ...written, children };
}

/** 同じ割合の拡大・縮小の transform を、その要素と子孫の長さのスタイルに当てた木を返す（変わらなければ同じ箱）。 */
export function applyScales(root: SnapshotBox): SnapshotBox {
  return visit(root, 1, 0, []);
}
