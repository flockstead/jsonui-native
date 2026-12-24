// 描いた要素を命令で動かす所（ダイアログを開く・ポップオーバーを出す・フォーカス・大きさを測る）を、effect でなく
// ref のコールバックにする。React 19 は ref のコールバックが片づけの関数を返せる。
import { useCallback, useRef, type RefCallback, type RefObject } from "react";

/** <dialog> を描いたらすぐ showModal で開く ref と、閉じるときなどに使う ref.current。enabled が false なら開かない。 */
export function useModalDialog(enabled = true): [RefObject<HTMLDialogElement | null>, RefCallback<HTMLDialogElement>] {
  const ref = useRef<HTMLDialogElement | null>(null);
  const attach = useCallback(
    (dialog: HTMLDialogElement | null) => {
      ref.current = dialog;
      if (enabled && dialog !== null && !dialog.open) dialog.showModal();
    },
    [enabled],
  );
  return [ref, attach];
}

/** ポップオーバーの要素を描いたらすぐ出し、中の最初の押せるボタンにフォーカスする。 */
export function showPopoverOnMount(menu: HTMLElement | null): void {
  if (menu === null) return;
  menu.showPopover();
  menu.querySelector<HTMLButtonElement>("button:enabled")?.focus();
}

/** 文字の欄を描いたらすぐフォーカスし、中を全部選ぶ（続けて打てば置き換わる）。 */
export function focusAndSelectOnMount(field: HTMLInputElement | HTMLTextAreaElement | null): void {
  if (field === null) return;
  field.focus();
  field.select();
}

/** 要素の中の大きさ（clientWidth・clientHeight）が変わるたびに onSize を呼ぶ ref。外したら見るのをやめる。 */
export function useSizeObserver(onSize: (size: { width: number; height: number }) => void): RefCallback<HTMLElement> {
  return useCallback(
    (element: HTMLElement | null) => {
      if (element === null) return;
      const observer = new ResizeObserver(() => onSize({ width: element.clientWidth, height: element.clientHeight }));
      observer.observe(element);
      return () => observer.disconnect();
    },
    [onSize],
  );
}

/** 描いたら（key を変えたら）、すぐ上の要素の中を頭まで戻す ref。 */
export function scrollParentToTop(element: HTMLElement | null): void {
  if (element?.parentElement) element.parentElement.scrollTop = 0;
}

/** 右の欄の「内容」の、[shown] と同じ文字の欄（無ければ初めの文字の欄）へカーソルを移す。[picks] なら、写真を選ぶボタンがあればそれを押す。選び直した後に描かれる欄を待つ。 */
export function focusContentField(shown: string | null, picks = false): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const button = picks ? document.querySelector<HTMLButtonElement>('section[aria-label="内容"] [data-pick="image"]:enabled') : null;
      if (button !== null) return button.click();
      const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('section[aria-label="内容"] :is(textarea, input:not([type]), input[type="text"])')].filter((field) => !field.disabled && field.offsetParent !== null);
      const words = shown?.trim() ?? "";
      const field = fields.find(({ value }) => words !== "" && value.trim() === words) ?? fields[0];
      if (field === undefined) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }),
  );
}
