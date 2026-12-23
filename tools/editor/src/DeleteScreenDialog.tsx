// 画面を消す前の確かめの窓。ブラウザの <dialog> を showModal で開く（後ろを触れなくする・Esc で閉じる・閉じたら元の所へフォーカスを返すのはブラウザに任せる）。

import { useState, type ReactElement } from "react";
import { useModalDialog } from "./dom-refs.ts";

export interface DeleteScreenDialogProps {
  /** 消す画面の名前。 */
  screen: string;
  /** その画面へ遷移するほかの画面（消すと行き先が無くなる）。 */
  linking: readonly string[];
  /** 付け替え先に選べる画面（消す画面のほか）。 */
  screens?: readonly string[];
  /** 埋め込み（保存は親のページがする）か。消えるのは親で保存したとき。 */
  embedded?: boolean;
  /** アプリが名前で使う画面（起動画面など）のときの知らせ（#1709）。 */
  warning?: string;
  /** 消す。retarget は、この画面へ移る遷移の付け替え先（付け替えないなら null）。消せなければその理由を返す（窓は開いたまま、理由を出す）。 */
  onDelete(retarget: string | null): Promise<string | null>;
  /** 窓が閉じたとき（消した・やめた・Esc）。 */
  onClose(): void;
}

export function DeleteScreenDialog({ screen, linking, screens = [], embedded = false, warning, onDelete, onClose }: DeleteScreenDialogProps): ReactElement {
  const [ref, openOnMount] = useModalDialog();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [retarget, setRetarget] = useState("");

  const run = async () => {
    setBusy(true);
    setMessage(null);
    const failed = await onDelete(retarget === "" ? null : retarget);
    setBusy(false);
    if (failed === null) ref.current?.close();
    else setMessage(failed);
  };

  return (
    <dialog
      ref={openOnMount}
      aria-labelledby="delete-screen-title"
      aria-describedby="delete-screen-body"
      onClose={onClose}
      // 消している最中は Esc で閉じない（結果が分からないまま窓が消えないように）。
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      style={{ border: 0, borderRadius: 10, padding: 20, width: 360, maxWidth: "calc(100vw - 32px)", boxShadow: "0 12px 40px rgb(0 0 0 / 0.25)", fontSize: 13, color: "#1e1e1e" }}
    >
      <h2 id="delete-screen-title" style={{ fontSize: 15, margin: "0 0 10px" }}>
        画面「{screen}」を削除しますか？
      </h2>
      <div id="delete-screen-body" style={{ display: "grid", gap: 6, lineHeight: 1.6 }}>
        {warning !== undefined && <p style={{ margin: 0, padding: "6px 8px", borderRadius: 6, background: "#fff4e5", color: "#7a4100" }}>{warning}</p>}
        <p style={{ margin: 0 }}>{embedded ? "キャンバスから外します。保存すると、アプリでこの画面を開けなくなります（保存しなければ消えません）。" : "アプリからも消え、この画面を開けなくなります。取り消し（⌘Z）では戻せません。"}</p>
        {linking.length > 0 && (
          <>
            <p style={{ margin: 0, color: retarget === "" ? "#b3261e" : "#555" }}>
              {linking.join("、")} に、この画面へ移る入口があります。{retarget === "" ? "付け替えないと、その入口は押しても移る先がなくなります。" : `消すと同時に、その入口の行き先を「${retarget}」にします。`}
            </p>
            <label style={{ display: "grid", gap: 4 }}>
              <span>入口の新しい行き先</span>
              <select aria-label="入口の新しい行き先" value={retarget} disabled={busy} onChange={(event) => setRetarget(event.target.value)}>
                <option value="">付け替えない</option>
                {screens
                  .filter((name) => name !== screen)
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
      </div>
      {/* 理由の場所は先に取っておく（出たときにボタンが動かないように）。 */}
      <p role="status" style={{ margin: "10px 0 0", minHeight: "1.6em", color: "#b3261e", visibility: message === null ? "hidden" : "visible" }}>
        {message ?? "　"}
      </p>
      <form method="dialog" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        {/* 先頭のボタンに最初のフォーカスが来る（消さない方を先にする）。 */}
        <button value="cancel" disabled={busy} style={{ padding: "6px 14px" }}>
          キャンセル
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run()}
          data-variant="critical"
          style={{ padding: "6px 14px", border: 0, borderRadius: 6, background: "#d93025", color: "#fff", fontWeight: 600, cursor: busy ? "default" : "pointer" }}
        >
          {busy ? "削除中…" : "削除"}
        </button>
      </form>
    </dialog>
  );
}
