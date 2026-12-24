// 公開の前の検査のうち、文字を出さない部品に書いた文字の見た目（仕様 12 節の SduiTextStyle）を見つける純粋な関数。
//
// 文字の見た目（fontSize・color・maxLines など）は、文字を出す部品（text・button・markdown・html・入力・選択）が自分の props から
// 読むだけで、子へは受け継がない（両 OS とも）。column・image などに書いても何も変わらず、報告もしない。
// 「囲む column に color を書けば中の文字の色が変わる」という書き違いを知らせる。
// 部品が同じ名前の自分の props を持つもの（divider・progress の color など）は、能力表の部品の props で除く。
// calendar は升目の文字を OS の部品に合わせ、文字の見た目を読まない（13 節）。React に触れない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface TextStyleIssue {
  path: string;
  message: string;
}

/** 仕様 12 節の文字の見た目のキー（SduiTextStyle）。 */
export const TEXT_STYLE_KEYS: readonly string[] = [
  "fontSize",
  "fontWeight",
  "color",
  "textAlign",
  "maxLines",
  "minimumScaleFactor",
  "textOverflow",
  "fontFamily",
  "italic",
  "lineHeight",
  "letterSpacing",
  "textDecoration",
];

/** 文字の見た目を読まない組み込みの部品（両 OS のレンダラで SduiTextStyle を読まないもの）。 */
export const NO_TEXT_COMPONENTS: ReadonlySet<string> = new Set([
  "column",
  "row",
  "stack",
  "firstFit",
  "spacer",
  "scroll",
  "image",
  "video",
  "map",
  "list",
  "grid",
  "pager",
  "swipeCards",
  "panel",
  "skeleton",
  "confetti",
  "divider",
  "progress",
  "qrCode",
  "barcode",
  "slider",
  "calendar",
  "marquee",
]);

const OWN_PROPS = new Map<string, ReadonlySet<string>>(
  (capabilities.components as Array<{ type: string; props: string[] }>).map((c) => [c.type, new Set(c.props)]),
);

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 画面ドキュメント（か骨格・部品の束）の中の、文字を出さない部品に書いた文字の見た目を返す。 */
export function checkTextStyle(document: Json): TextStyleIssue[] {
  const issues: TextStyleIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      const type = node.type as string;
      if (!NO_TEXT_COMPONENTS.has(type) || !isObject(node.props)) return;
      const own = OWN_PROPS.get(type);
      for (const key of TEXT_STYLE_KEYS) {
        if (node.props[key] === undefined || node.props[key] === null || own?.has(key)) continue;
        issues.push({
          path: `${path}/props/${pointerKey(key)}`,
          message: `${type} は文字を出さないので ${key} は効かない（子の文字へも受け継がない。文字のノードに書く）`,
        });
      }
    },
  });
  return issues;
}
