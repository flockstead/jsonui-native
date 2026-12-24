// 画面のテストの input の値が、描画の部品に入るか（docs/spec/screen-tests.md の「入らない値」）。React に触れない。
// 両実装の ScreenTestInput（描画と同じコアの TextField.edit・Picker.select・Slider.snap などを通す）と同じ判定。
import { canonicalJson } from "./canonical-json.ts";
import { maxLength, pickerOptionValues } from "./explore-inputs.ts";
import type { Json, JsonObject } from "./json.ts";
import { embedText } from "./sample.ts";
import { unselectableDate } from "./screen-test-dates.ts";
import { submitsOnReturn } from "./screen-test-events.ts";
import { sliderPosition, sliderRange, sliderSnap, sliderTrack } from "./slider-stops.ts";

/** write は入る、unchanged は今の表示と同じ（書かず onChange も走らない）、refused は入らない（手順の失敗。値は文言用の訳）。 */
export type ScreenTestInput = "write" | "unchanged" | { readonly refused: string };

/** 並びの項目の上限（コアの List.MAX_ITEMS）。 */
const MAX_ITEMS = 10_000;

const same = (a: Json, b: Json) => canonicalJson(a) === canonicalJson(b);
const codePoints = (s: string) => [...s].length;

/** type の部品（評価した props、bind の今の値 current）に value を入れたときの結果。入力部品でなければ、いつも write。 */
export function screenTestInput(type: string, props: JsonObject, value: Json, current: Json): ScreenTestInput {
  const day = unselectableDate(type, props, value);
  if (day !== null) return { refused: `${day} は選べない日` };
  switch (type) {
    case "textField": {
      if (typeof value !== "string") return { refused: `${canonicalJson(value)} は文字列でない` };
      const shown = typeof current === "object" ? "" : embedText(current);
      if (value === shown) return "unchanged";
      const limit = maxLength(props);
      // すでに上限を超えている値は、短くする入力だけ受け付ける。
      const over = limit !== null && codePoints(value) > limit && codePoints(value) >= codePoints(shown);
      if (over) return { refused: `maxLength の ${limit} 文字を超える` };
      // 確定キーは改行を入れず onSubmit になる（改行 1 文字だけの貼り付けも見分けられない。仕様 13.1 節）。
      return submitsOnReturn(props) && addsOneNewline(value, shown) ? { refused: "submitLabel のある欄に改行 1 文字は打てない" } : "write";
    }
    case "toggle":
      if (typeof value !== "boolean") return { refused: `${canonicalJson(value)} は true / false でない` };
      return value === (current === true) ? "unchanged" : "write";
    case "picker":
      if (!pickerOptionValues(props).some((v) => same(v, value))) return { refused: `${canonicalJson(value)} は選択肢に無い` };
      return same(value, current) ? "unchanged" : "write";
    case "slider":
      return slider(props, value, current);
    case "pager":
      return pager(props, value, current);
    case "datePicker":
    case "calendar":
      return same(value, current) ? "unchanged" : "write";
    default:
      return "write";
  }
}

/** ナビゲーションのバーの検索欄（bind の今の値 current）に value を入れたときの結果。 */
export function searchInput(value: Json, current: Json): ScreenTestInput {
  if (typeof value !== "string") return { refused: `${canonicalJson(value)} は文字列でない` };
  return value === (typeof current === "object" ? "" : embedText(current)) ? "unchanged" : "write";
}

/** input が shown のどこかに改行を 1 つ足しただけの文字か。 */
const addsOneNewline = (input: string, shown: string) =>
  input.length === shown.length + 1 && [...input.matchAll(/\n/g)].some((m) => input.slice(0, m.index) + input.slice(m.index + 1) === shown);

function pager(props: JsonObject, value: Json, current: Json): ScreenTestInput {
  const count = Math.min(Array.isArray(props.items) ? props.items.length : 0, MAX_ITEMS);
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= count) {
    return { refused: `${canonicalJson(value)} はページの番号（0〜ページの数 - 1）でない` };
  }
  // 今のページは、整数なら 0〜count-1 に収め、整数でなければ 0（コアの Pager.page）。
  const page = typeof current === "number" && Number.isInteger(current) ? Math.min(Math.max(current, 0), count - 1) : 0;
  return value === page ? "unchanged" : "write";
}

function slider(props: JsonObject, value: Json, current: Json): ScreenTestInput {
  const track = sliderTrack(props);
  const stops = (v: Json | undefined): v is number => typeof v === "number" && sliderSnap(track, v) === v;
  if (props.range !== true) {
    if (!stops(value)) return { refused: `${canonicalJson(value)} はつまみの止まる位置（min〜max の刻み）でない` };
    return value === sliderPosition(track, current) ? "unchanged" : "write";
  }
  const [lower, upper] = Array.isArray(value) && value.length === 2 ? value : [];
  if (!stops(lower) || !stops(upper) || lower > upper) {
    return { refused: `${canonicalJson(value)} は [下限, 上限] のつまみの止まる位置（min〜max の刻み）でない` };
  }
  const [low, high] = sliderRange(track, current);
  return lower === low && upper === high ? "unchanged" : "write";
}
