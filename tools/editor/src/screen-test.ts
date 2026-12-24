// 画面ドキュメントのユニットテストの実行器（仕様 docs/spec/screen-tests.md）。両実装の SduiScreenTest と同じ書式・同じ判定で、
// 共有の表 schema/samples/screen-tests と見本のテスト tools/editor/screen-tests で一致を確かめる。
// 描かずに、state・data・env とアクションの実行器（action-run.ts）と式の評価（sample.ts）だけで「操作 → 状態・アクション・表示」を見る。
// アプリのハンドラ・取得は、テストの given に書いた返事を返す偽物に置き換える。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { existingKey } from "./json-keys.ts";
import { canonicalJson } from "./canonical-json.ts";
import { valueAt } from "./array-functions.ts";
import { embedText, resolveReporting, type Scope } from "./sample.ts";
import { MAX_ITEMS } from "./preview-repeat.ts";
import type { ActionList, Issue } from "./action-parse.ts";
import { ActionRunner, FetchError, onResultOf, setting, type ActionResult, type AppAction } from "./action-run.ts";
import { parseStatePath, type ScreenDocument, type ScreenNode } from "./screen-doc.ts";
import { screenTestInput, searchInput, type ScreenTestInput } from "./screen-test-inputs.ts";
import { screenTestReorder } from "./screen-test-reorder.ts";
import { isSilentEvent } from "./screen-test-events.ts";
import type { Result } from "./result.ts";

/** 1 つの失敗。step は手順の番号（テスト全体・given の誤りは -1）、check は確かめの名前か step、target は確かめた先。 */
export interface ScreenTestFailure {
  step: number;
  check: string;
  target: string;
  message: string;
}

export interface ScreenTestResult {
  name: string | null;
  failures: ScreenTestFailure[];
}

export interface ScreenTestOptions {
  functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  strings?: (key: string) => string | null;
}

const byUtf16 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sortedKeys = (o: JsonObject) => Object.keys(o).sort(byUtf16);
const define = (o: JsonObject, key: string, value: Json) => Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });
const strictlyEqual = (a: Json, b: Json) => canonicalJson(a) === canonicalJson(b);
const truthy = (v: Json) => v !== null && v !== false;

const TEST_KEYS = new Set(["name", "given", "steps"]);
/** 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。 */
const MAX_RESULTS_PER_STEP = 16;
const GIVEN_KEYS = new Set(["state", "data", "env", "actions", "fetch"]);
const STEP_KINDS = ["tap", "event", "input", "swipe", "menu", "swipeAction", "reorder", "data", "env", "expect"];
const EXPECT_KEYS = new Set(["state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues"]);
/** 文字として比べる props のキー。 */
const TEXT_KEYS = ["text", "title", "label"];
const SEARCH = "navigation.search";
/** 部品の使う側の `id` と中の `id` をつなぐ文字。 */
const SCOPE = "/";
const ASYNC_SLOTS = new Set(["content", "loading", "error"]);
/** `template` を繰り返す `row`・`column` か（tree.ts の repeatsTemplate の、読んだ画面のノード版）。 */
const repeats = (node: ScreenNode): boolean => (node.type === "row" || node.type === "column") && node.slots.some(([slot]) => slot === "template");

const COLLECTIONS = new Set(["list", "grid", "pager", "swipeCards"]);

/** async が描くスロット（両実装の SduiAsyncPhase.of と同じ。仕様 14.2 節）。 */
function asyncPhase(published: Json | undefined): "content" | "loading" | "error" {
  if (!isObject(published)) return "loading";
  const hasValue = published.value !== undefined && published.value !== null;
  switch (published.status) {
    case "success":
      return "content";
    case "idle":
    case "loading":
      return hasValue ? "content" : "loading";
    case "error":
      return hasValue ? "content" : "error";
    default:
      return "loading";
  }
}
const MAX_DEPTH = 512;
/**
 * 無い id [target] に近い id を 3 つまで、辞書の順に返す。近いのは、`/` の前の頭（部品を使う側の id）と同じもの、最後の区切りが同じもの、
 * 大文字小文字を問わずコードポイントで 2 つ以内の書き換えで同じになるもの。Kotlin・Swift の実行器と同じ。
 */
export function nearIds(target: string, ids: readonly string[]): string[] {
  const parts = target.split(SCOPE);
  const head = parts[0] ?? target;
  const last = parts[parts.length - 1] ?? target;
  const lower = [...target.toLowerCase()];
  return [...new Set(ids)]
    .filter((id) => id !== target && (id === head || id.split(SCOPE).pop() === last || editDistance([...id.toLowerCase()], lower) <= 2))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, 3);
}

/** コードポイントの並びの編集の距離（3 以上は 3 で打ち切る）。 */
function editDistance(a: readonly string[], b: readonly string[]): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length] ?? 3;
}

const INDEXED = /^(.*?)((?:\[(?:0|[1-9][0-9]*)\])+)$/s;
const MAX_INT = 2_147_483_647;

/** 画面の state に given.state を重ねる。オブジェクトどうしは入れ子まで重ね、ほか（null を含む）は置き換える。正規等価なキーはある方の綴りに。 */
function merge(base: Json | undefined, over: Json): Json {
  if (!isObject(base) || !isObject(over)) return over;
  const out: JsonObject = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const k = existingKey(out, key) ?? key;
    define(out, k, merge(out[k], value as Json));
  }
  return out;
}

