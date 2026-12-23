// データの契約（#1070）：データソースに見本の応答を結び付け、画面の式が読む `data.<名前>.value.…` と、
// `list` などの項目（`item.…`）の中のパスが見本の応答にあるかを見る純粋な関数。
//
// 契約（schema/data-contract.schema.json）は `responses` の並び。1 つは `match`（データソースの `request` と比べるキーと値。
// 全部が同じ値なら当てる。`request` の中身はライブラリが解釈しないので、どのキーで引くかはアプリが決める）と
// `sample`（見本の応答。`value` に入る値）。先に書いたものが勝つ。
//
// 見本の決まり:
// - オブジェクトのキーは、その応答が返しうるキー。無いキーを読む式は報告する（式の値は null になる）。
// - `null` は「返さないことがある・形を決めない」。その先は見ない。
// - 配列は、項目のどれか 1 つにキーがあればよい（項目ごとに形が違う応答も書ける）。空の配列は項目の形を決めない。
// 当てる契約が無いデータソース・式で組み立てたキー（`data.a.value[state.k]`）・`value` でない所（`status` など）は見ない。
// `items` が並び 1 つか、項目を変えない配列の関数（slice・filter・sortBy など）の 1 つ目の引数のときだけ、項目の形を引き継ぐ。
// 部品（`@component/<名前>`）の中身は、使う所で渡した args の形（使う所すべてを重ねたもの）で `args.…` を見る。
// 部品の中の data は使う所で見える data で引く（使う所ごとに食い違う名前は見ない）。部品が部品を使うときは、args の形が
// 増えなくなるまで集めてから知らせる。ノードの data の request は外の範囲で見る（11.1 節）。
// `actions.<名前>` の中は、呼ぶ call で渡した args の形（呼ぶ所すべてを重ねたもの）で `args.…` を見る。
// `setState` で見本の値（`${item}`・`${args.s}`・`${data.x.value.y}` など）を入れる state のパスは、入れる値の見本で `state.…` を見る（#1535）。
// ほかの書き方（定数・形の分からない式・入力の bind・scrollState・式で組み立てた path）でも書くパスと、初めの値が null でないパスは見ない。
// 見本の値の型（null は決めない）で、式の型の食い違い（release-values.ts）も見る。読み込む前は null なので、型に null を足す。
// state だけで分かる食い違いは checkValues が知らせるので、見本の型で増えた分だけを kind value で返す。
// 行の errors（失敗の見本。#1430）があれば、data.<名前>.error.data.… と、当たる request アクションの onFailure の中の
// result.error.data.… も同じ決まりで見る（errors の data を省いた見本は null で、その先は見ない）。
// React に触れない。

import { isObject, type Json } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { segments } from "./sample.ts";
import { arrayChain, memberChains, type ChainStep } from "./expression-reads.ts";
import { suggestion } from "./release-types.ts";
import { stateTypes, T_ANY, T_NULL, typeOfValue, valueProblems, type RootTypes } from "./release-values.ts";

/** 契約の 1 つ：`request` と比べるキーと値、見本の応答、失敗の見本の data（`errors` の各 `data`。省いたものは null）。 */
export interface DataResponse {
  match: Readonly<Record<string, Json>>;
  sample: Json;
  errors?: readonly Json[];
}

export interface DataContract {
  responses: readonly DataResponse[];
}

export interface DataIssue {
  path: string;
  message: string;
  /** 見本の応答の型と食い違う式（release-values.ts と同じ種類）。無ければ見本に無いパスを読む式。 */
  kind?: "value";
}

/** 項目のスコープ（`item`）を作るスロット。`empty`・`header`・`footer` などでは `item` は無い。 */
const ITEM_SLOTS = new Set(["template", "leftOverlay", "rightOverlay", "sectionHeader", "onSwipeLeft", "onSwipeRight"]);
/** 項目のスコープを別のもの（map のピン・table の行など）にするスロット。形は見ない（外の item を見せない）。 */
const OTHER_ITEM_SLOTS = new Set(["onPinTap", "onRowTap"]);
/** アクションの結果（result）を受ける列のキー（request・custom の onSuccess・onFailure、navigate の onResult）。 */
const RESULT_SLOTS: ReadonlySet<string> = new Set(["onSuccess", "onFailure", "onResult"]);

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** たどる深さと、中身を見る部品の数の上限（壊れた・巨大な文書で止まるため）。 */
const MAX_WALK = 512;
const MAX_COMPONENTS = 1000;
const MAX_CANDIDATES = 10000;
/** 部品の args の形が増えなくなるまで回す回数の上限（部品が部品を使うとき）。 */
const MAX_ROUNDS = 10;

