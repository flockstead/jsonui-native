// 画面の状態をたどる検査（explore.ts）の部品：入力部品に入れる値の候補、取得の見本の当て方、paging のあるデータソースの応答の候補、
// 値を入れられなかった入力部品の集め方、たどらない値で書く state。両実装の ExploreInputs・ExplorePaging・ExploreSkippedInputs・
// ExploreResults と同じ決まり（docs/spec/screen-explore.md）。React に触れない。

import { valueAt } from "./array-functions.ts";
import { canonicalJson } from "./canonical-json.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { ActionList } from "./action-parse.ts";
import { parseStatePath, type PagingSpec } from "./screen-doc.ts";

const strictlyEqual = (a: Json, b: Json) => canonicalJson(a) === canonicalJson(b);
const codePoints = (s: string) => [...s].length;

/** 入力部品の型（onChange を単独の手にしない）。 */
export const INPUT_TYPES = new Set(["toggle", "picker", "slider", "textField", "datePicker", "calendar"]);
/** 選択肢の候補の数の上限。 */
const MAX_OPTIONS = 8;
/** picker が読む選択肢の数の上限（コアの Picker.MAX_OPTIONS）。 */
const MAX_PICKER_OPTIONS = 1000;
/** 文字の入力の候補（空・日本語・異体字セレクタ付きの絵文字）。 */
const TEXTS = ["", "テスト", "❤️"];
/** 画面の式が比べた文字の定数を、文字の入力の候補に足す数・長さの上限。 */
export const MAX_COMPARED = 8;
export const MAX_COMPARED_LENGTH = 200;
/** 上限ちょうどの文字を作る長さの上限。 */
const MAX_TEXT_LENGTH = 200;
/** textField の maxLength の上限（コアの TextField.MAX_LENGTH_CAP）。 */
const MAX_LENGTH_CAP = 10_000;
/** slider の min・max の大きさの上限（コアの Slider.MAX_MAGNITUDE）。 */
const MAX_MAGNITUDE = 1e15;
/** calendar の押せる日を探す日数の上限。 */
const MAX_CALENDAR_SCAN = 62;
/** disabledDates を読む数の上限（コアの Calendar.MAX_DATES）。 */
const MAX_DATES = 1000;
/** paging の項目の数の上限（コアの JsonUIDataSourceState.MAX_PAGED_ITEMS）。 */
const MAX_PAGED_ITEMS = 10_000;

/** 文字の入力の候補：決まった 3 つに、画面の式が `==`・`!=` で比べた文字の定数を足したもの（同じものは 1 つ）。 */
export function texts(compared: Iterable<string>): string[] {
  return [...new Set([...TEXTS, ...compared])];
}

/** 入れる値の候補と、書く先（`state` の下のパス）。 */
export interface Input {
  readonly bind: string[];
  readonly values: Json[];
}

/** bind（`state` の下のパス）。読めなければ null。 */
function bindOf(props: JsonObject): string[] | null {
  return typeof props.bind === "string" ? parseStatePath(props.bind) : null;
}

/** 数（有限のもの）。ほかは null。 */
const finiteNumber = (v: Json | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** `"YYYY-MM-DD"`（年 1〜9999、暦にある日）を [年, 月, 日] に。読めなければ null。 */
function parseDay(value: Json | undefined): [number, number, number] | null {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return null;
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(5, 7));
  const d = Number(value.slice(8, 10));
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return [y, m, d];
}

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

const dayText = ([y, m, d]: [number, number, number]) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const dayKey = ([y, m, d]: [number, number, number]) => y * 10000 + m * 100 + d;

/** min・max（max が min より前なら max は無いものとする。コアの dateRange と同じ）。 */
function dateRange(props: JsonObject): [[number, number, number] | null, [number, number, number] | null] {
  const min = parseDay(props.min);
  const max = parseDay(props.max);
  return min !== null && max !== null && dayKey(max) < dayKey(min) ? [min, null] : [min, max];
}

function nextDay([y, m, d]: [number, number, number]): [number, number, number] | null {
  if (d < daysIn(y, m)) return [y, m, d + 1];
  if (m < 12) return [y, m + 1, 1];
  return y < 9999 ? [y + 1, 1, 1] : null;
}

function previousDay([y, m, d]: [number, number, number]): [number, number, number] | null {
  if (d > 1) return [y, m, d - 1];
  if (m > 1) return [y, m - 1, daysIn(y, m - 1)];
  return y > 1 ? [y - 1, 12, 31] : null;
}

