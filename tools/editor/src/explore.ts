// 画面の状態をたどる検査（仕様 docs/spec/screen-explore.md）。両実装の SduiScreenExplorer と同じ決まりで、共有の表
// schema/samples/screen-explore で一致を確かめる。画面の state・data・env を、押す・入れる・データの応答・アプリの返事の組で幅優先に
// たどり、黙って崩れる所（報告・無いキーの読み・型の合わない演算・行き止まり・出し分けの重なり・押せないノード）を集める。
// 描かずに、アクションの実行器（action-run.ts）と式の評価（sample.ts）だけを使う。公開の窓が裏で回す。React に触れない。

import { valueAt } from "./array-functions.ts";
import { canonicalJson } from "./canonical-json.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { existingKey } from "./json-keys.ts";
import type { ActionList } from "./action-parse.ts";
import { ActionRunner, FetchError, onResultOf, setting, type ActionResult, type AppAction } from "./action-run.ts";
import { resolveReporting, type EvaluationNote, type Scope } from "./sample.ts";
import { isSwitch, readPaths } from "./expression-reads.ts";
import { parseStatePath, type ScreenDocument, type ScreenNode } from "./screen-doc.ts";
import {
  INPUT_TYPES,
  MAX_COMPARED,
  MAX_COMPARED_LENGTH,
  SkippedInputs,
  firstPage,
  inputOf,
  morePages,
  requestErrors,
  requestSamples,
  stateWrites,
  texts,
  type SkippedInput,
} from "./explore-inputs.ts";
import { eventRuns, isSilentEvent } from "./screen-test-events.ts";
import { screenTestInput, searchInput } from "./screen-test-inputs.ts";
import { screenTestReorder } from "./screen-test-reorder.ts";
import { asyncPhase, collect, dataVisibleAt, idleData, setData } from "./explore-nodes.ts";
import {
  Chooser,
  DEFAULT_FAILURE,
  ExploreAborted,
  FAILURE,
  choiceAnswer,
  fetchAnswer,
  opAt,
  traceStep,
  yieldToBrowser,
  type Choice,
  type DeckSwipe,
  type ExploreNode,
  type ExploreStep,
  type Operation,
  type Trace,
} from "./explore-runs.ts";

export type { ExploreStep } from "./explore-runs.ts";
export type { SkippedInput } from "./explore-inputs.ts";

/** たどる上限。maxDepth は手数、maxStates は状態の数、maxRuns は 1 つの手をアプリの返事を変えて走らせる回数。 */
export interface ExploreLimits {
  readonly maxDepth: number;
  readonly maxStates: number;
  readonly maxRuns: number;
}

export const DEFAULT_LIMITS: ExploreLimits = { maxDepth: 6, maxStates: 500, maxRuns: 16 };

/** 見つけたものの種類。 */
export type ExploreFindingKind = "issue" | "undefinedRead" | "typeMismatch" | "deadEnd" | "visibleOverlap" | "neverOperable";

/** 見つけたもの 1 つ。test は同じ手順の画面のユニットテスト（書けなければ null）。 */
export interface ExploreFinding {
  readonly kind: ExploreFindingKind;
  readonly code: string;
  readonly location: string;
  readonly message: string;
  readonly steps: ExploreStep[];
  readonly test: Json;
}

export interface ExploreResult {
  readonly findings: ExploreFinding[];
  readonly states: number;
  readonly truncated: boolean;
  readonly truncatedBy: string[];
  readonly notExplored: SkippedInput[];
  readonly returns: Json[];
}

export interface ExploreOptions {
  /** 初めの様子（`{state?, data?, env?}`）。 */
  readonly given?: Json;
  readonly limits?: Partial<ExploreLimits>;
  readonly functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  readonly strings?: (key: string) => string | null;
  /** データソースの名前 → 届きうる値の見本。 */
  readonly responses?: ReadonlyMap<string, readonly Json[]>;
  /** request の応答の見本（`{"match", "sample", "errors"?}` の列）。 */
  readonly requests?: readonly Json[];
  /** 行き先の名前 → 開いた画面が back で返しうる値。 */
  readonly results?: ReadonlyMap<string, readonly Json[]>;
  /** 止める合図（立ったら ExploreAborted を投げる）。 */
  readonly signal?: AbortSignal;
  /** 続けてこの時間（ミリ秒）たどったら、ほかの仕事（画面の描き直し）に順を譲る。0 なら譲らない。 */
  readonly yieldMs?: number;
  /** この時刻（Date.now() のミリ秒）を過ぎたら ExploreAborted（timedOut が真）を投げる。順を譲らなくても効く。 */
  readonly deadline?: number;
}

export { ExploreAborted };

/** back が返した値の数の上限。 */
export const MAX_RETURNS = 8;

const byUtf16 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const strictlyEqual = (a: Json, b: Json) => canonicalJson(a) === canonicalJson(b);
const truthy = (v: Json) => v !== null && v !== false;
const define = (o: JsonObject, key: string, value: Json) => Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });

const USER_EVENTS = ["onTap", "onLongPress", "onSubmit"];
const FREE_INPUT_TYPES = new Set(["textField", "slider", "datePicker", "calendar"]);
const OTHER_USER_EVENTS = ["onSwipeLeft", "onSwipeRight", "onPinTap", "onRowTap"];
const SWIPE_EVENTS = ["onSwipeLeft", "onSwipeRight"];
const INPUT = "input";
const DATA = "data";
const INDEX_SUFFIX = /\[(0|[1-9][0-9]*)\]$/;
const MAX_RESULTS_PER_STEP = 16;
const SEARCH = "navigation.search";
const LIMIT_NAMES = ["maxDepth", "maxStates", "maxRuns"];

/** 探索の状態（Store の値と、bind の無い swipeCards の払った数）。 */
interface Snapshot {
  readonly state: Json;
  readonly data: JsonObject;
  readonly env: Json;
  readonly decks: Readonly<Record<string, number>>;
}

const snapshotKey = (s: Snapshot): string =>
  canonicalJson(Object.keys(s.decks).length === 0 ? { state: s.state, data: s.data, env: s.env } : { state: s.state, data: s.data, env: s.env, decks: s.decks as JsonObject });

