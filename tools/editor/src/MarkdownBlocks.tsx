// `markdown`（仕様 13.7 節）の見本。かたまりの分け方は preview-style.ts の markdownPreview、文の中の記法は inline-markdown.ts で読む。

import type { ReactElement, ReactNode } from "react";
import type { InlineSpan } from "./inline-markdown.ts";
import type { JsonObject } from "./json.ts";
import { CANVAS_DIVIDER, color, inlineSpanStyle, markdownHeadingSize, markdownPreview, type MarkdownPreviewBlock } from "./preview-style.ts";

/** 読んだかたまりを順に描く。`fontSize` はノードの文字の大きさ、`scale` は見出しの大きさに掛ける倍率（スマホの「文字の大きさ」の設定）。 */
export function MarkdownBlocks({ text, props, fontSize, scale }: { text: string; props: JsonObject; fontSize: number; scale: number }): ReactElement {
  const spans = (list: readonly InlineSpan[]): ReactNode =>
    list.map((span, i) => (
      <span key={i} style={inlineSpanStyle(span, props)}>
        {span.text}
      </span>
    ));
  return <>{markdownPreview(text).map((block, i) => <Block key={i} block={block} spans={spans} props={props} fontSize={fontSize} scale={scale} />)}</>;
}

function Block({ block, spans, props, fontSize, scale }: { block: MarkdownPreviewBlock; spans(list: readonly InlineSpan[]): ReactNode; props: JsonObject; fontSize: number; scale: number }): ReactElement {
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
              <span>{block.markers[i]}</span>
              <span>{spans(item)}</span>
            </div>
          ))}
        </div>
      );
    case "code":
      // コードのかたまりは、ノードの大きさより 2 小さく（下限 1。13.7 節）。
      return <div style={{ fontFamily: "ui-monospace, monospace", fontSize: Math.max(1, fontSize - 2 * scale), background: color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)", borderRadius: 8, padding: 12 }}>{block.text}</div>;
    case "divider":
      return <div style={{ height: 1, background: CANVAS_DIVIDER }} />;
  }
}