function contains(actual: Json, want: Json): boolean {
  if (isObject(want) && isObject(actual)) return Object.entries(want).every(([k, v]) => contains(Object.hasOwn(actual, k) ? (actual[k] as Json) : null, v as Json));
  return strictlyEqual(actual, want);
}

type Given = { state: JsonObject; data: JsonObject; env: JsonObject; actions: JsonObject; fetch: Json[] };

function readGiven(value: Json | undefined, error: (message: string) => void): Given | null {
  if (value === undefined) return { state: {}, data: {}, env: {}, actions: {}, fetch: [] };
  if (!isObject(value)) {
    error("given はオブジェクトで書く");
    return null;
  }
  let ok = true;
  for (const key of sortedKeys(value)) {
    if (!GIVEN_KEYS.has(key)) {
      error(`given に知らないキー ${key}`);
      ok = false;
    }
  }
  const obj = (key: string): JsonObject => {
    if (!Object.hasOwn(value, key)) return {};
    const v = value[key];
    if (isObject(v)) return v;
    error(`given.${key} はオブジェクトで書く`);
    ok = false;
    return {};
  };
  const state = obj("state");
  const data = obj("data");
  const env = obj("env");
  const actions = obj("actions");
  let fetch: Json[] = [];
  if (Object.hasOwn(value, "fetch")) {
    if (Array.isArray(value.fetch)) fetch = value.fetch;
    else {
      error("given.fetch は配列で書く");
      ok = false;
    }
  }
  return ok ? { state, data, env, actions, fetch } : null;
}

// ---- ノードの指し方 ----

/** viaSlot は path の各ノードを親のどのスロットから辿ったか（子・ルートは null）。 */
type Found = { node: ScreenNode; location: string; path: ScreenNode[]; viaSlot: Array<string | null>; viaTemplate: boolean[]; templateDepth: number };
type BarTarget = { kind: "bar"; location: string; events: Record<string, ActionList>; bind: string[] | null; label: Json | undefined; shown: boolean };
type NodeTarget = { kind: "node"; found: Found; indices: number[] };
type Target = NodeTarget | BarTarget;
type Hit = Result<Target>;

class NodeIndex {
  private readonly byId = new Map<string, Found | BarTarget | "duplicate">();

  constructor(doc: ScreenDocument) {
    this.visit(doc.body, "body", [], [null], [], 0);
    const nav = doc.navigation;
    if (nav !== null) {
      const shown = !nav.barHidden;
      for (const a of nav.actions) this.add(a.id, { kind: "bar", location: a.place, events: { onTap: a.onTap }, bind: null, label: a.label, shown });
      if (nav.search !== null) {
        const s = nav.search;
        this.add(SEARCH, { kind: "bar", location: SEARCH, events: { onChange: s.onChange, onSubmit: s.onSubmit, onCancel: s.onCancel }, bind: s.bind, label: undefined, shown });
      }
    }
  }

  private add(id: string, value: Found | BarTarget): void {
    this.byId.set(id, this.byId.has(id) ? "duplicate" : value);
  }

  /**
   * `uses` は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
   * 部品の中のノードは、そのままの `id` と、`uses` と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。
   */
  private visit(node: ScreenNode, location: string, ancestors: ScreenNode[], via: Array<string | null>, uses: string[], depth: number): void {
    if (depth > MAX_DEPTH) return;
    const path = [...ancestors, node];
    if (node.id !== null) {
      const viaTemplate = via.map((key) => key === "template");
      const found = { node, location, path, viaSlot: via, viaTemplate, templateDepth: viaTemplate.filter(Boolean).length };
      this.add(node.id, found);
      if (uses.length > 0) this.add([...uses, node.id].join(SCOPE), found);
    }
    const inner = node.componentArgs !== null && node.id !== null ? [...uses, node.id] : uses;
    node.children.forEach((child, i) => this.visit(child, `${location}.children.${i}`, path, [...via, null], inner, depth + 1));
    for (const [key, slot] of node.slots) this.visit(slot, `${location}.${key}`, path, [...via, key], inner, depth + 1);
  }

  /** 無い id の報告。近い id（部品を使う側の id・最後の区切りが同じ・綴りが 2 文字以内で違う）を 3 つまで添える。 */
  private missing(target: string, base: string = target): string {
    const near = nearIds(base, [...this.byId.keys()]);
    return `id が ${target} のものが無い${near.length > 0 ? `（近い id: ${near.join("・")}）` : ""}`;
  }

