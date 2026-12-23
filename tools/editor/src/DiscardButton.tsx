// 「変更を破棄」のボタン。押すとその場で確かめ（公開中のものに戻る）、もう一度押すと戻す。戻す中身は side-drafts.ts。

import { useState, type ReactElement } from "react";

export function DiscardButton({ label, disabled = false, onDiscard }: {
  /** 何を戻すか（読み上げの名前に使う。画面「home」など）。 */
  label: string;
  disabled?: boolean;
  onDiscard(): Promise<void>;
}): ReactElement {
  const [step, setStep] = useState<"idle" | "confirming" | "running">("idle");
  if (step === "idle") {
    return (
      <button type="button" disabled={disabled} aria-label={`${label}の変更を破棄`} title="公開中のものに戻す" onClick={() => setStep("confirming")}>
        変更を破棄
      </button>
    );
  }
  const running = step === "running";
  return (
    <span role="group" aria-label={`${label}の変更を破棄する確かめ`} style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ color: "#b3261e" }}>{running ? "戻しています…" : "公開中のものに戻しますか？"}</span>
      <button type="button" disabled={running} onClick={() => setStep("idle")}>
        やめる
      </button>
      <button
        type="button"
        disabled={running || disabled}
        data-variant="critical"
        onClick={() => {
          setStep("running");
          void onDiscard().finally(() => setStep("idle"));
        }}
        style={{ background: "#d93025", color: "#fff", border: 0, borderRadius: 6, padding: "3px 10px" }}
      >
        破棄する
      </button>
    </span>
  );
}
