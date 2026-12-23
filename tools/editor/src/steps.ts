// 「タップしたとき」（onTap）のアクション列を、上から順に実行する手順の並びとして読み書きする。
// 右の「プロトタイプ」で、アプリの処理（custom。logout など）と画面の遷移を並べるのに使う。
// アクション列の形（仕様の 4 節）: アクション 1 つ・配列・{ do, finally, concurrency, debounceMs }。
// do の中だけを手順として扱い、finally などのほかのキーはそのまま残す。React に触れない（Node のテストで確かめる）。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";

/** 手順 1 つの種類。other はここでは変えない（詳細の JSON で直す）。 */
export type StepKind = "navigate" | "custom" | "back" | "other";

export interface Step {
  kind: StepKind;
  action: Json;
}

export function stepKind(action: Json): StepKind {
  if (!isObject(action)) return "other";
  return action.type === "navigate" || action.type === "custom" || action.type === "back" ? action.type : "other";
}

function asList(value: Json | undefined): Json[] | null {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  if (isObject(value) && typeof value.type === "string") return [value];
  return null;
}

/** 部品のイベント（onTap・onExpire など。ノードの直下のキー）の手順。読めない形（{ do } でもアクションでもない）なら null。 */
export function eventSteps(node: JsonObject, event: string): Step[] | null {
  const value = node[event];
  const direct = asList(value);
  const list = direct ?? (isObject(value) && !("type" in value) ? asList(value.do) : null);
  return list === null ? null : list.map((action) => ({ kind: stepKind(action), action }));
}

/** 部品の onTap の手順。onTap が読めない形（{ do } でもアクションでもない）なら null。 */
export function tapSteps(node: JsonObject): Step[] | null {
  return eventSteps(node, "onTap");
}

/**
 * 手順を書き戻した部品の写し。項目のあるメニューを持つ部品に手順を足すなら null。{ do, … } の形なら do だけを変える。
 * もとがアクション 1 つ（列でない）で手順が 1 つなら、1 つのまま書く（触っていない形を変えない）。
 * 手順が空になったら onTap を消す（{ do, … } の形で finally があれば do だけ消す。do も finally も無い形はスキーマに合わない）。
 * ただし箱でタップを付けた部品（button 以外の text・image・icon・枠）は、空の手順（[]）を残して押せるままにする
 * （タップを外すのは右の「中身」のスイッチ。box.ts）。
 * onTap が読めない形なら null。
 */
export function withTapSteps(node: JsonObject, actions: readonly Json[]): JsonObject | null {
  return withEventSteps(node, "onTap", actions);
}

/**
 * イベント [event] の手順を書き戻した部品の写し（決まりは withTapSteps と同じ）。空の手順を残すのは onTap だけで、
 * ほかのイベント（onExpire など）は空になったらキーを消す。
 */
export function withEventSteps(node: JsonObject, event: string, actions: readonly Json[]): JsonObject | null {
  if (eventSteps(node, event) === null) return null;
  // 項目のあるメニュー（menu）を持つ部品は、押すとメニューを開くので onTap は空に限る（スキーマ。#505）。
  if (event === "onTap" && actions.length > 0 && Array.isArray(node.menu) && node.menu.length > 0) return null;
  const value = node[event];
  const copy = copyObject(node);
  const keepsEmpty = event === "onTap" && KEEPS_EMPTY_TAP.has(String(node.type));
  const shaped = (before: Json | undefined): Json => (actions.length === 1 && isObject(before) && isObject(actions[0]) ? (actions[0] as Json) : [...actions]);
  if (isObject(value) && !("type" in value)) {
    const wrapper = copyObject(value);
    if (actions.length > 0) put(wrapper, "do", shaped(value.do));
    else if (wrapper.finally === undefined || wrapper.finally === null) {
      if (keepsEmpty) put(copy, event, []);
      else delete copy[event];
      return copy;
    } else delete wrapper.do;
    put(copy, event, wrapper);
    return copy;
  }
  if (actions.length === 0) {
    if (keepsEmpty) put(copy, event, []);
    else delete copy[event];
  } else put(copy, event, shaped(value));
  return copy;
}

/** 手順を全部外しても、空の onTap を残す部品（箱でタップを付けられるもの。button はそれだけで押せるので外す）。 */
const KEEPS_EMPTY_TAP: ReadonlySet<string> = new Set(["text", "image", "icon", "column", "row", "stack"]);

/** i 番目の手順を delta（-1 で前、1 で後ろ）だけ動かした列。端なら null。 */
export function moveStep(actions: readonly Json[], i: number, delta: -1 | 1): Json[] | null {
  const j = i + delta;
  if (i < 0 || i >= actions.length || j < 0 || j >= actions.length) return null;
  const next = [...actions];
  [next[i], next[j]] = [next[j] as Json, next[i] as Json];
  return next;
}

/** アプリの処理（custom）の手順。 */
export function customAction(name: string): JsonObject {
  return { type: "custom", name };
}

/** 画面の JSON の中に書かれた custom の名前（重ならず、出てきた順）。アプリの処理の名前の候補に使う。 */
export function customNames(documents: Iterable<Json | null>): string[] {
  const seen = new Set<string>();
  const visit = (value: Json, depth: number): void => {
    if (depth > 256) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (!isObject(value)) return;
    if (value.type === "custom" && typeof value.name === "string" && value.name.length > 0) seen.add(value.name);
    for (const key of Object.keys(value)) visit(value[key] as Json, depth + 1);
  };
  for (const document of documents) if (document !== null) visit(document, 0);
  return [...seen];
}