  find(target: string): Hit {
    const entry = this.byId.get(target);
    if (entry === "duplicate") return { ok: false, error: `id が ${target} のものが 2 つ以上ある` };
    if (entry !== undefined) {
      if ("kind" in entry) return { ok: true, value: entry };
      if (entry.templateDepth === 0) return { ok: true, value: { kind: "node", found: entry, indices: [] } };
      return { ok: false, error: `${target} は項目（template）の中にある。${target}${"[0]".repeat(entry.templateDepth)} のように項目の番号を付けて指す` };
    }
    const match = INDEXED.exec(target);
    if (match === null) return { ok: false, error: this.missing(target) };
    const base = match[1] as string;
    // 32 ビットの整数に収まらない番号は、どの items にも無い項目（出ていない）とみなす。
    const indices = [...(match[2] as string).matchAll(/\[([0-9]+)\]/g)].map((m) => {
      const n = Number(m[1]);
      return n > MAX_INT ? MAX_INT : n;
    });
    const hit = this.byId.get(base);
    if (hit === undefined) return { ok: false, error: this.missing(target, base) };
    if (hit === "duplicate") return { ok: false, error: `id が ${base} のものが 2 つ以上ある` };
    if ("kind" in hit || hit.templateDepth !== indices.length) {
      return { ok: false, error: `${base} を囲む項目は ${"kind" in hit ? 0 : hit.templateDepth} 段で、番号の数 ${indices.length} と合わない` };
    }
    return { ok: true, value: { kind: "node", found: hit, indices } };
  }
}

/** 手順の item（0 以上の整数。32 ビットに収まるもの）。ほかは null。両実装と同じ。 */
function itemIndex(value: Json | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_INT ? value : null;
}

// ---- 実行 ----

type Fail = (check: string, target: string, message: string) => void;

class Run {
  state: Json;
  data: JsonObject = {};
  env: JsonObject;
  readonly issues: string[] = [];
  readonly calls: JsonObject[] = [];
  readonly requests: Json[] = [];
  seenCalls = 0;
  seenRequests = 0;
  /** 開いた画面が返した結果を待つ onResult と、その値（手順の後に順に走らせる）。 */
  readonly results: Array<[ActionList, Json]> = [];
  readonly runner: ActionRunner;
  readonly nodes: NodeIndex;
  private readonly options: ScreenTestOptions;

  constructor(doc: ScreenDocument, given: Given, options: ScreenTestOptions) {
    this.options = options;
    this.state = merge(doc.state, given.state);
    this.env = given.env;
    // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする。
    for (const [name, declared] of doc.data) {
      const idle: JsonObject = { status: "idle", value: declared.initial, error: null };
      if (declared.paging) Object.assign(idle, { loadingMore: false, hasMore: false, moreError: null });
      this.setData(name, idle);
    }
    for (const [name, value] of Object.entries(given.data)) this.setData(name, value as Json);
    const fetchQueue = [...given.fetch];
    const responses = given.actions;
    // 返事が配列なら、同じキーのアクションが来るたびに順に使い、尽きたら書かなかったときと同じにする。
    const used = new Map<string, number>();
    const answer = (key: string, unwritten: ActionResult): ActionResult => {
      let r: Json | undefined = Object.hasOwn(responses, key) ? responses[key] : undefined;
      if (Array.isArray(r)) {
        const n = used.get(key) ?? 0;
        used.set(key, n + 1);
        r = r[n];
      }
      if (r === undefined) return unwritten;
      if (isObject(r) && Object.hasOwn(r, "handled")) return { handled: r.handled as Json };
      if (isObject(r) && typeof r.failed === "string") return { failed: r.failed, data: (r.data ?? null) as Json };
      return "notHandled";
    };
    // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく calls に {type, source} で記録する（両実装と同じ）。
    // given.actions の同じ type の返事を返し、書かなければ成功。データソースの値は変わらない。
    const dataAction = (type: "reload" | "loadMore", source: string): ActionResult => {
      this.calls.push({ type, source });
      return answer(type, { handled: null });
    };
    this.runner = new ActionRunner({
      reload: (source) => dataAction("reload", source),
      loadMore: (source) => dataAction("loadMore", source),
      getState: () => this.state,
      setState: (next) => {
        this.state = next;
      },
      scope: () => ({ data: this.data, env: this.env }),
      actions: doc.actions,
      ...(options.functions === undefined ? {} : { functions: options.functions }),
      ...(options.strings === undefined ? {} : { strings: options.strings }),
      report: (issue: Issue) => this.issues.push(issue.code),
      handler: (action: AppAction): ActionResult => {
        // 表の calls と同じ中身。navigate の onResult（数）は載せない（両実装の実行器と同じ）。
        const { onResult: _onResult, ...recorded } = action;
        this.calls.push(action.type === "navigate" ? (recorded as JsonObject) : action);
        const key = action.type === "custom" ? `custom:${action.name as string}` : action.type;
        const reply = answer(key, action.type === "alert" ? "notHandled" : { handled: null });
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす（両実装と同じ）。
        // root の onResult は読むときに捨てているので、ここには来ない。
        const onResult = onResultOf(action);
        if (onResult !== undefined && typeof reply === "object" && "handled" in reply && reply.handled !== null) this.results.push([onResult, reply.handled]);
        return reply;
      },
      fetch: (request: Json): Json => {
        this.requests.push(request);
        const r = fetchQueue.shift();
        if (r === undefined) throw new FetchError("given.fetch に返事が残っていない");
        if (isObject(r) && Object.hasOwn(r, "ok")) return r.ok as Json;
        throw new FetchError(isObject(r) && typeof r.fail === "string" ? r.fail : "", (isObject(r) ? (r.data ?? null) : null) as Json);
      },
    });
    this.nodes = new NodeIndex(doc);
  }

