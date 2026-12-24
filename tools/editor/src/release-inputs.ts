// 公開の前の検査のうち、入力部品の範囲・選択肢・はじめの値の食い違いを見つける純粋な関数。
//
// どれもスキーマは通り、端末では動かせない入力・何も選ばれていない入力になる（picker は報告もしない。仕様 13.1 節）。
// - 動かせない・選べない: max が min 以下の slider（min だけ書いて既定の max: 1 に届かないものも）、選択肢の無い picker。
// - 片方が捨てられる: max が min より前の datePicker・calendar、maxRows が minRows より小さい textField。
// - 値が入力に合わない: state の初めの値・setState で書く決まった値が、picker の選択肢に無い・slider の範囲の外・日付でない・真偽でない。
//   文言の空文字は picker の「まだ選んでいない」の書き方なので見ない。同じ state に書く入力が 2 つ以上あれば、どれにも合わない値だけ。
//
// 式で書いたものは決められないので見ない。React に触れない。

import { valueAt } from "./array-functions.ts";
import { canonicalJson } from "./canonical-json.ts";
import { pickerOptionValues } from "./explore-inputs.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { walkDocument } from "./release-types.ts";
import { parseStatePath } from "./screen-doc.ts";
import { day } from "./screen-test-dates.ts";
import { sliderTrack } from "./slider-stops.ts";

export interface InputIssue {
  path: string;
  message: string;
}

/** 中のどこかに式があるか。 */
function dynamic(value: Json | undefined): boolean {
  if (typeof value === "string") return value.includes("${");
  if (Array.isArray(value)) return value.some(dynamic);
  return isObject(value) && Object.values(value).some((child) => dynamic(child as Json));
}

const missing = (value: Json | undefined): value is null | undefined => value === undefined || value === null;

/** 部品 1 つの範囲・選択肢の誤り。 */
function rangeProblem(type: string, props: JsonObject): [key: string, message: string] | null {
  const { min, max } = props;
  switch (type) {
    case "slider": {
      if (dynamic(min) || dynamic(max)) return null;
      const track = sliderTrack(props);
      if (track.max > track.min) return null;
      const byDefault = missing(max) ? "（max を書かないと 1）" : missing(min) ? "（min を書かないと 0）" : "";
      return [missing(max) ? "min" : "max", `slider の max が min 以下なので、いつも動かせない${byDefault}`];
    }
    case "datePicker":
    case "calendar": {
      const [first, last] = [day(min), day(max)];
      return first !== null && last !== null && last < first ? ["max", `${type} の max（${last}）が min（${first}）より前なので、max は使われない`] : null;
    }
    case "textField": {
      const { minRows, maxRows } = props;
      return typeof minRows === "number" && typeof maxRows === "number" && maxRows < minRows ? ["maxRows", `textField の maxRows（${maxRows}）が minRows（${minRows}）より小さいので、使われない`] : null;
    }
    case "picker":
      return Array.isArray(props.options) && props.options.length === 0 ? ["options", "picker の選択肢が 1 つも無いので、何も選べない"] : null;
    default:
      return null;
  }
}

