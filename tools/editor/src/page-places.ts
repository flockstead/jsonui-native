// 「タップしたとき」で、同じ画面の中の場所へ移る（特集ページの目次・「クーポンはこちら」・いちばん上へ戻る）ための決まり。React に触れない。
//
// アプリの `scrollTo` は、`id` の付いた縦の scroll の、すぐ中の子だけを行き先にできる（仕様 4 節）。ところが画面の中身は、たいてい
// scroll の中の column 1 つに並んでいる。そこで行き先を選んだときに、
// - 名前（id）の無い scroll・行き先に、自動で名前を付ける。
// - 行き先が column の途中なら、見た目を変えずに、その手前で column を 2 つに分ける（間隔と余白を引き継ぐ）。
// 見た目は同じでも、縦の scroll はすぐ中の子ごとに、近づいてから組む（仕様 13 節）。分けた後は、後ろの部品の読み込みが近づくまで遅れる。
// 出た・消えたときの動き（onAppear・onDisappear）は走る回数が変わるので、それを持つ部品のある column は分けない。

import { componentWords } from "./component-labels.ts";
import { headedPage, pageScroll } from "./hiding-header.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { firstWords } from "./layer-words.ts";
import { paddingFrom, paddingParts, unset } from "./panel.ts";
import { placeLabel } from "./place-label.ts";
import { isInside, nodeAt, updateAt, type Path } from "./tree.ts";

/** 行き先 1 つ。 */
export interface Place {
  /** 選ぶ欄の値。 */
  id: string;
  label: string;
}

const TOP: Place = { id: "top", label: "いちばん上" };
const BOTTOM: Place = { id: "bottom", label: "いちばん下" };

const propsOf = (node: JsonObject): JsonObject => (isObject(node.props) ? node.props : {});
const childrenOf = (node: JsonObject): readonly Json[] => (Array.isArray(node.children) ? node.children : []);
const literalId = (node: Json | undefined): string | null => (isObject(node) && typeof node.id === "string" && node.id !== "" && !node.id.includes("${") ? node.id : null);
/** いつも場所を取る子か（出し分けの子・場所を取らない panel だけの側に分けると、間隔だけが残る）。 */
const steady = (child: Json): boolean => isObject(child) && unset(child.visible) && child.type !== "panel";

const SPLIT_PROPS: ReadonlySet<string> = new Set(["spacing", "padding", "width", "alignment"]);
const SPLIT_KEYS: ReadonlySet<string> = new Set(["type", "props", "children", "id"]);

/** 出た・消えたときの動きを持つ部品があるか。 */
function reacts(value: Json | undefined): boolean {
  if (Array.isArray(value)) return value.some(reacts);
  return isObject(value) && Object.entries(value).some(([key, item]) => ((key === "onAppear" || key === "onDisappear") && !unset(item)) || reacts(item));
}

/** 途中で 2 つに分けても見た目が変わらない column か（幅いっぱいで、地・枠線・高さ・読み込みなどを持たない）。 */
export function splits(node: Json | undefined): node is JsonObject {
  if (!isObject(node) || node.type !== "column" || Object.keys(node).some((key) => !SPLIT_KEYS.has(key) && !unset(node[key]))) return false;
  const props = propsOf(node);
  const { spacing, padding, width } = props;
  const plain = (value: Json | undefined) => unset(value) || typeof value === "number" || (typeof value === "string" && !value.includes("${"));
  const parts = paddingParts(padding);
  return width === "fill" && Object.keys(props).every((key) => SPLIT_PROPS.has(key) || unset(props[key])) && plain(spacing) && parts.mode !== "other" && !(typeof spacing === "number" && spacing < 0) && !reacts(node.children);
}

/** column を、[at] 番目の子の手前で 2 つに分ける。後ろの column は、間隔のぶんを上の余白に持つ。 */
function split(column: JsonObject, at: number): [JsonObject, JsonObject] {
  const props = propsOf(column);
  const children = childrenOf(column);
  const parts = paddingParts(props.padding);
  const sides = parts.mode === "sides" ? parts : parts.mode === "axes" ? { mode: "sides" as const, top: parts.vertical, bottom: parts.vertical, start: parts.horizontal, end: parts.horizontal } : null;
  const piece = (own: readonly Json[], edge: { top?: Json | undefined; bottom?: Json | undefined }): JsonObject => {
    const copy = copyObject(column);
    const next = copyObject(props);
    const padding = sides === null ? props.padding : paddingFrom({ ...sides, ...edge }, undefined);
    if (padding === undefined) delete next.padding;
    else put(next, "padding", padding);
    put(copy, "props", next);
    put(copy, "children", [...own]);
    return copy;
  };
  const after = piece(children.slice(at), { top: unset(props.spacing) || props.spacing === 0 ? undefined : (props.spacing as Json) });
  delete after.id;
  return [piece(children.slice(0, at), { bottom: undefined }), after];
}