  /** 手順の後に、返した結果で onResult を走らせる（場所は描画と同じ onResult。1 つの手順で 16 回まで。両実装と同じ）。 */
  async deliverResults(fail: Fail): Promise<void> {
    let delivered = 0;
    for (let next = this.results.shift(); next !== undefined; next = this.results.shift()) {
      if (++delivered > MAX_RESULTS_PER_STEP) {
        this.results.length = 0;
        fail("step", "", `onResult の中の navigate が続き、1 つの手順で ${MAX_RESULTS_PER_STEP} 回を超えた`);
        return;
      }
      await this.runner.run(next[0], "onResult", { result: next[1] });
    }
  }

  setData(name: string, value: Json): void {
    const out = { ...this.data };
    define(out, existingKey(out, name) ?? name, value);
    this.data = out;
  }

  scope(locals: Readonly<Record<string, Json>> = {}): Scope {
    return { state: this.state, data: this.data, env: this.env, ...locals };
  }

  /** 式を描画と同じく評価する（報告はテストの issues に入れない）。 */
  evaluate(value: Json, locals: Readonly<Record<string, Json>>): Json {
    const context = { ...(this.options.functions === undefined ? {} : { functions: this.options.functions }), strings: this.options.strings ?? (() => null) };
    return resolveReporting(value, this.scope(locals), context, "", () => {});
  }

  props(node: ScreenNode, locals: Readonly<Record<string, Json>>): JsonObject {
    const v = this.evaluate(node.props, locals);
    return isObject(v) ? v : {};
  }

  /**
   * 親 owner のスロット slot が今描かれているか（両実装の slotShown と同じ）。async は data.<source> で選ぶスロットだけ、
   * 並び（list・grid・pager・swipeCards）の empty は項目が無いとき（swipeCards は bind の番号で払い終えたときも）だけ、panel の中身は bind が true の間だけ。
   */
  private slotShown(owner: ScreenNode, slot: string | null, locals: Readonly<Record<string, Json>>): boolean {
    if (slot === null) {
      // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
      // template を繰り返す row・column は、子を描かない。
      if (owner.type !== "panel") return !repeats(owner);
      const raw = this.props(owner, locals).bind;
      const bind = typeof raw === "string" ? parseStatePath(raw) : null;
      return bind !== null && valueAt(this.state, bind) === true;
    }
    if (owner.type === "async" && ASYNC_SLOTS.has(slot)) {
      const published = owner.source === null ? undefined : (Object.hasOwn(this.data, owner.source) ? this.data[owner.source] : undefined);
      return asyncPhase(published) === slot;
    }
    if (COLLECTIONS.has(owner.type) && slot === "empty") {
      const props = this.props(owner, locals);
      const count = Array.isArray(props.items) ? props.items.length : 0;
      if (count === 0) return true;
      // bind の無い払い終えは実行器の中の番号なので見ない（両実装と同じ）。
      const bind = owner.type === "swipeCards" && typeof props.bind === "string" ? parseStatePath(props.bind) : null;
      if (bind === null) return false;
      const v = valueAt(this.state, bind) ?? null;
      return typeof v === "number" && Number.isInteger(v) && v >= count;
    }
    return true;
  }

  /** 出ていれば中の一時スコープを、出ていない（visible が偽・項目が無い）なら null。 */
  /** upTo は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。両実装と同じ。 */
  locals(target: NodeTarget, ignoreVisible = false, ownArgs = true, upTo = target.found.path.length): Record<string, Json> | null {
    const { found, indices } = target;
    let locals: Record<string, Json> = {};
    let level = 0;
    for (let i = 0; i < upTo; i++) {
      const n = found.path[i] as ScreenNode;
      if (found.viaTemplate[i]) {
        const owner = found.path[i - 1] as ScreenNode;
        const index = indices[level++];
        if (index === undefined) return null;
        // row・column が並べるのは 100 個まで（仕様 13 節）。
        if (repeats(owner) && index >= MAX_ITEMS) return null;
        const items = this.props(owner, locals).items;
        if (!Array.isArray(items) || index >= items.length) return null;
        locals = { ...locals, item: items[index] as Json, index };
      }
      if (!ignoreVisible && i > 0 && !this.slotShown(found.path[i - 1] as ScreenNode, found.viaSlot[i] ?? null, locals)) return null;
      if (!ignoreVisible && n.visible !== undefined && !truthy(this.evaluate(n.visible, locals))) return null;
      // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
      if (n.componentArgs !== null && (ownArgs || i < found.path.length - 1)) {
        const given = this.evaluate(n.componentArgs.given, locals);
        const args: JsonObject = isObject(given) ? { ...given } : {};
        for (const [k, v] of Object.entries(n.componentArgs.defaults)) if (!Object.hasOwn(args, k)) define(args, k, v as Json);
        locals = { args };
      }
    }
    return locals;
  }

  lookup(id: string, check: string, fail: Fail): Target | null {
    const hit = this.nodes.find(id);
    if (!hit.ok) {
      fail(check, id, hit.error);
      return null;
    }
    return hit.value;
  }