/** 値に `${` が 1 つも無いか（定数の props）。 */
function isConstant(v: Json | undefined): boolean {
  if (typeof v === "string") return !v.includes("${");
  if (Array.isArray(v)) return v.every(isConstant);
  if (isObject(v)) return Object.values(v).every((x) => isConstant(x as Json));
  return true;
}

/** ノードの props の key が定数ならその値、式なら undefined。 */
function constantProp(node: ScreenNode, key: string): Json | undefined {
  if (!Object.hasOwn(node.props, key)) return undefined;
  const v = node.props[key] as Json;
  return isConstant(v) ? v : undefined;
}

type Report = ((issue: { code: string; location: string }) => void) | null;

/** 1 回の評価の受け口（報告・印）。 */
interface Pass {
  readonly scope: Scope;
  readonly probe?: (note: EvaluationNote) => void;
}

interface VisibleGroup {
  readonly parent: ExploreNode;
  readonly members: Array<[number, ExploreNode]>;
  readonly rows: boolean[][];
  readonly samples: Map<number, [Trace[], Snapshot]>;
}

interface Check {
  readonly kind: string;
  readonly code: string;
  readonly location: string;
  readonly stepIssueAt?: number | null;
}

interface StepOutcome {
  readonly snapshot: Snapshot;
  readonly choices: Choice[];
  readonly issues: Array<{ code: string; location: string }>;
  readonly notes: EvaluationNote[];
  readonly testCodes: string[];
  readonly slots: number[];
  readonly overflow: boolean;
}

/** 画面ドキュメントの状態をたどる。 */
export function exploreScreen(doc: ScreenDocument, options: ExploreOptions = {}): Promise<ExploreResult> {
  return new Exploration(doc, options).run();
}

class Exploration {
  private readonly doc: ScreenDocument;
  private readonly options: ExploreOptions;
  private readonly limits: ExploreLimits;
  private readonly given: JsonObject;
  private readonly requests: readonly Json[];
  private readonly results: ReadonlyMap<string, readonly Json[]>;
  private readonly nodes: ExploreNode[];
  private readonly findings = new Map<string, ExploreFinding>();
  private readonly testIds = new Map<string, string>();
  private readonly dataFailures = new Map<string, Json[]>();
  private readonly dataCandidates: Array<[string, Json[]]> = [];
  private readonly returns = new Map<string, Json>();
  private readonly truncatedBy = new Set<string>();
  private readonly skippedInputs = new SkippedInputs();
  private readonly compared = new Set<string>();
  private readonly scrollStates = new Set<string>();
  private readonly everOperable = new Set<string>();
  private readonly groups: VisibleGroup[] = [];
  private readonly freeWritten = new Set<string>();
  private readonly resultWritten = new Set<string>();
  private readonly freeInputs: string[] = [];
  private truncated = false;
  private lastUserOperable = 0;
  private lastYield = Date.now();

  constructor(doc: ScreenDocument, options: ExploreOptions) {
    this.doc = doc;
    this.options = options;
    // undefined を明示した上限は既定値を消さない。
    const given = Object.fromEntries(Object.entries(options.limits ?? {}).filter(([, v]) => v !== undefined));
    this.limits = { ...DEFAULT_LIMITS, ...given };
    this.given = isObject(options.given) ? options.given : {};
    this.requests = options.requests ?? [];
    this.results = options.results ?? new Map();
    const provided = Object.keys(isObject(this.given.data) ? this.given.data : {}).filter((name) => !doc.data.some(([n]) => n === name));
    this.nodes = collect(doc.body, new Set(provided));

    // 押す手順で指せるノードの場所 → テストに書く名前。
    const counts = new Map<string, number>();
    const count = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
    for (const e of this.nodes) for (const name of [e.node.id, e.scopedId]) if (name !== null) count(name);
    if (doc.navigation !== null) {
      for (const a of doc.navigation.actions) count(a.id);
      if (doc.navigation.search !== null) count(SEARCH);
    }
    for (const e of this.nodes) {
      if (e.inSectionHeader) continue;
      const name = [e.node.id, e.scopedId].find((n): n is string => n !== null && counts.get(n) === 1);
      if (name === undefined) continue;
      if (e.templateDepth > 0 && INDEX_SUFFIX.test(name)) continue;
      const indexed = name + "[0]".repeat(e.templateDepth);
      if (e.templateDepth > 0 && counts.has(indexed)) continue;
      this.testIds.set(e.location, indexed);
    }

    const givenData = isObject(this.given.data) ? this.given.data : {};
    for (const [name, declared] of doc.data) {
      const failures = requestErrors(this.requests, declared.request);
      this.dataFailures.set(name, failures.length > 0 ? failures : [DEFAULT_FAILURE]);
      const successes: Json[] = [];
      const g = Object.hasOwn(givenData, name) ? givenData[name] : undefined;
      if (isObject(g) && g.status === "success" && Object.hasOwn(g, "value")) successes.push(g.value as Json);
      for (const v of options.responses?.get(name) ?? []) {
        successes.push(v);
        // 配列の見本は 0 件の応答も試す（空のときの表示）。
        if (Array.isArray(v) && v.length > 0) successes.push([]);
      }
      const seen = new Set<string>();
      this.dataCandidates.push([name, successes.filter((v) => !seen.has(canonicalJson(v)) && seen.add(canonicalJson(v)) !== undefined)]);
    }
    this.dataCandidates.sort((a, b) => byUtf16(a[0], b[0]));

    for (const e of this.nodes) {
      const scrollState = constantProp(e.node, "scrollState");
      if (typeof scrollState === "string") this.scrollStates.add(scrollState);
      const bind = constantProp(e.node, "bind");
      if (FREE_INPUT_TYPES.has(e.node.type) && typeof bind === "string") this.freeInputs.push(`state.${bind}`);
    }
    const search = doc.navigation?.search;
    if (search !== null && search !== undefined && search.bind.length > 0) this.freeInputs.push(`state.${search.bind.join(".")}`);

    // 同じ値を読む visible で出し分けている兄弟の組（2 つ以上）。
    const byLocation = new Map(this.nodes.map((e) => [e.location, e]));
    for (const parent of this.nodes) {
      const byPaths = new Map<string, Array<[number, ExploreNode]>>();
      parent.node.children.forEach((_, i) => {
        const child = byLocation.get(`${parent.location}.children.${i}`);
        if (child === undefined || !isSwitch(child.node.visible)) return;
        const paths = readPaths(child.node.visible);
        if (paths.length === 0) return;
        const key = JSON.stringify(paths);
        byPaths.set(key, [...(byPaths.get(key) ?? []), [i, child]]);
      });
      for (const members of byPaths.values()) if (members.length >= 2) this.groups.push({ parent, members, rows: [], samples: new Map() });
    }
  }

