// レイヤーの下の「コンポーネントの使われ方」（#1638。前は整理のタブ、#1726 で移した）。どのコンポーネントをどの画面が使っているか。
// 数えるのは organize.ts の componentUsage。

import type { CSSProperties, ReactElement } from "react";
import type { ComponentUse } from "./organize.ts";

const muted: CSSProperties = { color: "#888" };
const link: CSSProperties = { border: "none", background: "none", padding: 0, color: "#0d6efd", cursor: "pointer", fontSize: 12 };

export function ComponentUsage({ uses, onFocus }: { uses: readonly ComponentUse[]; onFocus(screen: string): void }): ReactElement | null {
  if (uses.length === 0) return null;
  const unused = uses.filter((use) => use.screens.length === 0).length;
  return (
    <details style={{ fontSize: 12 }}>
      <summary style={{ cursor: "pointer" }}>
        コンポーネントの使われ方（{uses.length} 個{unused > 0 ? `、使われていない ${unused} 個` : ""}）
      </summary>
      <ul aria-label="コンポーネントの使われ方" style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "grid", gap: 4 }}>
        {uses.map((use) => (
          <li key={use.name} style={{ display: "flex", flexWrap: "wrap", gap: "2px 6px", alignItems: "baseline" }}>
            <span style={{ fontWeight: 600 }}>◆ {use.name}</span>
            {use.screens.length === 0 ? (
              <span style={muted}>どの画面も使っていない</span>
            ) : (
              use.screens.map((screen) => (
                <button key={screen} type="button" style={link} onClick={() => onFocus(screen)} title={`画面 ${screen} を見る`}>
                  {screen}
                </button>
              ))
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
