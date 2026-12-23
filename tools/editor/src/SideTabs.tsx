// 狭い幅のときだけ出す、左右の欄の切り替え（#1764）。幅の判定と、欄を 1 つに重ねるのは index.html の CSS（.workspace）でする。
// 広い幅では両方の欄が出ているので、この切り替えは見えない。

import type { ReactElement } from "react";

/** 狭い幅で見せる欄。parts は画面と部品の並び（左の欄）、settings は選んだものの設定（右の欄）。 */
export type SidePanel = "parts" | "settings";

const PANELS: ReadonlyArray<{ value: SidePanel; label: string }> = [
  { value: "parts", label: "画面と部品" },
  { value: "settings", label: "設定" },
];

export function SideTabs({ value, onChange }: { value: SidePanel; onChange(next: SidePanel): void }): ReactElement {
  return (
    <div className="side-tabs" role="group" aria-label="見せる欄">
      {PANELS.map((panel) => (
        <button key={panel.value} type="button" aria-pressed={value === panel.value} onClick={() => onChange(panel.value)}>
          {panel.label}
        </button>
      ))}
    </div>
  );
}