  // ---- 評価 ----

  private evaluate(value: Json, pass: Pass, locals: Readonly<Record<string, Json>>, location: string, report: Report): Json {
    const context = {
      ...(this.options.functions === undefined ? {} : { functions: this.options.functions }),
      ...(pass.probe === undefined ? {} : { probe: pass.probe }),
      strings: this.options.strings ?? (() => null),
    };
    // 構文の誤りは読み込みのときの報告（両実装は評価では報告しない）。
    return resolveReporting(value, { ...pass.scope, ...locals }, context, location, (code, at) => report?.({ code, location: at }), false);
  }

  private props(entry: { node: ScreenNode }, location: string, pass: Pass, locals: Readonly<Record<string, Json>>, report: Report = null): JsonObject {
    const v = this.evaluate(entry.node.props, pass, locals, `${location}.props`, report);
    return isObject(v) ? v : {};
  }

  /** 出ていれば一時スコープ（部品の args・項目の item・index）を、どこかの visible が偽・項目が 0 件なら null。 */
  private locals(entry: ExploreNode, pass: Pass, report: Report = null, ownArgs = true, upTo = entry.path.length): Record<string, Json> | null {
    let locals: Record<string, Json> = {};
    for (let i = 0; i < upTo; i++) {
      const n = entry.path[i] as ScreenNode;
      const at = entry.locations[i] as string;
      if (entry.viaTemplate[i]) {
        const owner = entry.path[i - 1] as ScreenNode;
        const items = this.props({ node: owner }, entry.locations[i - 1] as string, pass, locals).items;
        if (!Array.isArray(items) || items.length === 0) return null;
        locals = { ...locals, item: items[0] as Json, index: 0 };
      }
      const parent = i > 0 ? (entry.path[i - 1] as ScreenNode) : null;
      // async の中は、今の data.<source> で描くスロットの中だけが出ている。
      if (parent?.type === "async") {
        const drawn = (entry.nodeData[i - 1] as Map<string, Json>).has(parent.source ?? "") ? null : this.asyncSlot(parent, pass.scope);
        if (drawn !== null && entry.slotKeys[i] !== drawn) return null;
      }
      // panel の中身は bind が true の間だけ描く。bind は部品の args も足したスコープで評価する。
      if (parent?.type === "panel" && entry.slotKeys[i] === null && !this.panelOpen(parent, entry.locations[i - 1] as string, pass, locals)) return null;
      const data = dataVisibleAt(entry, i, pass.scope.data);
      if (data !== null) locals = { ...locals, data };
      if (n.visible !== undefined && !truthy(this.evaluate(n.visible, pass, locals, `${at}.visible`, report))) return null;
      if (n.componentArgs !== null && (ownArgs || i < entry.path.length - 1)) {
        const given = this.evaluate(n.componentArgs.given, pass, locals, `${at}.args`, report);
        const args: JsonObject = isObject(given) ? { ...given } : {};
        for (const [k, v] of Object.entries(n.componentArgs.defaults)) if (!Object.hasOwn(args, k)) define(args, k, v as Json);
        locals = data === null ? { args } : { args, data };
      }
    }
    return locals;
  }

  private asyncSlot(node: ScreenNode, scope: Scope): string | null {
    const data = scope.data;
    if (node.source === null || !isObject(data) || !Object.hasOwn(data, node.source)) return null;
    return asyncPhase(data[node.source]);
  }

  private panelOpen(node: ScreenNode, location: string, pass: Pass, locals: Readonly<Record<string, Json>>): boolean {
    const raw = this.props({ node }, location, pass, locals).bind;
    const bind = typeof raw === "string" ? parseStatePath(raw) : null;
    return bind !== null && valueAt(pass.scope.state ?? null, bind) === true;
  }

  private scopeOf(s: Snapshot): Scope {
    return { state: s.state, data: s.data, env: s.env };
  }

  // ---- たどる ----