  private operable(id: string, event: string, fail: Fail): { target: Target; locals: Record<string, Json> } | null {
    const target = this.lookup(id, "step", fail);
    if (target === null) return null;
    if (target.kind === "bar") {
      if (target.shown) return { target, locals: {} };
      fail("step", id, `${id} はバーにあり、バーを出さない画面（bar: hidden）`);
      return null;
    }
    const locals = this.locals(target);
    if (locals === null) {
      fail("step", id, `${id} が出ていない（visible が偽か、番号の項目が無い）`);
      return null;
    }
    // 行を払うボタンは行の disabled を見ない（描画と同じ）。
    if (this.props(target.found.node, locals).disabled === true && event !== "swipeAction") {
      fail("step", id, `${id} は disabled`);
      return null;
    }
    if (target.found.node.hasMenu && (event === "onTap" || event === "onLongPress")) {
      fail("step", id, `${id} は menu を持つので押すとメニューが開く（${event} は走らない）`);
      return null;
    }
    return { target, locals };
  }

  async fire(id: string, event: string, fail: Fail): Promise<void> {
    const op = this.operable(id, event, fail);
    if (op === null) return;
    const { target, locals } = op;
    const events = target.kind === "node" ? target.found.node.events : target.events;
    const location = target.kind === "node" ? target.found.location : target.location;
    const list = Object.hasOwn(events, event) ? events[event] : undefined;
    if (list === undefined) {
      fail("step", id, `${id} に ${event} が無い`);
      return;
    }
    // 枠を押せない部品の onTap など、描画では走らないイベントは起こさない。
    if (target.kind === "node" && isSilentEvent(event, target.found.node.type, this.props(target.found.node, locals))) {
      fail("step", id, `${id}（${target.found.node.type}）の ${event} は、描画では走らない`);
      return;
    }
    await this.runner.run(list, `${location}.${event}`, locals);
  }

  /** 入力部品に値を入れたのと同じ：評価した bind の先に書き、onChange を走らせる。部品に入らない値は手順の失敗、今と同じ値は何もしない（screenTestInput）。 */
  async input(id: string, value: Json, fail: Fail): Promise<void> {
    const op = this.operable(id, "onChange", fail);
    if (op === null) return;
    const { target, locals } = op;
    let bind: string[] | null;
    let location: string;
    let onChange: ActionList | undefined;
    let entered: ScreenTestInput = "write";
    if (target.kind === "node") {
      const props = this.props(target.found.node, locals);
      const raw = props.bind;
      bind = typeof raw === "string" ? parseStatePath(raw) : null;
      if (bind !== null) entered = screenTestInput(target.found.node.type, props, value, valueAt(this.state, bind) ?? null);
      location = target.found.location;
      onChange = Object.hasOwn(target.found.node.events, "onChange") ? target.found.node.events.onChange : undefined;
    } else {
      bind = target.bind;
      if (bind !== null) entered = searchInput(value, valueAt(this.state, bind) ?? null);
      location = target.location;
      onChange = target.events.onChange;
    }
    if (bind === null) {
      fail("step", id, `${id} に読める bind が無い`);
      return;
    }
    // 描画の部品に入らない値（選べない日 #1479、選択肢に無い値・刻みの外の数・上限より長い文字 #1845）は手順の失敗。
    if (typeof entered === "object") fail("step", id, `${id} に入れられない（${entered.refused}）`);
    if (entered !== "write") return;
    try {
      this.state = setting(this.state, bind, value);
    } catch {
      // 描画の入力欄と同じく、書けないパスには書かずに報告して続ける。
      this.issues.push("invalidProp");
      return;
    }
    if (onChange !== undefined) await this.runner.run(onChange, `${location}.onChange`, locals);
  }

  /** bind の無い swipeCards の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。 */
  private readonly decks = new Map<string, number>();

  /**
   * swipeCards のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）：番号を bind（無ければ実行器の中の番号）から決め、
   * 次の番号を書いてから、払ったカードの item・index で event（onSwipeLeft・onSwipeRight）を実行する。
   * 残りのカードが無ければ手順の失敗。読めない bind は報告して実行器の中の番号を使い、書けなければ invalidProp を報告して払わなかったことにする。両実装と同じ。
   */
  async swipe(id: string, event: string, fail: Fail): Promise<void> {
    const op = this.operable(id, event, fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node" || target.found.node.type !== "swipeCards") {
      fail("step", id, `${id} は swipeCards でない`);
      return;
    }
    const node = target.found.node;
    const location = target.found.location;
    const props = this.props(node, locals);
    const items = Array.isArray(props.items) ? props.items : [];
    const rawBind = props.bind;
    const bind = typeof rawBind === "string" ? parseStatePath(rawBind) : null;
    // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
    if (rawBind !== undefined && rawBind !== null && bind === null) this.issues.push("invalidProp");
    const deckKey = location + target.indices.map((i) => `[${i}]`).join("");
    let top: number;
    if (bind !== null) {
      // SduiSwipeDeck.top：null は 0、整数は 0〜項目の数に収め、整数でない値は invalidProp を報告して 0。
      const v = valueAt(this.state, bind) ?? null;
      if (v === null) top = 0;
      else if (typeof v === "number" && Number.isInteger(v)) top = Math.min(Math.max(v, 0), items.length);
      else {
        this.issues.push("invalidProp");
        top = 0;
      }
    } else {
      top = Math.min(this.decks.get(deckKey) ?? 0, items.length);
    }
    if (top >= items.length) {
      fail("step", id, `${id} に残りのカードが無い`);
      return;
    }
    if (bind !== null) {
      try {
        this.state = setting(this.state, bind, top + 1);
      } catch {
        this.issues.push("invalidProp");
        return;
      }
    } else {
      this.decks.set(deckKey, top + 1);
    }
    if (!Object.hasOwn(node.events, event)) return;
    await this.runner.run(node.events[event] as ActionList, `${location}.${event}`, { ...locals, item: items[top] as Json, index: top });
  }