/** 行き先を選ぶ欄に出す、部品の呼び名（中の文字を添える）。 */
function labelOf(node: Json): string {
  const label = placeLabel({ body: node }, "/body") ?? "部品";
  const words = label.includes("「") || !isObject(node) ? null : (componentWords(node) ?? firstWords(node));
  if (words === null) return label;
  const chars = [...words];
  return `${label}「${chars.length > 16 ? `${chars.slice(0, 16).join("")}…` : words}」`;
}

/** 画面の本文の scroll と、その場所。 */
interface Page {
  at: Path;
  scroll: JsonObject;
  /** ヘッダーの下の余白だけの枠に入っていて、行き先にする前に枠の後ろへ出す子の数（出しても見た目は同じ）。 */
  inset: number;
  /** column を分けたり名前を付けたりしてよいか。今いる区切りを読む画面では、名前が増えると選んだタブなどが変わる（仕様 13.8 節）。 */
  open: boolean;
}

function pageOf(root: Json): Page | null {
  const at = pageScroll(root, [], true);
  const scroll = at === null ? null : nodeAt(root, at);
  if (at === null || scroll === null) return null;
  const open = unset(propsOf(scroll).scrollState) || !/\bsection\b/.test(JSON.stringify(root));
  const inset = headedPage(nodeAt(root, at.slice(0, -1)))?.inset;
  if (inset === undefined) return { at, scroll, inset: 0, open };
  const inner = childrenOf(inset);
  return { at, scroll: { ...scroll, children: [{ ...inset, children: [] }, ...inner, ...childrenOf(scroll).slice(1)] }, inset: inner.length, open };
}

/** 行き先の候補（番号を付ける前。初めの 1 つは「いちばん上」と同じ所）。 */
function candidates({ scroll, open }: Page): Place[] {
  return childrenOf(scroll).flatMap((child, i): Place[] => {
    if (!isObject(child) || child.type === "panel" || (!open && literalId(child) === null)) return [];
    if (!splits(child)) return [{ id: `${i}`, label: labelOf(child) }];
    const inner = childrenOf(child);
    let head = true;
    return inner.flatMap((part, k) => {
      if (!isObject(part) || part.type === "panel") return [];
      // 初めの部品は、column の頭と同じ場所。
      if (head) {
        head = false;
        return [{ id: `${i}`, label: labelOf(part) }];
      }
      return open && inner.slice(0, k).some(steady) && inner.slice(k).some(steady) ? [{ id: `${i}/${k}`, label: labelOf(part) }] : [];
    });
  });
}

/** 画面 [root] の中で、行き先にできる場所（上から順）。本文がスクロールしない画面は空。 */
export function placesOf(root: Json): Place[] {
  const page = pageOf(root);
  if (page === null) return [];
  const rest = candidates(page).slice(1);
  const seen = new Map<string, number>();
  // 同じ呼び名が並んだら番号で見分ける。
  const numbered = rest.map((place) => {
    if (rest.filter((other) => other.label === place.label).length === 1) return place;
    const n = (seen.get(place.label) ?? 0) + 1;
    seen.set(place.label, n);
    return { ...place, label: `${place.label}（${n} つ目）` };
  });
  return [TOP, ...numbered, BOTTOM];
}

/**
 * `scrollTo` の今の行き先（placesOf の id）。ここで選べる場所でなければ、
 * 開発する人が決めた場所（本文でない並び・値で決まる場所）は other、画面のどこにも無くなっていれば missing。
 */
export function placeOf(root: Json, action: Json, document: Json = root): string | "other" | "missing" {
  const page = pageOf(root);
  if (page === null || !isObject(action)) return "other";
  const { target, key, to } = action;
  if (literalId(page.scroll) === null || target !== page.scroll.id) return typeof target === "string" && idsIn(document).has(target) ? "other" : "missing";
  if (unset(key)) return to === "top" || to === "bottom" ? to : "other";
  if (typeof key !== "string" || key.includes("${")) return "other";
  const i = childrenOf(page.scroll).findIndex((child) => literalId(child) === key);
  if (i < 0) return "missing";
  const found = candidates(page);
  if (found[0]?.id === `${i}`) return "top";
  return found.some((place) => place.id === `${i}`) ? `${i}` : "other";
}