  async run(): Promise<ExploreResult> {
    const initial = this.initialSnapshot();
    const seen = new Set<string>([snapshotKey(initial)]);
    const queue: Array<[Snapshot, Trace[]]> = [[initial, []]];
    this.inspect(initial, []);
    let initialHadOps = false;
    for (let head = 0; head < queue.length; head++) {
      const [snapshot, path] = queue[head] as [Snapshot, Trace[]];
      const atLimit = path.length >= this.limits.maxDepth;
      const ops = this.operable(snapshot);
      const userOps = this.lastUserOperable;
      if (path.length === 0) initialHadOps = userOps > 0;
      // 読み込み中は時間がたてば抜けるので、行き止まりとみなさない。
      if (userOps === 0 && path.length > 0 && initialHadOps && !this.isLoading(snapshot)) {
        this.add({ kind: "deadEnd", code: "", location: "body", message: "no node can be operated", steps: path.map(traceStep), test: this.testFor(path, snapshot, { kind: "deadEnd", code: "", location: "body" }) });
      }
      for (const op of ops) {
        await this.pause();
        const pending: number[][] = [[]];
        let runs = 0;
        while (pending.length > 0) {
          if (runs >= this.limits.maxRuns) {
            this.truncated = true;
            this.truncatedBy.add("maxRuns");
            break;
          }
          runs++;
          if (runs > 1) await this.pause();
          const forced = pending.shift() as number[];
          const outcome = await this.step(snapshot, op, forced);
          for (let i = forced.length; i < outcome.choices.length; i++) {
            const prefix = outcome.choices.slice(0, i).map((c) => c.index);
            const arity = (outcome.choices[i] as Choice).arity;
            for (let alt = 1; alt < arity; alt++) if (pending.length < this.limits.maxRuns) pending.push([...prefix, alt]);
          }
          if (op.free === true) this.taint(snapshot, outcome.snapshot);
          const key = snapshotKey(outcome.snapshot);
          if (atLimit) {
            if (!seen.has(key)) {
              this.truncated = true;
              this.truncatedBy.add("maxDepth");
            }
            continue;
          }
          const next = [...path, { op, choices: outcome.choices, testCodes: outcome.testCodes, overflow: outcome.overflow }];
          const earlier = path.reduce((n, t) => n + t.testCodes.length, 0);
          outcome.issues.forEach((issue, k) => this.addIssue(issue, next, outcome.snapshot, earlier + (outcome.slots[k] as number)));
          this.addNotes(outcome.notes, next, outcome.snapshot);
          if (seen.has(key)) continue;
          if (seen.size >= this.limits.maxStates) {
            this.truncated = true;
            this.truncatedBy.add("maxStates");
            continue;
          }
          seen.add(key);
          this.inspect(outcome.snapshot, next);
          queue.push([outcome.snapshot, next]);
        }
      }
    }
    this.overlaps();
    if (!this.truncated) {
      // 打ち切らずに全部たどれたときだけ、どの状態でも押せなかったノードを出す。
      for (const e of this.nodes) {
        if (e.inTemplate || this.everOperable.has(e.location) || !this.isTappable(e.node) || this.readsUnexplored(e) || constantProp(e.node, "disabled") === true) continue;
        this.add({ kind: "neverOperable", code: e.node.id ?? "", location: e.location, message: "どの状態でも出ていて押せることが無かった", steps: [], test: null });
      }
    }
    const findings = [...this.findings.values()].sort(
      (a, b) => a.steps.length - b.steps.length || byUtf16(a.kind, b.kind) || byUtf16(a.location, b.location) || byUtf16(a.code, b.code),
    );
    return {
      findings,
      states: seen.size,
      truncated: this.truncated,
      truncatedBy: LIMIT_NAMES.filter((n) => this.truncatedBy.has(n)),
      notExplored: this.skippedInputs.result(),
      returns: [...this.returns.values()],
    };
  }

  /** 止める合図と締め切りを確かめ、続けて yieldMs たどったらほかの仕事に順を譲る。 */
  private async pause(): Promise<void> {
    const stop = () => {
      if (this.options.signal?.aborted === true) throw new ExploreAborted("aborted");
      if (this.options.deadline !== undefined && Date.now() > this.options.deadline) throw new ExploreAborted("timed out", true);
    };
    stop();
    const every = this.options.yieldMs ?? 0;
    if (every > 0 && Date.now() - this.lastYield >= every) {
      await yieldToBrowser();
      this.lastYield = Date.now();
      stop();
    }
  }

  /** 画面の state に given.state を重ね、data は読み込む前の値に given.data を重ねた、初めの状態。 */
  private initialSnapshot(): Snapshot {
    const merge = (base: Json | undefined, over: Json): Json => {
      if (!isObject(base) || !isObject(over)) return over;
      const out: JsonObject = { ...base };
      for (const [key, value] of Object.entries(over)) {
        const k = existingKey(out, key) ?? key;
        define(out, k, merge(out[k], value as Json));
      }
      return out;
    };
    const state = merge(this.doc.state, isObject(this.given.state) ? this.given.state : {});
    let data: JsonObject = {};
    for (const [name, declared] of this.doc.data) {
      data = setData(data, name, idleData(declared));
    }
    if (isObject(this.given.data)) for (const [name, value] of Object.entries(this.given.data)) data = setData(data, name, value as Json);
    return { state, data, env: Object.hasOwn(this.given, "env") ? (this.given.env as Json) : {}, decks: {} };
  }

