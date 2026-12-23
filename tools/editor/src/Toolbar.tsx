// キャンバスの下の道具の帯（Figma の下のツールバーにならう）。よく使う部品をドラッグして枠に置くか、押して選んだ所に足す。
// 何を足すかの判定は App（onAdd）と workspace.ts に置き、ここは並べるだけにする。

import { useState, type ReactElement } from "react";
import { useChanged } from "./draft-text.ts";
import { BOX_PART } from "./box.ts";
import { partInfo, type PartInfo } from "./catalog.ts";
import { startDrag } from "./dnd.ts";

/** 帯に並べる部品（左の「部品」の よく使う）。並べる枠は置かず、部品を選んで Shift+A で包む（Figma と同じ）。 */
// 先頭は箱（置いてから中身を選ぶ）。ほかは部品の名前から直接置く。
const QUICK: ReadonlyArray<PartInfo | null> = [BOX_PART, ...(["text", "button", "image", "textField"] as const).map((type) => partInfo(type))];

export function Toolbar({
  onAdd,
  onCreateScreen,
  suggestName,
  hint,
}: {
  onAdd(type: string): void;
  /** 画面を足す（Worker に届かないときは無い）。問題があれば文を返す。 */
  onCreateScreen?: (name: string) => Promise<string | null>;
  suggestName: string;
  /** 帯の上に出す、次にできることの一言。 */
  hint: string | null;
}): ReactElement {
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 選ぶものが変わったら、前の失敗の一言は消して、今の一言を出す。
  if (useChanged([hint])) setIssue(null);
  const tile = {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 2,
    minWidth: 52,
    whiteSpace: "nowrap",
    padding: "6px 4px",
    border: 0,
    borderRadius: 8,
    background: "transparent",
    color: "#fff",
    font: "11px system-ui, sans-serif",
    cursor: "grab",
  } as const;
  return (
    <div style={{ position: "absolute", left: "50%", bottom: 16, transform: "translateX(-50%)", zIndex: 5, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: "max-content", maxWidth: "calc(100% - 8px)", pointerEvents: "none" }}>
      {(issue ?? hint) !== null && (
        <div className="canvas-hint" style={{ background: "rgba(30,30,30,.85)", color: issue !== null ? "#ffb4b4" : "#fff", borderRadius: 6, padding: "4px 10px", font: "12px system-ui, sans-serif" }}>
          {issue ?? hint}
        </div>
      )}
      <div className="canvas-toolbar" role="group" aria-label="部品を足す" style={{ display: "flex", alignItems: "center", gap: 2, padding: 4, borderRadius: 12, background: "#1e1e1e", boxShadow: "0 4px 16px rgba(0,0,0,.25)", pointerEvents: "auto" }}>
        {onCreateScreen !== undefined && (
          <>
            <button
              type="button"
              title="新しい画面を足す"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setIssue(await onCreateScreen("新しい画面"));
                } catch (error) {
                  setIssue(`画面を足せなかった: ${error instanceof Error ? error.message : String(error)}`);
                } finally {
                  setBusy(false);
                }
              }}
              style={{ ...tile, cursor: "pointer" }}
            >
              <span aria-hidden style={{ fontSize: 16 }}>▢</span>画面
            </button>
            <span style={{ width: 1, alignSelf: "stretch", margin: "4px 2px", background: "#444" }} />
          </>
        )}
        {QUICK.filter((info): info is PartInfo => info !== null).map((info) => {
          const type = info.type;
          return (
            <button
              key={info.label}
              type="button"
              draggable
              title={`${info.label}: ドラッグして画面に置く・押すと選んだ所に足す`}
              onDragStart={(event) => startDrag(event, { kind: "new", type })}
              onClick={() => {
                setIssue(null);
                onAdd(type);
              }}
              style={tile}
            >
              <span aria-hidden style={{ fontSize: 16 }}>{info.icon}</span>
              {info.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