  /** button・icon の menu（仕様 13 節）を開いて item 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。両実装と同じ。 */
  async menu(id: string, item: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "menu", fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node" || target.found.node.menu.length === 0) {
      fail("step", id, `${id} に menu が無い`);
      return;
    }
    const items = target.found.node.menu;
    if (item >= items.length) {
      fail("step", id, `${id} の menu は ${items.length} 項目で、${item} 番目が無い`);
      return;
    }
    await this.runner.run(items[item] as ActionList, `${target.found.location}.menu.${item}.onTap`, locals);
  }

  /** 一覧の行を払って出したボタン（swipeActions、仕様 14.1 節）の side 側の item 番目を押したのと同じ。縦の list の行だけ。両実装と同じ。 */
  async swipeAction(id: string, side: "leading" | "trailing", item: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "swipeAction", fail);
    if (op === null) return;
    const { target, locals } = op;
    const found = target.kind === "node" ? target.found : null;
    const owner = found !== null && found.path.length >= 2 ? (found.path[found.path.length - 2] as ScreenNode) : null;
    const actions = found?.node.swipeActions ?? null;
    // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
    const ownerLocals = found === null ? {} : (this.locals(target as NodeTarget, true, true, found.path.length - 1) ?? {});
    if (found === null || actions === null || found.viaTemplate[found.viaTemplate.length - 1] !== true || owner?.type !== "list" || this.props(owner, ownerLocals).axis === "horizontal") {
      fail("step", id, `${id} は縦の list の行（template のルート）で swipeActions を持つノードでない`);
      return;
    }
    const buttons = actions[side];
    if (item >= buttons.length) {
      fail("step", id, `${id} の swipeActions.${side} は ${buttons.length} 個で、${item} 番目が無い`);
      return;
    }
    // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
    const rowLocals = this.locals(target as NodeTarget, false, false) ?? locals;
    await this.runner.run(buttons[item] as ActionList, `${found.location}.swipeActions.${side}.${item}.onTap`, rowLocals);
  }

  /** 縦の list の from 番の行を長押しして to 番の場所で離したのと同じ（仕様 14.1 節の reorder、screenTestReorder）。両実装と同じ。 */
  async reorder(id: string, from: number, to: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "onReorder", fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node") {
      fail("step", id, `${id} は list でない`);
      return;
    }
    const { node, location } = target.found;
    const moved = screenTestReorder(node.type, this.props(node, locals), from, to, this.state);
    if (moved === "unchanged") return;
    if ("refused" in moved) {
      fail("step", id, `${id} の行を動かせない（${moved.refused}）`);
      return;
    }
    try {
      this.state = setting(this.state, moved.bind, moved.value);
    } catch {
      this.issues.push("invalidProp");
      return;
    }
    if (Object.hasOwn(node.events, "onReorder")) await this.runner.run(node.events.onReorder as ActionList, `${location}.onReorder`, { ...locals, ...moved.locals });
  }

  expect(expect: JsonObject, fail: Fail): void {
    for (const key of sortedKeys(expect)) if (!EXPECT_KEYS.has(key)) fail("step", "", `expect に知らないキー ${key}`);
    if (Object.hasOwn(expect, "state")) {
      const want = expect.state as Json;
      if (!isObject(want)) fail("step", "", "expect.state はオブジェクトで書く");
      else this.compare(want, this.state, "state", (path, message) => fail("state", path, message));
    }
    for (const check of ["visible", "hidden"]) {
      const ids = this.idList(expect, check, fail);
      for (const id of ids ?? []) {
        const target = this.lookup(id, check, fail);
        if (target === null) continue;
        const shown = target.kind === "node" ? this.locals(target) !== null : target.shown;
        if (check === "visible" && !shown) fail(check, id, `${id} が出ていない`);
        if (check === "hidden" && shown) fail(check, id, `${id} が出ている`);
      }
    }
    for (const check of ["enabled", "disabled"]) {
      const ids = this.idList(expect, check, fail);
      for (const id of ids ?? []) {
        const target = this.lookup(id, check, fail);
        if (target === null) continue;
        let disabled = false;
        if (target.kind === "node") {
          const locals = this.locals(target) ?? this.locals(target, true);
          if (locals === null) {
            fail(check, id, `${id} の項目が無い`);
            continue;
          }
          disabled = this.props(target.found.node, locals).disabled === true;
        }
        if (check === "enabled" && disabled) fail(check, id, `${id} は disabled`);
        if (check === "disabled" && !disabled) fail(check, id, `${id} は disabled でない`);
      }
    }
    if (Object.hasOwn(expect, "text")) this.expectText(expect.text as Json, fail);
    if (Object.hasOwn(expect, "props")) this.expectProps(expect.props as Json, fail);
    if (Object.hasOwn(expect, "actions")) {
      const want = expect.actions;
      if (!Array.isArray(want)) fail("step", "", "expect.actions は配列で書く");
      else {
        const got = this.calls.slice(this.seenCalls);
        if (want.length !== got.length || want.some((w, i) => !contains(got[i] as Json, w))) {
          fail("actions", "", `アクションは ${canonicalJson(want)} のはずが ${canonicalJson(got)}`);
        }
        this.seenCalls = this.calls.length;
      }
    }
    if (Object.hasOwn(expect, "requests")) {
      const want = expect.requests;
      if (!Array.isArray(want)) fail("step", "", "expect.requests は配列で書く");
      else {
        const got = this.requests.slice(this.seenRequests);
        if (want.length !== got.length || want.some((w, i) => !contains(got[i] as Json, w))) {
          fail("requests", "", `取得は ${canonicalJson(want)} のはずが ${canonicalJson(got)}`);
        }
        this.seenRequests = this.requests.length;
      }
    }
    if (Object.hasOwn(expect, "issues")) {
      const want = expect.issues;
      if (!Array.isArray(want) || want.some((w) => typeof w !== "string")) fail("step", "", "expect.issues は報告の種類の配列で書く");
      else if (want.length !== this.issues.length || want.some((w, i) => w !== this.issues[i])) {
        fail("issues", "", `報告は ${canonicalJson(want)} のはずが ${canonicalJson(this.issues)}`);
      }
    }
  }

  private idList(expect: JsonObject, check: string, fail: Fail): string[] | null {
    if (!Object.hasOwn(expect, check)) return null;
    const ids = expect[check];
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) {
      fail("step", "", `expect.${check} は id の配列で書く`);
      return null;
    }
    return ids as string[];
  }

  /** 評価した props の部分一致（text と同じく出ていないノードも評価する。値は評価したまま比べる）。 */
  private expectProps(map: Json, fail: Fail): void {
    if (!isObject(map) || Object.values(map).some((v) => !isObject(v))) {
      fail("step", "", "expect.props は id → props のオブジェクトで書く");
      return;
    }
    for (const id of sortedKeys(map)) {
      const target = this.lookup(id, "props", fail);
      if (target === null) continue;
      if (target.kind !== "node") {
        fail("props", id, `${id} はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）`);
        continue;
      }
      const locals = this.locals(target) ?? this.locals(target, true);
      if (locals === null) {
        fail("props", id, `${id} の項目が無い`);
        continue;
      }
      this.compare(map[id] as Json, this.props(target.found.node, locals), id, (path, message) => fail("props", path, message));
    }
  }

  private expectText(texts: Json, fail: Fail): void {
    if (!isObject(texts)) {
      fail("step", "", "expect.text は id → 文字 のオブジェクトで書く");
      return;
    }
    for (const id of sortedKeys(texts)) {
      const target = this.lookup(id, "text", fail);
      if (target === null) continue;
      let raw: Json;
      if (target.kind === "node") {
        const locals = this.locals(target) ?? this.locals(target, true);
        if (locals === null) {
          fail("text", id, `${id} の項目が無い`);
          continue;
        }
        const props = this.props(target.found.node, locals);
        const key = TEXT_KEYS.find((k) => Object.hasOwn(props, k));
        raw = key === undefined ? null : (props[key] as Json);
      } else if (target.label !== undefined) {
        raw = this.evaluate(target.label, {});
      } else {
        raw = target.bind === null ? null : (valueAt(this.state, target.bind) ?? null);
      }
      // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる。
      const actual = typeof raw === "number" || typeof raw === "boolean" ? embedText(raw) : raw;
      const want = texts[id] as Json;
      if (!strictlyEqual(actual, want)) fail("text", id, `${id} の文字は ${canonicalJson(want)} のはずが ${canonicalJson(actual)}`);
    }
  }

  /** want のキーが actual にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは null）。キーは UTF-16 の順に見る。 */
  private compare(want: Json, actual: Json, path: string, fail: (path: string, message: string) => void): void {
    if (isObject(want) && isObject(actual)) {
      for (const key of sortedKeys(want)) this.compare(want[key] as Json, Object.hasOwn(actual, key) ? (actual[key] as Json) : null, `${path}.${key}`, fail);
    } else if (!strictlyEqual(actual, want)) {
      fail(path, `${path} は ${canonicalJson(want)} のはずが ${canonicalJson(actual)}`);
    }
  }
}

