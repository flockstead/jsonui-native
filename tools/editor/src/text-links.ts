// 文の中のリンク（Markdown の `[…](…)`・HTML の `<a href>`）が、アプリでタップして開けるか。リンクは、開く手順（onLink）を書いた部品でだけ
// 押せて、無ければ色が付くだけの文字になる（仕様 13.6・13.7 節）。Markdown はキャンバスと同じ読み手で読む。React に触れない。

import { inlineMarkdown, type InlineSpan } from "./inline-markdown.ts";
import { escapeToken, isObject, type Json, type JsonObject } from "./json.ts";
import { isOpenable, openableUrl } from "./plain-url.ts";
import { markdownPreview } from "./preview-style.ts";
import type { Leftover } from "./release-leftovers.ts";
import { segments } from "./sample.ts";
import { readsInlineMarks } from "./sample-data.ts";

/** リンクをタップしたら、その URL を開く手順。 */
export const OPEN_LINK: JsonObject = { type: "openURL", url: "${link}" };

const empty = (value: Json | undefined): boolean => value === undefined || value === null || (Array.isArray(value) && value.length === 0);

/** 式の値の代わりに置く文字（私用領域。記法として読まれない）。これを含む URL は、描くときに決まる。 */
const LATER = "\u{E000}";

const withoutExpressions = (text: string): string => (text.includes("${") ? segments(text).map((part) => (part.kind === "text" ? part.text : LATER)).join("") : text);

/** HTML のコメントと、`<a>` の始まりのタグ・その href（どれも次の `<` で止め、長さに比例する時間で終える）。 */
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const ANCHOR = /<a\s[^<>]*/gi;
const HREF = /\shref\s*=\s*(?:"([^"]*)|'([^']*)|([^"'\s>]+))/i;
/** 読む HTML の長さの上限（アプリと同じ。それより後ろは出ない）。 */
const MAX_HTML = 50_000;

const urlsIn = (spans: readonly InlineSpan[]): string[] => spans.flatMap((span) => (span.link === undefined ? [] : [span.link]));

/** 部品 [node] の、直に書いた文にあるリンクの URL（届いたデータで決まる文は分からないので数えない。式で決まる URL は LATER を含む）。 */
function linkUrls(node: JsonObject): string[] {
  const props = isObject(node.props) ? node.props : {};
  if (node.type === "text" && Array.isArray(props.spans)) return props.spans.flatMap((span) => (isObject(span) && typeof span.link === "string" && span.link !== "" ? [withoutExpressions(span.link)] : []));
  if (typeof props.text !== "string") return [];
  const text = withoutExpressions(props.text);
  if (node.type === "html") {
    return [...text.slice(0, MAX_HTML).replace(COMMENT, "").matchAll(ANCHOR)].flatMap(([tag]) => {
      const href = HREF.exec(tag);
      const url = (href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim();
      return url === "" ? [] : [url];
    });
  }
  if (node.type === "markdown") return markdownPreview(text).flatMap((block) => (block.kind === "paragraph" || block.kind === "heading" ? urlsIn(block.spans) : block.kind === "list" ? block.items.flatMap(urlsIn) : []));
  return node.type === "text" && readsInlineMarks(props, {}) ? urlsIn(inlineMarkdown(text)) : [];
}

/** 部品 [node] の、直に書いた文にリンクがあるか。 */
export const hasLinks = (node: JsonObject): boolean => linkUrls(node).length > 0;

/** リンクの手順が、URL をそのまま開くもの（か、まだ無い）か。画面を移るなどほかの手順なら、URL の形はその手順が決める。 */
function opensUrl(onLink: Json | undefined): boolean {
  if (empty(onLink)) return true;
  const actions = Array.isArray(onLink) ? onLink : [onLink];
  return actions.some((action) => isObject(action) && action.type === "openURL" && action.url === "${link}");
}

/** 手順があっても、アプリで開けない書き方の URL（`/terms`・`example.com`）。fix は、直した URL（決められなければ null）。 */
export function unopenableLinks(node: JsonObject): { url: string; fix: string | null }[] {
  if (!opensUrl(node.onLink)) return [];
  return [...new Set(linkUrls(node))].flatMap((url) => {
    if (url.includes(LATER) || isOpenable(url)) return [];
    const fix = openableUrl(url);
    return [{ url, fix: isOpenable(fix) ? fix : null }];
  });
}

/** リンクがあるのに、タップしても開かない部品か。 */
export const hasDeadLinks = (node: JsonObject): boolean => empty(node.onLink) && hasLinks(node);

/** リンクをタップすると開くようにした部品。 */
export const withOpenLinks = (node: JsonObject): JsonObject => ({ ...node, onLink: structuredClone(OPEN_LINK) });

/** 公開する画面の、タップしても開かないリンク（手順が無い・URL の書き方が違う）のある文（画面ごとに 1 行）。 */
export function deadLinks(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    const found: string[] = [];
    const visit = (value: Json, at: string, depth: number): void => {
      if (depth > 256) return;
      if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      if (!isObject(value)) return;
      if (typeof value.type === "string" && (hasDeadLinks(value) || unopenableLinks(value).length > 0)) found.push(at);
      for (const [key, child] of Object.entries(value)) if (key !== "state" && key !== "props") visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
    };
    if (draft !== null) visit(draft, "", 0);
    return found[0] === undefined ? [] : [{ screen: name, at: found[0], text: `画面「${labelOf(name)}」に、タップしても開かないリンクのある文が ${found.length} つあります。部品を選ぶと、右の「内容」に直し方が出ます` }];
  });
}
