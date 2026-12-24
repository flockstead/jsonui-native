// `html`（仕様 13.7.1 節）の表の、マスの置き場所（結合を解いた行・列）を決める。コアの `SduiHtmlTable` の写しで、共有の表
// （schema/samples/components/html.json）で同じ結果になることを確かめる。React に触れない。

/** 列・行の上限（部品 `table` と同じ）。超えた表は、マスの中身を縦に並べる。 */
export const MAX_TABLE_COLUMNS = 12;
export const MAX_TABLE_ROWS = 500;
/** 詰める前の列の番号の上限。1 行に始まるマスが上限（12）を超えない限り届かない。 */
const MAX_RAW_COLUMNS = MAX_TABLE_COLUMNS * MAX_TABLE_COLUMNS;

/** 表の区切り。行はこの順に置く。 */
export type TableSection = "head" | "body" | "foot";
const SECTIONS: readonly TableSection[] = ["head", "body", "foot"];

/** またぐ数。`rowSpan` の 0 は、区切りの終わりまで。 */
export interface TableSpans {
  columnSpan: number;
  rowSpan: number;
}

/** 書いた行。 */
export interface TableRow<C extends TableSpans> {
  section: TableSection;
  /** 書いた区切りの番号（`tbody` が 2 つあれば別の番号）。またぐマスは、この番号の変わる所で止まる。 */
  group: number;
  cells: C[];
}

/** 置いたマス。 */
export interface PlacedCell<C> {
  cell: C;
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
}

export interface TableGrid<C> {
  columnCount: number;
  rowCount: number;
  cells: PlacedCell<C>[];
}

/** 行を `thead`・ほか・`tfoot` の順に並べる（同じ区切りの中は書いた順）。 */
export const orderedRows = <C extends TableSpans>(rows: readonly TableRow<C>[]): TableRow<C>[] =>
  SECTIONS.flatMap((section) => rows.filter((row) => row.section === section));

/**
 * マスの置き場所。`rows` は `orderedRows` の順。前のマスが下へまたいでいる列を避けて左から置き、先に置いたマスと重なる所までは広げない。
 * どのマスも始まらない行・列は詰める。1 列以下・列か行が上限を超える表は null（表にしない）。
 */
export function placeCells<C extends TableSpans>(rows: readonly TableRow<C>[]): TableGrid<C> | null {
  /** 列ごとの、次に空く行。 */
  const free: number[] = [];
  const isFree = (column: number, row: number): boolean => (free[column] ?? 0) <= row;
  const placed: PlacedCell<C>[] = [];
  let sectionEnd = 0;
  for (const [r, row] of rows.entries()) {
    if (r === sectionEnd) while (rows[sectionEnd]?.group === row.group) sectionEnd++;
    let c = 0;
    for (const cell of row.cells) {
      while (!isFree(c, r)) c++;
      if (c >= MAX_RAW_COLUMNS) return null;
      let columnSpan = 1;
      while (columnSpan < cell.columnSpan && isFree(c + columnSpan, r)) columnSpan++;
      const end = cell.rowSpan === 0 ? sectionEnd : Math.min(r + cell.rowSpan, sectionEnd);
      for (let i = 0; i < columnSpan; i++) free[c + i] = end;
      placed.push({ cell, row: r, column: c, rowSpan: end - r, columnSpan });
      c += columnSpan;
    }
  }
  const rowsBefore = startsBefore(placed.map((p) => p.row), rows.length);
  const columnsBefore = startsBefore(placed.map((p) => p.column), free.length);
  const rowCount = rowsBefore.at(-1) ?? 0;
  const columnCount = columnsBefore.at(-1) ?? 0;
  if (columnCount < 2 || columnCount > MAX_TABLE_COLUMNS || rowCount > MAX_TABLE_ROWS) return null;
  const cells = placed.map(({ cell, row, column, rowSpan, columnSpan }) => {
    const top = rowsBefore[row] ?? 0;
    const left = columnsBefore[column] ?? 0;
    return { cell, row: top, column: left, rowSpan: (rowsBefore[row + rowSpan] ?? 0) - top, columnSpan: (columnsBefore[column + columnSpan] ?? 0) - left };
  });
  return { columnCount, rowCount, cells };
}

/** 番号 0〜`count` ごとの、それより前でマスの始まる番号の数（詰めた後の番号）。 */
function startsBefore(starts: readonly number[], count: number): number[] {
  const used = new Set(starts);
  const out = [0];
  for (let i = 0; i < count; i++) out.push((out[i] ?? 0) + (used.has(i) ? 1 : 0));
  return out;
}
