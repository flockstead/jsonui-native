// いくつもの画面をまとめて状態をたどる（jsonui-test.jar explore と同じ回し方。docs/spec/screen-explore.md の「コマンド」）。
// データの契約の見本を、データソースの値の候補と request の応答に渡し、全部を 1 回たどった後、onResult を持つ画面を、同じフォルダの
// 行き先の画面が back で返した値でたどり直す。公開の窓と見本のテストが使う。React に触れない。

import { canonicalJson } from "./canonical-json.ts";
import { isObject, type Json } from "./json.ts";
import { ScreenDocumentError, parseScreenDocument, type ScreenDocument } from "./screen-doc.ts";
import { ExploreAborted, exploreScreen, type ExploreLimits, type ExploreResult } from "./explore.ts";

export interface ExploreScreensOptions {
  /** 部品の束（`{"components": {…}}`）。 */
  readonly library?: Json;
  /** データの契約（schema/data-contract.schema.json の JSON そのまま）。 */
  readonly contract?: Json;
  readonly given?: Json;
  readonly limits?: Partial<ExploreLimits>;
  /** 1 画面の時間の上限（ミリ秒）。超えた画面は timedOut。 */
  readonly timeoutMs?: number;
  /** 全体を止める合図。 */
  readonly signal?: AbortSignal;
  /** 続けてこの時間（ミリ秒）たどったら、ほかの仕事に順を譲る（ブラウザで固まらないように）。 */
  readonly yieldMs?: number;
  /** 全体の締め切り（Date.now() のミリ秒）。過ぎたら、残りの画面は timedOut にしてたどらない。 */
  readonly deadline?: number;
  /**
   * 1 回目のたどりの結果の控え（画面の JSON → 結果）。同じ束・同じ契約で何度も回す呼び手が渡す。
   * たどり直し（onResult）の結果はほかの画面で変わるので控えない。
   */
  readonly cache?: Map<string, ExploreResult>;
}

/** 1 画面の結果。読めない画面は error、時間切れは timedOut（result は null）。 */
export interface ScreenExploration {
  readonly name: string;
  readonly result: ExploreResult | null;
  readonly timedOut: boolean;
  readonly error: string | null;
}

/** 既定の 1 画面の時間の上限（jar と同じ）。 */
const TIMEOUT_MS = 60_000;
/** onResult を探す深さの上限（jar と同じ）。 */
const MAX_DEPTH = 256;

