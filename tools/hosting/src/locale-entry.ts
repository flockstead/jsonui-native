// 言語の版の札の名前（#1626）。訳せるのは画面・アプリの骨格（アプリ全体の設定）・部品の束（店の共通のコンポーネント）で、
// 札は `_locale.<元の札>@<言語タグ>`（元の札は `<画面名>`・`_app.<アプリ名>`・`_components.<束の名前>`）。
// 管理の API・リリース・書き出しが同じ読み方をするように、ここで読む。

import { normalizeLocale } from "./locale.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX } from "./store.ts";

/** 画面名・アプリ名・束の名前の形（api.ts の SCREEN_NAME と同じ）。 */
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 言語の版を持てる元の札の種類。 */
export type LocaleBaseKind = "screen" | "app" | "components";

export interface LocaleName {
  /** 元の札の名前（`home`・`_app.shop`・`_components.shop`）。 */
  base: string;
  kind: LocaleBaseKind;
  /** 頭を除いた名前（`home`・`shop`）。 */
  target: string;
  /** 形をそろえた言語タグ。 */
  locale: string;
}

/** 元の札の名前を読む。画面名・`_app.<名前>`・`_components.<名前>` でなければ null。 */
export function parseLocaleBase(base: string): { kind: LocaleBaseKind; target: string } | null {
  const [kind, target]: [LocaleBaseKind, string] = base.startsWith(APP_ENTRY_PREFIX)
    ? ["app", base.slice(APP_ENTRY_PREFIX.length)]
    : base.startsWith(COMPONENTS_ENTRY_PREFIX)
      ? ["components", base.slice(COMPONENTS_ENTRY_PREFIX.length)]
      : ["screen", base];
  return NAME.test(target) ? { kind, target } : null;
}

/**
 * `<元の札>@<言語タグ>` を読む。言語タグが形をそろえたものでなければ `locale` に null と、そろえた形（読めなければ null）を返す。
 * 元の札の名前が読めなければ null。
 */
export function parseLocaleName(name: string): LocaleName | { base: string; locale: null; normalized: string | null } | null {
  const at = name.lastIndexOf("@");
  if (at < 0) return null;
  const base = name.slice(0, at);
  const parsed = parseLocaleBase(base);
  if (parsed === null) return null;
  const locale = name.slice(at + 1);
  const normalized = normalizeLocale(locale);
  if (normalized !== locale) return { base, locale: null, normalized };
  return { base, ...parsed, locale };
}
