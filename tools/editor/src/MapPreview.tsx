// 地図（map）のエディタの見た目（仕様 13 節「地図」）。プロバイダの無い端末と同じく、淡い下地にピンだけを Web メルカトルの位置に置く。
// 枠の大きさはここでは分からないので、真ん中からのずれ（枠の大きさによらない）を 50% からの位置で置き、はみ出した所は枠で切る
// （端末は座標が枠の外のピンを描かないので、枠の縁のピンの見え方だけが違う）。動かせない。
import type { CSSProperties, ReactElement } from "react";
import { isObject, type Json } from "./json.ts";
import { color, type PartAttributes } from "./preview-style.ts";

const MAX_LATITUDE = 85.05112878;
const PIN = 28;

/** zoom の段の世界の正方形の中の位置（コアの SduiMapCamera.project と同じ）。 */
function project(latitude: number, longitude: number, zoom: number): [number, number] {
  const size = 256 * 2 ** zoom;
  const lon = Math.min(Math.max(longitude, -180), 180);
  const phi = (Math.min(Math.max(latitude, -MAX_LATITUDE), MAX_LATITUDE) * Math.PI) / 180;
  return [((lon + 180) / 360) * size, ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * size];
}

function numberIn(value: Json | undefined, min: number, max: number): number | undefined {
  return typeof value === "number" && value >= min && value <= max ? value : undefined;
}

export function MapPreview({ latitude, longitude, zoom, pins, style, ...rest }: { latitude: Json | undefined; longitude: Json | undefined; zoom: Json | undefined; pins: Json | undefined; style: CSSProperties } & PartAttributes): ReactElement {
  const z = typeof zoom === "number" ? Math.min(Math.max(zoom, 0), 20) : 14;
  const size = 256 * 2 ** z;
  const [cx, cy] = project(numberIn(latitude, -90, 90) ?? 0, numberIn(longitude, -180, 180) ?? 0, z);
  const list = Array.isArray(pins) ? pins.slice(0, 500) : [];
  return (
    // 下地は端末と同じ #E8EAED（明るい表示）/ #3C4043（暗い表示）。画面の枠の color-scheme に従う（#1460）。
    <div {...rest} style={{ position: "relative", overflow: "hidden", background: "light-dark(#E8EAED, #3C4043)", ...style }}>
      {list.map((pin, i) => {
        if (!isObject(pin)) return null;
        const lat = numberIn(pin.latitude, -90, 90);
        const lon = numberIn(pin.longitude, -180, 180);
        if (lat === undefined || lon === undefined) return null;
        const [px, py] = project(lat, lon, z);
        let dx = px - cx;
        if (dx > size / 2) dx -= size;
        else if (dx < -size / 2) dx += size;
        // テーマの色（@color/…）は描く前に色に置き換わっている（withThemeColors）。読めない色は既定。
        const tint = color(pin.tint) ?? "#EA4335";
        return (
          <span
            key={i}
            title={typeof pin.title === "string" && pin.title !== "" ? pin.title : "Pin"}
            style={{
              position: "absolute",
              left: `calc(50% + ${dx - PIN / 2}px)`,
              top: `calc(50% + ${py - cy - PIN}px)`,
              width: PIN,
              height: PIN,
              boxSizing: "border-box",
              borderRadius: "50%",
              border: "2px solid #fff",
              background: `radial-gradient(circle, #fff 0 30%, ${tint} 31%)`,
              boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
            }}
          />
        );
      })}
    </div>
  );
}
