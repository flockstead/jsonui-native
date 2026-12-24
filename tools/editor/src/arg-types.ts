// 部品の引数の種類の宣言（仕様 1.6 節の argTypes）を読み、値が宣言に合うかを決める。エディタの引数の欄と公開前の検査が使う。
// アプリ（両実装）は宣言を読まない。React に触れない。

import { isObject, type Json } from "./json.ts";
import { isColor } from "./panel.ts";

const TYPES = ["text", "number", "boolean", "choice", "color", "image", "url", "screen", "product", "collection"] as const;
export type ArgTypeName = (typeof TYPES)[number];

export interface ArgType {
  type: ArgTypeName;
  label?: string;
  description?: string;
  required: boolean;
  /** choice の [値, 呼び名]。ほかの種類では空。 */
  options: ReadonlyArray<readonly [string, string]>;
  min?: number;
  max?: number;
}

/** 部品の定義の宣言。読めない宣言（知らない種類・選択肢の無い choice）は無いものとする（形の誤りはスキーマの検査が知らせる）。 */
export function argTypesOf(definition: Json | undefined): Map<string, ArgType> {
  const found = new Map<string, ArgType>();
  if (!isObject(definition) || !isObject(definition.argTypes)) return found;
  for (const [name, written] of Object.entries(definition.argTypes)) {
    const type = readArgType(written);
    if (type !== null) found.set(name, type);
  }
  return found;
}

function readArgType(written: Json | undefined): ArgType | null {
  if (!isObject(written)) return null;
  const type = TYPES.find((name) => name === written.type);
  if (type === undefined) return null;
  const options = (type === "choice" && Array.isArray(written.options) ? written.options : []).flatMap((option) =>
    Array.isArray(option) && typeof option[0] === "string" && typeof option[1] === "string" ? [[option[0], option[1]] as const] : [],
  );
  if (type === "choice" && options.length === 0) return null;
  const word = (value: Json | undefined) => (typeof value === "string" && value !== "" ? value : undefined);
  const limit = (value: Json | undefined) => (type === "number" && typeof value === "number" ? value : undefined);
  const [label, description, min, max] = [word(written.label), word(written.description), limit(written.min), limit(written.max)];
  return {
    type,
    required: written.required === true,
    options,
    ...(label === undefined ? {} : { label }),
    ...(description === undefined ? {} : { description }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  };
}

/** 値が無いか（null・空文字・書いていない）。 */
const empty = (value: Json | undefined): boolean => value === undefined || value === null || value === "";

/** 評価して決まる値か（式を含む文字。見ない）。 */
const dynamic = (value: Json | undefined): boolean => typeof value === "string" && value.includes("${");

/** 固定の値 `value` が宣言に合わない理由。合う・式・指定なし（null・書いていない）なら null。必須かは見ない（missingArg）。 */
export function argValueProblem(type: ArgType, value: Json | undefined): string | null {
  if (value === undefined || value === null || dynamic(value)) return null;
  switch (type.type) {
    case "text":
      return typeof value === "string" || typeof value === "number" ? null : "文字で書いてください";
    case "number":
      if (typeof value !== "number") return "数字で書いてください";
      if (type.min !== undefined && value < type.min) return type.max === undefined ? `${type.min} 以上にしてください` : `${type.min} から ${type.max} までにしてください`;
      if (type.max !== undefined && value > type.max) return type.min === undefined ? `${type.max} 以下にしてください` : `${type.min} から ${type.max} までにしてください`;
      return null;
    case "boolean":
      return typeof value === "boolean" ? null : "はい（true）かいいえ（false）で書いてください";
    case "choice":
      return type.options.some(([option]) => option === value) ? null : `${type.options.map(([option]) => `「${option}」`).join("・")}のどれかにしてください`;
    case "color":
      return value === "" || isColor(value) ? null : "色（#RRGGBB か @color/名前）で書いてください";
    case "image":
    case "url":
      return typeof value === "string" ? null : "URL を文字で書いてください";
    case "screen":
      return typeof value === "string" ? null : "画面の名前を文字で書いてください";
    case "product":
    case "collection":
      return typeof value === "string" ? null : "名前を文字で書いてください";
  }
}

/** 必須の引数なのに、使う所で値が空になるか。given は使う側が書いた値（書いていなければ undefined で、既定値 fallback になる）。 */
export function missingArg(type: ArgType, given: Json | undefined, fallback: Json | undefined): boolean {
  return type.required && empty(given === undefined ? fallback : given);
}