/** 使われている名前。[references] なら、手順が指している名前（消えた行き先を指したままの手順が、新しい行き先を指さないように）も数える。 */
function idsIn(value: Json, references = false, found: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) for (const item of value) idsIn(item, references, found);
  else if (isObject(value))
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string" && (key === "id" || (references && (key === "target" || key === "key")))) found.add(item);
      else if (item !== undefined) idsIn(item, references, found);
    }
  return found;
}

function freeId(base: string, used: Set<string>): string {
  let n = 1;
  while (used.has(`${base}${n}`)) n += 1;
  used.add(`${base}${n}`);
  return `${base}${n}`;
}

/** 名前（id）を付ける。もう付いていればそのまま。 */
function named(node: JsonObject, base: string, used: Set<string>): JsonObject {
  if (literalId(node) !== null) return node;
  const copy = copyObject(node);
  put(copy, "id", freeId(base, used));
  return copy;
}

export interface Aimed {
  root: JsonObject;
  /** 書く行き先（`scrollTo` の target と、to か key）。 */
  aim: { target: string; to: "top" | "bottom" } | { target: string; key: string };
  /** 前の画面の部品の場所が、どこへ動いたか（column を分けると変わる）。 */
  moved(path: Path): Path;
}

/** 場所 [place] を行き先にできるようにした画面。場所が無ければ null。名前は、画面全体 [document] で使っていないものを付ける。 */
export function aimAt(root: Json, place: string, document: Json = root): Aimed | null {
  const found = pageOf(root);
  if (found === null || !placesOf(root).some((one) => one.id === place)) return null;
  const { at, inset } = found;
  const used = idsIn([root, document], true);
  if (place === "top" || place === "bottom") {
    let target = "";
    const next = updateAt(root, at, (node) => {
      const page = named(node, "page", used);
      target = page.id as string;
      return page;
    });
    return next === null ? null : { root: next, aim: { target, to: place }, moved: (path) => path };
  }
  const page = copyObject(named(found.scroll, "page", used));
  const [index, inner] = place.split("/").map(Number) as [number, number | undefined];
  const children = [...childrenOf(page)];
  const child = children[index];
  if (!isObject(child)) return null;
  const pieces = inner === undefined ? null : split(child, inner);
  const goal = named(pieces === null ? child : pieces[1], "place", used);
  children.splice(index, 1, ...(pieces === null ? [goal] : [pieces[0], goal]));
  put(page, "children", children);
  const next = updateAt(root, at, () => page);
  if (next === null) return null;
  const moved = (path: Path): Path => {
    if (path.length <= at.length || !isInside(path, at)) return path;
    let [step, ...rest] = path.slice(at.length);
    if (step?.slot !== "children" || step.index === undefined) return path;
    // ヘッダーの下の枠から出した子と、その後ろの子。
    if (inset > 0) {
      const [part] = rest;
      if (step.index > 0) step = { slot: "children", index: step.index + inset };
      else if (part?.slot === "children" && part.index !== undefined) {
        step = { slot: "children", index: part.index + 1 };
        rest = rest.slice(1);
      }
    }
    const at0 = step.index as number;
    if (inner !== undefined && at0 > index) step = { slot: "children", index: at0 + 1 };
    else if (inner !== undefined && at0 === index) {
      const [part, ...below] = rest;
      if (part?.slot === "children" && part.index !== undefined && part.index >= inner) {
        step = { slot: "children", index: at0 + 1 };
        rest = [{ slot: "children", index: part.index - inner }, ...below];
      }
    }
    return [...at, step, ...rest];
  };
  return { root: next, aim: { target: page.id as string, key: goal.id as string }, moved };
}

/** 行き先を書いた `scrollTo` の写し（動きの有無など、ほかのキーは残す）。 */
export function withAim(action: JsonObject, aim: Aimed["aim"]): JsonObject {
  const copy = copyObject(action);
  put(copy, "target", aim.target);
  if ("to" in aim) {
    put(copy, "to", aim.to);
    delete copy.key;
    // 揃え方は、行き先が場所のときだけ効く。
    delete copy.align;
  } else {
    put(copy, "key", aim.key);
    delete copy.to;
  }
  return copy;
}
