// アクション（onTap などに書くもの）を読む。両実装の SduiAction.parse・SduiActionList.parse と同じ決まりで、
// 不正なものは invalidAction を報告して読み飛ばす。値の中の `${}` はここでは評価しない（実行するときに評価する）。
// 画面のテストの実行器が使う。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { parsePath } from "./array-functions.ts";

/** 報告（両実装の SduiIssue と同じ code と場所）。 */
export interface Issue {
  code: string;
  location: string;
}

export type AlertButton = { label: Json; role: "default" | "cancel" | "destructive"; onTap: ActionList };

/** `setState` の書き先。`${}` を含めば実行のときに決める。 */
export type StatePath = { fixed: string[] } | { template: string };

export type Action =
  | { type: "setState"; path: StatePath; value: Json }
  | { type: "reload"; source: string }
  | { type: "loadMore"; source: string }
  | { type: "request"; request: Json; onSuccess: ActionList; onFailure: ActionList }
  | { type: "navigate"; route: Json; params: Json; presentation: string; detents: string[] | null; transition: string; onResult: ActionList }
  | { type: "openURL"; url: Json }
  | { type: "back"; result: Json | undefined }
  | { type: "track"; name: Json; params: Json }
  | { type: "call"; name: string; args: Json }
  | { type: "if"; condition: Json; then: ActionList; else: ActionList }
  | { type: "alert"; title: Json; message: Json; buttons: AlertButton[]; style: "alert" | "actionSheet" }
  | { type: "toast"; message: Json }
  | { type: "share"; text: Json; url: Json }
  | { type: "copy"; text: Json }
  | { type: "haptic"; style: string }
  | { type: "openSettings" }
  | { type: "requestReview" }
  | { type: "scrollTo"; target: string; to: "top" | "bottom" | { key: Json; align?: "center" }; animated: boolean }
  | { type: "swipeCard"; target: string; direction: "left" | "right" }
  | { type: "focus"; id: Json }
  | { type: "custom"; name: string; params: Json; onSuccess: ActionList; onFailure: ActionList }
  | { type: "unknown"; name: string; params: JsonObject };

/** 順に実行する列と、成功しても失敗しても最後に実行する列。at は列の場所からの相対の場所（`.0`・`.do.1`・空文字）。 */
export interface ActionList {
  steps: Array<{ action: Action; at: string }>;
  finally: Array<{ action: Action; at: string }>;
}

export const EMPTY_LIST: ActionList = { steps: [], finally: [] };

export const isEmptyList = (list: ActionList): boolean => list.steps.length === 0 && list.finally.length === 0;

const HAPTIC = ["light", "medium", "success", "warning", "error"];
const DETENTS = ["medium", "large"];
const TRANSITIONS = ["standard", "none", "fade"];
const MAX_DEBOUNCE_MS = 600_000;

const str = (v: Json | undefined): string | null => (typeof v === "string" ? v : null);
const has = (f: JsonObject, key: string): boolean => Object.hasOwn(f, key);
const get = (f: JsonObject, key: string): Json | undefined => (has(f, key) ? (f[key] as Json) : undefined);
/** キーがあり null でない値。 */
const present = (f: JsonObject, key: string): Json | undefined => {
  const v = get(f, key);
  return v === null ? undefined : v;
};