function equal(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i] ?? null));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k] ?? null, b[k] ?? null));
  }
  return false;
}

/** 契約の JSON を読む。形が違う所は errors に場所付きで返し、読めた所だけを使う。 */
export function parseDataContract(json: Json): { contract: DataContract; errors: string[] } {
  const errors: string[] = [];
  const responses: DataResponse[] = [];
  if (!isObject(json)) return { contract: { responses }, errors: ["契約はオブジェクトで書く"] };
  for (const key of Object.keys(json)) if (key !== "responses" && key !== "$schema") errors.push(`/${key}: 知らないキー（使えるキー: responses）`);
  const raw = json.responses;
  if (!Array.isArray(raw)) {
    errors.push("/responses: 配列で書く");
    return { contract: { responses }, errors };
  }
  raw.forEach((item, i) => {
    const at = `/responses/${i}`;
    if (!isObject(item)) {
      errors.push(`${at}: オブジェクトで書く`);
      return;
    }
    for (const key of Object.keys(item)) if (key !== "match" && key !== "sample" && key !== "errors" && key !== "description") errors.push(`${at}/${key}: 知らないキー（使えるキー: match・sample・errors・description）`);
    if (Object.hasOwn(item, "errors")) {
      // 失敗の見本（状態をたどる検査が読む）。形だけ確かめる。
      if (!Array.isArray(item.errors)) errors.push(`${at}/errors: {message, data?} の配列で書く`);
      else item.errors.forEach((error, j) => {
        if (!isObject(error) || typeof error.message !== "string") errors.push(`${at}/errors/${j}: message（文字）を持つオブジェクトで書く`);
        else for (const key of Object.keys(error)) if (key !== "message" && key !== "data") errors.push(`${at}/errors/${j}/${key}: 知らないキー（使えるキー: message・data）`);
      });
    }
    if (!isObject(item.match) || Object.keys(item.match).length === 0) errors.push(`${at}/match: 1 つ以上のキーを持つオブジェクトで書く`);
    else if (!Object.hasOwn(item, "sample")) errors.push(`${at}/sample: 見本の応答が無い`);
    else {
      const failures = Array.isArray(item.errors) ? item.errors.filter((e) => isObject(e) && typeof e.message === "string").map((e) => (isObject(e) ? (e.data ?? null) : null)) : [];
      responses.push(failures.length > 0 ? { match: item.match, sample: item.sample ?? null, errors: failures } : { match: item.match, sample: item.sample ?? null });
    }
  });
  return { contract: { responses }, errors };
}

/** request（データソースの request か request アクションの request）に当たる行の失敗の見本の data の全部。無ければ undefined。 */
function errorsFor(request: Json | undefined, contract: DataContract): Json[] | undefined {
  if (!isObject(request)) return undefined;
  const out: Json[] = [];
  for (const response of contract.responses) {
    if (!response.errors || !Object.entries(response.match).every(([k, v]) => Object.hasOwn(request, k) && equal(request[k] ?? null, v))) continue;
    out.push(...response.errors);
  }
  return out.length === 0 || out.length > MAX_CANDIDATES ? undefined : out;
}

/** データソースの宣言に当てる見本。当てる契約が無ければ undefined。 */
function sampleFor(source: Json | undefined, contract: DataContract): Json | undefined {
  if (!isObject(source) || !isObject(source.request)) return undefined;
  const request = source.request;
  for (const response of contract.responses) {
    if (Object.entries(response.match).every(([k, v]) => Object.hasOwn(request, k) && equal(request[k] ?? null, v))) return response.sample;
  }
  return undefined;
}

const typeName = (value: Json): string =>
  value === null ? "null" : Array.isArray(value) ? "配列" : isObject(value) ? "オブジェクト" : typeof value === "string" ? "文字列" : typeof value === "number" ? "数値" : "真偽値";

