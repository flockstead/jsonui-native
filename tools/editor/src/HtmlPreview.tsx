// `html`（仕様 13.7.1 節）の見本。読むのは `html-text.ts`（端末のコアと同じ読み方）で、ここは描くだけ。

import type { ReactElement, ReactNode } from "react";
import { readHtml, type HtmlBlock, type HtmlSpan, type HtmlTableCell } from "./html-text.ts";
import type { JsonObject } from "./json.ts";
import { ImageView } from "./PreviewLeaves.tsx";
import { CANVAS_DIVIDER, color, inlineSpanStyle, markdownHeadingSize } from "./preview-style.ts";

/** 1 段の字下げ。 */
const INDENT = 20;
/** 表のマスの内側の余白。 */
const CELL_PADDING = { block: 8, inline: 12 };
/** 列がこれより細くなるなら、表を横にスクロールさせる（中身がこれより狭い列は中身の幅まで）。 */
const MIN_CELL_WIDTH = 96;

/** 読んだかたまりを順に描く。`fontSize` はノードの文字の大きさ。 */
export function HtmlBlocks({ text, props, fontSize, scale }: { text: string; props: JsonObject; fontSize: number; scale: number }): ReactElement {
  const spans = (list: HtmlSpan[]): ReactNode =>
    list.map((span, i) => (
      <span key={i} style={inlineSpanStyle(span, props)}>
        {span.text}
      </span>
    ));
  return (
    <>
      {readHtml(text).map((block, i) => (
        <div key={i} style={{ marginInlineStart: block.indent * INDENT }}>
          {content(block, spans, props, fontSize, scale)}
        </div>
      ))}
    </>
  );
}

function content(block: HtmlBlock, spans: (list: HtmlSpan[]) => ReactNode, props: JsonObject, fontSize: number, scale: number): ReactElement {
  switch (block.kind) {
    case "paragraph":
      return <div>{spans(block.spans)}</div>;
    case "heading":
      return (
        <div role="heading" aria-level={block.level} style={{ fontSize: markdownHeadingSize(block.level) * scale, fontWeight: block.level <= 2 ? 700 : 600 }}>
          {spans(block.spans)}
        </div>
      );
    case "list":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {block.items.map((item, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              <span>{block.ordered ? `${block.start + i}.` : "•"}</span>
              <span>{spans(item)}</span>
            </div>
          ))}
        </div>
      );
    case "code":
      // コードのかたまりは、ノードの大きさより 2 小さく（下限 1。13.7 節）。
      return (
        <div
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: Math.max(1, fontSize - 2 * scale),
            background: color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)",
            borderRadius: 8,
            padding: 12,
          }}
        >
          {block.text}
        </div>
      );
    case "divider":
      return <div style={{ height: 1, background: CANVAS_DIVIDER }} />;
    case "image":
      return <ImageView url={block.url} contentMode="fit" alt={block.alt} style={{ display: "block", width: "100%", maxWidth: block.width ?? undefined, aspectRatio: block.aspectRatio }} />;
    case "table":
      return <TableView cells={block.cells} rowCount={block.rowCount} columnCount={block.columnCount} spans={spans} props={props} fontSize={fontSize} />;
  }
}

/** 表。列の幅はブラウザに任せ、読める幅を取れない表だけを横にスクロールさせる（端末の決め方の近い形）。 */
function TableView({ cells, rowCount, columnCount, spans, props, fontSize }: {
  cells: HtmlTableCell[];
  rowCount: number;
  columnCount: number;
  spans: (list: HtmlSpan[]) => ReactNode;
  props: JsonObject;
  fontSize: number;
}): ReactElement {
  const line = `1px solid ${CANVAS_DIVIDER}`;
  const cellView = (cell: HtmlTableCell): ReactElement => {
    const longest = Math.max(0, ...cell.spans.map((span) => span.text).join("").split("\n").map((text) => Array.from(text).length));
    const Tag = cell.header ? "th" : "td";
    return (
      <Tag
        key={cell.column}
        rowSpan={cell.rowSpan}
        colSpan={cell.columnSpan}
        style={{
          minWidth: Math.min(MIN_CELL_WIDTH, longest * fontSize + CELL_PADDING.inline * 2),
          boxSizing: "border-box",
          paddingBlock: CELL_PADDING.block,
          paddingInline: CELL_PADDING.inline,
          textAlign: cell.align ?? "inherit",
          verticalAlign: "middle",
          fontWeight: "inherit",
          background: cell.header ? (color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)") : undefined,
          borderBlockEnd: cell.row + cell.rowSpan < rowCount ? line : undefined,
          borderInlineEnd: cell.column + cell.columnSpan < columnCount ? line : undefined,
        }}
      >
        {spans(cell.spans)}
      </Tag>
    );
  };
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderSpacing: 0, font: "inherit", color: "inherit" }}>
        <tbody>
          {Array.from({ length: rowCount }, (_, r) => (
            <tr key={r}>{cells.filter((cell) => cell.row === r).map(cellView)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
