// 見本の描画の、折り返しの並び（`row` の `wrap`）と `grid` の列（仕様 13・14.1 節）。React に触れない。
//
// `minColumnWidth` は CSS の `repeat(auto-fit / auto-fill, minmax(…))` に任せる。横に上限の無い所（横の `scroll` の中など）では、
// 書かないときと同じに並べる。

import type { CSSProperties } from "react";
import type { Json, JsonObject } from "./json.ts";
import { px } from "./preview-style.ts";

/** 列が入るかの許し（1 列ごと。SduiFlowLayout.columnTolerance と同じ）。 */
const TOLERANCE = 0.25;

/** 1 列の最小の幅の CSS（許しを引いたもの。1 以上の長さ。読めなければ `null`＝書かないのと同じ）。 */
function columnWidthOf(value: Json | undefined): string | null {
  const width = px(value);
  return width === undefined || width < 1 ? null : `${width - TOLERANCE}px`;
}

const LINE_ALIGNMENTS: Readonly<Record<string, string>> = { center: "center", end: "flex-end" };

/**
 * 折り返しの並びの並べ方。`minColumnWidth` があれば同じ幅の列に並べる（列は子の数まで。子は列の書き始めの側に置く）。
 * 無ければ、入るだけ並べて `lineAlignment` に寄せる。`unbounded`（横に上限が無い）なら 1 行。
 */
export function wrapStyle(props: JsonObject, unbounded = false): CSSProperties {
  if (unbounded) return { display: "flex", flexWrap: "nowrap" };
  const column = columnWidthOf(props.minColumnWidth);
  if (column !== null) return { display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${column}), 1fr))`, justifyItems: "start" };
  const align = typeof props.lineAlignment === "string" ? LINE_ALIGNMENTS[props.lineAlignment] : undefined;
  return { display: "flex", flexWrap: "wrap", ...(align === undefined ? {} : { justifyContent: align }) };
}

/** `grid` の列。`minColumnWidth` があれば幅から決め（少ない項目でも升は空けておく）、無ければ `columns`（既定 2）。 */
export function gridColumns(props: JsonObject, unbounded = false): string {
  const column = unbounded ? null : columnWidthOf(props.minColumnWidth);
  if (column !== null) return `repeat(auto-fill, minmax(min(100%, ${column}), 1fr))`;
  const columns = typeof props.columns === "number" && Number.isInteger(props.columns) && props.columns >= 1 && props.columns <= 12 ? props.columns : 2;
  return `repeat(${columns}, minmax(0, 1fr))`;
}
