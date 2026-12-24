// 公開の前の検査のうち、見えない所で読む一時スコープの名前（`item`・`index`・`result`・`link`・`page`）を見つける純粋な関数。
//
// 一時スコープは決まった所でだけ見える（仕様 4 節）。外で読むと、両 OS で報告なしに null になり、空の文字・効かない押す操作になる。
// - `item`・`index`: `template`・`sectionHeader`・`leftOverlay`・`rightOverlay` の中と、`onPinTap`・`onRowTap`・`onSwipeLeft`・`onSwipeRight`・`onReorder` の列。
// - `result`: `request`・`custom` の `onSuccess`・`onFailure`、`navigate` の `onResult` の列。
// - `link`: `onLink` の列。`page`: `paging` を書いたデータソースの `request`。
// 部品（components）と名前付きのアクション（actions）の中は `args` だけ、`navigate` の `onResult` の中は `result` だけになり、使う所の `item` は見えない。
// `args` は release-args.ts が見る。React に触れない。

import { isObject, type Json } from "./json.ts";
import { rootNames } from "./expression-reads.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { segments } from "./sample.ts";

export interface ScopeIssue {
  path: string;
  message: string;
}

const LOCALS = ["item", "index", "result", "link", "page"] as const;
type Local = (typeof LOCALS)[number];

const ITEM_KEYS: ReadonlySet<string> = new Set(["template", "sectionHeader", "leftOverlay", "rightOverlay", "onPinTap", "onRowTap", "onSwipeLeft", "onSwipeRight", "onReorder"]);

const WHERE: Readonly<Record<Local, string>> = {
  item: "template などの項目の中",
  index: "template などの項目の中",
  result: "onSuccess・onFailure・onResult の中",
  link: "onLink の中",
  page: "paging のあるデータソースの request の中",
};

/** JSON Pointer の場所で見える一時スコープの名前と、`item` を隠した囲み（部品・actions・onResult）。 */
function visibleAt(document: Json, path: string): { names: ReadonlySet<Local>; hiddenBy: string | null } {
  const keys = path.split("/").slice(1).map((key) => key.replace(/~1/g, "/").replace(/~0/g, "~"));
  const names = new Set<Local>();
  let hiddenBy: string | null = keys[0] === "components" ? "部品" : keys[0] === "actions" ? "actions" : null;
  let value: Json | undefined = document;
  for (const key of keys) {
    if (ITEM_KEYS.has(key)) names.add("item").add("index");
    // 結果が入るのは組み込みのアクションだけ。登録部品・アプリのアクションの同じ名前のキーは、囲む所のスコープのまま読む。
    const type = isObject(value) ? value.type : undefined;
    if (key === "onResult" && type === "navigate") {
      names.clear();
      names.add("result");
      hiddenBy = "onResult";
    }
    if ((key === "onSuccess" || key === "onFailure") && (type === "request" || type === "custom")) names.add("result");
    if (key === "onLink") names.add("link");
    if (key === "request" && isObject(value) && value.paging !== undefined && value.paging !== null) names.add("page");
    if (Array.isArray(value)) value = value[Number(key)];
    else value = isObject(value) ? value[key] : undefined;
  }
  return { names, hiddenBy };
}

/** 画面ドキュメント（か部品の束）の中で、見えない一時スコープを読む式を返す（1 つの文字につき名前ごとに 1 つ）。 */
export function checkScopes(document: Json): ScopeIssue[] {
  const issues: ScopeIssue[] = [];
  forEachExpressionString(document, (value, path) => {
    const read = new Set<string>();
    for (const part of segments(value)) if (part.kind === "expression") for (const name of rootNames(part.source, LOCALS)) read.add(name);
    if (read.size === 0) return;
    const { names, hiddenBy } = visibleAt(document, path);
    for (const name of LOCALS) {
      if (!read.has(name) || names.has(name)) continue;
      const why = hiddenBy === null || name === "page" ? "" : hiddenBy === "部品" ? "。使う所の値は args で渡す" : hiddenBy === "actions" ? "。呼ぶ所の値は call の args で渡す" : "。onResult の中では開いた所の値は見えない（result で返すか state に置く）";
      issues.push({ path, message: `${name} をここで読んでも、いつも null（見えるのは${WHERE[name]}だけ${why}）` });
    }
  });
  return issues;
}

/** 骨格の中で、両実装が式として読む文字（タブの `label`・`badge`）だけを、同じ場所に残したもの。式の検査に渡す。 */
export function appExpressions(app: Json): Json {
  if (!isObject(app) || !Array.isArray(app.tabs)) return {};
  return {
    tabs: app.tabs.map((tab) => (isObject(tab) ? Object.fromEntries(["label", "badge"].flatMap((key) => (typeof tab[key] === "string" ? [[key, tab[key]]] : []))) : null)),
  } as Json;
}

/**
 * アプリの骨格で、いつも null になる式と、式として読まれない所に書いた `${}` を返す（仕様 18 節）。
 * - タブの `label`・`badge` の式が読めるのは `env` だけ。画面の `state` や `item`、`env.` を付け忘れた名前は、空の文字・バッジ無しになる。
 * - `route`・`params`・`initialTab`・`theme` は式を評価しない（`links` の値は `{名前}` で入れる）。`$${` も戻さない。
 */
export function checkAppScopes(app: Json): ScopeIssue[] {
  const issues: ScopeIssue[] = [];
  if (!isObject(app)) return issues;
  const literal = (value: Json | undefined, path: string, hint: string): void => {
    if (value === undefined) return;
    forEachText(value, path, (text, at) => {
      if (text.includes("${")) issues.push({ path: at, message: `ここの \${} は式として読まない（${hint}）` });
    });
  };
  literal(app.initialTab, "/initialTab", "タブの id を書く");
  literal(app.theme, "/theme", "テーマの名前を書く");
  (Array.isArray(app.tabs) ? app.tabs : []).forEach((tab, i) => {
    if (!isObject(tab)) return;
    for (const key of ["label", "badge"]) {
      const value = tab[key];
      if (typeof value !== "string") continue;
      const read = new Set<string>();
      for (const part of segments(value)) if (part.kind === "expression") for (const name of rootNames(part.source, null)) read.add(name);
      read.delete("env");
      for (const name of read) issues.push({ path: `/tabs/${i}/${key}`, message: `${name} を骨格で読んでも、いつも null（タブの label・badge で読めるのはアプリが渡す env だけ）` });
    }
    literal(tab.route, `/tabs/${i}/route`, "行き先は 1 つずつ書く");
    literal(tab.params, `/tabs/${i}/params`, "env の値は画面の側で読む");
  });
  (Array.isArray(app.links) ? app.links : []).forEach((link, i) => {
    if (!isObject(link)) return;
    literal(link.route, `/links/${i}/route`, "行き先は 1 つずつ書く");
    literal(link.params, `/links/${i}/params`, "URL の値は {名前} で入れる");
  });
  return issues;
}

function forEachText(value: Json, path: string, visitor: (text: string, path: string) => void): void {
  if (typeof value === "string") visitor(value, path);
  else if (Array.isArray(value)) value.forEach((item, i) => forEachText(item, `${path}/${i}`, visitor));
  else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) forEachText(child as Json, `${path}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, visitor);
  }
}
