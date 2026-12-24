// 表（table）のエディタの見た目。セルの見た目（塗りの重ね方・色と太さのどれが勝つか）は端末の `Table.lines()` と同じ決め方。HTML の表で描き、列の幅は端末と同じ決め方（table-widths.ts。
// `@space/` のトークンや上限を超える `width` は使わない）。横に流す表（frozenColumns）だけは、ブラウザの表の決め方の近似。
import type { CSSProperties, ReactElement } from "react";
import { ICON_PATHS } from "./icons.generated.ts";
import { isObject, type Json } from "./json.ts";
import { CANVAS_DIVIDER, color, paddingOf, type PartAttributes } from "./preview-style.ts";
import { useColumnWidths } from "./table-measure.ts";
import { readTableSort, tableSortOrder } from "./table-sort.ts";

/** 見出しの行・縞の行の塗りの既定（端末と同じ）。 */
const HEADER_BACKGROUND = "#7676801F";
const STRIPE_COLOR = "#7676800F";
const MAX_COLUMNS = 12;
const MAX_ROWS = 500;

/** 文字の太さの名前（`fontWeight` と同じ）。 */
const WEIGHTS: Readonly<Record<string, number>> = {
  ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900,
};

interface Column {
  title: string;
  align: "start" | "center" | "end";
  width: number | undefined;
  key: string[] | undefined;
  color: string | undefined;
  background: string | undefined;
  fontWeight: number | undefined;
  sortable: boolean;
}

/** 見た目付きのセル（端末の `SduiTableCell` と同じ。読めない値は書かなかったものとする）。 */
interface Cell {
  text: string;
  icon: string | undefined;
  color: string | undefined;
  background: string | undefined;
  fontWeight: number | undefined;
  textDecoration: "none" | "underline" | "strikethrough" | undefined;
  alt: string | undefined;
}

/** セルの文字（`text` と同じ読み方。null・無い・配列・オブジェクトは空）。 */
function cellText(value: Json | undefined): string {
  if (value === undefined || value === null || typeof value === "object") return "";
  return String(value);
}

function weightOf(value: Json | undefined): number | undefined {
  if (typeof value === "string") return WEIGHTS[value];
  return typeof value === "number" && value >= 100 && value <= 900 && value % 100 === 0 ? value : undefined;
}

function cellOf(value: Json | undefined): Cell {
  if (!isObject(value)) return { text: cellText(value), icon: undefined, color: undefined, background: undefined, fontWeight: undefined, textDecoration: undefined, alt: undefined };
  const d = value.textDecoration;
  return {
    text: cellText(value.text),
    icon: typeof value.icon === "string" && value.icon !== "" ? value.icon : undefined,
    color: color(value.color),
    background: color(value.background),
    fontWeight: weightOf(value.fontWeight),
    textDecoration: d === "none" || d === "underline" || d === "strikethrough" ? d : undefined,
    alt: typeof value.alt === "string" && value.alt !== "" ? value.alt : undefined,
  };
}

function columnsOf(value: Json | undefined): Column[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_COLUMNS).map((c) => {
    if (!isObject(c)) return { title: cellText(c), align: "start", width: undefined, key: undefined, color: undefined, background: undefined, fontWeight: undefined, sortable: false };
    const align = c.align === "center" || c.align === "end" ? c.align : "start";
    const width = typeof c.width === "number" && c.width >= 0 ? c.width : undefined;
    const key = typeof c.key === "string" && c.key !== "" ? c.key.split(".") : undefined;
    return { title: cellText(c.title), align, width, key, color: color(c.color), background: color(c.background), fontWeight: weightOf(c.fontWeight), sortable: c.sortable === true };
  });
}

function lookUp(row: Json, path: string[]): Json | undefined {
  let current: Json | undefined = row;
  for (const segment of path) {
    if (Array.isArray(current)) current = current[Number(segment)];
    else if (isObject(current)) current = current[segment];
    else return undefined;
  }
  return current;
}

