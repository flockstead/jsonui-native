// 公開の窓で、画面ごとに「前の公開から変わった所」を見せる。押すと公開中の版を取り、変わった所の文と、前と後の絵を並べる。

import { useState, type ReactElement } from "react";
import { FRAME_HEIGHT, FRAME_WIDTH } from "./board.ts";
import type { HostingClient } from "./hosting-client.ts";
import type { Json } from "./json.ts";
import { screenChanges, shownChanges } from "./screen-changes.ts";
import { ScreenPreview } from "./ScreenPreview.tsx";

/** 前と後の絵の縮め方（2 枚を窓の幅に並べる）。 */
const SCALE = 0.5;

type State = { kind: "closed" } | { kind: "loading" } | { kind: "failed"; message: string } | { kind: "shown"; before: Json | null; after: Json | null };

/** 1 画面の「変わった所を見る」。開くまで公開中の版は取らない。 */
export function ReleaseChanges({ client, name }: { client: HostingClient; name: string }): ReactElement {
  const [state, setState] = useState<State>({ kind: "closed" });
  const open = async () => {
    if (state.kind !== "closed") return setState({ kind: "closed" });
    setState({ kind: "loading" });
    const result = await client.getWithPublished(name);
    if (!result.ok) return setState({ kind: "failed", message: result.message });
    setState({ kind: "shown", before: result.value.published ?? null, after: result.value.draft });
  };
  return (
    <div style={{ gridColumn: "1 / -1", paddingLeft: 22 }}>
      <button type="button" onClick={() => void open()} aria-expanded={state.kind !== "closed"} style={{ padding: "1px 8px", fontSize: 12 }}>
        {state.kind === "closed" ? "変わった所を見る" : "閉じる"}
      </button>
      {state.kind === "loading" && <span style={{ color: "#555", marginLeft: 6 }}>読み込み中…</span>}
      {state.kind === "failed" && <span style={{ color: "#b3261e", marginLeft: 6 }}>読み込めませんでした（{state.message}）</span>}
      {state.kind === "shown" && <ChangesView before={state.before} after={state.after} />}
    </div>
  );
}

function ChangesView({ before, after }: { before: Json | null; after: Json | null }): ReactElement {
  const lines = before === null || after === null ? [] : shownChanges(screenChanges(before, after));
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 6 }}>
      {lines.length > 0 ? (
        <ul style={{ margin: 0, paddingLeft: 18, color: "#333", lineHeight: 1.6 }}>
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : (
        <span style={{ color: "#555" }}>{before === null ? "まだアプリに出ていない画面です。" : "前の公開と同じです。"}</span>
      )}
      <div style={{ display: "flex", gap: 12 }}>
        <Picture caption="今アプリに出ている" document={before} />
        <Picture caption="公開した後" document={after} />
      </div>
    </div>
  );
}

function Picture({ caption, document }: { caption: string; document: Json | null }): ReactElement {
  return (
    <figure style={{ margin: 0, display: "grid", gap: 4 }}>
      <figcaption style={{ color: "#555", fontSize: 12 }}>{caption}</figcaption>
      <div style={{ width: FRAME_WIDTH * SCALE, height: FRAME_HEIGHT * SCALE, overflow: "hidden", border: "1px solid #e5e5e5", borderRadius: 6, background: "#fff" }}>
        {document === null ? (
          <div style={{ padding: 12, color: "#888" }}>なし</div>
        ) : (
          // 押しても何も起きない絵（選ぶ・動かすはキャンバスで）。
          <div inert style={{ width: FRAME_WIDTH, height: FRAME_HEIGHT, transform: `scale(${SCALE})`, transformOrigin: "0 0", pointerEvents: "none" }}>
            <ScreenPreview document={document} />
          </div>
        )}
      </div>
    </figure>
  );
}
