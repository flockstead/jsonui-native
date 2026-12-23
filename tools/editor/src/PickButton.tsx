// 埋め込み先（店の管理画面）の選び手で、店の写真・商品・コレクションを選ぶボタン。親が持たない種類なら何も出さない。

import { useState, type ReactElement } from "react";
import { pickerFor } from "./embed-bridge.ts";
import type { PickKind } from "./embed.ts";

const LABELS: Record<PickKind, string> = { image: "店の写真から選ぶ", product: "店の商品から選ぶ", collection: "店のコレクションから選ぶ" };

export function PickButton({ kind, onPick }: { kind: PickKind | undefined; onPick(value: string): void }): ReactElement | null {
  const [busy, setBusy] = useState(false);
  const pick = kind === undefined ? null : pickerFor(kind);
  if (pick === null || kind === undefined) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void pick()
          .then((value) => value !== null && onPick(value))
          .finally(() => setBusy(false));
      }}
      style={{ justifySelf: "start" }}
    >
      {busy ? "選んでいます…" : LABELS[kind]}
    </button>
  );
}