/** テスト（`{name?, given?, steps}`）を 1 つ実行する。 */
export async function runScreenTest(doc: ScreenDocument, test: Json, options: ScreenTestOptions = {}): Promise<ScreenTestResult> {
  if (!isObject(test)) return { name: null, failures: [{ step: -1, check: "step", target: "", message: "テストはオブジェクトで書く" }] };
  const name = typeof test.name === "string" ? test.name : null;
  const failures: ScreenTestFailure[] = [];
  const givenError = (message: string) => failures.push({ step: -1, check: "step", target: "", message });
  const given = readGiven(Object.hasOwn(test, "given") ? (test.given as Json) : undefined, givenError);
  const steps = Array.isArray(test.steps) ? test.steps : null;
  if (steps === null) givenError("steps が無い（配列で書く）");
  for (const key of sortedKeys(test)) if (!TEST_KEYS.has(key)) givenError(`知らないキー ${key}`);
  if (failures.length > 0 || given === null || steps === null) return { name, failures };

  const run = new Run(doc, given, options);
  for (const [index, step] of steps.entries()) {
    const fail: Fail = (check, target, message) => failures.push({ step: index, check, target, message });
    const kinds = isObject(step) ? Object.keys(step).filter((k) => STEP_KINDS.includes(k)) : [];
    if (!isObject(step) || Object.keys(step).length !== 1 || kinds.length !== 1) {
      fail("step", "", `手順は ${STEP_KINDS.join("・")} のどれか 1 つのキーのオブジェクトで書く`);
      continue;
    }
    const kind = kinds[0] as string;
    const value = step[kind] as Json;
    switch (kind) {
      case "tap":
        if (typeof value === "string") await run.fire(value, "onTap", fail);
        else fail("step", "", "tap はノードの id（文字列）で書く");
        break;
      case "event":
        if (isObject(value) && typeof value.id === "string" && typeof value.name === "string") await run.fire(value.id, value.name, fail);
        else fail("step", "", "event は {id, name} で書く");
        break;
      case "input":
        if (isObject(value) && typeof value.id === "string" && Object.hasOwn(value, "value")) await run.input(value.id, value.value as Json, fail);
        else fail("step", "", "input は {id, value} で書く");
        break;
      case "swipe": {
        const direction = isObject(value) ? value.direction : undefined;
        const event = direction === "left" ? "onSwipeLeft" : direction === "right" ? "onSwipeRight" : undefined;
        if (isObject(value) && typeof value.id === "string" && event !== undefined) await run.swipe(value.id, event, fail);
        else fail("step", "", "swipe は {id, direction: left か right} で書く");
        break;
      }
      case "menu":
        if (isObject(value) && typeof value.id === "string" && itemIndex(value.item) !== null) await run.menu(value.id, itemIndex(value.item) as number, fail);
        else fail("step", "", "menu は {id, item: 0 からの番号} で書く");
        break;
      case "swipeAction": {
        const side = isObject(value) && (value.side === "leading" || value.side === "trailing") ? value.side : null;
        if (isObject(value) && typeof value.id === "string" && side !== null && itemIndex(value.item) !== null) await run.swipeAction(value.id, side, itemIndex(value.item) as number, fail);
        else fail("step", "", "swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く");
        break;
      }
      case "reorder": {
        const from = isObject(value) ? itemIndex(value.from) : null;
        const to = isObject(value) ? itemIndex(value.to) : null;
        if (isObject(value) && typeof value.id === "string" && from !== null && to !== null) await run.reorder(value.id, from, to, fail);
        else fail("step", "", "reorder は {id, from: 0 からの番号, to: 0 からの番号} で書く");
        break;
      }
      case "data":
        if (isObject(value)) for (const [source, data] of Object.entries(value)) run.setData(source, data as Json);
        else fail("step", "", "data はデータソースの名前 → 値 のオブジェクトで書く");
        break;
      case "env":
        if (isObject(value)) run.env = value;
        else fail("step", "", "env はオブジェクトで書く");
        break;
      case "expect":
        if (isObject(value)) run.expect(value, fail);
        else fail("step", "", "expect はオブジェクトで書く");
        break;
    }
    await run.deliverResults(fail);
  }
  return { name, failures };
}

