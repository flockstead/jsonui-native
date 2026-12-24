// アクション列を実行する。両実装の SduiActionRunner と同じ決まり（仕様 9 節・共有の表 schema/samples/actions）。
// - 列は順に実行し、前のアクションの完了を待ってから次に進む。失敗したらそこで止まり、finally は成功しても失敗しても実行する。
// - パラメータの `${}` は、そのアクションを実行する直前に評価する（前のアクションの書き込みが見える）。
// - アプリに渡すもの（navigate・custom・toast など）は、評価した中身を AppAction にして handler に渡す。
// 画面のテストの実行器が使う。取り消し・連打の扱い（concurrency・debounceMs）は持たない。React に触れない。

import { pathIndex, valueAt } from "./array-functions.ts";
import { canonicalJson, canonicalNumber } from "./canonical-json.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { existingKey } from "./json-keys.ts";
import { embedText, resolveReporting, type EvaluationNote, type Scope } from "./sample.ts";
import type { Action, ActionList, Issue } from "./action-parse.ts";

export type RunOutcome = "completed" | "failed";

/** アプリの返事。handled は値を返して成功、failed は失敗（message・data）、notHandled は処理しなかった。 */
export type ActionResult = { handled: Json } | { failed: string; data?: Json } | "notHandled";

/**
 * アプリに渡すアクション（評価し終えた中身）。type に、両実装の共有の表の calls と同じ中身を足したもの
 * （navigate は route・params・presentation（sheet なら detents、onResult があればその数）、custom は name・params など）。
 */
export type AppAction = { type: string } & JsonObject;

/** ハンドラに渡した navigate → その onResult（評価していない列）。画面のテストが、返した結果で onResult を走らせるのに使う。 */
const ON_RESULT = new WeakMap<AppAction, ActionList>();

/** ハンドラに渡った navigate の onResult（空なら undefined）。 */
export function onResultOf(action: AppAction): ActionList | undefined {
  return ON_RESULT.get(action);
}

/** 取得の失敗（request の onFailure の result.error になる）。 */
export class FetchError extends Error {
  readonly data: Json;
  constructor(message: string, data: Json = null) {
    super(message);
    this.data = data;
  }
}

export interface RunnerOptions {
  /** 今の state。 */
  getState: () => Json;
  /** state を置き換える（setState が書いた後の state 全体）。 */
  setState: (state: Json) => void;
  /** 式から読める state 以外の名前（data・env）。 */
  scope?: () => Scope;
  /** `call` で呼べる名前付きアクション（ドキュメントの actions）。 */
  actions?: Readonly<Record<string, ActionList>>;
  handler?: (action: AppAction) => Promise<ActionResult> | ActionResult;
  /** request の取得。投げた FetchError は onFailure に渡す。 */
  fetch?: (request: Json) => Promise<Json> | Json;
  functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  strings?: (key: string) => string | null;
  report?: (issue: Issue) => void;
  reload?: (source: string) => Promise<ActionResult> | ActionResult;
  loadMore?: (source: string) => Promise<ActionResult> | ActionResult;
  scroll?: (request: { target: string; to?: "top" | "bottom"; key?: string; align?: "center"; animated: boolean }) => Promise<ActionResult> | ActionResult;
  focus?: (id: string | null) => Promise<boolean> | boolean;
  swipe?: (target: string, direction: "left" | "right") => Promise<ActionResult> | ActionResult;
  /** 式の評価が黙って null にしたものを受け取る先（画面の状態をたどる検査だけが付ける）。 */
  probe?: (note: EvaluationNote) => void;
}

/** `call` の入れ子の上限・1 回の実行のアクションの数の上限・setState のパスの区切りの数の上限（仕様 9 節）。 */
export const MAX_CALL_DEPTH = 32;
export const MAX_ACTIONS = 1000;
export const MAX_STATE_PATH_SEGMENTS = 256;

/** setState が書いた後の state の上限（仕様 9 節。両実装の SduiStateLimits）。 */
const MAX_STATE_DEPTH = 512;
const MAX_STATE_VALUES = 100_000;
const MAX_STATE_STRING_LENGTH = 1_000_000;