const hasOnResult = (value: Json | undefined, depth = 0): boolean => {
  if (depth > MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.some((v) => hasOnResult(v, depth + 1));
  if (!isObject(value)) return false;
  return Object.hasOwn(value, "onResult") || Object.values(value).some((v) => hasOnResult(v as Json, depth + 1));
};

const folderOf = (name: string) => (name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "");
const baseOf = (name: string) => name.slice(name.lastIndexOf("/") + 1);

/** match のキーがどれも request にあって値が同じか。 */
export function matches(match: Readonly<Record<string, Json>>, request: Json): boolean {
  if (!isObject(request)) return false;
  return Object.entries(match).every(([k, v]) => Object.hasOwn(request, k) && canonicalJson(request[k] as Json) === canonicalJson(v));
}

type Row = { match: Readonly<Record<string, Json>>; sample: Json; errors?: Json };

/** データの契約の形が違う（jar と同じく、契約ごと断る）。 */
export class DataContractError extends Error {}

/** 契約の見本の行（`{match, sample, errors?}`）。契約が無ければ空。形が違えば DataContractError。 */
function contractRows(contract: Json | undefined): Row[] {
  if (contract === undefined || contract === null) return [];
  if (!isObject(contract) || !Array.isArray(contract.responses)) throw new DataContractError("responses（配列）が無い");
  return contract.responses.map((item, i) => {
    if (!isObject(item) || !isObject(item.match) || Object.keys(item.match).length === 0 || !Object.hasOwn(item, "sample")) {
      throw new DataContractError(`responses/${i}: match（1 つ以上のキー）と sample が要る`);
    }
    const row: Row = { match: item.match, sample: item.sample as Json };
    if (Object.hasOwn(item, "errors")) {
      const errors = item.errors;
      const bad = Array.isArray(errors) ? errors.findIndex((e) => !isObject(e) || typeof e.message !== "string") : -1;
      if (!Array.isArray(errors) || bad >= 0) throw new DataContractError(`responses/${i}/${Array.isArray(errors) ? `errors/${bad}` : "errors"}: errors は {message（文字）, data?} の配列`);
      row.errors = errors;
    }
    return row;
  });
}

/** 画面のデータソースごとの、契約の当たる見本の応答の全部（書いた順、同じ値は 1 つ）。 */
function responsesFor(doc: ScreenDocument, rows: readonly Row[]): Map<string, Json[]> {
  const out = new Map<string, Json[]>();
  for (const [name, declared] of doc.data) {
    const seen = new Set<string>();
    const samples = rows.filter((r) => matches(r.match, declared.request)).map((r) => r.sample).filter((s) => !seen.has(canonicalJson(s)) && seen.add(canonicalJson(s)) !== undefined);
    if (samples.length > 0) out.set(name, samples);
  }
  return out;
}

/**
 * 画面（名前 → 画面の JSON。名前はフォルダを `/` でつないだもの）を全部たどる。並びは渡した順。
 * ルートが body も type も持たないもの（アプリの文書・テーマなど）は読み飛ばす。
 */
export async function exploreScreens(screens: ReadonlyArray<{ name: string; json: Json }>, options: ExploreScreensOptions = {}): Promise<ScreenExploration[]> {
  const read: Array<{ name: string; json: Json; doc: ScreenDocument | null; error: string | null }> = [];
  for (const { name, json } of screens) {
    if (!isObject(json) || (!Object.hasOwn(json, "body") && !Object.hasOwn(json, "type"))) continue;
    try {
      read.push({ name, json, doc: parseScreenDocument(json, options.library ?? null), error: null });
    } catch (error) {
      if (!(error instanceof ScreenDocumentError)) throw error;
      read.push({ name, json, doc: null, error: error.message });
    }
  }
  const rows = contractRows(options.contract);
  const requests = rows;
  const one = async (name: string, doc: ScreenDocument, results: Map<string, Json[]>): Promise<ScreenExploration> => {
    const outer = options.signal;
    if (outer?.aborted === true) throw new ExploreAborted("aborted");
    const now = Date.now();
    const deadline = Math.min(now + (options.timeoutMs ?? TIMEOUT_MS), options.deadline ?? Number.POSITIVE_INFINITY);
    if (deadline <= now) return { name, result: null, timedOut: true, error: null };
    try {
      const result = await exploreScreen(doc, {
        ...(options.given === undefined ? {} : { given: options.given }),
        ...(options.limits === undefined ? {} : { limits: options.limits }),
        responses: responsesFor(doc, rows),
        requests,
        results,
        deadline,
        ...(outer === undefined ? {} : { signal: outer }),
        ...(options.yieldMs === undefined ? {} : { yieldMs: options.yieldMs }),
      });
      return { name, result, timedOut: false, error: null };
    } catch (error) {
      if (error instanceof ExploreAborted && error.timedOut) return { name, result: null, timedOut: true, error: null };
      throw error;
    }
  };
  const outcomes: ScreenExploration[] = [];
  for (const r of read) {
    if (r.doc === null) {
      outcomes.push({ name: r.name, result: null, timedOut: false, error: r.error });
      continue;
    }
    const key = canonicalJson(r.json);
    const cached = options.cache?.get(key);
    const outcome = cached === undefined ? await one(r.name, r.doc, new Map()) : { name: r.name, result: cached, timedOut: false, error: null };
    if (cached === undefined && outcome.result !== null) options.cache?.set(key, outcome.result);
    outcomes.push(outcome);
  }
  // navigate の onResult を、同じフォルダの行き先の画面が 1 回目に back で返した値でたどり直す（たどり直しの returns は使わない）。
  const firstReturns = outcomes.map((o) => o.result?.returns ?? []);
  const libraryHasOnResult = hasOnResult(options.library ?? null);
  for (const [i, r] of read.entries()) {
    if (r.doc === null || (!libraryHasOnResult && !hasOnResult(r.json))) continue;
    const results = new Map<string, Json[]>();
    for (const [j, o] of outcomes.entries()) {
      const returns = firstReturns[j] as Json[];
      if (returns.length > 0 && folderOf(o.name) === folderOf(r.name)) results.set(baseOf(o.name), returns);
    }
    if (results.size > 0) outcomes[i] = await one(r.name, r.doc, results);
  }
  return outcomes;
}
