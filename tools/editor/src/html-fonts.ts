// HTML 取り込み：CSS の font-family を sdui-json-native の fontFamily（仕様 12 節）に写す（#868）。html-import.ts から呼ぶ純粋な関数。
// sdui-json-native の書体は汎用の system・serif・monospace・rounded と、アプリが登録する @font/名前。Web フォントの名前をそのまま @font/ に書くと、
// アプリが登録していなければ標準の書体に落ち、serif の見出しが sans になる。なので汎用の分類（並びの最後の汎用名）だけを写し、
// 名前のある書体は知らせに出す（アプリに登録すれば @font/名前 で同じ書体にできる）。

/** CSS の汎用の書体名と、sdui-json-native の fontFamily。sans-serif・system-ui は標準の書体なので書かない。 */
const GENERIC: Readonly<Record<string, "serif" | "monospace" | "rounded" | null>> = {
  serif: "serif",
  "ui-serif": "serif",
  monospace: "monospace",
  "ui-monospace": "monospace",
  "ui-rounded": "rounded",
  "sans-serif": null,
  "ui-sans-serif": null,
  "system-ui": null,
  "-apple-system": null,
  blinkmacsystemfont: null,
  cursive: null,
  fantasy: null,
  math: null,
  emoji: null,
  fangsong: null,
};

/**
 * 計算済みの font-family（`"Name", Georgia, serif` のような並び）を読む。`family` は書く fontFamily（無ければ標準の書体）、
 * `named` は並びの先頭の名前のある書体（汎用名なら無い）。`warning` は `warned` を渡したときの、まだ出していない書体の知らせ。
 * 先頭が汎用名ならその分類。名前のある書体なら、並びの中の最初の汎用名の分類（書き手が決めた代わりの書体の種類）。
 */
export function fontFamilyOf(value: string | undefined, warned?: Set<string>, registered?: ReadonlySet<string>): { family?: "serif" | "monospace" | "rounded"; named?: string; warning?: string } {
  if (value === undefined) return {};
  const names = value.split(",").map((name) => name.trim().replace(/^["']|["']$/g, "")).filter((name) => name !== "");
  if (names.length === 0) return {};
  const generic = (name: string): string | undefined => (Object.hasOwn(GENERIC, name.toLowerCase()) ? name.toLowerCase() : undefined);
  const first = names[0]!;
  const fallback = names.map(generic).find((g) => g !== undefined);
  const kind = generic(first) ?? fallback;
  const family = kind === undefined ? undefined : GENERIC[kind];
  const named = generic(first) === undefined ? first : undefined;
  // 名前のある書体の知らせ（`warned` に覚え、同じ書体は 1 回だけ）。
  let warning: string | undefined;
  // アプリが登録している書体（`registered`）は @font/名前 で同じ書体になるので知らせない。
  if (named !== undefined && warned !== undefined && !warned.has(named) && registered?.has(named) !== true) {
    warned.add(named);
    warning = `書体「${named}」は${family ? ` ${family} の` : "標準の"}書体で描く（アプリに登録すれば fontFamily の @font/${named} で同じ書体にできる）`;
  }
  return { ...(family ? { family } : {}), ...(named !== undefined ? { named } : {}), ...(warning !== undefined ? { warning } : {}) };
}