type Size = { depth: number; values: number; length: number };

/** 値の大きさ。上限を超えていれば null。 */
function measure(value: Json): Size | null {
  let depth = 0;
  let values = 0;
  let length = 0;
  const walk = (v: Json, enclosing: number): boolean => {
    values++;
    if (values > MAX_STATE_VALUES) return false;
    if (typeof v === "string") {
      length += v.length;
      return length <= MAX_STATE_STRING_LENGTH;
    }
    if (Array.isArray(v) || isObject(v)) {
      if (enclosing + 1 > MAX_STATE_DEPTH) return false;
      depth = Math.max(depth, enclosing + 1);
      for (const child of Array.isArray(v) ? v : Object.values(v)) if (!walk(child, enclosing + 1)) return false;
    }
    return true;
  };
  return walk(value, 0) ? { depth, values, length } : null;
}

/** すでに上限を超えた state で、その書き込み（片付け）を通してよいか。 */
function allowsShrinking(next: Json, old: Json | undefined): boolean {
  if (old === undefined) return false;
  const n = measure(next);
  if (n === null) return false;
  const o = measure(old);
  return o === null || (n.depth <= o.depth && n.values <= o.values && n.length <= o.length);
}

/**
 * パスに書いた新しい値。途中が無い・null ならオブジェクトを作る。配列は範囲内の添字だけ。書けなければ投げる。
 * 正規等価なキーがすでにあれば、その綴りに書く（仕様 7 節。読み出しは完全一致のまま）。
 */
export function setting(value: Json, path: readonly string[], newValue: Json, at = 0): Json {
  if (at === path.length) return newValue;
  const segment = path[at] as string;
  if (isObject(value)) {
    const out: JsonObject = { ...value };
    const key = existingKey(value, segment) ?? segment;
    Object.defineProperty(out, key, { value: setting(Object.hasOwn(value, key) ? (value[key] as Json) : null, path, newValue, at + 1), enumerable: true, writable: true, configurable: true });
    return out;
  }
  if (value === null) {
    const out: JsonObject = {};
    Object.defineProperty(out, segment, { value: setting(null, path, newValue, at + 1), enumerable: true, writable: true, configurable: true });
    return out;
  }
  if (Array.isArray(value)) {
    const i = pathIndex(segment);
    if (i === null || i >= value.length) throw new PathError("index out of range");
    const out = [...value];
    out[i] = setting(value[i] as Json, path, newValue, at + 1);
    return out;
  }
  throw new PathError("not a container");
}

class PathError extends Error {}

/** scrollTo の key（文字列か有限な数）。 */
const scrollKey = (v: Json): string | null => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? canonicalNumber(v) : null);

type Budget = { count: number; exhausted: boolean };

export class ActionRunner {
  private readonly options: RunnerOptions;

  constructor(options: RunnerOptions) {
    this.options = options;
  }

  /** 列を実行する。location は報告に使う列の場所、locals は外側の一時スコープ（item・index など）。 */
  run(list: ActionList, location: string, locals: Readonly<Record<string, Json>> = {}): Promise<RunOutcome> {
    return this.execute(list, location, locals, 0, { count: 0, exhausted: false });
  }

  private async execute(list: ActionList, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    let outcome = await this.steps(list.steps, location, locals, depth, budget);
    if (list.finally.length > 0) {
      const after = await this.steps(list.finally, location, locals, depth, budget);
      if (after !== "completed") outcome = after;
    }
    return outcome;
  }

  private async steps(steps: ActionList["steps"], base: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    for (const { action, at } of steps) {
      if (budget.exhausted) return "failed";
      const location = base + at;
      budget.count++;
      if (budget.count > MAX_ACTIONS) {
        budget.exhausted = true;
        this.issue("actionLimit", location);
        return "failed";
      }
      const outcome = await this.perform(action, location, locals, depth, budget);
      if (outcome !== "completed") return outcome;
    }
    return "completed";
  }

  private issue(code: string, location: string): void {
    this.options.report?.({ code, location });
  }

