// 画面の中の場所（JSON Pointer の `/body/children/3/props/text` など）を、運営の人が分かる部品の呼び名にする。
// 知らせ・検査の結果に JSON の場所をそのまま出さないために使う。React に触れない。

import { partInfo } from "./catalog.ts";
import { componentLabel } from "./component-labels.ts";
import { isObject, type Json } from "./json.ts";
import { parsePointer } from "./navigation.ts";
import { rootOf, type Path, type Step } from "./tree.ts";

/** 呼び名に添える部品の文字の長さの上限。 */
const MAX_TEXT = 16;

/**
 * 場所がいちばん深く指す部品の呼び名（「ボタン「カートに入れる」」）。部品に届かない場所（画面のキーなど）は「画面」。
 * 読めない場所は null（呼ぶ側は場所を出さない）。
 */
export function placeLabel(document: Json, pointer: string): string | null {
  const tokens = parsePointer(pointer);
  if (tokens === null) return null;
  let value: Json | undefined = document;
  let last: Json | null = null;
  for (const token of tokens) {
    if (Array.isArray(value)) value = /^(0|[1-9][0-9]*)$/.test(token) ? value[Number(token)] : undefined;
    else if (isObject(value)) value = Object.hasOwn(value, token) ? value[token] : undefined;
    else break;
    if (value === undefined) break;
    // 部品だけを数える（タップしたときの動き navigate なども type を持つが、部品ではない）。
    if (isPart(value)) last = value;
  }
  if (last === null || !isObject(last) || typeof last.type !== "string") return "画面";
  const name = last.type.startsWith("@component/") ? `◆ ${componentLabel(last.type.slice("@component/".length))}` : (partInfo(last.type)?.label ?? last.type);
  const props = isObject(last.props) ? last.props : {};
  for (const key of ["text", "title", "label", "placeholder"]) {
    const text = props[key];
    if (typeof text === "string" && text !== "" && !text.includes("${")) {
      const shown = [...text].length > MAX_TEXT ? `${[...text].slice(0, MAX_TEXT).join("")}…` : text;
      return `${name}「${shown}」`;
    }
  }
  return name;
}

/** 部品として数える値か（タップしたときの動き navigate なども type を持つが、部品ではない）。 */
function isPart(value: Json | undefined): value is Json & { type: string } {
  return isObject(value) && typeof value.type === "string" && (value.type.startsWith("@component/") || partInfo(value.type) !== null);
}

/**
 * 場所がいちばん深く指す部品の、エディタの木の道筋（知らせから部品を選ぶのに使う）。部品に届かない場所・読めない場所は null。
 * placeLabel と同じ部品を指す。
 */
export function placePath(document: Json, pointer: string): Path | null {
  const tokens = parsePointer(pointer);
  const found = rootOf(document);
  if (tokens === null || found === null) return null;
  let i = 0;
  if (found.form === "document") {
    if (tokens[0] !== "body") return null;
    i = 1;
  }
  let current: Json = found.node;
  const steps: Step[] = [];
  let last: Path | null = null;
  while (i < tokens.length && isObject(current)) {
    const slot = tokens[i] as string;
    const holder: Json | undefined = Object.hasOwn(current, slot) ? current[slot] : undefined;
    let next: Json | undefined;
    let step: Step;
    if (Array.isArray(holder)) {
      const token = tokens[i + 1];
      if (token === undefined || !/^(0|[1-9][0-9]*)$/.test(token)) break;
      next = holder[Number(token)];
      step = { slot, index: Number(token) };
      i += 2;
    } else {
      next = holder;
      step = { slot };
      i += 1;
    }
    if (!isPart(next)) break;
    steps.push(step);
    last = [...steps];
    current = next;
  }
  return last;
}
