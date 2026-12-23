// 右の「表示」の「公開期間」。置いた部品を出す期間（始まり・終わり）を端末の時刻で選ぶ。
// 読み書きの決まりは period.ts（visible の式の先頭に env.now の条件として書く）。ここは並べるだけにする。

import { useState, type CSSProperties, type ReactElement } from "react";
import { localOf, periodPhase, stampIn, visibleOf, zoneName, type Period } from "./period.ts";
import { EMBED } from "./embed-bridge.ts";
import type { Json } from "./json.ts";

const label: CSSProperties = { display: "grid", gridTemplateColumns: "4em minmax(0, 1fr)", alignItems: "center", gap: 6, fontSize: 12 };
const PHASE_TEXT = { none: "", upcoming: "公開前（まだ出ていない）", live: "公開中", ended: "終了（もう出ていない）" } as const;
const PHASE_COLOR = { none: "#888", upcoming: "#8a5a00", live: "#070", ended: "#888" } as const;
// 「期間の外だけ出す」（開催前・終了のお知らせ）のときは出る・出ないが逆になる。
const OUTSIDE_TEXT = { none: "", upcoming: "開催前（いま出ている）", live: "期間中（いま出ていない）", ended: "終了後（いま出ている）" } as const;

/**
 * [timeZone] は日時を選ぶ時間帯（店の時間帯。店に埋め込んだときは親が `?tz=` で渡す）。無ければ端末の時刻で選ぶ。
 */
export function PeriodFields({ period, onChange, timeZone = EMBED?.timeZone }: { period: Period; onChange(visible: Json | undefined): void; timeZone?: string }): ReactElement {
  const [problem, setProblem] = useState<string | null>(null);
  const phase = periodPhase(period, Date.now());
  const set = (key: "start" | "end", { value: local, validity }: HTMLInputElement) => {
    // 日付か時刻だけが空の途中の形は、値が空に見える。消したのとは分けて、書かない。
    if (validity.badInput) return setProblem("日付と時刻を、最後まで選んでください（まだ変わっていません）");
    const stamp = stampIn(local, timeZone);
    if (stamp === undefined) return setProblem("日時を読めない");
    const next = { ...period, [key]: stamp };
    if (next.start !== null && next.end !== null && Date.parse(next.start) >= Date.parse(next.end)) return setProblem("終わりは始まりより後にする");
    setProblem(null);
    onChange(visibleOf(next));
  };
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 4 }}>
      <legend style={{ fontSize: 11, color: "#888", padding: 0 }}>出す期間（この間だけアプリに出す。{timeZone === undefined ? "この端末の時刻" : `店の時間（${zoneName(timeZone)}）`}で選ぶ）</legend>
      <label style={label}>
        <span>始まり</span>
        <input type="datetime-local" aria-label="公開期間の始まり" defaultValue={localOf(period.start, timeZone)} key={`s${period.start}`} onBlur={(e) => set("start", e.currentTarget)} />
      </label>
      <label style={label}>
        <span>終わり</span>
        <input type="datetime-local" aria-label="公開期間の終わり" defaultValue={localOf(period.end, timeZone)} key={`e${period.end}`} onBlur={(e) => set("end", e.currentTarget)} />
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
        <input type="checkbox" checked={period.outside === true} onChange={(e) => onChange(visibleOf({ ...period, outside: e.currentTarget.checked }))} />
        <span title="開催前のお知らせ・終了のお知らせに使う">期間の外だけ出す（終了のお知らせ）</span>
      </label>
      <span style={{ fontSize: 11, color: "#888" }}>キャンバスは期間によらず出す。上の帯の「日時で見る」で、その日時の見た目を確かめられる。</span>
      {problem !== null ? (
        <span role="status" style={{ fontSize: 11, color: "#b3261e" }}>
          {problem}
        </span>
      ) : (
        phase !== "none" && <span style={{ fontSize: 11, color: PHASE_COLOR[phase] }}>{period.outside === true ? `${OUTSIDE_TEXT[phase]}。終わりの時刻ちょうどから出す。` : `${PHASE_TEXT[phase]}。終わりの時刻ちょうどから出さない。`}</span>
      )}
    </fieldset>
  );
}
