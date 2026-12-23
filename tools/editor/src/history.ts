// 取り消し・やり直しの履歴。React に触れない（Node のテストで確かめる）。

/** 取り消しで戻れる回数。 */
export const MAX_HISTORY = 100;

export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** 最後の変更のまとまりの名前（同じ欄に打ち続けた変更を 1 つの取り消しにまとめる）。 */
  group: string | null;
}

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], group: null };
}

/**
 * 新しい値にする。やり直しの先は捨て、戻れる数は limit まで（古いものから捨てる）。同じ値なら何もしない。
 * group を渡し、直前の変更と同じ group なら、新しい段を作らずに今の値を差し替える（1 文字ずつ取り消さない）。
 */
export function record<T>(history: History<T>, next: T, group: string | null = null, limit = MAX_HISTORY): History<T> {
  if (Object.is(history.present, next)) return history;
  if (group !== null && history.group === group && history.past.length > 0) return { ...history, present: next, future: [] };
  const past = [...history.past, history.present];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, present: next, future: [], group };
}

/** 1 つ前に戻す。戻れなければそのまま。 */
export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (history.past.length === 0) return history;
  return { past: history.past.slice(0, -1), present: previous as T, future: [history.present, ...history.future], group: null };
}

/** 取り消したものを 1 つやり直す。やり直せなければそのまま。 */
export function redo<T>(history: History<T>): History<T> {
  if (history.future.length === 0) return history;
  return { past: [...history.past, history.present], present: history.future[0] as T, future: history.future.slice(1), group: null };
}
