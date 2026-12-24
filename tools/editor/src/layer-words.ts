// 左の一覧で、同じ種類のまとまり（「縦に並べる」など）が並んだときに添える、中のはじめの文字。React に触れない。

import { readableText } from "./expression-words.ts";
import { isObject, type Json } from "./json.ts";
import { shownWords } from "./shown-words.ts";
import { nodeAt, type Path } from "./tree.ts";

const MAX_DEPTH = 32;

/** [node] の中（上から順）に書いてある文字（文字・ボタンの言葉・画像の説明。番号だけの文字は飛ばす）。 */
function textsIn(node: Json | undefined, depth = 0, found: string[] = []): string[] {
  if (!isObject(node) || depth > MAX_DEPTH) return found;
  const props = isObject(node.props) ? node.props : {};
  for (const key of ["text", "title", "alt"]) {
    const value = props[key];
    if (typeof value === "string" && value.trim() !== "" && !/^\p{Nd}+[.．]?$/u.test(value.trim())) found.push(readableText(key === "text" ? shownWords(node.type, props.format, value) : value));
  }
  if (Array.isArray(node.children)) for (const child of node.children) textsIn(child, depth + 1, found);
  return found;
}

/** [node] の中の文字。1 件の形（template）と読み込んだ後の中身（content）も見る。 */
function slotTexts(node: Json | undefined, depth = 0): string[] {
  if (!isObject(node) || depth > MAX_DEPTH) return [];
  const own = textsIn({ ...node, children: [] });
  const children = Array.isArray(node.children) ? node.children : [];
  return [...own, ...[...children, node.template, node.content].flatMap((child) => slotTexts(child, depth + 1))];
}

/** [nodes] に書いてある文字を 1 行ずつ。無ければ空。 */
export function allWords(nodes: readonly Json[]): string {
  return nodes.flatMap((node) => slotTexts(node)).join("\n");
}

/** [node] の中のはじめの文字。無ければ null。 */
export function firstWords(node: Json): string | null {
  return textsIn(node)[0] ?? null;
}

/** [path] の部品が中身のあるまとまりで、同じ種類が隣に並んでいるとき、見分けるための中のはじめの文字。要らなければ null。 */
export function groupWords(root: Json, path: Path): string | null {
  const step = path[path.length - 1];
  const node = nodeAt(root, path);
  const parent = step?.slot === "children" ? nodeAt(root, path.slice(0, -1)) : null;
  if (node === null || parent === null || !Array.isArray(node.children) || node.children.length === 0 || !Array.isArray(parent.children)) return null;
  const others = parent.children.filter((child, i) => i !== step?.index && isObject(child) && child.type === node.type);
  if (others.length === 0) return null;
  // 隣と同じ文字（どれも「クーポンコード」で始まるなど）では見分けられないので、違う文字を先に選ぶ。
  const shared = new Set(others.flatMap((other) => textsIn(other)));
  const own = textsIn(node);
  return own.find((text) => !shared.has(text)) ?? own[0] ?? null;
}
