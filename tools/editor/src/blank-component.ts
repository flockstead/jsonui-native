// 置いたばかりで文字がまだ空のコンポーネント（見出しも文も空のお知らせなど）を見分ける。
// 空のままだと、キャンバスでは高さが無くなって見えず、公開してもお客さんには空の箱が出る。React に触れない。

import { argLabel } from "./arg-labels.ts";
import { componentName, declaredArgs } from "./components.ts";
import { isUnchosenMedia } from "./sample-media.ts";
import { escapeToken, isObject, put, type Json, type JsonObject } from "./json.ts";

/** 定義の中で、文字としてそのまま出す引数（`"text": "${args.title}"`）の名前。 */
function textArgs(definition: Json | undefined): string[] {
  const declared = declaredArgs(definition);
  const found = new Set<string>();
  const stack: Json[] = isObject(definition) && definition.body !== undefined ? [definition.body] : [];
  while (stack.length > 0) {
    const value = stack.pop() as Json;
    if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) {
      const props = value.props;
      if (isObject(props)) {
        for (const text of [props.text, props.title]) {
          const key = typeof text === "string" ? /^\$\{\s*args\.(\w+)\s*\}$/.exec(text)?.[1] : undefined;
          if (key !== undefined && Object.hasOwn(declared, key)) found.add(key);
        }
      }
      stack.push(...(Object.values(value) as Json[]));
    }
  }
  return Object.keys(declared).filter((key) => found.has(key));
}

/**
 * 定義の中で、いつも出る写真・動画の URL にそのまま使う引数（`"url": "${args.image}"`）の名前。写真か、その外側に visible が
 * あるものは、写真なしでも使えるように作ってあることがあるので数えない。中のコンポーネントへさらに渡すものも見ない。
 */
function mediaArgs(definition: Json | undefined): string[] {
  const declared = declaredArgs(definition);
  const found = new Set<string>();
  const visit = (value: Json, depth: number): void => {
    if (depth > 128) return;
    if (Array.isArray(value)) return value.forEach((child) => visit(child, depth + 1));
    if (!isObject(value) || (value.visible !== undefined && value.visible !== null)) return;
    if ((value.type === "image" || value.type === "video") && isObject(value.props) && typeof value.props.url === "string") {
      const key = /^\$\{\s*args\.(\w+)\s*\}$/.exec(value.props.url)?.[1];
      if (key !== undefined && Object.hasOwn(declared, key)) found.add(key);
    }
    for (const child of Object.values(value)) visit(child as Json, depth + 1);
  };
  if (isObject(definition) && definition.body !== undefined) visit(definition.body, 0);
  return [...found];
}

/** コンポーネントに渡す写真・動画のうち、まだ選んでいないもの（渡していなければもとの値で見る）の数。 */
export function unchosenMediaArgs(definition: Json | undefined, use: JsonObject): number {
  const given = isObject(use.args) ? use.args : {};
  const declared = declaredArgs(definition);
  return mediaArgs(definition).filter((key) => isUnchosenMedia((Object.hasOwn(given, key) ? given[key] : declared[key]) ?? undefined)).length;
}

/** 文字の引数がどれも空（渡していなければもとの値で見る）なら、欄の呼び名を入れた引数（見本に薄く出す）。1 つでも書いてあれば null。 */
export function blankTexts(definition: Json | undefined, use: JsonObject): JsonObject | null {
  const keys = textArgs(definition);
  const given = isObject(use.args) ? use.args : {};
  const declared = declaredArgs(definition);
  const empty = (value: Json | undefined) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");
  if (keys.length === 0 || !keys.every((key) => empty(Object.hasOwn(given, key) ? given[key] : declared[key]))) return null;
  const out: JsonObject = {};
  for (const key of keys) put(out, key, argLabel(key));
  return out;
}

/** 見える文字がまだ空の選択肢を足したままの部品の場所（JSON Pointer。お客さんには空の行が出る）。 */
export function blankOptions(document: Json | null): string[] {
  const found: string[] = [];
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > 128) return;
    if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
    if (!isObject(value)) return;
    const options = isObject(value.props) ? value.props.options : undefined;
    if (value.type === "picker" && Array.isArray(options) && options.some((option) => isObject(option) && typeof option.label === "string" && option.label.trim() === "")) found.push(at);
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
  };
  if (document !== null) visit(document, "", 0);
  return found;
}

/** 文字がまだ空のコンポーネントを、使っている所ごとに名前と場所（JSON Pointer）で（画面の中の順）。[definitionOf] は名前から定義を引く。 */
export function blankComponents(document: Json | null, definitionOf: (name: string) => Json | undefined): Array<{ name: string; at: string }> {
  const found: Array<{ name: string; at: string }> = [];
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > 128) return;
    if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
    if (!isObject(value)) return;
    const name = componentName(value.type);
    if (name !== null && blankTexts(definitionOf(name), value) !== null) found.push({ name, at });
    for (const [key, child] of Object.entries(value)) if (key !== "components") visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
  };
  if (document !== null) visit(document, "", 0);
  return found;
}
