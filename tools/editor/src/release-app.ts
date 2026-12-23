// アプリの能力宣言（#1069）を読み、画面が宣言に無いものを使う所を見つける純粋な関数。
//
// 宣言（schema/app-capabilities.schema.json）は、アプリが登録したカスタムコンポーネント（props）・受けるアクションの type（params）・
// `custom` の名前（params）・式の関数（引数の数）・アプリが自分で描く画面の行き先（params）・アプリが入れる env のキーと、
// アプリが同梱するライブラリの版を書く。手で書かず、アプリのコードから作る（Kotlin・Swift の生成。#1069 の続き）。
//
// 今見るもの（宣言にその項目があるときだけ）:
// - `custom` の name が宣言に無い（アプリが受けなければ actionNotHandled で何もしない）。
// - `custom`・アプリのアクション・アプリの画面への `navigate` の params: 宣言に無いキー、必須のキーの書き忘れ、式でない値の型の違い
//   （アプリの型で読めず invalidAction になる）。
// - カスタムコンポーネントの props のキーが宣言に無い。
// - アプリの関数の引数の数が宣言の範囲の外。
// - 式が読む `env.<キー>` が宣言に無い（ライブラリが入れる now・route は除く）。
// 部品・アクションの type・関数の名前・行き先の有無は、宣言から作った名前の組を既存の検査（release-types・release-expressions・
// release-check の行き先）に渡して見る。React に触れない。

import capabilitiesTable from "../../../schema/capabilities.json" with { type: "json" };
import schema from "../../../schema/jsonui.schema.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { parseLibraryVersion } from "./release-library.ts";
import { walkDocument } from "./release-types.ts";
import { expressionCalls, scopeReads, segments } from "./sample.ts";

/** params の 1 つのキーの決まり。 */
export interface AppParam {
  /** 値の型。any は何でもよい。省くと any。 */
  type?: "string" | "number" | "integer" | "boolean" | "object" | "array" | "any";
  /** 必須か。省くと false。 */
  required?: boolean;
}

/** params の決まり（キー → 決まり）。項目に params が無ければ params を見ない。 */
export type AppParams = Readonly<Record<string, AppParam>>;

/** アプリの能力宣言。 */
export interface AppCapabilities {
  /** アプリが同梱するライブラリの版（x.y.z）。check-screens の --library の既定になる。 */
  library?: string;
  components?: Readonly<Record<string, { props?: readonly string[] }>>;
  actions?: Readonly<Record<string, { params?: AppParams }>>;
  custom?: Readonly<Record<string, { params?: AppParams }>>;
  functions?: Readonly<Record<string, { minArgs: number; maxArgs: number | null }>>;
  routes?: Readonly<Record<string, { params?: AppParams }>>;
  env?: readonly string[];
  /** アプリが登録したアイコンの名前（組み込みに無い名前を知らせるときに除く）。 */
  icons?: readonly string[];
}

export interface AppIssue {
  path: string;
  message: string;
}

/** ライブラリが env に入れるキー（宣言に書かなくてよい。5.4 節の now、最初の画面・遷移の params の route）。 */
export const LIBRARY_ENV_KEYS: ReadonlySet<string> = new Set(["now", "route"]);

/** カスタムコンポーネントにも書けて、ライブラリが受け持つ props のキー（12 節のスタイル・12.1 節の読み上げ・style。スキーマの $defs/props）。 */
const LIBRARY_PROPS: ReadonlySet<string> = new Set(Object.keys((schema as { $defs: { props: { properties: Record<string, unknown> } } }).$defs.props.properties));

/** 組み込みの関数の名前（アプリが同じ名前を登録しても組み込みが呼ばれる）。 */
const BUILTIN_FUNCTIONS: ReadonlySet<string> = new Set((capabilitiesTable as { functions: Array<{ name: string }> }).functions.map((f) => f.name));

/** 式 1 つだけの文字（`"${…}"`）か。前後に文字があれば、評価した結果はいつも文字列。 */
function onlyExpression(value: Json | undefined): boolean {
  if (typeof value !== "string") return false;
  const parts = segments(value);
  return parts.length === 1 && parts[0]?.kind === "expression";
}

const PARAM_TYPES = new Set(["string", "number", "integer", "boolean", "object", "array", "any"]);
const ITEM_KINDS = ["components", "actions", "custom", "functions", "routes"] as const;

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/**
 * 宣言の JSON を読む。形が違う所は errors に場所付きで返し、読めた所だけを capabilities に入れる（壊れた宣言でも検査は続ける）。
 */