/** 行ごとのセルと、並べ替えに使う列ごとの生の値（配列の行は位置、オブジェクトの行は列の key の値）。 */
function rowsOf(value: Json | undefined, columns: Column[]): { cells: Cell[]; values: (Json | undefined)[] }[] {
  if (!Array.isArray(value)) return [];
  const out: { cells: Cell[]; values: (Json | undefined)[] }[] = [];
  for (const row of value.slice(0, MAX_ROWS)) {
    let values: (Json | undefined)[];
    if (Array.isArray(row)) values = columns.map((_, i) => row[i]);
    else if (isObject(row)) values = columns.map((c) => (c.key === undefined ? undefined : lookUp(row, c.key)));
    else continue;
    out.push({ cells: values.map((v) => cellOf(Array.isArray(v) ? null : v)), values });
  }
  return out;
}

/** 描くセル（端末の `Table.lines()` と同じ決め方。塗りは下から重ねる）。 */
interface Drawn {
  text: string;
  icon: string | undefined;
  fills: string[];
  color: string | undefined;
  fontWeight: number | undefined;
  textDecoration: Cell["textDecoration"];
  alt: string | undefined;
}

/** 塗りを下から重ねた CSS の背景（単色のグラデーションを重ねる。先頭が手前）。 */
function fillsCss(fills: string[]): string | undefined {
  if (fills.length === 0) return undefined;
  return fills.map((f) => `linear-gradient(${f}, ${f})`).reverse().join(", ");
}

/**
 * 表（`table`）。幅は親いっぱい（`grow` と `style`）、列の幅は測った中身の幅から決める（table-measure.ts）。
 * セルは文字で、ノードの文字の見た目（`text`）を使い、見出しは semibold。
 */
