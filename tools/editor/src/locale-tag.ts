// 画面の言語の版（#1626。仕様 16 節）：言語タグの読み方と、配信が版を選ぶ規則。配信の Worker（tools/hosting/src/locale.ts）も使う。
// 表は schema/samples/locale/tags.json（読み方。Swift・Kotlin の JsonUILocale と同じ）と match.json（選び方）。

/** 言語タグの長さの上限（文字数）。 */
export const MAX_LOCALE_LENGTH = 64;
/** Accept-Language から読む項目の数の上限。 */
export const MAX_ACCEPT_LANGUAGE_ENTRIES = 16;

const isLetter = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z");
const isAlnum = (c: string) => isLetter(c) || (c >= "0" && c <= "9");

/**
 * 言語タグを読んで形をそろえる（`ja_jp` → `ja-JP`）。読めなければ null。ASCII だけを見る（`toLowerCase` は ASCII の
 * 文字にしか使わないので、ロケールによらない）。
 */
export function normalizeLocale(input: string): string | null {
  const chars = [...input];
  if (chars.length === 0 || chars.length > MAX_LOCALE_LENGTH) return null;
  const subtags: string[][] = [[]];
  for (const c of chars) {
    if (c === "-" || c === "_") subtags.push([]);
    else if (isAlnum(c)) (subtags[subtags.length - 1] as string[]).push(c);
    else return null;
  }
  if (!subtags.every((s) => s.length >= 1 && s.length <= 8)) return null;
  const first = subtags[0] as string[];
  if (first.length < 2 || !first.every(isLetter)) return null;
  const language = first.join("").toLowerCase();
  if (language === "und") return null;
  const out = [language];
  let inExtension = false;
  for (const s of subtags.slice(1)) {
    const text = s.join("");
    if (s.length === 1) inExtension = true;
    if (inExtension) out.push(text.toLowerCase());
    else if (s.length === 4 && s.every(isLetter)) out.push((s[0] as string).toUpperCase() + text.slice(1).toLowerCase());
    else if (s.length === 2 && s.every(isLetter)) out.push(text.toUpperCase());
    else out.push(text.toLowerCase());
  }
  return out.join("-");
}

/** Accept-Language を、望む順の言語タグの並びにする（`q` の大きい順、同じなら書いた順）。 */
export function parseAcceptLanguage(header: string): string[] {
  const entries: Array<{ tag: string; q: number }> = [];
  for (const piece of header.split(",")) {
    const [rawTag = "", ...params] = piece.split(";").map((part) => part.replace(/^[ \t]+|[ \t]+$/g, ""));
    if (rawTag === "") continue;
    let q = 1;
    let ok = true;
    for (const param of params) {
      if (param.slice(0, 2).toLowerCase() !== "q=") continue;
      const value = param.slice(2);
      if (/^(0(\.[0-9]{0,3})?|1(\.0{0,3})?)$/.test(value)) q = Number(value);
      else ok = false;
    }
    if (!ok || q === 0) continue;
    const tag = normalizeLocale(rawTag);
    if (tag === null) continue;
    entries.push({ tag, q });
    if (entries.length === MAX_ACCEPT_LANGUAGE_ENTRIES) break;
  }
  // Array.prototype.sort は安定なので、同じ q は書いた順のまま。
  return entries.sort((a, b) => b.q - a.q).map((entry) => entry.tag);
}

/**
 * 画面の言語の版から、返すものを選ぶ。`available` は形をそろえた言語タグの並び（この順で「言語が同じ版」を探す）。
 * `query` は `?locale=` の値（読めれば Accept-Language より勝つ）、`acceptLanguage` は見出しの値。
 * 返すのは選んだ言語タグで、null は元の版。
 */
export function matchLocale(available: readonly string[], query: string | null, acceptLanguage: string | null): string | null {
  const fromQuery = query === null ? null : normalizeLocale(query);
  const wanted = fromQuery !== null ? [fromQuery] : acceptLanguage === null ? [] : parseAcceptLanguage(acceptLanguage);
  const has = new Set(available);
  for (const tag of wanted) {
    const parts = tag.split("-");
    while (parts.length > 0) {
      const candidate = parts.join("-");
      if (has.has(candidate)) return candidate;
      parts.pop();
      while (parts.length > 0 && (parts[parts.length - 1] as string).length === 1) parts.pop();
    }
  }
  for (const tag of wanted) {
    const language = tag.split("-")[0];
    const found = available.find((candidate) => candidate.split("-")[0] === language);
    if (found !== undefined) return found;
  }
  return null;
}
