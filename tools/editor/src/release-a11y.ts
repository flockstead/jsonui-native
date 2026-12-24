// 公開の前の検査のうち、読み上げで名前の無い押せる部品を見つける純粋な関数。React・D1 に触れない。
//
// 押せるノード（`button`、`onTap`・`onLongPress`・項目のある `menu` を書いた `text`・`image`・`icon`・`column`・`row`・`stack`）は、
// 読み上げ（VoiceOver・TalkBack）ではボタンとして 1 つの要素になり、名前は `accessibilityLabel` か、無ければ中の文字・`alt` から
// 読む（仕様 12.1 節・13 節の `onTap`）。名前になるものが 1 つも無いと、両 OS とも「ボタン」としか読まない（アイコンだけの
// 閉じる・お気に入り・カートのボタンなど）。絵では分からず、読み上げを使う人しか気づかないので、公開の前に知らせる。
//
// 名前になるもの（`accessibilityHidden: true` の部分木は数えない）:
// - `accessibilityLabel`（空でない文字列。式も書いた名前として数える）
// - `text` の `text`・`spans`、`button` の `title`（空文字でないもの。数・bool・式も数える）
// - `image`・`video`・`icon` の `alt`（空でない文字列）、`map`（既定の名前 Map を読む）
// - 入力の部品（自分の読み上げを持つ）、カスタムコンポーネント（中身が分からないので名前があるとみなす）
//
// 部品は画面の components と部品の束（library）から展開する（画面のテストの実行器と同じ screen-doc.ts）。部品の中のノードは、
// 画面の JSON に場所が無いので、いちばん外の部品を使うノードの場所で知らせる。読めない画面は見ない（ほかの検査が知らせる）。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { isEmptyList } from "./action-parse.ts";
import { BUILTIN_COMPONENTS } from "./release-types.ts";
import { parseScreenDocument, type ScreenNode } from "./screen-doc.ts";

export interface A11yIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "a11y";
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる。release-ids.ts と同じ）。 */
const MAX_DEPTH = 512;

/** `onTap`・`onLongPress` を書けば枠が押せる部品（仕様 13 節）。`button` はいつも押せる。 */
const TAPPABLE = new Set(["text", "image", "icon", "column", "row", "stack"]);

/** 自分の読み上げを持つ部品（入力と地図）。 */
const SELF_NAMED = new Set(["textField", "toggle", "picker", "datePicker", "calendar", "slider", "map"]);

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

const nonEmptyString = (value: Json | undefined): boolean => typeof value === "string" && value !== "";

/** text・title として読む値か（空文字・null・配列・オブジェクトは読まない）。 */
const readable = (value: Json | undefined): boolean =>
  nonEmptyString(value) || typeof value === "number" || typeof value === "boolean";

const hidden = (props: JsonObject): boolean => props.accessibilityHidden === true;

const hasEvent = (node: ScreenNode, name: string): boolean => {
  const list = node.events[name];
  return list !== undefined && !isEmptyList(list);
};

const isTappable = (node: ScreenNode): boolean =>
  node.type === "button" || (TAPPABLE.has(node.type) && (hasEvent(node, "onTap") || hasEvent(node, "onLongPress") || node.hasMenu));

/** ノード自身が名前になるものを持つか（子孫は見ない）。 */
function ownName(node: ScreenNode): boolean {
  const props = node.props;
  if (nonEmptyString(props.accessibilityLabel)) return true;
  switch (node.type) {
    case "text":
      return readable(props.text) || (Array.isArray(props.spans) && props.spans.length > 0);
    case "button":
      return readable(props.title);
    case "image":
    case "video":
    case "icon":
      return nonEmptyString(props.alt);
    default:
      return SELF_NAMED.has(node.type) || (!BUILTIN_COMPONENTS.has(node.type) && node.componentArgs === null);
  }
}

/** 部分木に名前になるものがあるか（隠した部分木は数えない）。 */
function named(node: ScreenNode, depth: number): boolean {
  if (depth > MAX_DEPTH || hidden(node.props)) return false;
  if (ownName(node)) return true;
  return node.children.some((child) => named(child, depth + 1)) || node.slots.some(([, slot]) => named(slot, depth + 1));
}

/** document の中で、読み上げで名前の無い押せるノードを知らせる。library は部品の束（`{ components }`）。 */
export function checkAccessibility(document: Json, library: Json | null = null): A11yIssue[] {
  let parsed;
  try {
    parsed = parseScreenDocument(document, library);
  } catch {
    return [];
  }
  const issues: A11yIssue[] = [];
  const reported = new Set<string>();
  const bodyPath = Object.hasOwn(document as object, "body") ? "/body" : "";
  // raw は画面の JSON の場所。部品の中に入ったら null にして、外の部品を使うノードの場所 at を使い続ける。
  const visit = (node: ScreenNode, raw: string | null, at: string, depth: number): void => {
    if (depth > MAX_DEPTH || hidden(node.props)) return;
    const here = raw ?? at;
    if (isTappable(node) && !named(node, 0)) {
      const once = `${here}\u0000${node.type}\u0000${node.id ?? ""}`;
      if (!reported.has(once)) {
        reported.add(once);
        const what = node.id === null ? node.type : `${node.type}（id ${node.id}）`;
        const inside = raw === null ? "部品の中の" : "";
        issues.push({
          path: here,
          kind: "a11y",
          message: `${inside}押せる ${what} に読み上げの名前が無い（中に文字も alt も無いので「ボタン」としか読まない）。accessibilityLabel か、アイコン・画像の alt を書く`,
        });
      }
      // 名前の無いボタンの中は、もう知らせない（同じ所を 2 度言わない）。
      return;
    }
    const isUse = node.componentArgs !== null;
    const childRaw = (suffix: string) => (isUse || raw === null ? null : `${raw}${suffix}`);
    node.children.forEach((child, i) => visit(child, childRaw(`/children/${i}`), here, depth + 1));
    for (const [key, slot] of node.slots) visit(slot, childRaw(`/${pointerKey(key)}`), here, depth + 1);
  };
  visit(parsed.body, bodyPath, bodyPath, 0);
  // 題の画像は title を読み上げと、画像を出せないときの文字に使う（1.4 節）。
  const navigation = isObject(document) ? document.navigation : null;
  if (isObject(navigation) && isObject(navigation.titleImage) && navigation.bar !== "hidden" && !readable(navigation.title)) {
    issues.push({ path: "/navigation/titleImage", kind: "a11y", message: "題の画像に読み上げの名前が無い（画像を出せないときの文字も無い）。navigation の title を書く" });
  }
  return issues;
}
