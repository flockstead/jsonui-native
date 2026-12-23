// アプリが名前で特別に使う画面（起動画面など。#1709）の右の欄。役目の説明と、起動画面なら起動のときの見え方。
// 判定は screen-roles.ts。

import type { CSSProperties, ReactElement } from "react";
import { FRAME_HEIGHT, FRAME_WIDTH } from "./board.ts";
import { screenTitle } from "./component-labels.ts";
import type { Json } from "./json.ts";
import type { Platform } from "./preview-style.ts";
import { ScreenPreview } from "./ScreenPreview.tsx";
import type { ScreenRole } from "./screen-roles.ts";

const section: CSSProperties = { display: "grid", gap: 8, padding: "10px 12px", borderBottom: "1px solid #eee" };
const badge: CSSProperties = { justifySelf: "start", fontSize: 11, padding: "1px 6px", borderRadius: 8, background: "#e8f0fe", color: "#1a4fb4" };

/** 小さく描いた画面 1 枚。 */
function Thumb({ document, bare, platform, caption }: { document: Json | null; bare: boolean; platform: Platform; caption: string }): ReactElement {
  const scale = 0.3;
  return (
    <figure style={{ margin: 0, display: "grid", gap: 4, justifyItems: "center" }}>
      <div style={{ width: FRAME_WIDTH * scale, height: FRAME_HEIGHT * scale, overflow: "hidden", borderRadius: 6, boxShadow: "0 1px 3px rgba(0,0,0,.2)", pointerEvents: "none" }} aria-hidden="true">
        <div style={{ width: FRAME_WIDTH, height: FRAME_HEIGHT, transform: `scale(${scale})`, transformOrigin: "top left" }}>
          <ScreenPreview document={document} bare={bare} platform={platform} />
        </div>
      </div>
      <figcaption style={{ fontSize: 11, color: "#555", textAlign: "center" }}>{caption}</figcaption>
    </figure>
  );
}

export interface ScreenRolePanelProps {
  role: ScreenRole;
  document: Json | null;
  /** アプリを開いて最初に出る画面の名前と中身（骨格が無ければ null）。 */
  first: { name: string; document: Json | null } | null;
  platform: Platform;
}

export function ScreenRolePanel({ role, document, first, platform }: ScreenRolePanelProps): ReactElement {
  const firstTitle = first === null ? null : (screenTitle(first.document) ?? first.name);
  return (
    <div style={section}>
      <span style={badge}>{role.label}</span>
      <p style={{ margin: 0, lineHeight: 1.6 }}>{role.note}</p>
      {role.kind === "launch" && (
        <>
          <b style={{ fontSize: 12 }}>アプリを開いたときの見え方</b>
          <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "center" }}>
            <Thumb document={document} bare platform={platform} caption="① 開いてすぐ" />
            <span aria-hidden="true" style={{ color: "#888" }}>
              →
            </span>
            {first !== null ? <Thumb document={first.document} bare={false} platform={platform} caption={`② ${firstTitle ?? ""}`} /> : <span style={{ fontSize: 11, color: "#888" }}>② 最初の画面</span>}
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "#555", lineHeight: 1.6 }}>
            ① アプリを開くと、まずこの画面が全体に出ます。② {firstTitle === null ? "最初の画面" : `最初の画面「${firstTitle}」`}の読み込みが終わると、この画面が消えて下の画面が出ます。2 回目からは、前に読んだ画面をすぐ出すので、この画面はほとんど出ません。
          </p>
        </>
      )}
    </div>
  );
}