  /** その状態で起こせる手（木の順、同じノードはイベントの名前の UTF-16 の順。ノードの後にバー、最後にデータの応答）。 */
  private operable(snapshot: Snapshot): Operation[] {
    const pass: Pass = { scope: this.scopeOf(snapshot) };
    const out: Operation[] = [];
    this.lastUserOperable = 0;
    for (const entry of this.nodes) {
      const locals = this.locals(entry, pass);
      if (locals === null) continue;
      const node = entry.node;
      const props = this.props(entry, entry.location, pass, locals);
      // 行を払って出すボタンは disabled を見ない。
      const swipes = this.swipeActions(entry, pass);
      if (props.disabled === true) {
        if (swipes.length > 0) this.lastUserOperable++;
        out.push(...swipes);
        continue;
      }
      this.everOperable.add(entry.location);
      const first = out.length;
      const input = inputOf(node.type, props, this.compared);
      this.skippedInputs.note(node.id, entry.location, node.type, props, input);
      if (input !== null) {
        const current = valueAt(snapshot.state, input.bind) ?? null;
        for (const value of input.values) {
          // 今の表示と同じ値なら何も起きないので除く（描画と同じ判定）。
          if (screenTestInput(node.type, props, value, current) !== "write") continue;
          out.push({ entry, event: INPUT, list: node.events.onChange, locals, value, bind: input.bind, free: FREE_INPUT_TYPES.has(node.type) });
        }
      }
      for (const event of Object.keys(node.events).sort(byUtf16)) {
        if (INPUT_TYPES.has(node.type) && event === "onChange") continue;
        // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
        if (node.type === "table" && event === "onChange") continue;
        // 並べ替えは、行を動かす手としてだけ起こす（下）。
        if (node.type === "list" && event === "onReorder") continue;
        // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない。
        if (node.hasMenu && (event === "onTap" || event === "onLongPress")) continue;
        // 枠を押せない部品の onTap など、描画では走らないイベントは手にしない（screen-tests.md と同じ）。
        if (isSilentEvent(event, node.type, props)) continue;
        if (node.type === "swipeCards" && SWIPE_EVENTS.includes(event)) {
          const deck = this.deckSwipe(entry, event, props, locals, snapshot);
          if (deck !== null) out.push(deck);
          continue;
        }
        const free = FREE_INPUT_TYPES.has(node.type) && (event === "onSubmit" || event === "onBlur");
        out.push({ entry, event, list: node.events[event], locals, free });
      }
      // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。
      if (node.type === "swipeCards" && props.bind !== undefined && props.bind !== null) {
        for (const event of SWIPE_EVENTS) {
          if (Object.hasOwn(node.events, event)) continue;
          const deck = this.deckSwipe(entry, event, props, locals, snapshot);
          if (deck !== null) out.push(deck);
        }
      }
      const reorder = this.reorder(entry, props, locals, snapshot);
      if (reorder !== null) out.push(reorder);
      node.menu.forEach((list, i) => out.push({ entry, event: `menu.${i}.onTap`, list, locals, pick: i }));
      const canMove = out.slice(first).some((o) => o.deck !== undefined || o.reorders === true);
      if (this.isUserOperable(node, canMove) || swipes.length > 0) this.lastUserOperable++;
      out.push(...swipes);
    }
    const nav = this.doc.navigation;
    if (nav !== null) {
      for (const a of nav.actions) {
        this.lastUserOperable++;
        out.push({ entry: null, event: "onTap", list: a.onTap, locals: {}, place: a.place, placeId: a.id });
      }
      const search = nav.search;
      if (search !== null) {
        this.lastUserOperable++;
        const current = valueAt(snapshot.state, search.bind) ?? null;
        for (const text of texts(this.compared)) {
          if (searchInput(text, current) !== "write") continue;
          out.push({ entry: null, event: INPUT, list: search.onChange, locals: {}, value: text, bind: search.bind, place: SEARCH, free: true });
        }
        out.push({ entry: null, event: "onCancel", list: search.onCancel, locals: {}, place: SEARCH });
        out.push({ entry: null, event: "onSubmit", list: search.onSubmit, locals: {}, place: SEARCH, free: true });
      }
    }
    // データソースの応答（読み込み中・失敗・見本の成功）。今と同じ値になるものは除く。
    for (const [source, successes] of this.dataCandidates) {
      const current = (Object.hasOwn(snapshot.data, source) ? snapshot.data[source] : null) as Json;
      const base = isObject(current) ? current : {};
      const value = (base.value ?? null) as Json;
      const failure: Json = { message: FAILURE, data: null };
      const paging = this.doc.data.find(([n]) => n === source)?.[1].pagingSpec ?? null;
      const candidates: Json[] = [
        published(base, "loading", value, null),
        ...(this.dataFailures.get(source) ?? []).map((f) => published(base, "error", value, f)),
        ...successes.map((s) => (paging === null ? published(base, "success", s, null) : firstPage(base, s, paging))),
        ...(paging === null ? [] : morePages(current, successes, paging, failure)),
      ];
      for (const candidate of candidates) {
        if (strictlyEqual(candidate, current)) continue;
        out.push({ entry: null, event: DATA, list: undefined, locals: {}, value: candidate, source });
      }
    }
    return out;
  }

