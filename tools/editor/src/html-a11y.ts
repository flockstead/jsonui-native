// HTML の取り込みで、リンクにした押せるノードに読み上げの名前を付ける（#1263）。
//
// アイコンだけのリンク（メニュー・カート・検索）や、見えないように切った「読み上げ専用の文字」だけのリンクは、そのまま写すと
// 読み上げで「ボタン」としか読まない（公開の前の検査 release-a11y.ts が知らせる）。a の aria-label・title、無ければ中の文字
// （箱の木の label）を accessibilityLabel にする。見える文字・alt がもうあれば、その名前で読むので何もしない。

import { literal } from "../../figma-plugin/src/convert.ts";

/** 書き出したノード（JSON）の中に、読み上げの名前になる文字・alt・accessibilityLabel があるか（深さ 64 まで）。 */
export function spokenName(node: unknown, depth = 0): boolean {
  if (depth > 64 || node === null || typeof node !== "object" || Array.isArray(node)) return false;
  const record = node as Record<string, unknown>;
  const props = (record.props ?? {}) as Record<string, unknown>;
  if (props.accessibilityHidden === true) return false;
  for (const key of ["text", "title", "alt", "accessibilityLabel"]) {
    const value = props[key];
    if ((typeof value === "string" && value.trim() !== "") || typeof value === "number") return true;
  }
  if (Array.isArray(props.spans) && props.spans.length > 0) return true;
  const children = Array.isArray(record.children) ? record.children : [];
  return children.some((child) => spokenName(child, depth + 1));
}

/** リンクにしたノード out に名前が無ければ、label（a の読み上げの名前。式にならないよう literal にする）を accessibilityLabel にする。 */
export function nameLink(out: Record<string, unknown>, label: string | undefined): void {
  if (label === undefined || label === "" || spokenName(out)) return;
  const props = out.props !== null && typeof out.props === "object" && !Array.isArray(out.props) ? (out.props as Record<string, unknown>) : {};
  out.props = { ...props, accessibilityLabel: literal(label) };
}

/**
 * 画像（img）の alt を、書き出した image の alt に写す（#1517）。文字の無い「画像だけのリンク」（バナー・商品の写真）は、
 * a の label が空になるので、画像の alt が無いと読み上げで「ボタン」としか読まない。空の alt（飾りの画像）は写さない。
 */
export function nameImage(out: Record<string, unknown>, alt: string | undefined): void {
  const text = (alt ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (text === "") return;
  const props = out.props !== null && typeof out.props === "object" && !Array.isArray(out.props) ? (out.props as Record<string, unknown>) : {};
  if (props.alt === undefined) out.props = { ...props, alt: literal(text) };
}