export function TableView({ props: p, text, style, grow, bound, ...rest }: { props: Record<string, Json | undefined>; text: CSSProperties; style: CSSProperties; grow: CSSProperties; bound?: Json } & PartAttributes): ReactElement | null {
  const columns = columnsOf(p.columns);
  const flows = typeof p.frozenColumns === "number" && p.frozenColumns > 0 && columns.length > 1;
  const { box, table, widths } = useColumnWidths(!flows, columns.map((c) => c.width), JSON.stringify([p, text]));
  if (columns.length === 0) return null;
  const written = rowsOf(p.rows, columns);
  // bind があれば、その先の {column, descending} で並べ替えて描く（端末と同じ。見出しは押せない見本の絵）。
  const sorting = p.bind !== undefined && p.bind !== null;
  const sort = sorting ? readTableSort(bound, columns.map((c) => c.sortable)).sort : null;
  const rows = (sort === null ? written : tableSortOrder(written.map((r) => r.values[sort.column]), sort.descending).map((i) => written[i] as (typeof written)[number])).map((r) => r.cells);
  const header = p.header !== false;
  const striped = p.striped === true;
  const grid = p.gridLines === "all" || p.gridLines === "none" ? p.gridLines : "rows";
  const line = color(p.dividerColor) ?? CANVAS_DIVIDER;
  const pad: CSSProperties = p.cellPadding === undefined || p.cellPadding === null ? { paddingTop: 8, paddingBottom: 8, paddingInlineStart: 12, paddingInlineEnd: 12 } : paddingOf(p.cellPadding);
  const headerColor = color(p.headerColor);
  const rowHeader = p.rowHeader === true;
  const lines: Drawn[][] = [
    ...(header ? [columns.map((c): Drawn => ({ text: c.title, icon: undefined, fills: [color(p.headerBackground) ?? HEADER_BACKGROUND, ...(c.background ? [c.background] : [])], color: headerColor ?? c.color, fontWeight: 600, textDecoration: undefined, alt: undefined }))] : []),
    ...rows.map((cells, i) =>
      columns.map((c, j): Drawn => {
        const cell = cells[j] ?? cellOf(null);
        return {
          text: cell.text,
          icon: cell.icon,
          fills: [...(striped && i % 2 === 1 ? [color(p.stripeColor) ?? STRIPE_COLOR] : []), ...(c.background ? [c.background] : []), ...(cell.background ? [cell.background] : [])],
          color: cell.color ?? c.color,
          fontWeight: cell.fontWeight ?? c.fontWeight ?? (rowHeader && j === 0 ? 600 : undefined),
          textDecoration: cell.textDecoration,
          alt: cell.alt,
        };
      }),
    ),
  ];
  const fontSize = typeof text.fontSize === "number" ? text.fontSize : 17;
  // 止める列（frozenColumns）：近似。枠は横にスクロールし、表は折り返さない中身の幅（収まれば親いっぱい）にして、止める列を
  // position: sticky で残す。2 列目より後の止める列は、前の列がどれも固定の幅（width）のときだけその和の所に止める。
  const frozenRaw = typeof p.frozenColumns === "number" && Number.isInteger(p.frozenColumns) && p.frozenColumns >= 0 && p.frozenColumns <= 11 ? p.frozenColumns : 0;
  const frozen = Math.min(frozenRaw, columns.length - 1);
  const frozenBase = color(p.frozenBackground) ?? "Canvas";
  const stickyAt = (i: number): number | undefined => {
    if (i >= frozen) return undefined;
    let at = 0;
    for (const c of columns.slice(0, i)) {
      if (c.width === undefined) return undefined;
      at += c.width;
    }
    return at;
  };
  return (
    <div {...rest} ref={box} style={{ position: "relative", ...grow, ...style, flexShrink: 0, ...(frozen > 0 ? { overflowX: "auto" } : {}) }}>
      <table ref={table} style={{ width: frozen > 0 ? "max-content" : widths === null ? "100%" : widths.reduce((sum, width) => sum + width, 0), minWidth: widths === null ? "100%" : undefined, tableLayout: widths === null ? undefined : "fixed", borderCollapse: "collapse", borderSpacing: 0, whiteSpace: frozen > 0 ? "nowrap" : undefined }}>
        {widths !== null && (
          <colgroup>
            {widths.map((width, i) => (
              <col key={i} style={{ width }} />
            ))}
          </colgroup>
        )}
        <tbody>
          {lines.map((l, r) => (
            <tr key={r}>
              {columns.map((c, i) => {
                const cell = l[i];
                const icon = cell?.icon !== undefined && Object.hasOwn(ICON_PATHS, cell.icon) ? ICON_PATHS[cell.icon] : undefined;
                const size = fontSize * 1.2;
                const sticky = stickyAt(i);
                // 並べ替えられる列の見出しは、文字の後ろに向きの印の場所を空け、並べ替えた列だけ印を出す。
                const mark = header && r === 0 && sorting && c.sortable ? (sort?.column === i ? (sort.descending ? "chevronDown" : "chevronUp") : "") : undefined;
                const markPath = mark ? ICON_PATHS[mark]?.path : undefined;
                const fills = cell?.fills ?? [];
                return (
                  <td
                    key={i}
                    aria-label={cell?.alt}
                    style={{
                      ...text,
                      background: fillsCss(sticky === undefined ? fills : [frozenBase, ...fills]),
                      ...(sticky === undefined ? {} : { position: "sticky", insetInlineStart: sticky, zIndex: 1 }),
                      color: cell?.color ?? text.color,
                      fontWeight: cell?.fontWeight ?? text.fontWeight,
                      textDecoration: cell?.textDecoration === "strikethrough" ? "line-through" : cell?.textDecoration === "underline" ? "underline" : cell?.textDecoration === "none" ? "none" : text.textDecoration,
                      textAlign: c.align === "center" ? "center" : c.align === "end" ? "end" : "start",
                      verticalAlign: "middle",
                      width: widths === null ? c.width : undefined,
                      ...pad,
                      borderBottom: grid !== "none" && r < lines.length - 1 ? `1px solid ${line}` : undefined,
                      borderInlineEnd: (grid === "all" && i < columns.length - 1) || (frozen > 0 && i === frozen - 1) ? `1px solid ${line}` : undefined,
                      boxSizing: "border-box",
                    }}
                  >
                    {cell?.icon !== undefined && (
                      <svg width={size} height={size} viewBox="0 -960 960 960" style={{ display: "inline-block", verticalAlign: "middle", marginInlineEnd: cell.text === "" ? 0 : 4 }}>
                        {icon && <path d={icon.path} fill="currentColor" />}
                      </svg>
                    )}
                    {cell?.text ?? ""}
                    {mark !== undefined && (
                      <svg width={size} height={size} viewBox="0 -960 960 960" aria-hidden style={{ display: "inline-block", verticalAlign: "middle", marginInlineStart: 4, visibility: markPath ? "visible" : "hidden" }}>
                        {markPath && <path d={markPath} fill="currentColor" />}
                      </svg>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
