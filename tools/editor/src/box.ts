// 「箱」で組む（#箱の案）。部品を先に選ばず、箱を置いて中身（文字・画像・アイコン）を入れ、押せるようにしたいときだけタップを付ける。
// 箱はエディタの見せ方だけで、JSON には新しい type も印も書かない。箱はいつも、今ある部品のどれかそのもの:
//
// | 中身               | タップ                 | JSON                              |
// | 空                 | —                      | 子の無い stack                    |
// | 文字               | なし                   | text                              |
// | 文字               | あり（見た目: ボタン） | button（文字は title）+ onTap     |
// | 文字               | あり（見た目: 文字）   | text + onTap                      |
// | 画像（URL）        | なし / あり            | image（+ onTap）                  |
// | アイコン           | なし / あり            | icon（+ onTap）                   |
// | 包んだ箱のまとまり | なし / あり            | column・row・stack（+ onTap）     |
//
// 決まり:
// - 読むだけ（boxOf）では何も変えない。書き換えるのは中身・タップ・見た目を変えたときだけ。
// - 入れ替えでは、どの部品にも書ける props（大きさ・余白・背景・読み上げなど。スキーマの props）と、props の外のキー
//   （id・visible・onTap など）を、キーの順のまま残す。text の text と button の title は互いに引き継ぐ。
//   残せない props（button の disabled など）は dropped に名前を返す（画面で知らせる。取り消しで戻る）。
// - タップを付けると onTap を空の手順（[]）で書く。手順はプロトタイプの「タップしたとき」で足す。
//   button はそれだけで押せるので、onTap が無くてもタップありとみなす。
// React に触れない。

import { argLabel } from "./arg-labels.ts";
import { partInfo, type PartInfo } from "./catalog.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { newNode } from "./tree.ts";

/** 箱の中身。group は、選んで包んだ枠（column・row・stack で子がある）。 */
export type BoxContent = "empty" | "text" | "image" | "icon" | "group";
/** 中身を選び直せるもの（group は包む・外すで作る）。 */
export type PickableContent = Exclude<BoxContent, "group">;
/** 押せる文字の箱の見た目。 */
export type TapLook = "button" | "text";

export interface Box {
  content: BoxContent;
  /** 押せるか（onTap がある・button）。 */
  tap: boolean;
  /** 押せる文字の箱の見た目。文字の箱でなければ null。 */
  look: TapLook | null;
}

export interface BoxChange {
  node: JsonObject;
  /** 入れ替えで消える props の名前（無ければ空）。 */
  dropped: string[];
}

/** どの部品にも書ける props（スキーマの $defs/props）。入れ替えても残す。 */
const SHARED_PROPS: ReadonlySet<string> = new Set([
  "padding",
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "aspectRatio",
  "background",
  "cornerRadius",
  "border",
  "opacity",
  "shadow",
  "offset",
  "animation",
  "blur",
  "material",
  "ignoresSafeArea",
  "backgroundIgnoresSafeArea",
  "typography",
  "fontSize",
  "fontWeight",
  "color",
  "textAlign",
  "maxLines",
  "minimumScaleFactor",
  "textOverflow",
  "textScaling",
  "fontFamily",
  "italic",
  "lineHeight",
  "letterSpacing",
  "textDecoration",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityHidden",
  "accessibilityHeading",
  "accessibilitySelected",
  "style",
]);

/** 読み上げの「タップしたときの説明」は button だけに書ける（仕様の 12 節）。 */
const BUTTON_ONLY_SHARED: ReadonlySet<string> = new Set(["accessibilityHint"]);

const GROUPS: ReadonlySet<string> = new Set(["column", "row", "stack"]);

/** ノードを箱として読む。箱で扱わない部品（入力欄・リストなど）は null。 */
export function boxOf(node: JsonObject & { type: string }): Box | null {
  const tap = hasTap(node);
  switch (node.type) {
    case "text":
      return { content: "text", tap, look: tap ? "text" : null };
    case "button":
      return { content: "text", tap: true, look: "button" };
    case "image":
      return { content: "image", tap, look: null };
    case "icon":
      return { content: "icon", tap, look: null };
  }
  if (!GROUPS.has(node.type)) return null;
  const children = node.children;
  const empty = node.type === "stack" && (children === undefined || children === null || (Array.isArray(children) && children.length === 0));
  return { content: empty ? "empty" : "group", tap, look: null };
}

/** 部品の一覧の箱。置くと空の箱（子の無い stack。newNode("stack") と同じ）になる。 */
export const BOX_PART: PartInfo = { type: "stack", label: "箱", icon: "□", description: "置いてから、右の「中身」で文字・画像・アイコンを入れる。押せるようにしたいときはタップを付ける" };