/** アクション 1 つを読む。不正なものは報告して null。 */
export function parseAction(value: Json, location: string, issues: Issue[]): Action | null {
  const invalid = (at = location): null => {
    issues.push({ code: "invalidAction", location: at });
    return null;
  };
  if (!isObject(value)) return invalid();
  const f = value;
  const type = str(get(f, "type"));
  if (type === null) return invalid();
  const params = has(f, "params") ? (f.params as Json) : {};
  const list = (key: string) => parseActionList(get(f, key), `${location}.${key}`, issues);
  switch (type) {
    case "setState": {
      const raw = str(get(f, "path"));
      if (raw === null) return invalid();
      if (raw.includes("${")) return { type, path: { template: raw }, value: get(f, "value") ?? null };
      const path = parsePath(raw);
      return path === null ? invalid() : { type, path: { fixed: path }, value: get(f, "value") ?? null };
    }
    case "reload":
    case "loadMore": {
      const source = str(get(f, "source"));
      return source === null || source === "" ? invalid() : { type, source };
    }
    case "request": {
      const request = present(f, "request");
      if (request === undefined) return invalid();
      return { type, request, onSuccess: list("onSuccess"), onFailure: list("onFailure") };
    }
    case "navigate":
      return parseNavigate(f, params, location, issues);
    case "openURL": {
      const url = present(f, "url");
      return url === undefined ? invalid() : { type, url };
    }
    case "back":
      return { type, result: get(f, "result") };
    case "track": {
      const name = present(f, "name");
      return name === undefined ? invalid() : { type, name, params };
    }
    case "call": {
      const name = str(get(f, "name"));
      return name === null || name === "" ? invalid() : { type, name, args: has(f, "args") ? (f.args as Json) : {} };
    }
    case "if": {
      if (!has(f, "condition")) return invalid();
      return { type, condition: f.condition as Json, then: list("then"), else: list("else") };
    }
    case "alert":
      return parseAlert(f, location, issues);
    case "toast": {
      const message = present(f, "message");
      return message === undefined ? invalid() : { type, message };
    }
    case "focus":
      // null は「フォーカスを外す」なので書ける。キーが無いのは書き忘れ。
      return has(f, "id") ? { type, id: f.id as Json } : invalid();
    case "share": {
      const text = get(f, "text") ?? null;
      const url = get(f, "url") ?? null;
      return text === null && url === null ? invalid() : { type, text, url };
    }
    case "copy": {
      const text = present(f, "text");
      return text === undefined ? invalid() : { type, text };
    }
    case "haptic": {
      const style = get(f, "style") ?? null;
      if (style === null) return { type, style: "medium" };
      if (typeof style === "string" && HAPTIC.includes(style)) return { type, style };
      issues.push({ code: "invalidAction", location: `${location}.style` });
      return { type, style: "medium" };
    }
    case "openSettings":
    case "requestReview":
      return { type };
    case "scrollTo":
      return parseScrollTo(f, invalid);
    case "swipeCard": {
      const target = str(get(f, "target"));
      if (target === null || target === "") return invalid();
      const direction = get(f, "direction");
      return direction === "left" || direction === "right" ? { type, target, direction } : invalid();
    }
    case "custom": {
      const name = str(get(f, "name"));
      if (name === null || name === "") return invalid();
      return { type, name, params, onSuccess: list("onSuccess"), onFailure: list("onFailure") };
    }
    default: {
      // 未知のアクションは、type 以外のキーをそのまま渡す。
      const rest: JsonObject = {};
      for (const [k, v] of Object.entries(f)) if (k !== "type") Object.defineProperty(rest, k, { value: v, enumerable: true, writable: true, configurable: true });
      return { type: "unknown", name: type, params: rest };
    }
  }
}

function parseNavigate(f: JsonObject, params: Json, location: string, issues: Issue[]): Action | null {
  const route = present(f, "route");
  if (route === undefined) {
    issues.push({ code: "invalidAction", location });
    return null;
  }
  const p = get(f, "presentation") ?? null;
  const presentation = p === null ? "push" : p;
  if (typeof presentation !== "string" || !["push", "modal", "sheet", "root"].includes(presentation)) {
    issues.push({ code: "invalidAction", location });
    return null;
  }
  // detents は sheet のときだけ読む。
  let detents: string[] | null = null;
  if (presentation === "sheet") {
    const raw = get(f, "detents") ?? null;
    let read: string[] = [];
    if (raw !== null) {
      if (!Array.isArray(raw)) issues.push({ code: "invalidAction", location: `${location}.detents` });
      else
        raw.forEach((item, i) => {
          if (typeof item === "string" && DETENTS.includes(item)) read.push(item);
          else issues.push({ code: "invalidAction", location: `${location}.detents.${i}` });
        });
    }
    read = DETENTS.filter((d) => read.includes(d));
    detents = read.length === 0 ? [...DETENTS] : read;
  }
  // transition は push・modal のときだけ読む。知らない値は報告して standard（navigate は読む）。
  let transition = "standard";
  if (presentation === "push" || presentation === "modal") {
    const raw = get(f, "transition") ?? null;
    if (raw !== null) {
      if (typeof raw === "string" && TRANSITIONS.includes(raw)) transition = raw;
      else issues.push({ code: "invalidAction", location: `${location}.transition` });
    }
  }
  const onResult = parseActionList(get(f, "onResult"), `${location}.onResult`, issues);
  // root は履歴を入れ替えるので onResult は走らない（読んで捨てる）。
  if (presentation === "root" && !isEmptyList(onResult)) {
    issues.push({ code: "invalidAction", location: `${location}.onResult` });
    return { type: "navigate", route, params, presentation, detents, transition, onResult: EMPTY_LIST };
  }
  return { type: "navigate", route, params, presentation, detents, transition, onResult };
}