  /** 値の `${}` を評価する（報告は場所付きで出す）。reported は報告が出たかを返す受け口。 */
  private evaluate(value: Json, location: string, locals: Readonly<Record<string, Json>>, reported?: { any: boolean }): Json {
    const scope: Record<string, Json> = { ...(this.options.scope?.() ?? {}), state: this.options.getState() };
    for (const [k, v] of Object.entries(locals)) scope[k] = v;
    const context = {
      ...(this.options.functions === undefined ? {} : { functions: this.options.functions }),
      ...(this.options.probe === undefined ? {} : { probe: this.options.probe }),
      strings: this.options.strings ?? (() => null),
    };
    return resolveReporting(value, scope, context, location, (code, at) => {
      if (reported !== undefined) reported.any = true;
      this.issue(code, at);
    });
  }

  private async perform(action: Action, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    const ev = (value: Json, key: string) => this.evaluate(value, `${location}.${key}`, locals);
    switch (action.type) {
      case "setState":
        return this.setState(action, location, locals);
      case "reload":
      case "loadMore": {
        const call = this.options[action.type];
        if (call === undefined) {
          this.issue("actionNotHandled", location);
          return "completed";
        }
        return this.callApp(location, () => call(action.source));
      }
      case "request":
        return this.request(action, location, locals, depth, budget);
      case "if":
        return truthy(ev(action.condition, "condition"))
          ? this.execute(action.then, `${location}.then`, locals, depth, budget)
          : this.execute(action.else, `${location}.else`, locals, depth, budget);
      case "call": {
        const target = this.options.actions?.[action.name];
        if (target === undefined || !Object.hasOwn(this.options.actions ?? {}, action.name)) {
          this.issue("unknownAction", location);
          return "completed";
        }
        if (depth >= MAX_CALL_DEPTH) {
          this.issue("actionLimit", location);
          return "failed";
        }
        const args = this.evaluate(action.args, `${location}.args`, locals);
        return this.execute(target, `actions.${action.name}`, { args }, depth + 1, budget);
      }
      case "navigate": {
        // onResult は評価しない（開いた画面が値を返したときに実行する。仕様 1.5 節）。
        const out: AppAction = { type: "navigate", route: ev(action.route, "route"), params: ev(action.params, "params"), presentation: action.presentation };
        if (action.detents !== null) out.detents = action.detents;
        if (action.transition !== "standard") out.transition = action.transition;
        if (action.onResult.steps.length > 0) out.onResult = action.onResult.steps.length;
        if (action.onResult.steps.length > 0 || action.onResult.finally.length > 0) ON_RESULT.set(out, action.onResult);
        return this.delegate(out, location);
      }
      case "openURL":
        return this.delegate({ type: "openURL", url: ev(action.url, "url") }, location);
      case "back":
        return this.delegate(action.result === undefined ? { type: "back" } : { type: "back", result: ev(action.result, "result") }, location);
      case "focus":
        return this.focus(action.id, location, locals);
      case "track":
        return this.delegate({ type: "track", name: ev(action.name, "name"), params: ev(action.params, "params") }, location);
      case "alert":
        return this.alert(action, location, locals, depth, budget);
      case "toast":
        return this.delegate({ type: "toast", message: ev(action.message, "message") }, location);
      case "share": {
        const text = ev(action.text, "text");
        const url = ev(action.url, "url");
        // 出すものが何も無ければ失敗（空の共有シートを出さない）。
        if (embedText(text) === "" && embedText(url) === "") {
          this.issue("actionFailed", location);
          return "failed";
        }
        return this.delegate({ type: "share", text, url }, location);
      }
      case "copy":
        return this.delegate({ type: "copy", text: ev(action.text, "text") }, location);
      case "haptic":
        return this.delegate({ type: "haptic", style: action.style }, location);
      case "openSettings":
      case "requestReview":
        return this.delegate({ type: action.type }, location);
      case "scrollTo":
        return this.scrollTo(action, location, locals);
      case "swipeCard": {
        const swipe = this.options.swipe;
        if (swipe === undefined) {
          this.issue("actionNotHandled", location);
          return "completed";
        }
        return this.screenCall(location, () => swipe(action.target, action.direction));
      }
      case "custom":
        return this.custom(action, location, locals, depth, budget);
      case "unknown": {
        // 未知のアクションのパラメータは type 以外のキーそのものなので、場所はアクションの直下。
        const params = this.evaluate(action.params, location, locals);
        return this.delegate({ ...(isObject(params) ? params : {}), type: action.name }, location);
      }
    }
  }