/** レイヤーの木・右の欄の見出しに出す名前と印。空の箱は「箱」、ほかは部品の一覧のもの。 */
export function infoOf(node: (JsonObject & { type: string }) | null, type: string): PartInfo | null {
  if (node !== null && boxOf(node)?.content === "empty") return BOX_PART;
  return partInfo(type);
}

/** 空の箱（子の無い stack）。部品の一覧から置く。 */
export function newBox(): JsonObject {
  return { type: "stack", children: [] };
}

/** 中身を変える。group にはしない・group からは変えない（null）。同じ中身なら同じ値を返す。 */
export function withContent(node: JsonObject & { type: string }, content: PickableContent): BoxChange | null {
  const box = boxOf(node);
  if (box === null || box.content === "group") return null;
  if (box.content === content) return { node, dropped: [] };
  const button = box.content === "text" && box.look === "button";
  // 押せる文字（button）から画像・アイコンへ移るときは、onTap を書いて押せるまま残す。
  const type = content === "empty" ? "stack" : content;
  const carried = content === "text" ? carryText(node) : undefined;
  return retype(node, type, carried, button && content !== "empty" ? "keep" : "as-is");
}

/** タップを付ける・外す。文字の箱に付けるときの見た目は look（既定はボタン）。 */
export function withTap(node: JsonObject & { type: string }, on: boolean, look: TapLook = "button"): BoxChange | null {
  const box = boxOf(node);
  if (box === null) return null;
  if (box.tap === on) return { node, dropped: [] };
  if (on) {
    if (box.content === "text" && look === "button") return retype(node, "button", carryText(node), "as-is");
    return { node: withOnTap(node, []), dropped: [] };
  }
  const plain = node.type === "button" ? retype(node, "text", carryText(node), "as-is") : { node, dropped: [] };
  // 手順のある onTap を消すときは知らせる（空の [] は知らせない）。
  const steps = Object.hasOwn(plain.node, "onTap") && !(Array.isArray(plain.node.onTap) && plain.node.onTap.length === 0);
  return { node: withoutKey(plain.node, "onTap"), dropped: steps ? [...plain.dropped, "onTap"] : plain.dropped };
}

/** 押せる文字の箱の見た目を変える（ボタン ⇄ 文字のまま押せる）。onTap はそのまま。 */
export function withLook(node: JsonObject & { type: string }, look: TapLook): BoxChange | null {
  const box = boxOf(node);
  if (box === null || box.content !== "text" || !box.tap) return null;
  if (box.look === look) return { node, dropped: [] };
  if (look === "button") return retype(node, "button", carryText(node), "as-is");
  const changed = retype(node, "text", carryText(node), "as-is");
  // button は onTap が無くても押せた。文字にしても押せるままにする。
  return { node: Object.hasOwn(changed.node, "onTap") ? changed.node : withOnTap(changed.node, []), dropped: changed.dropped };
}

// ---- 中の道具 ----

/** onTap があれば押せる。onLongPress だけの部品も押せる枠になるが、箱のタップは onTap だけを見る（長押しは詳細で書く）。 */
function hasTap(node: JsonObject): boolean {
  return Object.hasOwn(node, "onTap") && node.onTap !== null;
}

/** 文字の中身（text の text・button の title）。無ければ undefined。 */
function carryText(node: JsonObject): Json | undefined {
  const props = isObject(node.props) ? node.props : {};
  if (node.type === "text" && Object.hasOwn(props, "text")) return props.text as Json;
  if (node.type === "button" && Object.hasOwn(props, "title")) return props.title as Json;
  return undefined;
}

/**
 * type を変えた新しいノード。キーの順はそのまま（type の場所に新しい type）。
 * props は、どの部品にも書けるものを残し、新しい type の初めの props（文字は carried）を足す。
 * tap が keep なら、onTap が無くても空の onTap を書いて押せるまま残す。
 */
function retype(node: JsonObject & { type: string }, type: string, carried: Json | undefined, tap: "keep" | "as-is"): BoxChange {
  const fresh = newNode(type);
  const props = retypeProps(node, type, isObject(fresh.props) ? fresh.props : {}, carried);
  const keys = retypeKeys(node, type, fresh, props.props);
  const out = tap === "keep" && !hasTap(keys.node) ? withOnTap(keys.node, []) : keys.node;
  // 知らせる順は、props の中身 → ノードのキー。
  return { node: out, dropped: [...props.dropped, ...keys.dropped] };
}

/** 文字を運ぶ props のキー（button は title、text は text）。ほかの部品は null。 */
function contentKeyOf(type: string): string | null {
  return type === "button" ? "title" : type === "text" ? "text" : null;
}

