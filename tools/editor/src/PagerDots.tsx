// ページ送りの点。編集しているキャンバスでは、押すとそのページを見られる（JSON は変えない。見えるページだけが変わる）。

import type { ReactElement } from "react";

export function PagerDots({ count, page, active, idle, onTurn }: { count: number; page: number; active: string; idle: string; onTurn: ((page: number) => void) | null }): ReactElement {
  const dot = (i: number) => ({ width: 8, height: 8, borderRadius: 4, background: i === page ? active : idle });
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 8, display: "flex", justifyContent: "center", gap: 8, pointerEvents: "none" }}>
      {Array.from({ length: count }, (_, i) =>
        onTurn === null ? (
          <span key={i} style={dot(i)} />
        ) : (
          <button
            key={i}
            type="button"
            className="nodrag"
            aria-label={`${i + 1} 枚目を見る`}
            aria-current={i === page}
            title={`${i + 1} 枚目を見る`}
            onClick={(event) => {
              // 部品を選ぶ・その場で文字を直す動きにしない。
              event.stopPropagation();
              onTurn(i);
            }}
            // Enter を「1 つ内側の部品へ」の操作に取られないようにする。
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            }}
            // 点は小さいので、見た目を変えずに押せる所だけ広げる（管理画面のボタンの見た目も付けない）。
            style={{ all: "unset", padding: 4, margin: -4, cursor: "pointer", pointerEvents: "auto" }}
          >
            <span style={{ ...dot(i), display: "block" }} />
          </button>
        ),
      )}
    </div>
  );
}