function parseAlert(f: JsonObject, location: string, issues: Issue[]): Action | null {
  const invalid = (): null => {
    issues.push({ code: "invalidAction", location });
    return null;
  };
  const title = present(f, "title");
  if (title === undefined) return invalid();
  // ボタンの形を確かめ終えてから onTap を読む（読み飛ばす alert の onTap の誤りは報告しない）。
  const raw = get(f, "buttons") ?? null;
  const shapes: Array<{ b: JsonObject; label: Json; role: AlertButton["role"] }> = [];
  if (raw !== null) {
    if (!Array.isArray(raw)) return invalid();
    for (const item of raw) {
      if (!isObject(item)) return invalid();
      const label = present(item, "label");
      if (label === undefined) return invalid();
      const r = get(item, "role") ?? null;
      let role: AlertButton["role"] = "default";
      if (r !== null) {
        if (r !== "default" && r !== "cancel" && r !== "destructive") return invalid();
        role = r;
      }
      shapes.push({ b: item, label, role });
    }
    if (shapes.filter((s) => s.role === "cancel").length > 1) return invalid();
  }
  const buttons = shapes.map(({ b, label, role }, i) => ({ label, role, onTap: parseActionList(get(b, "onTap"), `${location}.buttons.${i}.onTap`, issues) }));
  const s = get(f, "style") ?? null;
  let style: "alert" | "actionSheet" = "alert";
  if (s !== null) {
    if (s === "alert" || s === "actionSheet") style = s;
    else issues.push({ code: "invalidAction", location: `${location}.style` });
  }
  return { type: "alert", title, message: get(f, "message") ?? null, buttons, style };
}

function parseScrollTo(f: JsonObject, invalid: () => null): Action | null {
  const target = str(get(f, "target"));
  if (target === null || target === "") return invalid();
  const to = get(f, "to") ?? null;
  const key = get(f, "key") ?? null;
  let destination: "top" | "bottom" | { key: Json; align?: "center" };
  const align = get(f, "align") ?? null;
  if (align !== null && align !== "start" && align !== "center") return invalid();
  if (to === null && key === null) return invalid();
  if (to === null) destination = align === "center" ? { key, align } : { key };
  else if (key !== null) return invalid();
  else if (to === "top" || to === "bottom") destination = to;
  else return invalid();
  const a = get(f, "animated") ?? null;
  if (a !== null && typeof a !== "boolean") return invalid();
  return { type: "scrollTo", target, to: destination, animated: a ?? true };
}

/** アクション 1 つ・配列・`{do, finally, concurrency, debounceMs}` のどれでも読む。 */
export function parseActionList(value: Json | undefined, location: string, issues: Issue[]): ActionList {
  if (value === undefined || value === null) return EMPTY_LIST;
  if (Array.isArray(value)) return { steps: parseSteps(value, location, location, issues, false), finally: [] };
  if (isObject(value)) {
    if (!has(value, "type") && (has(value, "do") || has(value, "finally"))) {
      const concurrency = get(value, "concurrency");
      if (concurrency !== undefined && concurrency !== "drop" && concurrency !== "replace") issues.push({ code: "invalidAction", location: `${location}.concurrency` });
      const debounce = get(value, "debounceMs");
      if (debounce !== undefined && !(typeof debounce === "number" && debounce >= 0 && Number.isInteger(debounce) && debounce <= MAX_DEBOUNCE_MS)) {
        issues.push({ code: "invalidAction", location: `${location}.debounceMs` });
      }
      return { steps: stepsValue(get(value, "do"), location, `${location}.do`, issues), finally: stepsValue(get(value, "finally"), location, `${location}.finally`, issues) };
    }
    return { steps: parseSteps([value], location, location, issues, true), finally: [] };
  }
  issues.push({ code: "invalidAction", location });
  return EMPTY_LIST;
}

function stepsValue(value: Json | undefined, base: string, location: string, issues: Issue[]): ActionList["steps"] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? parseSteps(value, base, location, issues, false) : parseSteps([value], base, location, issues, true);
}

function parseSteps(items: Json[], base: string, location: string, issues: Issue[], single: boolean): ActionList["steps"] {
  const out: ActionList["steps"] = [];
  items.forEach((item, i) => {
    const at = single ? location : `${location}.${i}`;
    const action = parseAction(item, at, issues);
    if (action !== null) out.push({ action, at: at.slice(base.length) });
  });
  return out;
}
