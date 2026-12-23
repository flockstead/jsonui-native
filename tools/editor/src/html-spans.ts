// HTML 取り込み：文字の部分（runs）を text の spans にする。html-import.ts から分けた（1 ファイル 1,000 行の決まり）。
import { hex, literal } from "../../figma-plugin/src/convert.ts";
import type { JsonObject } from "./json.ts";
import { isRelativeUrl } from "./html-geometry.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { parseColor, px } from "./html-style.ts";
import { CJK, CJK_ITALIC, MAX_SPANS, OPENABLE, sameLook } from "./html-tables.ts";

/**
 * 文字の部分ごとの見た目とリンクを spans にする（仕様 13.6 節）。まわりと同じ見た目は書かない。
 * `resolve` はリンク先を絶対の URL にする（相対の URL を数える）、`warn` は要素の知らせ。
 */
export function spansOf(box: SnapshotBox, resolve: (url: string) => string, warn: (message: string) => void): { spans: JsonObject[]; links: boolean } | null {
  const base = box.style;
  const out: JsonObject[] = [];
  /** つなぐ前の生の文字（つないでから literal にする。部分ごとにかけると "a$" と "{x}" がつながって式になる）。 */
  const raw: string[] = [];
  let links = false;
  for (const run of box.runs ?? []) {
    // font-size: 0 の部分は描かれていない（文字を隠す書き方）。
    if (run.fontSize !== undefined && px(run.fontSize) === 0) continue;
    const span: JsonObject = { text: "" };
    if (run.text !== "\n") {
      const weight = Number.parseInt(run.fontWeight ?? "", 10);
      if (run.fontWeight !== undefined && run.fontWeight !== (base["font-weight"] ?? "400") && Number.isInteger(weight)) {
        span.fontWeight = Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
      }
      if (run.color !== undefined && run.color !== base.color) {
        const color = parseColor(run.color);
        if (color !== undefined) span.color = hex(color.r, color.g, color.b, color.a);
      }
      const italic = run.fontStyle === "italic" || run.fontStyle?.startsWith("oblique") === true;
      const baseItalic = base["font-style"] === "italic" || base["font-style"]?.startsWith("oblique") === true;
      if (italic !== baseItalic) span.italic = italic;
      const size = px(run.fontSize);
      if (run.fontSize !== base["font-size"] && size !== undefined && size > 0 && size <= 1000) span.fontSize = size;
      const decoration = (value: string | undefined): string => (value?.includes("underline") ? "underline" : value?.includes("line-through") ? "strikethrough" : "none");
      if (decoration(run.decoration) !== decoration(base["text-decoration-line"])) span.textDecoration = decoration(run.decoration);
      const background = parseColor(run.background);
      if (background !== undefined && background.a > 0) span.backgroundColor = hex(background.r, background.g, background.b, background.a);
      if (run.href !== undefined) {
        const href = resolve(run.href);
        if (OPENABLE.test(href)) {
          span.link = literal(href);
          links = true;
        } else if (!isRelativeUrl(href)) {
          warn(`リンク先「${run.href}」は開ける URL でないので、押せない文字にした`);
        }
      }
    }
    // 見た目が同じ隣の部分はつなぐ。
    const text = run.text.replace(/\u00A0/g, " ");
    const previous = out[out.length - 1];
    if (previous !== undefined && run.text !== "\n" && raw[raw.length - 1] !== "\n" && sameLook(previous, span)) raw[raw.length - 1] += text;
    else {
      out.push(span);
      raw.push(text);
    }
  }
  if (out.length > MAX_SPANS) {
    warn(`文の部分が ${MAX_SPANS} を超えるので、文全体の見た目にした（文の中のリンクも押せない）`);
    return null;
  }
  out.forEach((span, i) => (span.text = literal(raw[i]!)));
  if (out.some((span, i) => span.italic === true && CJK.test(raw[i]!))) warn(CJK_ITALIC);
  const linkColors = new Set(out.filter((span) => span.link !== undefined).map((span) => span.color ?? ""));
  if (linkColors.size > 1) warn("リンクの色は 1 つの文で 1 色にそろう（最初のリンクの色）ので、ほかのリンクの色は使われない");
  return out.length === 0 ? null : { spans: out, links };
}
