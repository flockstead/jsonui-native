// 欄の値が式（`${…}`）のとき、何で決まるかを運営の人の言葉で言う（「一覧の各行の名前で決まる」）。React に触れない。
// 式を評価はしない。式が読む名前（item・data・state・env・args）だけを拾い、呼び名にする。

import { argLabel } from "./arg-labels.ts";
import type { Json } from "./json.ts";

/** 言う呼び名の数の上限（多ければ「など」）。 */
const MAX_WORDS = 3;

/** アプリが渡す値（env）の呼び名。 */
const ENV_WORDS: Readonly<Record<string, string>> = {
  now: "今の日時",
  cartCount: "カートの数",
  unread: "未読の数",
  locale: "アプリの言語",
  colorScheme: "ライト・ダーク",
  platform: "OS",
  favorites: "お気に入り",
  recent: "最近見た商品",
  customer: "ログインしているお客さん",
  loggedIn: "ログインしているか",
};

/** 値の中の式が何を読むかの呼び名（読む物が無い・式でなければ null）。 */
export function expressionWords(value: Json | undefined): string | null {
  if (typeof value !== "string" || !value.includes("${")) return null;
  const words: string[] = [];
  for (const body of value.matchAll(/\$\{([^}]*)\}/g)) {
    for (const match of (body[1] ?? "").matchAll(/(?<![\w.])(item|index|data|state|env|args)((?:\.[A-Za-z_$][\w$]*)*)/g)) {
      const word = wordOf(match[1] ?? "", (match[2] ?? "").split(".").filter((s) => s !== ""));
      if (word !== null && !words.includes(word)) words.push(word);
    }
  }
  if (words.length === 0) return null;
  return words.length > MAX_WORDS ? `${words.slice(0, MAX_WORDS).join("・")} など` : words.join("・");
}

/** 欄の下に添える一言（「一覧の各行の名前で決まる」）。式でなければ null。 */
export function expressionNote(value: Json | undefined): string | null {
  const words = expressionWords(value);
  return words === null ? null : `${words}で決まる（アプリで表示するときに入る）`;
}

/**
 * 一覧に出す短い呼び名: 文字の中の式を、初めに読む物の呼び名の目印（`${args.title}` → ‹見出し›）にする。よくある名前で
 * なければ ‹読み込む中身›（渡す値なら ‹渡す値›）。式が無ければそのまま。
 */
export function readableText(text: string): string {
  return text.replace(/\$\{([^}]*)\}/g, (_, body: string) => {
    const match = /(?<![\w.])(?:item|data|state|env|args)((?:\.[A-Za-z_$][\w$]*)+)/.exec(body);
    const last = (match?.[1] ?? "").split(".").filter((s) => s !== "" && !["value", "data", "items", "length"].includes(s)).pop();
    const word = last === undefined ? undefined : argLabel(last);
    if (word !== undefined && word !== last) return `‹${word}›`;
    return match?.[0]?.startsWith("args") === true ? "‹渡す値›" : "‹読み込む中身›";
  });
}

function wordOf(root: string, path: readonly string[]): string | null {
  // 中の名前は最後の段で呼ぶ（value・status などの入れ物の名前は飛ばす）。
  const named = path.filter((s) => !["value", "status", "error", "data", "items", "length"].includes(s));
  const last = named[named.length - 1];
  const name = last === undefined ? null : argLabel(last);
  switch (root) {
    case "item":
      return name === null ? "一覧の各行" : `一覧の各行の${name}`;
    case "index":
      return "一覧の何番目か";
    case "data":
      return path.length <= 1 || name === null || named.length <= 1 ? "読み込んだ中身" : `読み込んだ中身の${name}`;
    case "state":
      return name === null ? "画面の様子" : `画面の様子（${name}）`;
    case "args":
      return name === null ? "この部品に渡す値" : `この部品に渡す「${name}」`;
    case "env": {
      const first = path[0];
      if (first === undefined) return "アプリが渡す値";
      if (first === "route") return path[1] === undefined ? "開いたときに渡された値" : `開いたときに渡された${argLabel(path[1])}`;
      return Object.hasOwn(ENV_WORDS, first) ? (ENV_WORDS[first] as string) : `アプリが渡す${argLabel(first)}`;
    }
    default:
      return null;
  }
}
