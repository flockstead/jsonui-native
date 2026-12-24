// 欄の値が式（`${…}`）のとき、何で決まるかを運営の人の言葉で言う（「一覧の各行の名前で決まる」）。React に触れない。
// 式を評価はしない。式が読む名前（item・data・state・env・args）だけを拾い、呼び名にする。

import { argLabel, dataLabel, envLabel } from "./arg-labels.ts";
import type { Json } from "./json.ts";
import { periodOf } from "./period.ts";
import { allTexts, readable, writtenTexts } from "./written-texts.ts";

/** 言う呼び名の数の上限（多ければ「など」）。 */
const MAX_WORDS = 3;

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

/** 値が式で、お客さんに見える決まった文字（記号のほか）を含まないか（アプリで表示するときに入る値だけ）。 */
export function isAutoValue(value: Json | undefined): value is string {
  return typeof value === "string" && allTexts(value).every((written) => !readable(written.text)) && allTexts(value).length > 0;
}

/** 欄の下に添える一言（「一覧の各行の名前で決まる」）。式でなければ null。 */
export function expressionNote(value: Json | undefined): string | null {
  const words = expressionWords(value);
  return words === null ? null : `${words}で決まる（アプリで表示するときに入る）`;
}

/** 締め切りまでの日・時・分・秒を出す式と、その間・後ろの単位（`${durationParts(timestamp('…') - env.now).days}日 ${…}:${…}`）。 */
const REMAINING = String.raw`\$\{(?:durationParts|formatDuration)\([^}]*- env\.now\b[^}]*\}`;
const COUNTDOWN = new RegExp(`${REMAINING}(?:[日時間分秒:：\\s]*${REMAINING})*[日時間分秒]*`, "g");

/**
 * 一覧に出す短い呼び名: 文字の中の式を、初めに読む物の呼び名の目印（`${args.title}` → ‹見出し›）にする。よくある名前で
 * なければ ‹読み込む中身›（渡す値なら ‹渡す値›）。式が無ければそのまま。
 */
export function readableText(text: string): string {
  // 全体が 1 つの式なら、お客さんに見える文字を並べる（‹お気に入りから外す／お気に入りに入れる›）。
  if (text.startsWith("${") && text.endsWith("}")) {
    const written = writtenTexts(text);
    if (written.length > 0 && written.every((part) => part.quoted)) {
      // `+` でつないだ文字の間には値が入る（‹あと…点›）。
      const joined = written.map((part, i) => (i === 0 ? "" : /^\s*\+/.test(text.slice(written[i - 1]?.end, part.start)) ? "…" : "／") + part.text.trim());
      return `‹${joined.join("")}›`;
    }
  }
  return text.replace(COUNTDOWN, "‹残り時間›").replace(/\$\{([^}]*)\}/g, (_, body: string) => {
    const match = /(?<![\w.])(?:item|data|state|env|args)((?:\.[A-Za-z_$][\w$]*)+)/.exec(body);
    // アプリが渡す値（カートの数・今の日時など）は、その呼び名で言う。
    const env = /(?<![\w.])env\.([A-Za-z_$][\w$]*)/.exec(match?.[0] ?? "")?.[1];
    const app = env === undefined ? null : envLabel(env);
    if (app !== null) return `‹${app}›`;
    const last = (match?.[1] ?? "").split(".").filter((s) => s !== "" && !["value", "data", "items", "length"].includes(s)).pop();
    const word = last === undefined ? undefined : match?.[0]?.startsWith("args") === true ? argLabel(last) : dataLabel(last);
    if (word !== undefined && word !== last) return `‹${word}›`;
    return match?.[0]?.startsWith("args") === true ? "‹渡す値›" : "‹読み込む中身›";
  });
}

/** 物を見分ける値の呼び名（欄の名前では選び手の種類で呼ぶので、共通の表には入れない）。 */
const KEY_WORDS: ReadonlyMap<string, string> = new Map([["handle", "商品・コレクション"], ["id", "番号"]]);

function wordOf(root: string, path: readonly string[]): string | null {
  // 中の名前は最後の段で呼ぶ（value・status などの入れ物の名前は飛ばす）。
  const named = path.filter((s) => !["value", "status", "error", "data", "items", "length"].includes(s));
  const last = named[named.length - 1];
  // 呼び名の無い英語の名前は、文の中で名前だと分かるようにかっこで囲む。1・2 文字の記号のような名前は、見せても手がかりにならない。
  const word = last === undefined ? null : root === "args" ? argLabel(last) : (KEY_WORDS.get(last) ?? dataLabel(last));
  const plain = word !== null && /^[\x20-\x7e]+$/.test(word);
  const name = word === null || (plain && word.length < 3) ? null : plain && root !== "args" && root !== "state" ? `「${word}」` : word;
  switch (root) {
    case "item":
      return name === null ? "一覧の各行" : `一覧の各行の${name}`;
    case "index":
      return "一覧の何番目か";
    case "data":
      return path.length <= 1 || name === null || named.length <= 1 ? "読み込んだ中身" : `読み込んだ中身の${name}`;
    case "state":
      // スクロールの様子（仕様 13.8 節の scrollState が書く名前）。
      if (last === "scrolled") return "中身がスクロールされたか";
      if (last === "direction") return "上と下のどちらへスクロールしたか";
      return name === null ? "画面の様子" : `画面の様子（${name}）`;
    case "args":
      return name === null ? "この部品に渡す値" : `この部品に渡す「${name}」`;
    case "env": {
      const first = path[0];
      if (first === undefined) return "アプリが渡す値";
      if (first === "route") return path[1] === undefined ? "開いたときに渡された値" : `開いたときに渡された${path[1] === "handle" ? "商品・コレクション" : dataLabel(path[1])}`;
      return envLabel(first) ?? `アプリが渡す${argLabel(first)}`;
    }
    default:
      return null;
  }
}

/** 公開期間のほかに出す条件（visible）が付いているときの、運営の人への一言。いつも出すなら null。 */
export function conditionNote(visible: Json | undefined): string | null {
  if (visible === undefined || visible === true) return null;
  if (visible === false || visible === null) return "今は、いつも出さない設定です。";
  const period = periodOf(visible);
  if (period !== null && period.rest === null) return null;
  const words = expressionWords(period === null ? visible : `\${${period.rest}}`);
  return words === null ? "開発する人が付けた条件に合うときだけ出ます。" : `いつも出るとは限りません。出るかどうかは「${words}」で決まります。`;
}
