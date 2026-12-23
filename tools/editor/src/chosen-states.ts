import { useSyncExternalStore } from "react";
import type { ChosenDataState } from "./sample-data.ts";

/**
 * 画面ごとの、キャンバスで描くデータソースの見せ方（{ データソースの名前: 見せ方 }。#1528）。右の欄の async の「描く見た目」で選び、
 * キャンバスの画面が読む（キャンバスの部品の上には切り替えを置かない。#1625）。保存する JSON には入れない。
 */
export type ChosenStates = Readonly<Record<string, ChosenDataState>>;

/** 見せ方と、右の欄・キャンバスの印に出す名前（並びは切り替えの順）。 */
export const DATA_STATE_LABELS: readonly (readonly [ChosenDataState, string])[] = [
  ["content", "取得後"],
  ["loading", "読み込み中"],
  ["reloading", "読み直し中"],
  ["error", "失敗"],
];

const NONE: ChosenStates = Object.freeze({});
const byScreen = new Map<string, ChosenStates>();
const listeners = new Set<() => void>();

/** その画面で選んでいる見せ方（選んでいなければ空。同じ選び方の間は同じオブジェクトを返す）。 */
export function chosenStatesOf(screen: string | null): ChosenStates {
  return screen === null ? NONE : (byScreen.get(screen) ?? NONE);
}

/** その画面のデータソース [source] の見せ方を [state] にする。取得後（content）に戻したら覚えを消す。 */
export function chooseDataState(screen: string, source: string, state: ChosenDataState): void {
  const before = chosenStatesOf(screen);
  if ((before[source] ?? "content") === state) return;
  const next: Record<string, ChosenDataState> = { ...before };
  if (state === "content") delete next[source];
  else next[source] = state;
  if (Object.keys(next).length === 0) byScreen.delete(screen);
  else byScreen.set(screen, next);
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React から読む（選び直すと描き直す）。 */
export function useChosenStates(screen: string | null): ChosenStates {
  return useSyncExternalStore(
    subscribe,
    () => chosenStatesOf(screen),
    () => chosenStatesOf(screen),
  );
}
