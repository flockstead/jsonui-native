// 描くときに state を合わせる小さなフック（#1730）。打っている途中の文字を持つ欄と、値が変わったときだけ合わせる所。
// 打っている途中の文字を持つ欄。外の値（取り消し・やり直し・矢印の付け替えなど）が変わったときに文字を合わせるのを、
// effect でなく描くときにする（React の「props が変わったとき state を合わせる」形）。
import { useState, type Dispatch, type SetStateAction } from "react";

/**
 * 外の値が変わったときに欄に出す文字。今の文字が外の値を表している（represents。打っている途中の書き方の違い・
 * まだ書けない値を打っている途中など）なら今の文字のまま、そうでなければ外の値の文字にする。
 */
export function draftAfterChange<T>(text: string, value: T, represents: (text: string, value: T) => boolean, format: (value: T) => string): string {
  return represents(text, value) ? text : format(value);
}

/**
 * 打っている途中の文字の state。初めは format(value)。value が前に描いたときと違えば（Object.is）、描くときに draftAfterChange で合わせる。
 * 別の部品を選んだときは、呼ぶ側が key を変えて欄を作り直す。
 */
export function useDraftText<T>(value: T, format: (value: T) => string, represents: (text: string, value: T) => boolean): [string, Dispatch<SetStateAction<string>>] {
  const [text, setText] = useState(() => format(value));
  const [seen, setSeen] = useState(value);
  if (!Object.is(seen, value)) {
    setSeen(value);
    setText(draftAfterChange(text, value, represents, format));
  }
  return [text, setText];
}

/** 打っている途中の文字の state で、外の値 value が変わったら（打っている途中でも）その値に戻すもの。 */
export function useTextOf(value: string): [string, Dispatch<SetStateAction<string>>] {
  return useDraftText(value, asText, never);
}

const asText = (value: string): string => value;
const never = (): boolean => false;

/**
 * 値 value が偽から真に変わったら true を返す（前に描いたときの値と比べる。初めの描画は false）。
 * 「開けと言われたら開く（その後は人が閉じてよい）」のような、変わったときだけの合わせに使う。
 */
export function useBecameTrue(value: boolean): boolean {
  const [seen, setSeen] = useState(value);
  if (seen === value) return false;
  setSeen(value);
  return value;
}

/** 2 つの並びが同じか（要素ごとに Object.is。effect の依存の比べ方と同じ）。 */
export function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
}

/**
 * 並び deps が前に描いたときと違えば true（初めの描画は false）。effect の代わりに、値が変わったときだけ描くときに state を合わせるのに使う
 * （`if (useChanged([docs])) setSelection(...)`）。呼ぶ側は合わせた後にもう一度 true にならないよう、deps を合わせる state に入れない。
 */
export function useChanged(deps: readonly unknown[]): boolean {
  const [seen, setSeen] = useState(deps);
  if (sameDeps(seen, deps)) return false;
  setSeen(deps);
  return true;
}