/**
 * データの契約（schema/data-contract.schema.json）の見本の応答を given.data の既定にしたテスト（sdui-test.jar --data と同じ）。
 * 画面の data のうち、request が契約の match に当たり、given.data に書いていないものを `{status: success, value: 見本}` で始める。
 */
export function withContractDefaults(doc: ScreenDocument, test: Json, responses: ReadonlyArray<{ match: Readonly<Record<string, Json>>; sample: Json }>): Json {
  if (doc.data.length === 0 || !isObject(test)) return test;
  const given = test.given;
  if (given !== undefined && !isObject(given)) return test;
  const written = isObject(given) ? given.data : undefined;
  if (written !== undefined && !isObject(written)) return test;
  const data: JsonObject = { ...(written ?? {}) };
  // 画面とテストは別のファイルなので、正規等価な名前は同じ名前とみなす。
  const names = new Set(Object.keys(data).map((k) => k.normalize("NFC")));
  let added = false;
  for (const [name, declared] of doc.data) {
    if (names.has(name.normalize("NFC")) || !isObject(declared.request)) continue;
    const request = declared.request;
    const hit = responses.find((r) => Object.entries(r.match).every(([k, v]) => Object.hasOwn(request, k) && strictlyEqual(request[k] as Json, v)));
    if (hit === undefined) continue;
    define(data, name, { status: "success", value: hit.sample });
    added = true;
  }
  if (!added) return test;
  return { ...test, given: { ...(isObject(given) ? given : {}), data } };
}
