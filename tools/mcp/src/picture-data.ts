// 見本の絵を撮るとき、データソースに契約の見本の応答を入れる（#1262）。エディタの見本の描画は取得をしないので、
// 取得した値の所は目印になる。データの契約（schema/data-contract.schema.json）を渡されたら、request が契約に当たる
// データソースの initial（取得前の value。仕様 11 節）に見本の応答を入れた写しを描き、本物に近い絵にする。

import { canonicalJson } from "../../editor/src/canonical-json.ts";
import { isObject, type Json, type JsonObject } from "../../editor/src/json.ts";
import { parseDataContract } from "../../editor/src/release-data.ts";
import { parseActionList, type ActionList } from "../../editor/src/action-parse.ts";
import { ActionRunner } from "../../editor/src/action-run.ts";
import { PREVIEW_DATA_STATE, withDataSources } from "../../editor/src/sample-data.ts";
import { walkDocument } from "../../editor/src/release-types.ts";

/** 入れ子の深さの上限（これより深い所のデータソースは見ない）。 */
const MAX_DEPTH = 256;

/**
 * 画面の data とノードの data（11.1 節）のうち、initial が無く、request が契約の match に当たるものに、見本の応答を initial として入れた写し。
 * 当たり方は画面のテストの withContractDefaults と同じ（match のキーがどれも request にあり、値が同じ）。入れた名前も返す。
 */
export function withContractSamples(document: Json, contract: Json): { document: Json; filled: string[]; errors: string[] } {
  const parsed = parseDataContract(contract);
  const responses = parsed.contract.responses;
  const filled: string[] = [];
  const visit = (value: Json, depth: number): Json => {
    if (depth > MAX_DEPTH) return value;
    if (Array.isArray(value)) return value.map((item) => visit(item, depth + 1));
    if (!isObject(value)) return value;
    const copy: JsonObject = {};
    for (const [key, child] of Object.entries(value)) {
      copy[key] = key === "data" && isObject(child) ? fillSources(child, depth + 1) : visit(child, depth + 1);
    }
    return copy;
  };
  const fillSources = (sources: JsonObject, depth: number): Json => {
    const copy: JsonObject = {};
    for (const [name, declaration] of Object.entries(sources)) {
      if (!isObject(declaration) || declaration.initial !== undefined || !isObject(declaration.request)) {
        copy[name] = visit(declaration, depth + 1);
        continue;
      }
      const request = declaration.request;
      const hit = responses.find((r) => Object.entries(r.match).every(([k, v]) => Object.hasOwn(request, k) && canonicalJson(request[k] as Json) === canonicalJson(v)));
      if (hit === undefined) {
        copy[name] = visit(declaration, depth + 1);
        continue;
      }
      copy[name] = { ...declaration, initial: hit.sample };
      filled.push(name);
    }
    return copy;
  };
  return { document: visit(document, 0), filled, errors: parsed.errors };
}

/** 取得の様子として受ける status（仕様 11 節。画面のテストの given.data と同じ）。 */
const DATA_STATUSES = new Set(["idle", "loading", "success", "error"]);

/**
 * 画面の data とノードの data のうち [states] に名前のあるデータソースを、その取得の様子（`{status, value, error}`。画面のテストの
 * given.data と同じ形）で描く写し（#1457）。async は status と value で読み込み中・失敗・中身を選ぶ（14.2 節）。
 * value を書かなければ、success は今の initial（契約の見本など）のまま、ほかは null（読み込み中・失敗のスロットが出る）。
 * 使った名前・宣言に無い名前・読めない様子を返す。
 */
export function withDataStates(document: Json, states: JsonObject): { document: Json; used: string[]; unknown: string[]; errors: string[] } {
  const used = new Set<string>();
  const errors: string[] = [];
  const valid = new Map<string, JsonObject>();
  for (const [name, given] of Object.entries(states)) {
    if (!isObject(given) || typeof given.status !== "string" || !DATA_STATUSES.has(given.status)) errors.push(`${name}: status は idle・loading・success・error のどれか（{"status": "error", "error": {"message": "…", "data": …}} の形）`);
    else valid.set(name, given);
  }
  const visit = (value: Json, depth: number): Json => {
    if (depth > MAX_DEPTH) return value;
    if (Array.isArray(value)) return value.map((item) => visit(item, depth + 1));
    if (!isObject(value)) return value;
    const copy: JsonObject = {};
    for (const [key, child] of Object.entries(value)) copy[key] = key === "data" && isObject(child) ? withStates(child, depth + 1) : visit(child, depth + 1);
    return copy;
  };
  const withStates = (sources: JsonObject, depth: number): Json => {
    const copy: JsonObject = {};
    for (const [name, declaration] of Object.entries(sources)) {
      const given = valid.get(name);
      if (given === undefined || !isObject(declaration)) {
        copy[name] = visit(declaration, depth + 1);
        continue;
      }
      const initial = given.value !== undefined ? given.value : given.status === "success" ? (declaration.initial ?? null) : null;
      copy[name] = { ...declaration, initial, [PREVIEW_DATA_STATE]: { status: given.status as string, error: given.error ?? null } };
      used.add(name);
    }
    return copy;
  };
  const out = visit(document, 0);
  return { document: out, used: [...used], unknown: [...valid.keys()].filter((name) => !used.has(name)), errors };
}

