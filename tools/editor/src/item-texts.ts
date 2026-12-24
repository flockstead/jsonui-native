// 一覧などに直に書いた中身（`items` の配列）のうち、お客さんに見える文字にだけ使っている名前。翻訳で集めるのに使う。
// 名前（note・season など）だけでは文字か分からないので、並べる形（`template`）がどう読むかで決める。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { REPEATERS } from "./repeat-items.ts";
import { segments } from "./sample.ts";

const MAX_DEPTH = 128;

/** 空かどうかの比べ（`item.note != null`・`'' == item.note`）。訳しても結果が変わらない。 */
const EMPTINESS = /(?<![\w.'])item\.\w+\s*[!=]=\s*(?:null|'')|(?:null|'')\s*[!=]=\s*item\.\w+(?![\w.])/g;

/**
 * [node] の template が、見える文字の所（[isText] が文字と言うキー）に `${item.名前}` とそのまま差し込むだけの名前。
 * アクション・渡す値・出し分け・計算の中で 1 回でも読む名前は、訳すとアプリの動きが変わりうるので入れない。
 */
export function itemTextKeys(node: JsonObject, isText: (key: string, inArgs: boolean) => boolean): Set<string> {
  const shown = new Set<string>();
  const used = new Set<string>();
  let whole = false;
  if (typeof node.type !== "string" || !REPEATERS.has(node.type)) return shown;
  const read = (text: string, visible: boolean): void => {
    for (const part of segments(text)) {
      if (part.kind !== "expression") continue;
      const plain = /^\s*item\.(\w+)\s*$/.exec(part.source)?.[1];
      if (visible && plain !== undefined) {
        shown.add(plain);
        continue;
      }
      for (const [, name] of part.source.replace(EMPTINESS, "").matchAll(/(?<![\w.])item(?!\w)(?:\.(\w+))?/g)) {
        if (name === undefined) whole = true;
        else used.add(name);
      }
    }
  };
  const visit = (value: Json, key: string | null, place: "node" | "props" | "args" | "other", depth: number): void => {
    if (depth > MAX_DEPTH) {
      whole = true;
      return;
    }
    if (typeof value === "string") return read(value, key !== null && (place === "props" || place === "args") && isText(key, place === "args"));
    if (Array.isArray(value)) return value.forEach((child) => visit(child, null, place === "node" ? "node" : "other", depth + 1));
    if (!isObject(value)) return;
    const isPart = place === "node" && typeof value.type === "string";
    for (const [name, child] of Object.entries(value)) {
      // 中の一覧の template の item は、その一覧の 1 件。
      if (name === "template" && isPart && REPEATERS.has(value.type as string)) continue;
      const args = name === "args" && isPart && (value.type as string).startsWith("@component/");
      if (isPart && (name === "props" || args) && isObject(child)) for (const [prop, inner] of Object.entries(child)) visit(inner as Json, prop, args ? "args" : "props", depth + 1);
      // 部品の中の、部品の置き場所（children・content など）。アクション（on…）とデータの中は部品ではない。
      else visit(child as Json, null, isPart && !/^on[A-Z]/.test(name) && name !== "data" && name !== "actions" ? "node" : "other", depth + 1);
    }
  };
  visit(node.template ?? null, null, "node", 0);
  // item を丸ごと渡していれば、どの名前がどう使われるか分からない。
  if (whole) return new Set();
  for (const name of used) shown.delete(name);
  return shown;
}