export function parseAppCapabilities(value: Json): { capabilities: AppCapabilities; errors: AppIssue[] } {
  const errors: AppIssue[] = [];
  const out: {
    library?: string;
    components?: Record<string, { props?: string[] }>;
    actions?: Record<string, { params?: AppParams }>;
    custom?: Record<string, { params?: AppParams }>;
    functions?: Record<string, { minArgs: number; maxArgs: number | null }>;
    routes?: Record<string, { params?: AppParams }>;
    env?: string[];
    icons?: string[];
  } = {};
  if (!isObject(value)) return { capabilities: out, errors: [{ path: "", message: "宣言はオブジェクト" }] };
  const known = new Set<string>(["$schema", "version", "library", "env", "icons", ...ITEM_KINDS]);
  for (const key of Object.keys(value)) if (!known.has(key)) errors.push({ path: `/${pointerKey(key)}`, message: `知らないキー ${key}（使えるキー: ${[...known].filter((k) => k !== "$schema").join("・")}）` });
  if (value.library !== undefined) {
    if (typeof value.library === "string" && parseLibraryVersion(value.library) !== null) out.library = value.library;
    else errors.push({ path: "/library", message: "library は x.y.z の版" });
  }
  if (value.env !== undefined) {
    if (Array.isArray(value.env) && value.env.every((k) => typeof k === "string")) out.env = value.env as string[];
    else errors.push({ path: "/env", message: "env はキーの名前の配列" });
  }
  if (value.icons !== undefined) {
    if (Array.isArray(value.icons) && value.icons.every((k) => typeof k === "string")) out.icons = value.icons as string[];
    else errors.push({ path: "/icons", message: "icons はアイコンの名前の配列" });
  }
  const params = (raw: Json | undefined, at: string): AppParams | undefined => {
    if (raw === undefined) return undefined;
    if (!isObject(raw)) {
      errors.push({ path: at, message: "params はキー → { type, required } のオブジェクト" });
      return undefined;
    }
    const spec: Record<string, AppParam> = {};
    for (const [key, rule] of Object.entries(raw)) {
      const where = `${at}/${pointerKey(key)}`;
      if (!isObject(rule) || (rule.type !== undefined && !PARAM_TYPES.has(rule.type as string)) || (rule.required !== undefined && typeof rule.required !== "boolean")) {
        errors.push({ path: where, message: "params のキーの決まりは { type?: string|number|integer|boolean|object|array|any, required?: 真偽値 }" });
        continue;
      }
      spec[key] = { ...(rule.type !== undefined ? { type: rule.type as AppParam["type"] } : {}), ...(rule.required === true ? { required: true } : {}) };
    }
    return spec;
  };
  for (const kind of ITEM_KINDS) {
    const raw = value[kind];
    if (raw === undefined) continue;
    if (!isObject(raw)) {
      errors.push({ path: `/${kind}`, message: `${kind} は名前 → 決まりのオブジェクト` });
      continue;
    }
    const items: Record<string, never> = {};
    for (const [name, item] of Object.entries(raw)) {
      const at = `/${kind}/${pointerKey(name)}`;
      if (!isObject(item)) {
        errors.push({ path: at, message: "決まりはオブジェクト" });
        continue;
      }
      if (kind === "functions") {
        if (BUILTIN_FUNCTIONS.has(name)) {
          errors.push({ path: at, message: `${name} は組み込みの関数（アプリが登録しても組み込みが呼ばれる）` });
          continue;
        }
        const min = item.minArgs;
        const max = item.maxArgs === undefined ? null : item.maxArgs;
        const count = (n: Json | undefined): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0;
        if (!count(min) || (max !== null && (!count(max) || (max as number) < (min as number)))) {
          errors.push({ path: at, message: "関数は { minArgs: 0 以上の整数, maxArgs: minArgs 以上の整数か null }" });
          continue;
        }
        (items as Record<string, unknown>)[name] = { minArgs: min, maxArgs: max };
      } else if (kind === "components") {
        if (item.props !== undefined && !(Array.isArray(item.props) && item.props.every((p) => typeof p === "string"))) {
          errors.push({ path: `${at}/props`, message: "props はキーの名前の配列" });
          continue;
        }
        (items as Record<string, unknown>)[name] = item.props === undefined ? {} : { props: item.props };
      } else {
        const spec = params(item.params, `${at}/params`);
        (items as Record<string, unknown>)[name] = spec === undefined ? {} : { params: spec };
      }
    }
    (out as Record<string, unknown>)[kind] = items;
  }
  return { capabilities: out, errors };
}

/** 式でない値の型が決まりに合うか（式 1 つだけの文字は、評価するまで分からないので合うとみなす。前後に文字があれば文字列）。 */
function typeMatches(value: Json, type: AppParam["type"]): boolean {
  if (type === undefined || type === "any") return true;
  if (onlyExpression(value)) return true;
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "object":
      return isObject(value);
    case "array":
      return Array.isArray(value);
  }
}

