// 記号で飾った文字（Markdown・HTML）を、一覧に出す 1 行の言葉にする（「## 見出し」→「見出し」）。React に触れない。

import { inlineMarkdown } from "./inline-markdown.ts";
import type { Json } from "./json.ts";

/** 行の頭の印（見出し・箇条書き・番号・引用）。 */
const LINE_MARK = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)+/;

/** はじめの方だけを読む長さ。一覧には 1 行しか出ない。 */
const ENOUGH = 500;

/** 部品の種類 [type]・書き方 [format] の文字 [text] から、見える言葉だけを取り出す。飾りの無い種類はそのまま。 */
export function shownWords(type: Json | undefined, format: Json | undefined, text: string): string {
  if (type === "html" || format === "html") return joined(text.slice(0, ENOUGH).replace(/<[^>]*>?/g, "\n").replace(/&nbsp;/g, " ").split("\n")) || text;
  if (type !== "markdown" && format !== "markdown") return text;
  const lines = text.slice(0, ENOUGH).split("\n").map((line) => line.replace(LINE_MARK, ""));
  // 式の中の記号（`*` など）は飾りではないので、式のある行は行の頭だけを直す。
  return joined(lines.map((line) => (line.includes("${") ? line : inlineMarkdown(line).map((span) => span.text).join("")))) || text;
}

const joined = (lines: readonly string[]): string => lines.map((line) => line.trim()).filter((line) => line !== "" && !/^(?:-{3,}|\*{3,}|_{3,}|`{3,}.*)$/.test(line)).join(" ");
