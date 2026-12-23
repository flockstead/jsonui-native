// 右の「プロトタイプ」の「締め切り」。expiresAt の欄と、締め切りが来たとき（onExpire）の手順（仕様 1.1 節「締め切りのイベント」）。
// 読み書きの決まりは expiry.ts・steps.ts に置き、ここは並べるだけにする。

import { useState, type CSSProperties, type ReactElement } from "react";
import { EMBED } from "./embed-bridge.ts";
import { localOf, stampIn, zoneName } from "./period.ts";
import { expiresAtStamp, expiresAtText, expiresAtValue, isExpiresAt, withExpiresAt } from "./expiry.ts";
import type { Json, JsonObject } from "./json.ts";
import { TapSteps } from "./TapSteps.tsx";
import { useDraftText } from "./draft-text.ts";

const muted: CSSProperties = { color: "#888", fontSize: 12 };
const field: CSSProperties = { width: "100%", boxSizing: "border-box" };

export function ExpiryFields({
  node,
  screens,
  docs,
  actions,
  onChange,
  timeZone = EMBED?.timeZone,
}: {
  node: JsonObject & { type: string };
  screens: readonly string[];
  actions: readonly string[];
  /** 画面の JSON（行き先の呼び名・開く画面に渡す値の欄）。 */
  docs?: ReadonlyMap<string, Json | null>;
  onChange(node: JsonObject, group?: string): void;
  /** 日時を選ぶ時間帯（店の時間帯。無ければ端末の時刻）。 */
  timeZone?: string;
}): ReactElement {
  // 打っている途中（読めない日時）は手元に持ち、読める値になったら書く。
  // 取り消し・やり直しで外から変わったときだけ表示を合わせる。
  const [text, setText] = useDraftText(node.expiresAt, expiresAtText, (typed, value) => expiresAtValue(typed) === value);
  const valid = isExpiresAt(text);
  const hasDeadline = node.expiresAt !== undefined && node.expiresAt !== null;
  // ふつうは日時を選ぶ。式などの選べない値と、「文字で書く」を押したときだけ文字の欄にする。
  const stamp = expiresAtStamp(node.expiresAt);
  // 式から始めたら、書き直している途中（空にした・数字を打った）で日時の欄に替わらないように、自分で戻すまで文字の欄のまま。
  const [written, setWritten] = useState(stamp === undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const picking = !written && stamp !== undefined;
  const pick = ({ value: local, validity }: HTMLInputElement) => {
    // 日付か時刻だけが空の途中の形は、値が空に見える。消したのとは分けて、書かない。
    if (validity.badInput) return setProblem("日付と時刻を、最後まで選んでください（まだ変わっていません）");
    setProblem(null);
    // 触っただけで書き方（秒・時差）が変わらないように、選んだ分が同じなら書かない。
    if (local === localOf(stamp ?? null, timeZone)) return;
    const next = stampIn(local, timeZone);
    if (next === undefined) return setProblem("日時を読めません（まだ変わっていません）");
    onChange(withExpiresAt(node, next ?? undefined), "expiresAt");
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
      <div style={{ fontWeight: 600 }}>締め切り</div>
      {picking ? (
        <>
          <input type="datetime-local" aria-label="締め切りの日時" key={String(node.expiresAt)} defaultValue={localOf(stamp ?? null, timeZone)} onBlur={(event) => pick(event.currentTarget)} style={field} />
          <span style={muted}>{timeZone === undefined ? "この端末の時刻" : `店の時間（${zoneName(timeZone)}）`}で選ぶ。その日時になると、下の手順を 1 回だけ走らせる。</span>
          {problem !== null && <span role="status" style={{ ...muted, color: "#b3261e" }}>{problem}</span>}
        </>
      ) : (
        <>
          <input
            aria-label="締め切りの時刻"
            onFocus={() => setWritten(true)}
            placeholder="例: 2026-12-31T23:59:00+09:00"
            value={text}
            aria-invalid={!valid}
            onChange={(event) => {
              setText(event.target.value);
              if (isExpiresAt(event.target.value)) onChange(withExpiresAt(node, expiresAtValue(event.target.value)), "expiresAt");
            }}
            style={field}
          />
          <span style={valid ? muted : { ...muted, color: "#b3261e" }}>
            {valid
              ? "日時を時差（日本なら +09:00）付きで書く。その日時になると、下の手順を 1 回だけ走らせる。"
              : "読めない日時です。例のように、時差（日本なら +09:00）付きで書いてください。"}
          </span>
        </>
      )}
      {stamp !== undefined && (
        <button type="button" onClick={() => setWritten(!written)} style={{ justifySelf: "start", border: 0, background: "none", padding: 0, color: "#555", textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>
          {written ? "日時を選ぶ欄に戻す" : "文字で書く（開発者向け）"}
        </button>
      )}
      <TapSteps
        node={node}
        screens={screens}
        docs={docs}
        actions={actions}
        onChange={onChange}
        event="onExpire"
        title="締め切りが来たとき（上から順に）"
        empty={hasDeadline ? "まだ何もしない。下の「＋ 手順を足す」で選ぶ。" : "締め切りを決めると、来たときの手順を足せる。"}
      />
    </div>
  );
}