function checkParams(params: Json | undefined, spec: AppParams, path: string, what: string, out: AppIssue[]): void {
  // params を式 1 つで渡す（`"params": "${state.p}"`）なら中身は分からない。
  if (onlyExpression(params)) return;
  const given = isObject(params) ? params : {};
  if (params !== undefined && params !== null && !isObject(params)) {
    out.push({ path, message: `${what}の params はオブジェクト` });
    return;
  }
  for (const [key, value] of Object.entries(given)) {
    const rule = spec[key];
    const at = `${path}/${pointerKey(key)}`;
    if (rule === undefined) out.push({ path: at, message: `${what}の params に、アプリが宣言していないキー ${key} がある（アプリは読まない）` });
    else if (!typeMatches(value as Json, rule.type)) out.push({ path: at, message: `${what}の params の ${key} は ${rule.type}（アプリの型で読めず、処理が失敗する）` });
  }
  for (const [key, rule] of Object.entries(spec)) {
    if (rule.required === true && !Object.hasOwn(given, key)) out.push({ path, message: `${what}の params に必須のキー ${key} が無い（アプリの型で読めず、処理が失敗する）` });
  }
}

/** 画面ドキュメント（か骨格）が、アプリの宣言に無いものを使う所を返す。 */
export function checkAppCapabilities(document: Json, capabilities: AppCapabilities): AppIssue[] {
  const out: AppIssue[] = [];
  const { components, actions, custom, functions, routes, env } = capabilities;
  walkDocument(document, {
    node: (node, path) => {
      const declared = components?.[node.type as string];
      if (declared?.props === undefined || !isObject(node.props)) return;
      const allowed = new Set(declared.props);
      for (const key of Object.keys(node.props)) {
        if (!allowed.has(key) && !LIBRARY_PROPS.has(key)) out.push({ path: `${path}/props/${pointerKey(key)}`, message: `部品 ${node.type as string} の props に、アプリが宣言していないキー ${key} がある` });
      }
    },
    action: (action, path) => {
      const type = action.type as string;
      if (type === "custom") {
        if (custom === undefined || typeof action.name !== "string" || action.name.includes("${")) return;
        const declared = custom[action.name];
        if (declared === undefined) {
          out.push({ path: `${path}/name`, message: `custom の name「${action.name}」はアプリが宣言していない（受けなければ何もしない）` });
          return;
        }
        if (declared.params !== undefined) checkParams(action.params, declared.params, `${path}/params`, `custom ${action.name} `, out);
        return;
      }
      if (type === "navigate") {
        const route = action.route;
        if (typeof route !== "string" || route.includes("${")) return;
        const declared = routes?.[route];
        if (declared?.params !== undefined) checkParams(action.params, declared.params, `${path}/params`, `アプリの画面 ${route} `, out);
        return;
      }
      const declared = actions?.[type];
      if (declared?.params === undefined) return;
      const given: Record<string, Json> = {};
      for (const [key, value] of Object.entries(action)) if (key !== "type") given[key] = value as Json;
      checkParams(given, declared.params, path, `アクション ${type} `, out);
    },
  });
  if (functions !== undefined || env !== undefined) {
    const envKeys = env === undefined ? null : new Set([...env, ...LIBRARY_ENV_KEYS]);
    forEachExpressionString(document, (value, path) => {
      const seen = new Set<string>();
      for (const part of segments(value)) {
        if (part.kind !== "expression") continue;
        for (const call of expressionCalls(part.source) ?? []) {
          const f = functions?.[call.name];
          if (f === undefined || (call.args >= f.minArgs && (f.maxArgs === null || call.args <= f.maxArgs))) continue;
          const range = f.maxArgs === null ? `${f.minArgs} 個以上` : f.minArgs === f.maxArgs ? `${f.minArgs} 個` : `${f.minArgs}〜${f.maxArgs} 個`;
          out.push({ path, message: `アプリの関数 ${call.name} を引数 ${call.args} 個で呼んでいるが、宣言は ${range}` });
        }
        if (envKeys === null) continue;
        for (const read of scopeReads(part.source, ["env"] as const)) {
          if (read.key === null || envKeys.has(read.key) || seen.has(read.key)) continue;
          seen.add(read.key);
          out.push({ path, message: `env.${read.key} はアプリが入れると宣言していない（いつも null）` });
        }
      }
    });
  }
  // 骨格のタブ：アプリの画面へのタブの params も、行き先の宣言と比べる。
  if (isObject(document) && Array.isArray(document.tabs)) {
    document.tabs.forEach((tab, i) => {
      if (!isObject(tab) || typeof tab.route !== "string") return;
      const declared = routes?.[tab.route];
      if (declared?.params !== undefined) checkParams(tab.params, declared.params, `/tabs/${i}/params`, `タブの画面 ${tab.route} `, out);
    });
  }
  return out;
}

/** 宣言から、既存の検査に渡す名前の組（宣言にその項目が無ければ null＝渡さない）。 */
export function declaredNames(capabilities: AppCapabilities): {
  functions: Set<string> | null;
  components: Set<string> | null;
  actions: Set<string> | null;
  routes: Set<string>;
} {
  const names = (record: Readonly<Record<string, unknown>> | undefined): Set<string> | null => (record === undefined ? null : new Set(Object.keys(record)));
  return {
    functions: names(capabilities.functions),
    components: names(capabilities.components),
    actions: names(capabilities.actions),
    routes: new Set(Object.keys(capabilities.routes ?? {})),
  };
}