  private setState(action: Extract<Action, { type: "setState" }>, location: string, locals: Readonly<Record<string, Json>>): RunOutcome {
    let path: string[] | null;
    if ("fixed" in action.path) path = action.path.fixed;
    else {
      const reported = { any: false };
      const v = this.evaluate(action.path.template, `${location}.path`, locals, reported);
      const text = Array.isArray(v) || isObject(v) ? null : embedText(v);
      const parts = text?.split(".") ?? null;
      path = reported.any || parts === null || parts.some((p) => p === "") ? null : parts;
      if (path === null) {
        this.issue("actionFailed", location);
        return "failed";
      }
    }
    if (path.length > MAX_STATE_PATH_SEGMENTS) {
      this.issue("actionFailed", location);
      return "failed";
    }
    const value = this.evaluate(action.value, `${location}.value`, locals);
    const current = this.options.getState();
    let next: Json;
    try {
      next = setting(current, path, value);
    } catch (error) {
      if (!(error instanceof PathError)) throw error;
      this.issue("actionFailed", location);
      return "failed";
    }
    // 書いた後の state が上限を超えるなら書かない。すでに超えた state では、小さくする書き込みだけ通す。
    if (measure(next) === null && (measure(current) !== null || !allowsShrinking(value, valueAt(current, path)))) {
      this.issue("actionFailed", location);
      return "failed";
    }
    this.options.setState(next);
    return "completed";
  }

  /** 失敗の onFailure を result.error（message・data）を見えるようにして実行し、結果によらず失敗にする。 */
  private async onFailure(list: ActionList, message: string, data: Json, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    await this.execute(list, `${location}.onFailure`, { ...locals, result: { error: { message, data } } }, depth, budget);
    return "failed";
  }

  private async request(action: Extract<Action, { type: "request" }>, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    const resolved = this.evaluate(action.request, `${location}.request`, locals);
    const fetch = this.options.fetch;
    if (fetch === undefined) {
      this.issue("actionNotHandled", location);
      return "failed";
    }
    let value: Json;
    try {
      value = await fetch(resolved);
    } catch (error) {
      // FetchError はアクション列の通常の失敗なので報告しない。ほかは固定の文言にして報告する。
      if (error instanceof FetchError) return this.onFailure(action.onFailure, error.message, error.data, location, locals, depth, budget);
      this.issue("actionFailed", location);
      return this.onFailure(action.onFailure, "request failed", null, location, locals, depth, budget);
    }
    return this.execute(action.onSuccess, `${location}.onSuccess`, { ...locals, result: value }, depth, budget);
  }

  private async custom(action: Extract<Action, { type: "custom" }>, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    const resolved: AppAction = { type: "custom", name: action.name, params: this.evaluate(action.params, `${location}.params`, locals) };
    let answer: ActionResult = "notHandled";
    const outcome = await this.callApp(location, async () => {
      answer = (await this.options.handler?.(resolved)) ?? "notHandled";
      return answer;
    });
    const reply = answer as ActionResult;
    if (reply !== "notHandled" && "handled" in reply) return this.execute(action.onSuccess, `${location}.onSuccess`, { ...locals, result: reply.handled }, depth, budget);
    if (reply !== "notHandled" && "failed" in reply) return this.onFailure(action.onFailure, reply.failed, reply.data ?? null, location, locals, depth, budget);
    return outcome;
  }