  /**
   * list の 1 行目を 2 行目の後ろへ動かす手（画面のテストの reorder と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか増えない）。
   * 動かせなければ null。ほかの並びはたどらないので、書く state は neverOperable で確かめられない値とみなす（free）。
   */
  private reorder(entry: ExploreNode, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation | null {
    const moved = screenTestReorder(entry.node.type, props, 0, 1, snapshot.state);
    if (moved === "unchanged" || "refused" in moved) return null;
    return { entry, event: "onReorder", list: entry.node.events.onReorder, locals: { ...locals, ...moved.locals }, value: moved.value, bind: moved.bind, free: true, reorders: true };
  }

  /** swipeCards のいちばん上のカードを event の向きに払う手（残りのカードが無ければ null）。 */
  private deckSwipe(entry: ExploreNode, event: string, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation | null {
    const items = Array.isArray(props.items) ? props.items : [];
    const bindValue = props.bind === null ? undefined : props.bind;
    const bindAt = `${entry.location}.props.bind`;
    const bind = typeof bindValue === "string" ? parseStatePath(bindValue) : null;
    const issues: DeckSwipe["issues"][number][] = [];
    // 読めない bind は報告して、無いときと同じく扱う。
    if (bindValue !== undefined && bind === null) issues.push({ code: "invalidProp", location: bindAt });
    let top: number;
    if (bind !== null) {
      const v = valueAt(snapshot.state, bind) ?? null;
      if (typeof v === "number" && Number.isInteger(v)) top = Math.min(Math.max(v, 0), items.length);
      else {
        if (v !== null) issues.push({ code: "invalidProp", location: bindAt });
        top = 0;
      }
    } else top = snapshot.decks[entry.location] ?? 0;
    if (top >= items.length) return null;
    return {
      entry,
      event,
      list: entry.node.events[event],
      locals: { ...locals, item: items[top] as Json, index: top },
      value: top + 1,
      bind,
      deck: { issues, bound: bind !== null },
    };
  }

  /** 縦の list の行（template のルート）の swipeActions を押す手（先頭側 → 末尾側、書いた順）。 */
  private swipeActions(entry: ExploreNode, pass: Pass): Operation[] {
    const actions = entry.node.swipeActions;
    if (actions === null) return [];
    const owner = entry.path[entry.path.length - 2];
    if (!entry.location.endsWith(".template") || owner?.type !== "list") return [];
    const ownerLocals = this.locals(entry, pass, null, true, entry.path.length - 1);
    if (ownerLocals === null) return [];
    if (this.props({ node: owner }, entry.locations[entry.path.length - 2] as string, pass, ownerLocals).axis === "horizontal") return [];
    const rowLocals = this.locals(entry, pass, null, false);
    if (rowLocals === null) return [];
    const out: Operation[] = [];
    for (const side of ["leading", "trailing"] as const) {
      actions[side].forEach((list, i) => out.push({ entry, event: `swipeActions.${side}.${i}.onTap`, list, locals: rowLocals, pick: i, side }));
    }
    return out;
  }

  /** 1 つの手を、アプリへの返事の選び方 forced で走らせる。 */
  private async step(snapshot: Snapshot, op: Operation, forced: readonly number[]): Promise<StepOutcome> {
    let state = snapshot.state;
    let data = snapshot.data;
    const env = snapshot.env;
    let nodeData = op.locals.data;
    const issues: Array<{ code: string; location: string }> = [];
    const testCodes: string[] = [];
    const slots: number[] = [];
    const report = (issue: { code: string; location: string }) => {
      slots.push(testCodes.length);
      testCodes.push(issue.code);
      issues.push(issue);
    };
    // 実行器ではレンダラが無いので actionNotHandled の報告になる（テストの expect.issues に入れる）。
    const rendererOnly = () => testCodes.push("actionNotHandled");
    const notes: EvaluationNote[] = [];
    const chooser = new Chooser(forced);
    const delivered: Array<[ActionList, Json]> = [];
    const handler = (action: AppAction): ActionResult => {
      switch (action.type) {
        case "navigate": {
          const onResult = onResultOf(action);
          if (onResult !== undefined) for (const w of stateWrites(onResult, this.doc.actions)) this.resultWritten.add(w);
          const waits = action.presentation !== "root" && onResult !== undefined;
          const values = waits && typeof action.route === "string" ? (this.results.get(action.route) ?? []) : [];
          const i = chooser.choose("navigate", "navigate", values.length + 1, values);
          if (i > 0 && onResult !== undefined) delivered.push([onResult, values[i - 1] as Json]);
          return { handled: null };
        }
        case "back": {
          const result = Object.hasOwn(action, "result") ? (action.result as Json) : null;
          if (result !== null && this.returns.size < MAX_RETURNS) {
            const k = canonicalJson(result);
            if (!this.returns.has(k)) this.returns.set(k, result);
          }
          return { handled: null };
        }
        case "custom":
          return chooser.choose("custom", `custom:${String(action.name)}`, 2) === 0 ? { handled: null } : { failed: FAILURE, data: null };
        case "alert": {
          const buttons = Array.isArray(action.buttons) ? action.buttons.length : 0;
          const i = chooser.choose("alert", "alert", buttons + 1);
          return { handled: i === buttons ? null : i };
        }
        default:
          return { handled: null };
      }
    };
    const runner = new ActionRunner({
      getState: () => state,
      setState: (next) => {
        state = next;
      },
      // ノードの data を隠した data は、call の先からも見える（11.1 節）。
      scope: () => ({ data: nodeData ?? data, env }),
      actions: this.doc.actions,
      ...(this.options.functions === undefined ? {} : { functions: this.options.functions }),
      ...(this.options.strings === undefined ? {} : { strings: this.options.strings }),
      report,
      probe: (n) => notes.push(n),
      handler,
      fetch: (request: Json): Json => {
        const found = requestSamples(this.requests, request);
        const samples = found.length > 0 ? found : [null];
        const errors = requestErrors(this.requests, request);
        const failures = errors.length > 0 ? errors : [DEFAULT_FAILURE];
        const index = chooser.choose("fetch", "request", samples.length + failures.length, samples, failures);
        if (index < samples.length) return samples[index] as Json;
        const f = failures[index - samples.length] as JsonObject;
        throw new FetchError(typeof f.message === "string" ? f.message : FAILURE, (f.data ?? null) as Json);
      },
      reload: () => ({ handled: null }),
      loadMore: () => ({ handled: null }),
      scroll: () => {
        rendererOnly();
        return { handled: null };
      },
      focus: () => {
        rendererOnly();
        return true;
      },
      swipe: () => {
        rendererOnly();
        return { handled: null };
      },
    });
    const at = opAt(op);
    const write = (bind: string[], value: Json, bindAt: string): boolean => {
      try {
        state = setting(state, bind, value);
        return true;
      } catch {
        // 描画の入力欄と同じく、書けないパスには書かずに報告して続ける。
        report({ code: "invalidProp", location: bindAt });
        return false;
      }
    };
    if (op.source !== undefined) data = setData(data, op.source, op.value ?? null);
    else if (op.deck !== undefined) {
      op.deck.issues.forEach(report);
      const written = op.bind === null || op.bind === undefined || write(op.bind, op.value ?? null, `${at}.props.bind`);
      if (written && op.list !== undefined) await runner.run(op.list, `${at}.${op.event}`, op.locals);
    } else if (op.bind !== undefined && op.bind !== null) {
      const written = write(op.bind, op.value ?? null, op.reorders === true ? `${at}.props.reorder.bind` : op.entry !== null ? `${at}.props.bind` : `${at}.bind`);
      if (written && op.list !== undefined) await runner.run(op.list, `${at}.${op.reorders === true ? op.event : "onChange"}`, op.locals);
    } else if (op.list !== undefined) await runner.run(op.list, `${at}.${op.event}`, op.locals);
    // 開いた画面が返した値で onResult を走らせる（画面のユニットテストの実行器と同じ順・場所・上限）。
    // onResult は画面の data で走る（送ったノードの data は、call の先からも見えない。仕様 1.5 節・11.1 節。jar と同じ）。
    nodeData = undefined;
    let count = 0;
    while (++count <= MAX_RESULTS_PER_STEP) {
      const next = delivered.shift();
      if (next === undefined) break;
      await runner.run(next[0], "onResult", { result: next[1] });
    }
    const overflow = delivered.length > 0;
    let decks = snapshot.decks;
    if (op.deck !== undefined && !op.deck.bound && op.entry !== null && typeof op.value === "number") decks = { ...decks, [op.entry.location]: op.value };
    return { snapshot: { state, data, env, decks }, choices: chooser.made, issues, notes, testCodes, slots, overflow };
  }

  /** たどり着いた状態で、出ているノードの visible・props を評価して、報告と黙って null にしたものを集める。 */
  private inspect(snapshot: Snapshot, path: Trace[]): void {
    const issues: Array<{ code: string; location: string }> = [];
    const notes: EvaluationNote[] = [];
    const pass: Pass = { scope: this.scopeOf(snapshot), probe: (n) => notes.push(n) };
    const report = (issue: { code: string; location: string }) => issues.push(issue);
    for (const entry of this.nodes) {
      const locals = this.locals(entry, pass, report);
      if (locals === null) continue;
      this.props(entry, entry.location, pass, locals, report);
    }
    for (const issue of issues) this.addIssue(issue, path, snapshot, null);
    this.addNotes(notes, path, snapshot);
    const plain: Pass = { scope: this.scopeOf(snapshot) };
    for (const group of this.groups) {
      const parentLocals = this.locals(group.parent, plain);
      if (parentLocals === null) continue;
      // 兄弟からは、親に書いた data も見える（親自身からは見えない）。
      const member = group.members[0]?.[1];
      const data = member === undefined ? null : dataVisibleAt(member, member.path.length - 1, plain.scope.data);
      const locals = data === null ? parentLocals : { ...parentLocals, data };
      const shown = group.members.map(([, m]) => m.node.visible === undefined || truthy(this.evaluate(m.node.visible, plain, locals, "", null)));
      if (shown.filter(Boolean).length >= 2) group.samples.set(group.rows.length, [path, snapshot]);
      group.rows.push(shown);
    }
  }

  /** たどった状態の上で、出し分けている兄弟が 2 つ以上同時に出たもの（いつも一緒のものはかたまり、いつも出るかたまりは外す）。 */
  private overlaps(): void {
    for (const group of this.groups) {
      const byPattern = new Map<string, number[]>();
      group.members.forEach((_, i) => {
        const key = group.rows.map((row) => (row[i] === true ? "1" : "0")).join("");
        byPattern.set(key, [...(byPattern.get(key) ?? []), i]);
      });
      const units = [...byPattern.values()].filter((members) => !group.rows.every((row) => row[members[0] as number] === true));
      if (units.length < 2) continue;
      for (const [row, [path, snapshot]] of group.samples) {
        const shown = units.filter((u) => group.rows[row]?.[u[0] as number] === true);
        if (shown.length < 2 || shown.length === units.length) continue;
        const indices = shown
          .flat()
          .sort((a, b) => a - b)
          .map((i) => group.members[i] as [number, ExploreNode]);
        const code = indices.map(([i]) => String(i)).join(",");
        const message = `shown together: ${indices.map(([, m]) => m.node.id ?? m.location).join(", ")}`;
        const at = `${group.parent.location}.children`;
        this.add({ kind: "visibleOverlap", code, location: at, message, steps: path.map(traceStep), test: this.testFor(path, snapshot, { kind: "visibleOverlap", code, location: at }) });
      }
    }
  }

  /** before から after で変わった state の 1 段目のキーを、少数の候補でしか試していない値として覚える。 */
  private taint(before: Snapshot, after: Snapshot): void {
    const old = isObject(before.state) ? before.state : {};
    const now = isObject(after.state) ? after.state : {};
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (!Object.hasOwn(old, key) || !Object.hasOwn(now, key) || !strictlyEqual(old[key] as Json, now[key] as Json)) this.freeWritten.add(`state.${key}`);
    }
  }

  private isLoading(s: Snapshot): boolean {
    return Object.values(s.data).some((v) => isObject(v) && v.status === "loading");
  }

  /** 人が押す・入れるノードか（neverOperable で見るもの）。 */
  private isTappable(node: ScreenNode): boolean {
    return INPUT_TYPES.has(node.type) || USER_EVENTS.some((e) => Object.hasOwn(node.events, e) && eventRuns(e, node.type) && !(node.hasMenu && e !== "onSubmit"));
  }

  /** 押せるものに数えるノードか（deadEnd で見るもの）。 */
  private isUserOperable(node: ScreenNode, canMove: boolean): boolean {
    return (
      this.isTappable(node) ||
      node.hasMenu ||
      canMove ||
      OTHER_USER_EVENTS.some((e) => Object.hasOwn(node.events, e) && eventRuns(e, node.type) && !(node.type === "swipeCards" && SWIPE_EVENTS.includes(e)))
    );
  }

  /** 自分か先祖の visible・自分の disabled・囲む async の source・囲む panel の bind の先が、たどらない値を読むか。 */
  private readsUnexplored(entry: ExploreNode): boolean {
    const ancestors = entry.path.slice(0, -1);
    const panels = ancestors.filter((n) => n.type === "panel");
    if (panels.some((n) => typeof constantProp(n, "bind") !== "string")) return true;
    const disabled = Object.hasOwn(entry.node.props, "disabled") ? (entry.node.props.disabled as Json) : undefined;
    const paths = [
      ...entry.path.flatMap((n) => (n.visible === undefined ? [] : readPaths(n.visible))),
      ...readPaths(disabled),
      ...ancestors.filter((n) => n.type === "async" && n.source !== null).map((n) => `data.${n.source as string}`),
      ...panels.map((n) => `state.${constantProp(n, "bind") as string}`),
    ];
    const unexplored = [
      ...this.dataCandidates.filter(([, s]) => s.length === 0).map(([n]) => `data.${n}`),
      ...[...(entry.nodeData.at(-1)?.keys() ?? [])].map((name) => `data.${name}`),
      "env",
      ...this.freeInputs,
      ...this.freeWritten,
      ...this.resultWritten,
    ];
    return paths.some((p) => unexplored.some((u) => p === u || p.startsWith(`${u}.`) || p.startsWith(`${u}[`) || u.startsWith(`${p}.`)));
  }

  private addIssue(issue: { code: string; location: string }, path: Trace[], end: Snapshot, stepIssueAt: number | null): void {
    this.add({
      kind: "issue",
      code: issue.code,
      location: issue.location,
      message: issue.code,
      steps: path.map(traceStep),
      test: this.testFor(path, end, { kind: "issue", code: issue.code, location: issue.location, stepIssueAt }),
    });
  }

  /** 1 回の評価の印を足す。比べた文字は UTF-16 の順に足す（両実装で候補の順・上限が同じになるように）。 */
  private addNotes(notes: EvaluationNote[], path: Trace[], end: Snapshot): void {
    const textNotes = notes.filter((n) => n.kind === "comparedText").sort((a, b) => byUtf16(a.detail, b.detail));
    for (const note of [...textNotes, ...notes.filter((n) => n.kind !== "comparedText")]) this.addNote(note, path, end);
  }

  private addNote(note: EvaluationNote, path: Trace[], end: Snapshot): void {
    if (note.kind === "comparedText") {
      if (this.compared.size < MAX_COMPARED && [...note.detail].length <= MAX_COMPARED_LENGTH) this.compared.add(note.detail);
      return;
    }
    // visible・if の条件・disabled の式がパス 1 つだけなら「あれば出す」の書き方なので、無いキーを数えない。
    if (note.kind === "undefinedRead" && note.wholePath && isTruthyPlace(note.location)) return;
    if (note.kind === "undefinedRead" && this.isProvided(note.detail)) return;
    this.add({
      kind: note.kind,
      code: note.detail,
      location: note.location,
      message: `${note.kind} ${note.detail} (\${${note.source}})`,
      steps: path.map(traceStep),
      test: this.testFor(path, end, { kind: note.kind, code: note.detail, location: note.location }),
    });
  }

  /** 画面の外が入れるキーか（env の 1 段目と、レンダラがスクロールの様子を書く state）。 */
  private isProvided(path: string): boolean {
    const segments = path.split(/[.[]/);
    if (segments.length === 2 && segments[0] === "env") return true;
    return segments.length >= 2 && segments[0] === "state" && this.scrollStates.has(segments[1] as string);
  }

  private add(finding: ExploreFinding): void {
    const key = `${finding.kind}\u0000${finding.code}\u0000${finding.location}`;
    if (!this.findings.has(key)) this.findings.set(key, finding);
  }

  /** 手順を画面のユニットテストに書き直す。書けなければ null。 */
  private testFor(path: Trace[], end: Snapshot, check: Check): Json {
    const steps: Json[] = [];
    const actions: JsonObject = {};
    const fetch: Json[] = [];
    const navigate: Json[] = [];
    for (const trace of path) {
      const op = trace.op;
      if (trace.overflow) return null;
      if (op.source !== undefined) {
        steps.push({ data: { [op.source]: op.value ?? null } });
        continue;
      }
      const id = op.entry === null ? undefined : this.testIds.get(op.entry.location);
      if (id === undefined) return null;
      if (op.deck !== undefined) steps.push({ swipe: { id, direction: op.event === "onSwipeLeft" ? "left" : "right" } });
      else if (op.reorders === true) steps.push({ reorder: { id, from: 0, to: 1 } });
      else if (op.side !== undefined && op.pick !== undefined) steps.push({ swipeAction: { id, side: op.side, item: op.pick } });
      else if (op.pick !== undefined) steps.push({ menu: { id, item: op.pick } });
      else if (op.event === INPUT) steps.push({ input: { id, value: op.value ?? null } });
      else if (op.event === "onTap") steps.push({ tap: id });
      else steps.push({ event: { id, name: op.event } });
      for (const choice of trace.choices) {
        if (choice.kind === "fetch") fetch.push(fetchAnswer(choice));
        else if (choice.kind === "navigate") navigate.push(choiceAnswer(choice));
        else {
          const answer = choiceAnswer(choice);
          if (Object.hasOwn(actions, choice.key) && !strictlyEqual(actions[choice.key] as Json, answer)) return null;
          define(actions, choice.key, answer);
        }
      }
    }
    const start: JsonObject = {};
    for (const key of ["state", "data", "env"]) if (Object.hasOwn(this.given, key)) start[key] = this.given[key] as Json;
    // 後ろの結果なしは書かない。
    while (navigate.length > 0 && (navigate[navigate.length - 1] as JsonObject).handled === null) navigate.pop();
    if (navigate.length > 0) actions.navigate = navigate;
    if (Object.keys(actions).length > 0) start.actions = actions;
    if (fetch.length > 0) start.fetch = fetch;
    const test: JsonObject = { name: testName(check) };
    if (Object.keys(start).length > 0) test.given = start;
    const expect: JsonObject = { state: end.state };
    // 手の実行で出た報告は、実行器が手順で報告する列からその 1 つを除いたものを確かめる。
    if (check.stepIssueAt !== undefined && check.stepIssueAt !== null) {
      const reported = path.flatMap((t) => t.testCodes);
      if (check.stepIssueAt < reported.length) reported.splice(check.stepIssueAt, 1);
      expect.issues = reported;
    }
    steps.push({ expect });
    test.steps = steps;
    return test;
  }
}

/** データソースの値（`data.<名前>` で読める形）。base のほかのキーは残す。 */
function published(base: JsonObject, status: string, value: Json, error: Json): Json {
  return { ...base, status, value, error };
}

/** ノードの visible・アクションの condition（props の中は除く）か、ノードの props.disabled の場所か。 */
function isTruthyPlace(location: string): boolean {
  if (location.endsWith(".props.disabled")) return true;
  const last = location.slice(location.lastIndexOf(".") + 1);
  return (last === "visible" || last === "condition") && !location.includes(".props.");
}

/** テストの name：何を見つけたかと、このテストが何を確かめるか（両実装と同じ文）。 */
function testName(check: Check): string {
  const { kind, code, location } = check;
  if (kind === "issue" && check.stepIssueAt !== undefined && check.stepIssueAt !== null) return `報告 ${code}（${location}）が出ないこと`;
  if (kind === "issue") return `報告 ${code}（${location}）は描くときの評価で出るので確かめない。直した後の表示を expect に足す`;
  if (kind === "undefinedRead") return `${code} を読む（${location}）のは確かめない。直した後の表示を expect に足す`;
  if (kind === "typeMismatch") return `型の合わない ${code}（${location}）は確かめない。直した後の表示を expect に足す`;
  if (kind === "deadEnd") return "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す";
  if (kind === "visibleOverlap") return `${location} の子 ${code} が同時に出る。出ないはずの子を expect の hidden に足す`;
  return `${kind} ${code}（${location}）`;
}
