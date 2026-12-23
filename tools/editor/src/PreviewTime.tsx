// 上の帯の「日時で見る」。キャンバスを、選んだ日時のアプリの時計（env.now）で描く。
// 公開期間を付けたバナー（period.ts）や、締め切りで切り替わる表示が、セールの初日・終わった後にどう見えるかを前もって確かめる。
// 選んでいない間は今までどおり（env を入れず、時刻で決まる表示は出しておく）。

import type { ReactElement } from "react";
import { localInputOf, msOfLocalInput, nextMidnight } from "./preview-time.ts";

export function PreviewTimeSwitch({ value, onChange }: { value: number | null; onChange(value: number | null): void }): ReactElement {
  if (value === null) {
    return (
      <button type="button" onClick={() => onChange(nextMidnight(Date.now()))} title="キャンバスを、選んだ日時のアプリの見た目で描く（公開期間を付けたバナーが出るか・消えるかを前もって確かめる）">
        日時で見る
      </button>
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid #0d99ff", borderRadius: 6, padding: "1px 4px" }}>
      <input
        type="datetime-local"
        aria-label="キャンバスで見る日時"
        value={localInputOf(value)}
        onChange={(event) => {
          const ms = msOfLocalInput(event.currentTarget.value);
          if (ms !== null) onChange(ms);
        }}
        style={{ border: 0, font: "inherit" }}
      />
      <button type="button" onClick={() => onChange(null)} title="日時を指定せずに描く（時刻で決まる表示は全部出す）" aria-label="日時で見るのをやめる">
        ×
      </button>
    </span>
  );
}