  private async alert(action: Extract<Action, { type: "alert" }>, location: string, locals: Readonly<Record<string, Json>>, depth: number, budget: Budget): Promise<RunOutcome> {
    const resolved: AppAction = {
      type: "alert",
      title: this.evaluate(action.title, `${location}.title`, locals),
      message: this.evaluate(action.message, `${location}.message`, locals),
      buttons: action.buttons.map((b, i) => ({ label: this.evaluate(b.label, `${location}.buttons.${i}.label`, locals), role: b.role })),
    };
    if (action.style !== "alert") resolved.style = action.style;
    let answer: Json = null;
    const outcome = await this.callApp(location, async () => {
      const reply = (await this.options.handler?.(resolved)) ?? "notHandled";
      if (reply !== "notHandled" && "handled" in reply) answer = reply.handled;
      return reply;
    });
    // 失敗・処理しなかった（報告済み）・ボタンを選ばずに閉じた。
    if (outcome !== "completed" || answer === null) return outcome;
    const n = answer as Json;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= action.buttons.length) {
      this.issue("actionFailed", location);
      return "failed";
    }
    return this.execute((action.buttons[n] as { onTap: ActionList }).onTap, `${location}.buttons.${n}.onTap`, locals, depth, budget);
  }

  /** 指す先が無いときは報告して続ける（失敗にしない。仕様 9 節）。 */
  private async scrollTo(action: Extract<Action, { type: "scrollTo" }>, location: string, locals: Readonly<Record<string, Json>>): Promise<RunOutcome> {
    let key: string | undefined;
    if (typeof action.to === "object") {
      const k = scrollKey(this.evaluate(action.to.key, `${location}.key`, locals));
      if (k === null) {
        this.issue("actionNotHandled", location);
        return "completed";
      }
      key = k;
    }
    const scroll = this.options.scroll;
    if (scroll === undefined) {
      this.issue("actionNotHandled", location);
      return "completed";
    }
    const request = key === undefined ? { target: action.target, to: action.to as "top" | "bottom", animated: action.animated } : { target: action.target, key, ...(typeof action.to === "object" && action.to.align !== undefined ? { align: action.to.align } : {}), animated: action.animated };
    return this.screenCall(location, () => scroll(request));
  }

  /** 画面が受け持つもの（scrollTo・swipeCard）。処理しなければ報告して続ける。 */
  private async screenCall(location: string, body: () => Promise<ActionResult> | ActionResult): Promise<RunOutcome> {
    return this.callApp(location, body);
  }

  /** focus の id は空でない文字列か null。式の誤りで null になったときはフォーカスを外さない（失敗）。 */
  private async focus(id: Json, location: string, locals: Readonly<Record<string, Json>>): Promise<RunOutcome> {
    const reported = { any: false };
    const target = this.evaluate(id, `${location}.id`, locals, reported);
    if (reported.any || !(target === null || (typeof target === "string" && target !== ""))) {
      this.issue("actionFailed", location);
      return "failed";
    }
    const focus = this.options.focus;
    if (focus === undefined) {
      this.issue("actionNotHandled", location);
      return "completed";
    }
    let moved: boolean;
    try {
      moved = await focus(target);
    } catch {
      this.issue("actionFailed", location);
      return "failed";
    }
    if (!moved) {
      this.issue("actionFailed", location);
      return "failed";
    }
    return "completed";
  }

  private delegate(action: AppAction, location: string): Promise<RunOutcome> {
    return this.callApp(location, async () => (await this.options.handler?.(action)) ?? "notHandled");
  }

  /** アプリの処理を呼んで、返事を結果にする。failed は報告しない（アプリが知っている失敗）。投げたら actionFailed。 */
  private async callApp(location: string, body: () => Promise<ActionResult> | ActionResult): Promise<RunOutcome> {
    let result: ActionResult;
    try {
      // 型の外の undefined・null も「処理しなかった」として受ける（落とさない）。
      result = (await body()) ?? "notHandled";
    } catch {
      this.issue("actionFailed", location);
      return "failed";
    }
    if (result === "notHandled") {
      this.issue("actionNotHandled", location);
      return "completed";
    }
    return "handled" in result ? "completed" : "failed";
  }
}

const truthy = (v: Json) => v !== null && v !== false;

/** 表・テストに書く形（`type {中身の正規化した JSON}`）。 */
export function describeAppAction(action: AppAction): string {
  const { type, ...rest } = action;
  return `${type} ${canonicalJson(rest as Json)}`;
}