/** 1 日を選ぶ calendar に入れる日：min から先の最初の押せる日、max から前の最後の押せる日、today（押せるなら）の順。 */
function calendarDays(props: JsonObject): string[] {
  const [min, max] = dateRange(props);
  const disabled = new Set<number>();
  if (Array.isArray(props.disabledDates)) {
    for (const element of props.disabledDates.slice(0, MAX_DATES)) {
      const d = parseDay(element);
      if (d !== null) disabled.add(dayKey(d));
    }
  }
  const off = props.disabled === true;
  const selectable = (d: [number, number, number]) => !off && (min === null || dayKey(d) >= dayKey(min)) && (max === null || dayKey(d) <= dayKey(max)) && !disabled.has(dayKey(d));
  const scan = (from: [number, number, number] | null, step: (d: [number, number, number]) => [number, number, number] | null) => {
    let day = from;
    for (let i = 0; i < MAX_CALENDAR_SCAN && day !== null; i++) {
      if (selectable(day)) return day;
      day = step(day);
    }
    return null;
  };
  const today = parseDay(props.today);
  const days = [scan(min, nextDay), scan(max, previousDay), today !== null && selectable(today) ? today : null];
  return [...new Set(days.filter((d) => d !== null).map(dayText))];
}

/** picker の選択肢の value（読めない要素・前と同じ値を除き、先頭から 8 つ）。 */
function pickerValues(props: JsonObject): Json[] {
  if (!Array.isArray(props.options)) return [];
  const seen = new Set<string>();
  const out: Json[] = [];
  for (const item of props.options.slice(0, MAX_PICKER_OPTIONS)) {
    if (!isObject(item)) continue;
    const value = Object.hasOwn(item, "value") ? (item.value as Json) : null;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") continue;
    const key = `${typeof value}:${canonicalJson(value)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out.slice(0, MAX_OPTIONS);
}

/** slider の min・max（既定は 0・1。±1e15 に収め、max が min より小さければ min）。 */
function sliderBounds(props: JsonObject): [number, number] {
  const bound = (key: string, fallback: number) => {
    const n = finiteNumber(props[key]);
    if (n === null) return fallback;
    return Math.abs(n) > MAX_MAGNITUDE ? (n < 0 ? -MAX_MAGNITUDE : MAX_MAGNITUDE) : n;
  };
  const lower = bound("min", 0);
  const upper = bound("max", 1);
  return [lower, upper < lower ? lower : upper];
}

/** textField の maxLength（1〜10000 の整数。ほかは無し）。 */
function maxLength(props: JsonObject): number | null {
  const n = finiteNumber(props.maxLength);
  return n !== null && n >= 1 && n <= MAX_LENGTH_CAP && Number.isInteger(n) ? n : null;
}

const distinct = (values: Json[]) => {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = canonicalJson(v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** [type] の部品の評価済みの [props] から、入れる値の候補を返す。入力部品でない・bind が読めない・入れる値が無いなら null。 */
export function inputOf(type: string, props: JsonObject, compared: Iterable<string>): Input | null {
  if (!INPUT_TYPES.has(type)) return null;
  if ((type === "slider" || type === "calendar") && props.range === true) return null;
  const bind = bindOf(props);
  if (bind === null) return null;
  let values: Json[];
  switch (type) {
    case "toggle":
      values = [true, false];
      break;
    case "picker":
      values = pickerValues(props);
      break;
    case "slider":
      values = distinct(sliderBounds(props));
      break;
    case "textField": {
      const limit = maxLength(props);
      const candidates = texts(compared).filter((t) => limit === null || codePoints(t) <= limit);
      if (limit !== null && limit >= 1 && limit <= MAX_TEXT_LENGTH) candidates.push("あ".repeat(limit));
      values = [...new Set(candidates)];
      break;
    }
    case "datePicker":
      values = distinct(dateRange(props).filter((d) => d !== null).map(dayText));
      break;
    default:
      values = calendarDays(props);
  }
  return values.length === 0 ? null : { bind, values };
}

/** 値を入れられなかった入力部品 1 つ（notExplored）。reason は range・noBind・noValues。 */
export interface SkippedInput {
  readonly node: string | null;
  readonly location: string;
  readonly reason: string;
}

/** たどった状態のどれでも値を入れられなかった入力部品を集める（どこかの状態で値を入れられたものは外す）。 */
export class SkippedInputs {
  private readonly skipped = new Map<string, SkippedInput>();
  private readonly entered = new Set<string>();

  note(id: string | null, location: string, type: string, props: JsonObject, input: Input | null): void {
    if (!INPUT_TYPES.has(type)) return;
    if (input !== null) {
      this.entered.add(location);
      return;
    }
    if (this.skipped.has(location)) return;
    const reason = (type === "slider" || type === "calendar") && props.range === true ? "range" : bindOf(props) === null ? "noBind" : "noValues";
    this.skipped.set(location, { node: id, location, reason });
  }

  result(): SkippedInput[] {
    return [...this.skipped.values()].filter((s) => !this.entered.has(s.location)).sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
  }
}

/** match のキーがどれも request にあって値が同じか（データの契約と同じ当たり方）。 */
function hits(entry: Json, request: Json): entry is JsonObject {
  if (!isObject(entry) || !isObject(entry.match) || !isObject(request)) return false;
  const match = entry.match;
  return Object.keys(match).every((k) => Object.hasOwn(request, k) && strictlyEqual(request[k] as Json, match[k] as Json));
}

/** request に当たる見本の値（書いた順、同じ値は 1 つ）。 */
export function requestSamples(requests: readonly Json[], request: Json): Json[] {
  return distinct(requests.filter((e) => hits(e, request) && Object.hasOwn(e as JsonObject, "sample")).map((e) => (e as JsonObject).sample as Json));
}

/** request に当たる行の失敗の見本（`{"message", "data"}`。data を省けば null。message が文字でない要素は読み飛ばす）。 */
export function requestErrors(requests: readonly Json[], request: Json): Json[] {
  const out: Json[] = [];
  for (const entry of requests) {
    if (!hits(entry, request) || !Array.isArray(entry.errors)) continue;
    for (const error of entry.errors) {
      if (isObject(error) && typeof error.message === "string") out.push({ message: error.message, data: (error.data ?? null) as Json });
    }
  }
  return distinct(out);
}

// ---- paging のあるデータソース（仕様 11.2 節。両実装の ExplorePaging） ----

const pageItems = (paging: PagingSpec, value: Json): Json[] | null => {
  const items = valueAt(value, paging.items);
  return Array.isArray(items) ? items : null;
};

function hasMore(paging: PagingSpec, value: Json, lastPageEmpty: boolean): boolean {
  const items = pageItems(paging, value);
  if (items === null || items.length >= MAX_PAGED_ITEMS) return false;
  if (paging.hasMore === null) return !lastPageEmpty;
  return valueAt(value, paging.hasMore) === true;
}

function page(base: JsonObject, value: Json, more: boolean): Json {
  return { ...base, status: "success", value, error: null, loadingMore: false, hasMore: more, moreError: null };
}

/** 1 ページ目が届いた値。 */
export function firstPage(base: JsonObject, value: Json, paging: PagingSpec): Json {
  return page(base, value, hasMore(paging, value, (pageItems(paging, value) ?? []).length === 0));
}

/** value の segments の所を next にした値。途中がオブジェクトでない・キーが無ければ null。 */
function replaced(value: Json, segments: readonly string[], next: Json): Json | null {
  const [key, ...rest] = segments;
  if (key === undefined) return next;
  if (!isObject(value) || !Object.hasOwn(value, key)) return null;
  const inner = replaced(value[key] as Json, rest, next);
  return inner === null ? null : { ...value, [key]: inner };
}

/** 1 ページ目が届いているときの続きの手：続きの読み込み中、続きの失敗、1 ページ目のままなら成功の見本を足した続きのページ。 */
export function morePages(current: Json, successes: readonly Json[], paging: PagingSpec, failure: Json): Json[] {
  if (!isObject(current)) return [];
  const value = (current.value ?? null) as Json;
  if (current.status !== "success" || value === null || current.loadingMore === true) return [];
  const out: Json[] = [
    { ...current, loadingMore: true, moreError: null },
    { ...current, loadingMore: false, moreError: failure },
  ];
  if (!successes.some((s) => strictlyEqual(s, value))) return out;
  const now = pageItems(paging, value);
  if (now === null) return out;
  for (const sample of successes) {
    const added = pageItems(paging, sample);
    if (added === null || added.length === 0) continue;
    const joined = paging.direction === "prepend" ? [...added, ...now] : [...now, ...added];
    const next = replaced(sample, paging.items, joined);
    if (next !== null) out.push(page(current, next, hasMore(paging, next, false)));
  }
  return out;
}

// ---- たどらない値で書く state（両実装の ExploreResults.stateWrites） ----

/**
 * 列の中（入れ子の if・request・custom の結果・alert のボタン・navigate の onResult・call の先）の setState が書く state の 1 段目の
 * キー（`state.coupon`）。パスが `${}` で 1 段目が決まらないものは数えない。
 */
export function stateWrites(list: ActionList, named: Readonly<Record<string, ActionList>>): Set<string> {
  const out = new Set<string>();
  const called = new Set<string>();
  const visit = (actions: ActionList): void => {
    for (const { action } of [...actions.steps, ...actions.finally]) {
      switch (action.type) {
        case "setState": {
          const first = "fixed" in action.path ? action.path.fixed[0] : firstKey(action.path.template);
          if (first !== undefined && first !== null) out.add(`state.${first}`);
          break;
        }
        case "if":
          visit(action.then);
          visit(action.else);
          break;
        case "request":
        case "custom":
          visit(action.onSuccess);
          visit(action.onFailure);
          break;
        case "alert":
          for (const b of action.buttons) visit(b.onTap);
          break;
        case "navigate":
          visit(action.onResult);
          break;
        case "call":
          if (!called.has(action.name)) {
            called.add(action.name);
            if (Object.hasOwn(named, action.name)) visit(named[action.name] as ActionList);
          }
          break;
        default:
          break;
      }
    }
  };
  visit(list);
  return out;
}

/** `${}` を含むパスの 1 段目（`.`・`[` の手前）。空・`${` を含むなら null。 */
function firstKey(template: Json): string | null {
  if (typeof template !== "string") return null;
  const first = template.split(/[.[]/)[0] ?? "";
  return first === "" || first.includes("${") ? null : first;
}
