// 画面のテストの input で、描画では選べない日を入れようとしているかの判定（docs/spec/screen-tests.md）。
// React に触れない。両実装の unselectableDate（コアの calendar・datePicker の props の読み方と isSelectable）と同じ。
import { isObject, type Json, type JsonObject } from "./json.ts";

/** disabledDates を読む数の上限（コアの Calendar.MAX_DATES）。 */
const MAX_DATES = 1000;

/** 日付を選ぶ部品で選べる最初と最後の日（コアの DatePicker の EARLIEST_PICKABLE・LATEST_PICKABLE）。 */
const EARLIEST_PICKABLE = "1582-10-15";
const LATEST_PICKABLE = "9999-12-31";

/** `"YYYY-MM-DD"`（ASCII の数字。年 1〜9999、暦にある日）なら同じ文字、それ以外は null。文字の比べがそのまま日の比べになる。 */
export function day(value: Json | undefined): string | null {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const date = Number(value.slice(8, 10));
  if (year < 1 || month < 1 || month > 12 || date < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return date <= days ? value : null;
}

/** min・max（max が min より前なら max は無いものとする。コアの dateRange と同じ）。 */
function range(props: JsonObject): [string | null, string | null] {
  const min = day(props.min);
  const max = day(props.max);
  return min !== null && max !== null && max < min ? [min, null] : [min, max];
}

/**
 * 描画では選べない日を入れようとしていれば、その日（文言用）を返す。
 * - `calendar`（1 日）：`"YYYY-MM-DD"` の値が押せない日（`min`〜`max` の外・`disabledDates`）。
 * - `calendar`（範囲）：`{start, end}` の始まり・終わりのどちらかが押せない日、終わりが始まりより前、間に `disabledDates` がある。
 * - `datePicker`：`"YYYY-MM-DD"` の値が 日付を選ぶ部品で選べる範囲（コアの `pickableRange`）の外。
 * 日付として読めない値・ほかの部品は見ない（値は変換せずにそのまま書く）。
 */
export function unselectableDate(type: string, props: JsonObject, value: Json): string | null {
  if (type !== "calendar" && type !== "datePicker") return null;
  const [min, max] = range(props);
  const outside = (d: string) => (min !== null && d < min) || (max !== null && d > max);
  if (type === "datePicker") {
    const d = day(value);
    // コアの pickableRange：min・max を日付を選ぶ部品で選べる範囲に収める。収まる日が無ければ端の 1 日だけ。
    const lower = min !== null && min > EARLIEST_PICKABLE ? min : EARLIEST_PICKABLE;
    const upper = max ?? LATEST_PICKABLE;
    const [first, last] = lower <= upper ? [lower, upper] : [upper, upper];
    return d !== null && (d < first || d > last) ? d : null;
  }
  const disabled = new Set<string>();
  if (Array.isArray(props.disabledDates)) {
    for (const element of props.disabledDates.slice(0, MAX_DATES)) {
      const d = day(element);
      if (d !== null) disabled.add(d);
    }
  }
  const selectable = (d: string) => !outside(d) && !disabled.has(d);
  if (props.range !== true) {
    const d = day(value);
    return d !== null && !selectable(d) ? d : null;
  }
  if (!isObject(value)) return null;
  const start = Object.hasOwn(value, "start") ? day(value.start) : null;
  const end = Object.hasOwn(value, "end") ? day(value.end) : null;
  if (start !== null && !selectable(start)) return start;
  if (end !== null && !selectable(end)) return end;
  if (start !== null && end !== null && (end < start || [...disabled].some((d) => d > start && d < end))) return `${start}〜${end}`;
  return null;
}
