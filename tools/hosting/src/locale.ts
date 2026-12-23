// 画面の言語の版（#1626）の言語タグの読み方と選び方。判定はエディタと同じもの（tools/editor/src/locale-tag.ts）を使う。
export { matchLocale, MAX_ACCEPT_LANGUAGE_ENTRIES, MAX_LOCALE_LENGTH, normalizeLocale, parseAcceptLanguage } from "../../editor/src/locale-tag.ts";
