// キャンバスの文字をその場で直す（文字・ボタンをダブルクリック）。直せる部品かの判定と、直した文書を作る。React に触れない。

import { copyObject, isObject, put, type Json } from "./json.ts";
import { nodeAt, rootOf, updateAt, withRoot, type Path } from "./tree.ts";

/** その場で直せる文字（部品の props のキーと今の文字）。 */
export interface InlineText {
  key: "text" | "title";
  value: string;
}

/**
 * [path] の部品の文字をその場で直せるか。直せるのは、文字（text）の text とボタン（button）の title が
 * ただの文字のとき（式 `${…}`・部分ごとの見た目 spans を使うものは右の欄で直す）。
 */
export function inlineText(document: Json, path: Path): InlineText | null {
  const found = rootOf(document);
  if (found === null) return null;
  const node = nodeAt(found.node, path);
  if (node === null || !isObject(node.props)) return null;
  const key = node.type === "text" ? "text" : node.type === "button" ? "title" : null;
  if (key === null) return null;
  if (key === "text" && node.props.spans !== undefined) return null;
  const value = node.props[key];
  if (typeof value !== "string" || value.includes("${")) return null;
  return { key, value };
}

/** [path] の部品の文字を [value] にした文書。直せない部品・同じ文字なら null。 */
export function withInlineText(document: Json, path: Path, value: string): Json | null {
  const current = inlineText(document, path);
  const found = rootOf(document);
  if (current === null || found === null || current.value === value) return null;
  const root = updateAt(found.node, path, (node) => {
    const out = copyObject(node);
    const props = isObject(out.props) ? copyObject(out.props) : {};
    put(props, current.key, value);
    put(out, "props", props);
    return out;
  });
  return root === null ? null : withRoot(document, found.form, root);
}
