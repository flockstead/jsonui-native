// 画面の状態をたどる検査（explore.ts）の手とアプリへの返事の選び方。両実装の ExploreRuns（Operation・Choice・Chooser・Trace）と
// 同じ決まり（docs/spec/screen-explore.md）。React に触れない。

import type { Json } from "./json.ts";
import type { ActionList } from "./action-parse.ts";
import type { ScreenNode } from "./screen-doc.ts";

/** 探索で失敗の返事に使う文言。 */
export const FAILURE = "explore";
/** 失敗の見本の無いときの失敗。 */
export const DEFAULT_FAILURE: Json = { message: FAILURE, data: null };

/** 木の中のノード 1 つ（場所・道・道の各ノードが親の template・sectionHeader か・親のどのスロットか）。 */
export interface ExploreNode {
  readonly node: ScreenNode;
  readonly location: string;
  readonly path: readonly ScreenNode[];
  /** 道の各ノードの場所。 */
  readonly locations: readonly string[];
  readonly viaTemplate: readonly boolean[];
  readonly slotKeys: ReadonlyArray<string | null>;
  /** 道の各ノードから見える、先祖のノードの data（名前 → 読み込む前の値。内側が優先）。 */
  readonly nodeData: ReadonlyArray<ReadonlyMap<string, Json>>;
  readonly inTemplate: boolean;
  readonly templateDepth: number;
  readonly inSectionHeader: boolean;
  /** 囲む部品の使う側の id と自分の id を `/` でつないだ名前（部品の中でなければ null）。 */
  readonly scopedId: string | null;
}

/** swipeCards を払う手の、いちばん上の番号を決めるときの報告と、bind で番号を持つか。 */
export interface DeckSwipe {
  readonly issues: ReadonlyArray<{ code: string; location: string }>;
  readonly bound: boolean;
}

/** 1 つの手。イベントを起こす・入力部品に値を入れる・データソースに値が届く、のどれか。 */
export interface Operation {
  readonly entry: ExploreNode | null;
  readonly event: string;
  readonly list: ActionList | undefined;
  readonly locals: Readonly<Record<string, Json>>;
  readonly value?: Json;
  /** 書く先（`state` の下のパス）。 */
  readonly bind?: string[] | null;
  readonly source?: string;
  /** ノードでない手（バーのボタン・検索欄）の場所と id。 */
  readonly place?: string;
  readonly placeId?: string;
  /** 文字・数・日付の入力（とその確定）の手か。 */
  readonly free?: boolean;
  readonly pick?: number;
  readonly side?: string;
  readonly deck?: DeckSwipe;
  /** list の行を並べ替える手（1 行目を 2 行目の後ろへ）か。bind に value を書いてから list を実行する。 */
  readonly reorders?: boolean;
}

/** 手の場所（ノード・バーは場所、データの応答は `data.<名前>`）。 */
export const opAt = (op: Operation): string => op.entry?.location ?? op.place ?? `data.${op.source ?? ""}`;

export type ChoiceKind = "custom" | "fetch" | "alert" | "navigate";

/** アプリへの返事の選び方 1 つ。arity 通りのうち index 番目を選んだ。values は取得の成功の値・navigate の結果の候補。 */
export interface Choice {
  readonly kind: ChoiceKind;
  readonly key: string;
  readonly arity: number;
  readonly index: number;
  readonly values: readonly Json[];
  readonly failures: readonly Json[];
}

/** 手順の表の書き方。 */
export function choiceLabel(c: Choice): string {
  switch (c.kind) {
    case "alert":
      return c.index === c.arity - 1 ? "dismiss" : `button:${c.index}`;
    case "navigate":
      if (c.index === 0) return "noResult";
      return c.values.length === 1 ? "result" : `result:${c.index - 1}`;
    case "fetch":
      if (c.index >= c.values.length) return c.failures.length <= 1 ? "failure" : `failure:${c.index - c.values.length}`;
      return c.values.length === 1 ? "success" : `success:${c.index}`;
    default:
      return c.index === 0 ? "success" : "failure";
  }
}

/** 画面のユニットテストの given.fetch の 1 つ（取得だけ）。失敗の data は null なら書かない。 */
export function fetchAnswer(c: Choice): Json {
  if (c.index < c.values.length) return { ok: c.values[c.index] as Json };
  const failure = (c.failures[c.index - c.values.length] ?? DEFAULT_FAILURE) as { message?: Json; data?: Json };
  const data = failure.data ?? null;
  const message = failure.message ?? FAILURE;
  return data === null ? { fail: message } : { fail: message, data };
}

/** 画面のユニットテストの given.actions の値。 */
export function choiceAnswer(c: Choice): Json {
  if (c.kind === "navigate") return { handled: c.values[c.index - 1] ?? null };
  if (c.kind === "alert") return { handled: c.index === c.arity - 1 ? null : c.index };
  return c.index === 0 ? { handled: null } : { failed: FAILURE };
}

/** 決めた選び方 forced を順に使い、尽きたら 0 を選んで、選んだものを made に残す。 */
export class Chooser {
  readonly made: Choice[] = [];
  private readonly forced: readonly number[];

  constructor(forced: readonly number[]) {
    this.forced = forced;
  }

  choose(kind: ChoiceKind, key: string, arity: number, values: readonly Json[] = [], failures: readonly Json[] = []): number {
    const f = this.forced[this.made.length];
    const index = f === undefined ? 0 : Math.min(Math.max(f, 0), arity - 1);
    this.made.push({ kind, key, arity, index, values, failures });
    return index;
  }
}

/** 1 つの手とアプリへの返事の選び方。testCodes は画面のテストの実行器がこの手で報告する code の列。 */
export interface Trace {
  readonly op: Operation;
  readonly choices: readonly Choice[];
  readonly testCodes: readonly string[];
  /** onResult が 1 つの手の上限を超えて続いたか。 */
  readonly overflow: boolean;
}

/** 手順の表の 1 手。 */
export interface ExploreStep {
  readonly node: string | null;
  readonly location: string;
  readonly event: string;
  readonly outcomes: string[];
  readonly value: Json | null;
}

export function traceStep(t: Trace): ExploreStep {
  const op = t.op;
  return {
    node: op.entry?.node.id ?? op.placeId ?? null,
    location: opAt(op),
    event: op.event,
    outcomes: t.choices.filter((c) => c.arity > 1 || c.kind !== "navigate").map(choiceLabel),
    // swipeCards を払う手・行を並べ替える手の value は bind に書く値（探索の中のこと）なので出さない。
    value: op.deck !== undefined || op.reorders === true ? null : (op.value ?? null),
  };
}

/** signal で止めた、または deadline を過ぎた。 */
export class ExploreAborted extends Error {
  readonly timedOut: boolean;
  constructor(message: string, timedOut = false) {
    super(message);
    this.timedOut = timedOut;
  }
}

/** ほかの仕事に順を譲る（setTimeout より裏のタブで遅らされにくい MessageChannel を使えれば使う）。 */
export function yieldToBrowser(): Promise<void> {
  if (typeof MessageChannel === "undefined") return new Promise((resolve) => setTimeout(resolve, 0));
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}
