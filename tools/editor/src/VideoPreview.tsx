// 動画（video）のエディタの見た目。端末と同じく、再生する前の poster を枠いっぱいに出す（無ければ黒）。再生はしない。
import type { CSSProperties, ReactElement, ReactNode } from "react";

/** `poster` は poster の画像（ImageView。無ければ null）。 */
export function VideoView({ poster, style }: { poster: ReactNode; style: CSSProperties }): ReactElement {
  return <div style={{ position: "relative", overflow: "hidden", background: "#000", ...style }}>{poster}</div>;
}
