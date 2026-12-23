// HTML の取り込みで、ページの JS を動かす前の確かめの窓（#717）。既定は JS ありで、この説明に一度同意するまで出す。ブラウザの <dialog> を showModal で開く
// （後ろを触れなくする・Esc で閉じる・閉じたら元の所へフォーカスを返すのはブラウザに任せる）。

import { type ReactElement } from "react";
import { useModalDialog } from "./dom-refs.ts";

export interface ScriptImportDialogProps {
  /** 取り込むファイルの名前。 */
  fileName: string;
  /** 選んだ形で取り込む（`true` は JS を動かす、`false` は JS 無し）。Esc で閉じたときは呼ばない（取り込まない）。 */
  onChoose(scripts: boolean): void;
  /** 窓が閉じたとき（どちらかを選んだ・Esc）。 */
  onClose(): void;
}

export function ScriptImportDialog({ fileName, onChoose, onClose }: ScriptImportDialogProps): ReactElement {
  const [, openOnMount] = useModalDialog();

  return (
    <dialog
      ref={openOnMount}
      aria-labelledby="script-import-title"
      aria-describedby="script-import-body"
      onClose={onClose}
      style={{ border: 0, borderRadius: 10, padding: 20, width: 400, maxWidth: "calc(100vw - 32px)", boxShadow: "0 12px 40px rgb(0 0 0 / 0.25)", fontSize: 13, color: "#1e1e1e" }}
    >
      <h2 id="script-import-title" style={{ fontSize: 15, margin: "0 0 10px" }}>
        「{fileName}」の JS も動かして取り込みますか？
      </h2>
      <div id="script-import-body" style={{ display: "grid", gap: 6, lineHeight: 1.6 }}>
        <p style={{ margin: 0 }}>
          既定では、ページの JS も動かして取り込みます。JS が後から入れる中身（タブの中身・商品の一覧など）も入り、ブラウザで見た形に近くなります。中身を信頼できないページは「JS 無しで取り込む」を選んでください。
        </p>
        <p style={{ margin: 0, color: "#b3261e" }}>
          ページのスクリプトは、エディタから切り離した見えない枠で動きます（エディタの画面・ログイン・下書きには触れません）。ただし、ページが読み込む外のサーバとは通信します。スクリプトが止まらないページでは、このタブごと止まることがあります（下書きは自動で保存済みです）。
        </p>
        <p style={{ margin: 0, color: "#555" }}>一度「JS を動かして取り込む」を選ぶと、次からは聞かずに JS ありで取り込みます。取り込んだあとの知らせから、いつでも JS 無しで取り込み直せます。</p>
      </div>
      <form method="dialog" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        {/* 先頭のボタンに最初のフォーカスが来る（動かさない方を先にする）。Esc は取り込まずに閉じる。 */}
        <button value="static" onClick={() => onChoose(false)} style={{ padding: "6px 14px" }}>
          JS 無しで取り込む
        </button>
        <button
          value="scripts"
          onClick={() => onChoose(true)}
          style={{ padding: "6px 14px", border: 0, borderRadius: 6, background: "#1a73e8", color: "#fff", fontWeight: 600, cursor: "pointer" }}
        >
          JS を動かして取り込む
        </button>
      </form>
    </dialog>
  );
}
