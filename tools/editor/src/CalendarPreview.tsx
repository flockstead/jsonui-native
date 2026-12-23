import type { CSSProperties } from "react";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { PartAttributes } from "./preview-style.ts";

/** `calendar` の見た目の下書き（仕様 13.1 節）。月の見出し・曜日・日の升目を、両 OS のレンダラと同じ並びで描く（押しても動かない）。 */
export function CalendarPreview({ props, bound, style, text, ...rest }: { props: JsonObject; bound: Json | null; style: CSSProperties; text: CSSProperties } & PartAttributes) {
  const ja = typeof props.locale === "string" && /^ja(?:[-_]|$)/i.test(props.locale);
  const mondayFirst = props.weekStart === "monday";
  const tint = typeof props.tint === "string" && props.tint.startsWith("#") ? props.tint : "#6750A4";
  const labels = isObject(props.labels ?? null) ? (props.labels as JsonObject) : {};
  const disabled = new Set(Array.isArray(props.disabledDates) ? props.disabledDates.filter((d): d is string => typeof d === "string") : []);
  const [start, end] = selection(bound);
  const today = typeof props.today === "string" ? props.today : isoOf(new Date());
  // 初めの月は選んでいる日（無ければ今日）の月を、min・max の月に収める（コアの openingMonth と同じ）。
  let shownFrom = (start ?? today).slice(0, 7);
  if (typeof props.min === "string" && shownFrom < props.min.slice(0, 7)) shownFrom = props.min.slice(0, 7);
  if (typeof props.max === "string" && shownFrom > props.max.slice(0, 7)) shownFrom = props.max.slice(0, 7);
  // 押せる日は min〜max の中で disabledDates に無い日（13.1 節）。押せない日と、送れる月の外への矢印は薄く描く（#1477）。
  const min = typeof props.min === "string" ? props.min.slice(0, 10) : null;
  const max = typeof props.max === "string" ? props.max.slice(0, 10) : null;
  const selectable = (day: string) => !disabled.has(day) && (min === null || day >= min) && (max === null || day <= max);
  const canGoBack = min === null || shownFrom > min.slice(0, 7);
  const canGoForward = max === null || shownFrom < max.slice(0, 7);
  const year = Number(shownFrom.slice(0, 4)) || new Date().getFullYear();
  const month = Number(shownFrom.slice(5, 7)) || new Date().getMonth() + 1;
  const names = ja ? ["日", "月", "火", "水", "木", "金", "土"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const weekdays = mondayFirst ? [...names.slice(1), names[0]] : names;
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const blanks = (first - (mondayFirst ? 1 : 0) + 7) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>(blanks).fill(null)];
  for (let d = 1; d <= days; d++) cells.push(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const title = ja ? `${year}年${month}月` : `${MONTHS[month - 1]} ${year}`;
  const hasLabels = Object.values(labels).some((v) => v !== null);
  return (
    <div {...rest} style={{ width: "100%", ...style }}>
      <div style={{ display: "flex", alignItems: "center", height: 44, ...text, fontWeight: 600 }}>
        <span style={{ flex: "1 1 0", paddingInlineStart: 8 }}>{title}</span>
        <span style={{ width: 44, textAlign: "center", color: tint, opacity: canGoBack ? 1 : 0.3 }}>‹</span>
        <span style={{ width: 44, textAlign: "center", color: tint, opacity: canGoForward ? 1 : 0.3 }}>›</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", fontSize: 12, opacity: 0.6, textAlign: "center", height: 28 }}>
        {weekdays.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
        {cells.map((day, i) => {
          if (day === null) return <span key={i} style={{ height: hasLabels ? 52 : 44 }} />;
          const filled = day === start || day === end;
          const middle = start !== null && end !== null && day > start && day < end;
          const label = labels[day];
          return (
            <span key={i} style={{ height: hasLabels ? 52 : 44, display: "flex", flexDirection: "column", alignItems: "center", opacity: selectable(day) ? 1 : 0.3 }}>
              <span style={{ width: "100%", height: 40, display: "flex", alignItems: "center", justifyContent: "center", background: middle ? `${tint}2E` : undefined }}>
                <span style={{ width: 40, height: 40, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: filled ? tint : undefined, color: filled ? onTint(tint) : day === today ? tint : undefined, fontWeight: filled || day === today ? 600 : undefined }}>
                  {Number(day.slice(8))}
                </span>
              </span>
              {typeof label === "string" || typeof label === "number" || typeof label === "boolean" ? <span style={{ fontSize: 10, opacity: 0.6, whiteSpace: "nowrap", overflow: "hidden", maxWidth: "100%" }}>{String(label)}</span> : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** bind の値から、選んでいる始まりと終わり（1 日なら同じ日）。読めなければどちらも null。 */
function selection(bound: Json | null): [string | null, string | null] {
  if (typeof bound === "string" && /^\d{4}-\d{2}-\d{2}$/.test(bound)) return [bound, bound];
  if (isObject(bound) && typeof bound.start === "string") return [bound.start, typeof bound.end === "string" ? bound.end : null];
  return [null, null];
}

function isoOf(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 塗った丸の上の数字の色。塗りの明るさ（sRGB の相対輝度）が 0.5 を超えたら黒、それ以外は白（両 OS のレンダラと同じ）。半透明の色は明るい地の上として見る。 */
export function onTint(hex: string): string {
  const h = hex.slice(1);
  const full = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
  const channel = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
  const alpha = full.length === 8 ? channel(6) : 1;
  const linear = (i: number) => {
    const c = channel(i) * alpha + (1 - alpha);
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(0) + 0.7152 * linear(2) + 0.0722 * linear(4);
  return luminance > 0.5 ? "#000" : "#fff";
}
