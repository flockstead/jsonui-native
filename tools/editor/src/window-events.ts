// window のイベントを受ける所（外の仕組みにつなぐ effect）を 1 か所にまとめる（#1730）。
// 画面の部品は useEffect で addEventListener を書かず、ここの useWindowEvent・useBeforeUnload を使う。
import { useEffect, useEffectEvent } from "react";

/** 受け方。capture は捕まえる段で受けるか、enabled が false の間は受けない（既定 true）。 */
export interface WindowEventOptions {
  capture?: boolean;
  enabled?: boolean;
}

/**
 * window のイベント name を受ける。handler はいつも最新のもの（描くたびに変わってよい）を呼び、受け手は付け直さない。
 * 付け直すのは name・capture・enabled が変わったときだけ。
 */
export function useWindowEvent<K extends keyof WindowEventMap>(name: K, handler: (event: WindowEventMap[K]) => void, options?: WindowEventOptions): void;
/** 自前の知らせ（CustomEvent）など、WindowEventMap に無い名前のイベントを受ける。 */
export function useWindowEvent(name: string, handler: (event: Event) => void, options?: WindowEventOptions): void;
export function useWindowEvent(name: string, handler: (event: Event) => void, { capture = false, enabled = true }: WindowEventOptions = {}): void {
  const onEvent = useEffectEvent(handler);
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: Event) => onEvent(event);
    window.addEventListener(name, listener, capture);
    return () => window.removeEventListener(name, listener, capture);
  }, [name, capture, enabled]);
}

/**
 * ページを離れる（閉じる・読み直す）前に、ブラウザに確かめさせる。unsaved() が true のときだけ止める。
 * 描くときに分かる「保存していない変更がある」は enabled で渡す（受け手が付いているだけで、ブラウザが戻る・進むのキャッシュに
 * ページを入れないことがあるため、変更が無い間は付けない）。unsaved() は描き直しを伴わない値（保存の係の持つ印など）を読むときに使う。
 */
export function useBeforeUnload(unsaved: () => boolean, enabled = true): void {
  useWindowEvent(
    "beforeunload",
    (event) => {
      if (unsaved()) event.preventDefault();
    },
    { enabled },
  );
}