/** 部品 type に決まった値 value を渡したときの誤り。合う・決められないなら null。 */
function valueProblem(type: string, props: JsonObject, value: Json): string | null {
  if (value === null) return null;
  const text = canonicalJson(value);
  switch (type) {
    case "picker":
      if (value === "" || !Array.isArray(props.options) || props.options.length === 0 || dynamic(props.options)) return null;
      return pickerOptionValues(props).some((option) => canonicalJson(option) === text) ? null : `picker の選択肢に無いので、何も選ばれていない表示になる（文字と数は区別する）`;
    case "slider": {
      if (dynamic(props.min) || dynamic(props.max) || dynamic(props.range)) return null;
      const { min, max } = sliderTrack(props);
      const inside = (n: Json | undefined) => typeof n === "number" && n >= min && n <= max;
      if (props.range === true) return Array.isArray(value) && value.length === 2 && value.every(inside) ? null : `slider の範囲（${min}〜${max} の数 2 つの配列）に合わない`;
      return inside(value) ? null : `slider の範囲（${min}〜${max} の数）に合わない`;
    }
    case "datePicker":
      return day(value) === null ? "datePicker の日付（YYYY-MM-DD）として読めないので、選んでいない表示になる（まだ選んでいないなら null）" : null;
    case "calendar":
      if (dynamic(props.range)) return null;
      if (props.range === true) {
        return isObject(value) && Object.hasOwn(value, "start") && day(value.start as Json) !== null ? null : "calendar の期間（{\"start\", \"end\"} の日付）として読めないので、選んでいない表示になる（まだ選んでいないなら null）";
      }
      return day(value) === null ? "calendar の日付（YYYY-MM-DD）として読めないので、選んでいない表示になる（まだ選んでいないなら null）" : null;
    case "toggle":
      return typeof value === "boolean" ? null : "toggle の真偽の値でないので、オフの表示になる";
    default:
      return null;
  }
}

/** 値の合う・合わないを見る部品。ほかの部品（textField など）は、どの値も受けるとみなす。 */
const VALUED: ReadonlySet<string> = new Set(["picker", "slider", "datePicker", "calendar", "toggle"]);

const pointer = (path: readonly string[]) => path.map((key) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");

/** 画面ドキュメント（か部品の束）の中の、範囲・選択肢・はじめの値の食い違いを返す。 */
export function checkInputs(document: Json): InputIssue[] {
  const issues: InputIssue[] = [];
  /** 書き先（パスの JSON）→ その state を持つ入力。 */
  const inputs = new Map<string, { path: string[]; users: Array<[type: string, props: JsonObject]> }>();
  const writes: Array<{ at: string; key: string; value: Json }> = [];
  walkDocument(document, {
    node: (node, at) => {
      const type = node.type as string;
      const props = isObject(node.props) ? node.props : {};
      const range = rangeProblem(type, props);
      if (range !== null) issues.push({ path: `${at}/props/${range[0]}`, message: range[1] });
      if (typeof props.bind !== "string" || dynamic(props.bind)) return;
      const path = parseStatePath(props.bind);
      if (path === null) return;
      const key = JSON.stringify(path);
      const entry = inputs.get(key) ?? { path, users: [] };
      entry.users.push([type, props]);
      inputs.set(key, entry);
    },
    action: (action, at) => {
      if (action.type !== "setState" || typeof action.path !== "string" || dynamic(action.path) || action.value === undefined || dynamic(action.value)) return;
      const path = parseStatePath(action.path);
      if (path !== null) writes.push({ at: `${at}/value`, key: JSON.stringify(path), value: action.value });
    },
  });

  /** どの入力にも合わない値なら、最初の入力の誤り。 */
  const rejected = (users: ReadonlyArray<[string, JsonObject]>, value: Json): string | null => {
    if (users.some(([type]) => !VALUED.has(type))) return null;
    const problems = users.map(([type, props]) => valueProblem(type, props, value));
    return problems.every((p) => p !== null) ? (problems[0] ?? null) : null;
  };
  const state = isObject(document) ? document.state : undefined;
  for (const { path, users } of inputs.values()) {
    const initial = state === undefined ? undefined : valueAt(state, path);
    const problem = initial === undefined ? null : rejected(users, initial);
    if (problem !== null) issues.push({ path: `/state${pointer(path)}`, message: `state の初めの値 ${canonicalJson(initial as Json)} は、${problem}` });
  }
  for (const { at, key, value } of writes) {
    const problem = rejected(inputs.get(key)?.users ?? [], value);
    if (problem !== null) issues.push({ path: at, message: `setState で書く ${canonicalJson(value)} は、${problem}` });
  }
  return issues;
}
