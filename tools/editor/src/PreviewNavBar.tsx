// キャンバスの端末の枠に描くナビゲーションバー（ドキュメントの navigation。仕様 1.4 節）。
// iOS は中央寄せのタイトルと右のボタン、Android は Material 3 の TopAppBar（左寄せのタイトルと右のアイコン）の見た目に寄せる。
// 描くのは navigation を書いた画面だけ（書いていない画面のバーはアプリのホームが決めるので、エディタでは描かない）。
// 戻るボタンは、戻れる画面があるかがアプリの遷移で決まるので描かない。

import type { CSSProperties, ReactElement } from "react";
import { ICON_PATHS } from "./icons.generated.ts";
import { isObject, type Json } from "./json.ts";
import type { Platform } from "./preview-style.ts";
import { markedSampleText } from "./sample-data.ts";
import type { Scope } from "./sample.ts";
import { barOf } from "./screen-bar.ts";

/** バーを描くか。navigation を書いていて、バーを隠していないときだけ。 */
export function drawsNavBar(document: Json | null): boolean {
  if (!isObject(document) || !isObject(document.navigation)) return false;
  return barOf(document)?.bar === "visible";
}

export function PreviewNavBar({ document, platform, scope }: { document: Json | null; platform: Platform; scope: Scope }): ReactElement | null {
  if (!drawsNavBar(document)) return null;
  const bar = barOf(document);
  if (bar === null) return null;
  const ios = platform === "ios";
  const title = markedSampleText(bar.title, scope);
  const tint = ios ? "#007AFF" : "currentColor";
  const items = bar.actions.flatMap((action, i) => {
    if (!isObject(action)) return [];
    const label = markedSampleText(action.label as Json | undefined, scope);
    const name = markedSampleText(action.icon as Json | undefined, scope);
    const icon = name !== "" && Object.hasOwn(ICON_PATHS, name) ? ICON_PATHS[name] : undefined;
    return [
      <span key={i} title={label} style={{ display: "flex", alignItems: "center", justifyContent: "center", minWidth: ios ? 30 : 48, height: ios ? 30 : 48, color: tint, fontSize: ios ? 17 : 14, fontWeight: ios ? 400 : 500 }}>
        {icon ? (
          <svg width={ios ? 22 : 24} height={ios ? 22 : 24} viewBox="0 -960 960 960" aria-label={label} style={{ display: "block" }}>
            <path d={icon.path} fill="currentColor" />
          </svg>
        ) : (
          label
        )}
      </span>,
    ];
  });
  const frame: CSSProperties = ios
    ? { height: 44, flexShrink: 0, display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "0 8px", boxSizing: "border-box" }
    : { height: 64, flexShrink: 0, display: "flex", alignItems: "center", gap: 4, padding: "0 4px 0 16px", boxSizing: "border-box" };
  return (
    <div aria-hidden data-nav-bar style={frame}>
      {ios && <span />}
      <span style={{ fontSize: ios ? 17 : 22, fontWeight: ios ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: ios ? undefined : 1 }}>{title}</span>
      <span style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: ios ? 6 : 0 }}>{items}</span>
    </div>
  );
}