const stepText = (step: NonNullable<ChainStep>): string =>
  "index" in step ? `[${step.index}]` : step.dotted ? `.${step.key}` : `['${step.key}']`;

/**
 * 見本の値の候補（配列の項目を重ねたもの）を並びに沿って下る。読めない所があれば message、
 * 形を決めない所（null・空の配列・空のオブジェクトを式のキーで引く所）に来たら values は null、最後まで下れたら最後の候補を返す。
 */
function descend(start: Json[], steps: readonly ChainStep[], label: string): { values: Json[] | null; message?: string } {
  let values = start;
  let text = label;
  for (const step of steps) {
    if (values.some((v) => v === null)) return { values: null };
    if (step === null) {
      // 式のキー（`days[state.date]`）：どのキーで引くか分からないので、見本のそのオブジェクトの全部の値（配列なら全部の項目）を
      // 候補にして先を確かめる（#1481）。キーが無いことは見本からは言えないので知らせない。配列・オブジェクトでない値・空なら形を決めない。
      const next: Json[] = [];
      for (const value of values) {
        if (Array.isArray(value)) next.push(...value);
        else if (isObject(value)) next.push(...Object.values(value).map((v) => v ?? null));
        else return { values: null };
      }
      if (next.length === 0 || next.length > MAX_CANDIDATES) return { values: null };
      values = next;
      text += "[…]";
      continue;
    }
    const next: Json[] = [];
    let open = false;
    const wrong = new Set<string>();
    for (const value of values) {
      if (Array.isArray(value)) {
        const index = "index" in step ? step.index : step.dotted && /^(0|[1-9][0-9]*)$/.test(step.key) ? Number(step.key) : -1;
        if (index >= 0 && Number.isInteger(index)) {
          if (value.length === 0) open = true;
          for (const element of value) next.push(element);
        } else wrong.add("配列");
      } else if (isObject(value) && !("index" in step)) {
        if (Object.hasOwn(value, step.key)) next.push(value[step.key] ?? null);
      } else wrong.add(typeName(value));
    }
    // 候補が多すぎるなら形を決めない（大きな見本で止まらないため。list の項目の上限と同じ）。
    if (next.length > MAX_CANDIDATES) return { values: null };
    if (next.length === 0) {
      if (open) return { values: null };
      const where = `${text}${stepText(step)}`;
      if (wrong.size > 0) return { values: null, message: `${text} は見本の応答では${[...wrong].join("・")}で、${where} は読めない（null になる）` };
      return { values: null, message: `${where} が見本の応答に無い（null になる）` };
    }
    values = next;
    text += stepText(step);
  }
  return { values };
}

/** `list` の `key`・`section`、`paging` の `items`・`cursor`・`hasMore` のような、点で区切ったパス（`sku.code`）の並び。 */
const dottedSteps = (path: string): ChainStep[] => path.split(".").map((key) => ({ key, dotted: true }));

/** 部品の args の名前 → 渡る値の見本の候補（どれかの使う所で形が分からなければ null）。 */
type ArgSamples = Map<string, Json[] | null>;

/** 部品の使われ方：args の候補と、使う所で見える data の名前（使う所で食い違う名前は undefined＝見ない）。 */
type CallSite = { args: ArgSamples; data: Map<string, Json | undefined>; failures: Map<string, Json[] | undefined> };

/** パスの段（`a.b`）。式で組み立てたもの・空の段があれば null。 */
const pathSteps = (path: string): string[] | null => (path.includes("${") || path.split(".").some((s) => s === "") ? null : path.split("."));

/** state の中の段の初めの値（無ければ null）。 */
function initialAt(state: Json | undefined, steps: readonly string[]): Json {
  let at: Json | undefined = state;
  for (const step of steps) {
    if (!isObject(at) || !Object.hasOwn(at, step)) return null;
    at = at[step];
  }
  return at ?? null;
}