/**
 * 画面の state（初めの値）に [values] を 1 段目のキーごとに重ねた写し。完了・エラーなど、操作の後の様子を絵で確かめるのに使う（#1372）。
 * 画面の state に無いキーも足す（足したキーは added で返す）。
 */
export function withStateValues(document: Json, values: JsonObject): { document: Json; added: string[] } {
  if (!isObject(document)) return { document, added: [] };
  const state = isObject(document.state) ? document.state : {};
  const added = Object.keys(values).filter((key) => !(key in state));
  return { document: { ...document, state: { ...state, ...values } }, added };
}

/** 画面のどこかの式が `env.` を読むか（env を渡さずに撮ると、その所は目印になる）。式の中の文字だけを見る大まかな判定。 */
export function readsEnv(document: Json): boolean {
  return /\$\{[^}]*\benv\./u.test(JSON.stringify(document));
}

/** 絵のために onAppear から残すアクション（state を書くものと、その流れを決めるもの）。 */
const APPEAR_KEEP = new Set(["setState", "if", "call"]);

/** 列から setState・if・call だけを残した写し（取得・遷移などは走らせない）。 */
function onlyStateSteps(list: Json | undefined, depth = 0): Json {
  if (depth > MAX_DEPTH || list === undefined || list === null) return [];
  if (Array.isArray(list)) return list.map((item) => onlyStateSteps(item, depth + 1)).flatMap((item) => (Array.isArray(item) ? item : [item]));
  if (!isObject(list)) return [];
  if (typeof list.type !== "string") {
    // { do, finally, … } の形。
    return { do: onlyStateSteps(list.do as Json | undefined, depth + 1), finally: onlyStateSteps(list.finally as Json | undefined, depth + 1) };
  }
  if (!APPEAR_KEEP.has(list.type)) return [];
  if (list.type === "if") return { ...list, then: onlyStateSteps(list.then as Json | undefined, depth + 1), else: onlyStateSteps(list.else as Json | undefined, depth + 1) };
  return list;
}

/**
 * 画面が見えたときに走る onAppear のうち、state を書くもの（setState と、その if・call）を、データの見本と env の値で 1 回ずつ当てた写し
 * （#1401）。読んだ設定を state に写して切り替えに出す画面を、写した後の様子で描く。取得・遷移・アプリのアクションは走らせない。
 * 画面の本体（body）の、list・grid などの項目の外のノードだけを、文書の順に当てる。書いたキー（state の 1 段目）を返す。
 */
export async function withAppearState(document: Json, env: Json | null): Promise<{ document: Json; written: string[]; errors: string[] }> {
  if (!isObject(document)) return { document, written: [], errors: [] };
  const lists: Array<{ list: Json; at: string }> = [];
  const dataDeclarations: JsonObject = isObject(document.data) ? { ...document.data } : {};
  walkDocument({ body: document.body ?? null } as Json, {
    node: (node, path) => {
      if (/\/(template|sectionHeader)(\/|$)/.test(path)) return;
      if (isObject(node.data)) Object.assign(dataDeclarations, node.data);
      if (node.onAppear !== undefined && node.onAppear !== null) lists.push({ list: onlyStateSteps(node.onAppear as Json), at: `${path}/onAppear` });
    },
  });
  if (lists.length === 0) return { document, written: [], errors: [] };
  let state: Json = isObject(document.state) ? document.state : {};
  const written = new Set<string>();
  const errors: string[] = [];
  const issues: Array<{ code: string; location: string }> = [];
  const actions: Record<string, ActionList> = {};
  if (isObject(document.actions)) {
    for (const [name, list] of Object.entries(document.actions)) actions[name] = parseActionList(onlyStateSteps(list as Json), `actions.${name}`, issues);
  }
  const scope = { data: withDataSources(undefined, dataDeclarations) ?? null, ...(env === null ? {} : { env }) };
  const runner = new ActionRunner({
    getState: () => state,
    setState: (next) => {
      if (isObject(next) && isObject(state)) for (const key of Object.keys(next)) if (canonicalJson(next[key] as Json) !== canonicalJson((state as JsonObject)[key] as Json)) written.add(key);
      state = next;
    },
    scope: () => scope,
    actions,
    report: (issue) => issues.push(issue),
  });
  for (const { list, at } of lists) await runner.run(parseActionList(list, at, issues), at);
  for (const issue of issues) errors.push(`${issue.code}（${issue.location}）`);
  return { document: { ...document, state }, written: [...written], errors };
}
