// コンポーネントの引数の欄を、何で書かせるか（画面を選ぶ・色・スイッチ・選択肢・文字）を決める。React に触れない。
// 引数の宣言は名前と既定値だけ（仕様 1.6 節）なので、既定値の形と、よくある名前から決める。分からなければ文字の欄にする。

import { isObject, type Json } from "./json.ts";
import { isColor, isExpression } from "./panel.ts";

export type ArgFieldKind =
  | { kind: "screen" }
  | { kind: "color" }
  | { kind: "switch" }
  /** options は [値, 呼び名]。 */
  | { kind: "choice"; options: ReadonlyArray<readonly [string, string]> }
  | { kind: "text" };

/** 決まった言葉から選ぶ引数（名前 → 値と呼び名）。 */
const CHOICES: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  sort: [
    ["new", "新しい順"],
    ["best", "売れている順"],
    ["price_asc", "安い順"],
    ["price_desc", "高い順"],
  ],
  intent: [
    ["related", "似ている商品"],
    ["complementary", "一緒に使う商品"],
  ],
};

/** 既定値が無くても、はい・いいえで答える引数。 */
const SWITCHES: ReadonlySet<string> = new Set(["onSale"]);

/** 色を受ける名前（color・background・tint と、colorFrom・textColor のように color が付く名前）。 */
const COLOR_NAME = /^(?:color(?:[A-Z].*)?|.*Color|background|tint)$/;

const none = (value: Json | undefined): boolean => value === undefined || value === null || value === "";

/**
 * 引数 [name] の欄。fallback は宣言の既定値、value は使う側が渡した値、definition はコンポーネントの定義、route は行き先の画面を受ける引数か。
 * 式を渡している・既定値や値がその欄で書けない形なら文字の欄にする（書いてある値を見失わないように）。
 */
export function argField(name: string, { fallback, value, definition, route }: { fallback: Json | undefined; value: Json | undefined; definition?: Json | undefined; route: boolean }): ArgFieldKind {
  // 既定値があるのに null・空を渡している所は、「書いていない」（既定値になる。1.6 節）と見分けられる文字の欄で見せる。
  if (value !== undefined && none(value) && !none(fallback)) return { kind: "text" };
  const given = [fallback, value].filter((v) => !none(v));
  if (!route && takesColor(name, fallback, value)) return { kind: "color" };
  if (isExpression(value)) return { kind: "text" };
  if (route) return { kind: given.every((v) => typeof v === "string") ? "screen" : "text" };
  if (typeof fallback === "boolean" || SWITCHES.has(name)) return { kind: given.every((v) => typeof v === "boolean") ? "switch" : "text" };
  const options = Object.hasOwn(CHOICES, name) ? CHOICES[name] : undefined;
  if (options !== undefined) {
    // 既定値や、定義の中で比べている言葉が別の言葉なら、この店の選択肢ではない。
    const known = (word: Json | undefined) => options.some(([v]) => v === word);
    if ((none(fallback) || known(fallback)) && comparedWords(name, definition).every(known)) return { kind: "choice", options };
  }
  return { kind: "text" };
}

/**
 * 色を受ける引数か。既定値が色（#RRGGBB・#RRGGBBAA・@color/名前。`#1024` のような短い形は番号かもしれないので、名前も見る）か、
 * 既定値が無く名前が色。色の欄は式も書けるので、値が式でも色の欄のままにする（打っている途中で欄が替わらない）。
 */
function takesColor(name: string, fallback: Json | undefined, value: Json | undefined): boolean {
  const named = COLOR_NAME.test(name);
  if (none(fallback)) return named && (none(value) || isColor(value));
  if (isExpression(fallback) || !isColor(fallback) || (!none(value) && typeof value !== "string")) return false;
  return named || /^(?:#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?|@color\/[\s\S]+)$/.test(fallback as string);
}

/** 定義の式が `args.<名前>` と比べている言葉（`args.sort == 'new'` の new）。 */
function comparedWords(name: string, definition: Json | undefined): string[] {
  const words: string[] = [];
  const pattern = new RegExp(`(?<![\\w.$])args\\.${name}\\s*[=!]=\\s*'([^'\\\\]*)'|'([^'\\\\]*)'\\s*[=!]=\\s*args\\.${name}(?![\\w.$])`, "g");
  const stack: Json[] = [definition ?? null];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current === "string") {
      if (current.includes("${")) for (const match of current.matchAll(pattern)) words.push(match[1] ?? match[2] ?? "");
    } else if (Array.isArray(current)) {
      for (const child of current) stack.push(child);
    } else if (isObject(current)) for (const child of Object.values(current)) stack.push(child as Json);
  }
  return words;
}

/** スイッチの値。書かなければ既定値、既定値も無ければ切。 */
export function switchOn(value: Json | undefined, fallback: Json | undefined): boolean {
  return (value === undefined ? fallback : value) === true;
}

/** スイッチを on にしたときに書く値。既定値と同じになるなら書かない（undefined）。 */
export function switchValue(on: boolean, fallback: Json | undefined): boolean | undefined {
  return on === (fallback === true) ? undefined : on;
}
