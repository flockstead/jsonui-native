// QR コード（qrCode）とバーコード（barcode）のエディタの見た目。
import type { CSSProperties, ReactElement } from "react";
import type { Json } from "./json.ts";
import type { PartAttributes } from "./preview-style.ts";

/**
 * QR コード（`qrCode`）。キャンバスでは符号にせず、3 隅の位置合わせの印を描いた見かけだけを出す（読み取れない）。
 * 大きさは端末と同じ（書かなければ 160×160、書けば枠に収まる正方形）。値が空なら何も描かない。
 */
export function QRCodeView({ value, color: fill, sized, style, ...rest }: { value: Json | undefined; color: string | undefined; sized: boolean; style: CSSProperties } & PartAttributes): ReactElement {
  const ink = fill ?? "#000000";
  // 端末は配列・オブジェクトを報告して何も描かない（13 節）。
  const empty = value === undefined || value === null || value === "" || typeof value === "object";
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      {/* 白の升目は塗らない（端末と同じく後ろが透ける）。外枠は内側をくり抜いた形で描く。 */}
      <path d={`M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5z`} fill={ink} fillRule="evenodd" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill={ink} />
    </g>
  );
  return (
    <div aria-hidden {...rest} style={{ flexShrink: 0, ...style, ...(sized ? { aspectRatio: "1" } : { width: 160, height: 160 }) }}>
      {empty ? null : (
        <svg viewBox="0 0 25 25" width="100%" height="100%" shapeRendering="crispEdges">
          {finder(0, 0)}
          {finder(18, 0)}
          {finder(0, 18)}
          <path d="M16 16h5v5h-5zM17 17v3h3v-3z" fill={ink} fillRule="evenodd" />
          <rect x={18} y={18} width={1} height={1} fill={ink} />
          <path d="M9 1h2v2h-2zM12 3h3v1h-3zM9 6h1v3h-1zM11 9h4v2h-4zM2 10h3v2h-3zM7 12h2v3h-2zM16 9h2v1h-2zM20 10h3v3h-3zM10 14h1v4h-1zM12 19h3v2h-3zM9 22h2v2h-2zM22 21h2v2h-2z" fill={ink} />
        </svg>
      )}
    </div>
  );
}

/**
 * バーコード（`barcode`）。キャンバスでは符号にせず、太さの違う縦線を並べた見かけだけを出す（読み取れない）。
 * 大きさは端末と同じ（幅を書かなければ 240、高さを書かなければ 80）。値が空・配列・オブジェクトなら何も描かない。
 */
export function BarcodeView({ value, color: fill, sizedWidth, sizedHeight, style, ...rest }: { value: Json | undefined; color: string | undefined; sizedWidth: boolean; sizedHeight: boolean; style: CSSProperties } & PartAttributes): ReactElement {
  const ink = fill ?? "#000000";
  // 端末と同じく、符号にできない値（ASCII の表示できる文字の 1〜80 文字でないもの）は描かない。
  const text = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  const empty = text.length === 0 || text.length > 80 || !/^[\x20-\x7e]+$/.test(text);
  // 線と隙間の幅（升）。開始・終了の模様に似せた並び。
  const widths = [2, 1, 1, 2, 1, 4, 1, 1, 3, 1, 2, 2, 1, 3, 2, 1, 1, 2, 3, 1, 1, 1, 4, 1, 2, 1, 3, 2, 1, 2, 2, 3, 3, 1, 1, 1, 2];
  const total = widths.reduce((a, b) => a + b, 0);
  let x = 0;
  const bars = widths.map((w, i) => {
    const bar = i % 2 === 0 ? <rect key={i} x={x} y={0} width={w} height={1} fill={ink} /> : null;
    x += w;
    return bar;
  });
  return (
    <div aria-hidden {...rest} style={{ flexShrink: 0, ...style, ...(sizedWidth ? {} : { width: 240 }), ...(sizedHeight ? {} : { height: 80 }) }}>
      {empty ? null : (
        <svg viewBox={`0 0 ${total} 1`} width="100%" height="100%" preserveAspectRatio="none" shapeRendering="crispEdges">
          {bars}
        </svg>
      )}
    </div>
  );
}