/**
 * type を変えたあとの props と、消えるキー。新しい type の初めの props を先に置き、元の props から
 * どの部品にも書けるもの（SHARED_PROPS）を残す。文字を運ぶときは、元の文字のキーの場所に置く（キーの順を変えない）。
 */
function retypeProps(
  node: JsonObject & { type: string },
  type: string,
  freshProps: JsonObject,
  carried: Json | undefined,
): { props: JsonObject; dropped: string[] } {
  const old = isObject(node.props) ? node.props : null;
  const dropped: string[] = [];
  // 読めない形の props（オブジェクトでない）は書き直すので、消えると知らせる。
  if (Object.hasOwn(node, "props") && node.props !== null && old === null) dropped.push("props");
  const props: JsonObject = {};
  const contentKey = contentKeyOf(type);
  const oldContentKey = contentKeyOf(node.type);
  // ほかの中身の props（URL・名前）は先頭に置く。
  const inPlace = contentKey !== null && carried !== undefined && old !== null && oldContentKey !== null && Object.hasOwn(old, oldContentKey);
  for (const [key, value] of Object.entries(freshProps)) {
    if (inPlace && key === contentKey) continue;
    put(props, key, key === contentKey && carried !== undefined ? carried : value);
  }
  if (old === null) return { props, dropped };
  for (const [key, value] of Object.entries(old)) {
    if (inPlace && key === oldContentKey && contentKey !== null && carried !== undefined) {
      put(props, contentKey, carried);
      continue;
    }
    if (Object.hasOwn(props, key)) continue;
    const keep = SHARED_PROPS.has(key) && (type === "button" || !BUTTON_ONLY_SHARED.has(key));
    if (keep) put(props, key, value as Json);
    else if (!(contentKey !== null && isTextKey(node.type, key))) dropped.push(key);
  }
  return { props, dropped };
}

/**
 * type を変えたあとのノードのキー（元の順のまま。type は新しい type、props は retypeProps の結果）と、消えるキー。
 * 新しい type の初めのキーで元に無いものは後ろに足す。
 */
function retypeKeys(node: JsonObject, type: string, fresh: JsonObject, props: JsonObject): { node: JsonObject; dropped: string[] } {
  const next: JsonObject = {};
  const dropped: string[] = [];
  let wroteProps = false;
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") put(next, key, type);
    else if (key === "props") {
      if (Object.keys(props).length > 0) put(next, key, props);
      wroteProps = true;
    } else if (key === "children") {
      // 空の箱（stack）の子の置き場所は、ほかの中身に移ると要らない。stack に戻るときは newNode が付ける。
      if (type === "stack") put(next, key, value as Json);
    } else if (key === "onLink" && type !== "text") {
      // リンクをタップしたとき（onLink）は text・markdown・html だけのもの。
      dropped.push(key);
    } else if (key === "menu" && type !== "button" && type !== "icon") {
      // メニュー（menu）は button・icon だけのもの。
      dropped.push(key);
    } else put(next, key, value as Json);
  }
  if (!wroteProps && Object.keys(props).length > 0) put(next, "props", props);
  for (const [key, value] of Object.entries(fresh)) if (key !== "type" && key !== "props" && !Object.hasOwn(next, key)) put(next, key, value);
  return { node: next, dropped };
}

/** 文字を運ぶキー（text の text・button の title）。文字の部品へ運んだときは、消えたとは数えない。 */
function isTextKey(type: string, key: string): boolean {
  return (type === "text" && key === "text") || (type === "button" && key === "title");
}

function withOnTap(node: JsonObject, value: Json): JsonObject {
  const next = copyObject(node);
  put(next, "onTap", value);
  return next;
}

function withoutKey(node: JsonObject, key: string): JsonObject {
  if (!Object.hasOwn(node, key)) return node;
  const next: JsonObject = {};
  for (const [k, v] of Object.entries(node)) if (k !== key) put(next, k, v as Json);
  return next;
}

/** dropped に返すキーの呼び名（知らせに出す。運営の人の言葉）。 */
const DROPPED_WORDS: Readonly<Record<string, string>> = {
  onTap: "タップしたときの動き",
  onLongPress: "長押ししたときの動き",
  menu: "メニュー",
  props: "中身の設定",
  disabled: "押せなくする設定",
};

/** 消える値の名前を、知らせに出す呼び名の並び（「タップしたときの動き・見出し」）にする。 */
export function droppedWords(keys: readonly string[]): string {
  return keys.map((key) => (Object.hasOwn(DROPPED_WORDS, key) ? (DROPPED_WORDS[key] as string) : argLabel(key))).join("・");
}