/** setState・入力・scrollState が書く state のパス（setState の分は値も）。式で組み立てた path があれば dynamic。 */
function stateWriters(document: Json, library: Json | null): { others: string[][]; dynamic: boolean } {
  const others: string[][] = [];
  let dynamic = false;
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > MAX_WALK) {
      dynamic = true;
      return;
    }
    if (at === "/state") return;
    if (Array.isArray(value)) {
      value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    for (const key of ["bind", "scrollState"]) {
      const path = value[key];
      if (typeof path !== "string") continue;
      const steps = pathSteps(path);
      if (steps === null) dynamic = true;
      else others.push(steps);
    }
    if (value.type === "setState" && typeof value.path === "string" && pathSteps(value.path) === null) dynamic = true;
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${key}`, depth + 1);
  };
  visit(document, "", 0);
  if (library !== null) visit(library, "/library", 0);
  return { others, dynamic };
}

const overlaps = (a: readonly string[], b: readonly string[]): boolean => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * 画面ドキュメントの式が、データの契約の見本に無いパスを読む所。
 * library は部品の束の JSON（`{ components }`）。画面が使う束の部品の中身も、使う所から渡した args の形で見る（場所は `(束)` から始める）。
 */
export function checkDataContract(document: Json, contract: DataContract, library: Json | null = null): DataIssue[] {
  if (contract.responses.length === 0 || !isObject(document)) return [];
  const out: DataIssue[] = [];
  const seen = new Set<string>();
  const report = (path: string, message: string): void => {
    const key = `${path}\n${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path, message });
  };

  // データの名前 → 見本（契約が無ければ undefined。ノードの data が外の同じ名前を隠す）。部品の中は item が見えず args が見える。
  // failures はデータの名前 → 失敗の見本の data（契約の errors。無ければ undefined）。result は request アクションの onFailure の中の
  // result.error.data の候補（ほかの所では null）。
  type Scope = {
    data: ReadonlyMap<string, Json | undefined>;
    failures: ReadonlyMap<string, Json[] | undefined>;
    item: Json[] | null;
    args: ArgSamples | null;
    result: Json[] | null;
  };
  const withData = (scope: Scope, data: Json | undefined): Scope => {
    if (!isObject(data)) return scope;
    const names = new Map(scope.data);
    const failures = new Map(scope.failures);
    for (const [name, source] of Object.entries(data)) {
      names.set(name, sampleFor(source as Json, contract));
      failures.set(name, isObject(source) ? errorsFor(source.request, contract) : undefined);
    }
    return { ...scope, data: names, failures };
  };

  // setState で見本の値を入れる state のパス → 入れる値の候補（形の分からない書き込みがあれば null）。集める回ごとに作り直す。
  let stateSets = new Map<string, Json[] | null>();
  const writers = stateWriters(document, library);
  const initialState = document.state;
  /** `state.…` の並びが、見本の値だけを入れるパスの下を読むなら、そのパスと候補。 */
  const stateSamples = (steps: readonly ChainStep[]): { path: string[]; values: Json[] } | null => {
    if (writers.dynamic) return null;
    for (const [joined, values] of stateSets) {
      const path = joined.split(".");
      if (values === null || path.length > steps.length) continue;
      if (!path.every((key, i) => { const step = steps[i]; return step !== null && step !== undefined && "key" in step && step.key === key; })) continue;
      if (initialAt(initialState, path) !== null) return null;
      if (writers.others.some((other) => overlaps(other, path))) return null;
      // 上下の別のパスへの setState も見ない。
      for (const [other] of stateSets) if (other !== joined && overlaps(other.split("."), path)) return null;
      return { path, values };
    }
    return null;
  };
  const recordSet = (path: Json | undefined, value: Json | undefined, scope: Scope): void => {
    if (!recording || typeof path !== "string" || pathSteps(path) === null) return;
    const values = value === undefined ? [null] : valueSamples(value, scope);
    const before = stateSets.get(path);
    if (before === null || values === null || values.some((v) => v === null) || (before?.length ?? 0) + values.length > MAX_CANDIDATES) stateSets.set(path, null);
    else stateSets.set(path, [...(before ?? []), ...values]);
  };

  /** 並び 1 つが読む見本の候補。形を決めない・見ないなら null（message は読めない所）。 */
  const resolve = (root: string, steps: readonly ChainStep[], scope: Scope): { values: Json[] | null; message?: string } => {
    if (root === "state") {
      const found = stateSamples(steps);
      if (found === null) return { values: null };
      const label = `state.${found.path.join(".")}`;
      const result = descend(found.values, steps.slice(found.path.length), label);
      return result.message ? { ...result, message: `${result.message.replace(/）$/, "")}。${label} は setState で入れる値の見本から）` } : result;
    }
    if (root === "item") return scope.item === null ? { values: null } : descend(scope.item, steps, "item");
    if (root === "args") {
      const [name, ...rest] = steps;
      if (scope.args === null || !name || !("key" in name)) return { values: null };
      const values = scope.args.get(name.key);
      return values === undefined || values === null ? { values: null } : descend(values, rest, `args${stepText(name)}`);
    }
    if (root === "result") {
      // request アクションの onFailure の result.error.data.…（契約の失敗の見本）だけを見る。
      const [error, data, ...tail] = steps;
      if (scope.result === null || !error || !("key" in error) || error.key !== "error" || !data || !("key" in data) || data.key !== "data") return { values: null };
      return descend(scope.result, tail, "result.error.data");
    }
    const [name, value, ...rest] = steps;
    if (!name || !("key" in name) || !scope.data.has(name.key)) return { values: null };
    if (value && "key" in value && value.key === "error") {
      // data.<名前>.error.data.…（契約の失敗の見本）。
      const failures = scope.failures.get(name.key);
      const [data, ...tail] = rest;
      if (failures === undefined || !data || !("key" in data) || data.key !== "data") return { values: null };
      return descend(failures, tail, `data.${name.key}.error.data`);
    }
    const sample = scope.data.get(name.key);
    if (sample === undefined || !value || !("key" in value) || value.key !== "value") return { values: null };
    return descend([sample], rest, `data.${name.key}.value`);
  };

  const ROOTS = ["data", "item", "args", "result"];
  /** 見本に無いパスを読む所を探す根（state は setState で見本の値を入れたパスだけ）。 */
  const READ_ROOTS = [...ROOTS, "state"];
  const rootSet: ReadonlySet<string> = new Set(ROOTS);
  const state = stateTypes(document, library);
  /**
   * 見本の応答の型で、式の型の食い違いを見る（release-values.ts）。見本の値の型（null は決めない）に、読み込む前の null を足す。
   * state だけで分かる食い違いは checkValues が知らせるので、見本の型で増えた分だけを知らせる。
   */
  const checkTypes = (value: string, scope: Scope, path: string, at: string): void => {
    const roots: RootTypes = {
      roots: rootSet,
      at(root, steps) {
        const { values } = resolve(root, steps, scope);
        if (values === null || values.length === 0 || values.some((v) => v === null)) return null;
        let types = T_NULL;
        for (const value of values) types |= typeOfValue(value);
        return types === T_ANY ? null : types;
      },
    };
    const before = new Set(valueProblems(value, path, state));
    for (const problem of valueProblems(value, path, state, roots)) {
      if (before.has(problem)) continue;
      const key = `${at}\n${problem}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ path: at, message: `${problem}（型はデータの契約の見本の応答から）`, kind: "value" });
    }
  };
  /** 値 1 つ（式 1 つの文字か定数）が取りうる見本の候補。式で形が分からなければ null。 */
  const valueSamples = (value: Json | undefined, scope: Scope): Json[] | null => {
    if (value === undefined) return null;
    if (typeof value !== "string") return [value];
    if (!value.includes("${")) return [value];
    const parts = segments(value);
    const only = parts.length === 1 ? parts[0] : undefined;
    if (!only || only.kind !== "expression") return null;
    const chain = arrayChain(only.source, ROOTS);
    return chain === null ? null : resolve(chain.root, chain.steps, scope).values;
  };

  /** items の式・値から、項目の見本の候補を作る。形を決めないなら null。 */
  const itemsOf = (items: Json | undefined, scope: Scope, at: string): Json[] | null => {
    const values = valueSamples(items, scope);
    if (values === null || typeof items !== "string") return Array.isArray(items) ? items : null;
    if (values.some((v) => v === null)) return null;
    const arrays = values.filter((v): v is Json[] => Array.isArray(v));
    if (arrays.length === 0) {
      if (!recording) report(at, `items の ${items.slice(2, -1)} は見本の応答では${[...new Set(values.map(typeName))].join("・")}で、配列でない（項目が出ない）`);
      return null;
    }
    const elements: Json[] = [];
    for (const array of arrays) for (const element of array) elements.push(element);
    return elements.length === 0 || elements.length > MAX_CANDIDATES ? null : elements;
  };

  /** list・grid の key・section（項目の中のパス）が、項目の見本にあるか（#1504）。 */
  const checkItemPaths = (props: Json | undefined, items: Json[] | null, at: string): void => {
    if (items === null || !isObject(props)) return;
    for (const [key, effect] of [["key", "項目のキーは i:<番号> になる"], ["section", "見出しで区切られない"]] as const) {
      const path = props[key];
      if (typeof path !== "string" || path === "" || path.includes("${")) continue;
      const { message } = descend(items, dottedSteps(path), "item");
      if (message) report(`${at}/${key}`, `${key} の ${path} を項目から引けない：${message.replace("（null になる）", `（${effect}）`)}`);
    }
  };

  /** paging の items・cursor・hasMore（1 ページ分の応答の中のパス）が、データソースに当たる見本の応答にあるか（#1504）。 */
  const checkPaging = (source: Json, at: string): void => {
    if (!isObject(source) || !isObject(source.paging)) return;
    const sample = sampleFor(source, contract);
    if (sample === undefined) return;
    const effects = { items: "続きを足せない", cursor: "続きも 1 ページ目と同じ cursor で読む", hasMore: "続きがあると分からない" } as const;
    for (const [key, effect] of Object.entries(effects)) {
      const path = source.paging[key];
      if (typeof path !== "string" || path === "") continue;
      const { message } = descend([sample], dottedSteps(path), "応答");
      if (message) report(`${at}/paging/${key}`, `paging の ${key} の ${path} が見本の応答から引けない：${message.replace("（null になる）", `（${effect}）`)}`);
    }
  };

  // 使う所で渡した args と見える data（部品の名前ごと）と、中身を見る順。
  let calls = new Map<string, CallSite>();
  let order: string[] = [];
  let recording = true;
  const definitions = (source: Json | null): Record<string, Json> => (isObject(source) && isObject(source.components) ? source.components : {});
  const own = definitions(document);
  const shared = definitions(library);
  const definitionOf = (name: string): Json | undefined => (Object.hasOwn(own, name) ? own[name] : Object.hasOwn(shared, name) ? shared[name] : undefined);
  const recordCall = (name: string, args: Json | undefined, scope: Scope): void => {
    if (!recording) return;
    const definition = definitionOf(name);
    if (!isObject(definition)) return;
    const defaults = isObject(definition.args) ? definition.args : {};
    const given = isObject(args) ? args : {};
    let site = calls.get(name);
    if (site === undefined) {
      site = { args: new Map(), data: new Map(scope.data), failures: new Map(scope.failures) };
      calls.set(name, site);
      order.push(name);
    } else {
      // 使う所ごとに見える data が違う名前は、部品の中では見ない。
      for (const [key, sample] of site.data) if (!scope.data.has(key) || scope.data.get(key) !== sample) site.data.set(key, undefined);
      for (const [key, failures] of site.failures) if (!scope.failures.has(key) || scope.failures.get(key) !== failures) site.failures.set(key, undefined);
    }
    addArgs(site.args, defaults, given, scope);
  };
  /** 宣言した引数だけ（宣言していない引数は報告して除かれ、中身からは見えない。1.6 節）の候補を足す。 */
  const addArgs = (into: ArgSamples, defaults: Readonly<Record<string, Json>>, given: Readonly<Record<string, Json>>, scope: Scope): void => {
    for (const key of Object.keys(defaults)) {
      // 書かなかった引数は既定値（既定値の ${} は評価しないので文字のまま）。
      const values = Object.hasOwn(given, key) ? valueSamples(given[key], scope) : [defaults[key] ?? null];
      const before = into.get(key);
      if (before === null || values === null || (before?.length ?? 0) + values.length > MAX_CANDIDATES) into.set(key, null);
      else into.set(key, [...(before ?? []), ...values]);
    }
  };

  // 名前付きのアクション（画面の actions）を呼ぶ call の args（名前ごと）と、中身を見る順。
  let actionCalls = new Map<string, ArgSamples>();
  const actionsOf = isObject(document.actions) ? document.actions : {};
  const recordAction = (name: string, args: Json | undefined, scope: Scope): void => {
    if (!recording || !Object.hasOwn(actionsOf, name)) return;
    const definition = actionsOf[name];
    if (!isObject(definition)) return;
    let site = actionCalls.get(name);
    if (site === undefined) {
      site = new Map();
      actionCalls.set(name, site);
    }
    addArgs(site, isObject(definition.args) ? definition.args : {}, isObject(args) ? args : {}, scope);
  };

  const walk = (value: Json, path: string, scope: Scope, expressions: ReadonlySet<string>, prefix: string, depth: number): void => {
    if (depth > MAX_WALK) return;
    if (typeof value === "string") {
      if (!expressions.has(path)) return;
      for (const part of segments(value)) {
        if (part.kind !== "expression") continue;
        for (const chain of memberChains(part.source, READ_ROOTS)) {
          const { message } = resolve(chain.root, chain.steps, scope);
          if (message && !recording) report(`${prefix}${path}`, message);
        }
      }
      if (!recording) checkTypes(value, scope, path, `${prefix}${path}`);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((child, i) => walk(child, `${path}/${i}`, scope, expressions, prefix, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    let inner = scope;
    // データソースの paging のパス（応答の中のパス）が見本の応答にあるか（#1504）。画面と、ノードの data。
    if (!recording && (path === "" || typeof value.type === "string") && isObject(value.data)) {
      for (const [name, source] of Object.entries(value.data)) checkPaging(source as Json, `${prefix}${path}/data/${pointerKey(name)}`);
    }
    if (typeof value.type === "string") {
      inner = withData(scope, value.data);
      if (value.type.startsWith("@component/")) recordCall(value.type.slice("@component/".length), value.args, inner);
      if (value.type === "setState") recordSet(value.path, value.value, scope);
      if (value.type === "call" && typeof value.name === "string") recordAction(value.name, value.args, scope);
    }
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (at === "/components" || at === "/actions") continue;
      // ノードの data（の request）は、そのノードの名前が入る前の外の範囲で評価する（11.1 節）。
      let next = key === "data" ? scope : inner;
      if (Object.hasOwn(value, "template") && ITEM_SLOTS.has(key)) {
        next = { ...inner, item: itemsOf(isObject(value.props) ? value.props.items : undefined, inner, `${prefix}${path}/props/items`) };
        if (key === "template" && !recording) checkItemPaths(value.props, next.item, `${prefix}${path}/props`);
      } else if (OTHER_ITEM_SLOTS.has(key)) next = { ...inner, item: null };
      // アクションの結果を受ける列：result は、request の onFailure なら契約の失敗の見本の data、ほかは見ない。
      if (RESULT_SLOTS.has(key) && typeof value.type === "string") {
        next = { ...next, result: value.type === "request" && key === "onFailure" ? (errorsFor(value.request, contract) ?? null) : null };
      }
      walk(child as Json, at, next, expressions, prefix, depth + 1);
    }
  };

  const expressionPaths = (source: Json): Set<string> => {
    const paths = new Set<string>();
    forEachExpressionString(source, (_, path) => paths.add(path));
    return paths;
  };
  const screenPaths = expressionPaths(document);
  const libraryPaths = library === null ? new Set<string>() : expressionPaths(library);
  const root: Scope = withData({ data: new Map(), failures: new Map(), item: null, args: null, result: null }, document.data);
  /** 画面と、前の回で使われた部品の中身をたどる。 */
  const pass = (sites: ReadonlyMap<string, CallSite>, names: readonly string[], actions: ReadonlyMap<string, ArgSamples>): void => {
    walk(document, "", root, screenPaths, "", 0);
    for (const [name, definition] of Object.entries(actionsOf)) {
      // 呼ばれない名前の中は args を見ない（args は null）。
      walk(definition as Json, `/actions/${pointerKey(name)}`, { ...root, args: actions.get(name) ?? null }, screenPaths, "", 0);
    }
    for (const name of names.slice(0, MAX_COMPONENTS)) {
      const definition = definitionOf(name);
      const site = sites.get(name);
      if (!isObject(definition) || site === undefined) continue;
      const ownDefinition = Object.hasOwn(own, name);
      const scope: Scope = { data: site.data, failures: site.failures, item: null, args: site.args, result: null };
      walk(definition.body ?? null, `/components/${pointerKey(name)}/body`, scope, ownDefinition ? screenPaths : libraryPaths, ownDefinition ? "" : "(束) ", 0);
    }
  };
  // 部品の使われ方（部品の中で使う部品を含む）が変わらなくなるまで集め、最後に 1 回だけ知らせながらたどる。
  const signature = (sites: ReadonlyMap<string, CallSite>): string =>
    JSON.stringify([...sites].map(([name, site]) => [name, [...site.args].map(([k, v]) => [k, v === null ? -1 : v.length]), [...site.data].map(([k, v]) => [k, v === undefined])]));
  const argsSignature = (sites: ReadonlyMap<string, ArgSamples>): string =>
    JSON.stringify([...sites].map(([name, args]) => [name, [...args].map(([k, v]) => [k, v === null ? -1 : v.length])]));
  const setsSignature = (sets: ReadonlyMap<string, Json[] | null>): string => JSON.stringify([...sets].map(([k, v]) => [k, v === null ? -1 : v.length]));
  let previous = new Map<string, CallSite>();
  let previousOrder: string[] = [];
  let previousActions = new Map<string, ArgSamples>();
  let previousSets = new Map<string, Json[] | null>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    calls = new Map();
    order = [];
    actionCalls = new Map();
    stateSets = new Map();
    pass(previous, previousOrder, previousActions);
    const done = signature(calls) === signature(previous) && argsSignature(actionCalls) === argsSignature(previousActions) && setsSignature(stateSets) === setsSignature(previousSets);
    previous = calls;
    previousOrder = order;
    previousActions = actionCalls;
    previousSets = stateSets;
    if (done) break;
  }
  recording = false;
  pass(previous, previousOrder, previousActions);
  return out;
}

/** `data.<名前>` の直後に来るキー（11 節。ページ送りの 3 つは paging を書いたデータソースだけ。11.2 節）。 */
const DATA_FIELDS = new Set(["status", "value", "error"]);
const PAGING_FIELDS = new Set(["loadingMore", "hasMore", "moreError"]);
const ALL_FIELDS: ReadonlySet<string> = new Set([...DATA_FIELDS, ...PAGING_FIELDS]);

/**
 * 式の `data.<名前>.<キー>` のキーの綴り違い（`moreErorr`）と、paging を書いていないデータソースのページ送りのキー（#1504）。
 * どちらも式の値はいつも null で、描画も検査も黙る。名前で引けない（式のキー）所・名前のデータソースが画面に無い所は見ない
 * （無い名前は公開の前の検査の data が知らせる）。同じ名前のデータソースが画面に何個かあれば、どれかが paging を書いていればよい。
 */
export function checkDataFields(document: Json): Array<{ path: string; message: string }> {
  if (!isObject(document)) return [];
  const paging = new Map<string, boolean>();
  const visit = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_WALK) return;
    if (Array.isArray(value)) {
      value.forEach((child, i) => visit(child, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    if ((path === "" || typeof value.type === "string") && isObject(value.data)) {
      for (const [name, source] of Object.entries(value.data)) paging.set(name, (paging.get(name) ?? false) || (isObject(source) && isObject(source.paging)));
    }
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${path}/${pointerKey(key)}`, depth + 1);
  };
  visit(document, "", 0);
  const out: Array<{ path: string; message: string }> = [];
  const seen = new Set<string>();
  forEachExpressionString(document, (value, path) => {
    for (const part of segments(value)) {
      if (part.kind !== "expression") continue;
      for (const chain of memberChains(part.source, ["data"])) {
        const [name, field] = chain.steps;
        if (!name || !("key" in name) || !field || !("key" in field) || !paging.has(name.key)) continue;
        const where = `data.${name.key}.${field.key}`;
        let message: string | null = null;
        if (PAGING_FIELDS.has(field.key)) {
          if (paging.get(name.key) !== true) message = `${where} を読んでいるが、データソース ${name.key} は paging を書いていないので ${field.key} は無い（いつも null）`;
        } else if (!DATA_FIELDS.has(field.key)) {
          message = `${where} を読んでいるが、data.<名前> の下は status・value・error（paging を書いたデータソースは loadingMore・hasMore・moreError も）だけ（いつも null）${suggestion(field.key, ALL_FIELDS)}`;
        }
        if (message === null || seen.has(`${path}\n${message}`)) continue;
        seen.add(`${path}\n${message}`);
        out.push({ path, message });
      }
    }
  });
  return out;
}
