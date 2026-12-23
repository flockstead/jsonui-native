// 公開の前の検査のうち、画面に渡す値の渡し忘れを見つける（release-check.ts から呼ぶ）。React・D1 に触れない純粋な関数。
//
// 開いた画面は、開いた `navigate`（とタブ・リンク）の `params` を `env.route` で読む（仕様 1.5 節・18 節）。画面が `env.route.<キー>` を
// 読むのに、組の中でその画面を開く所（navigate・骨格のタブ・リンク）のどれも params にそのキーを渡さなければ、その値はいつも null
// （綴り違い・渡し忘れ・消した値）。画面ごとに開いて確かめなくても、JSON だけで見つけられる。
// - 開く所が 1 つも無い画面（アプリのコードが開く）と、params を式 1 つで渡す所（中のキーが分からない）がある画面は見ない。
// - 画面が読むのは、画面の JSON（自分の components を含む）に書いた式だけ。部品の束の部品の中の読みは、どの画面の部品か決めきれないので数えない。
// - 部品の束の navigate も開く所に数える（どの画面から走っても同じ params を渡す）。
// 逆向き（渡すのに画面が読まない params）は見ない。params は画面を返すサーバへの問い合わせにも使う（JSON の外で読む）ため。

import { isObject, type Json } from "./json.ts";
import { segments } from "./sample.ts";
import { memberChains } from "./expression-reads.ts";

export interface RouteIssue {
  /** env.route を読む画面。 */
  screen: string;
  path: string;
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 開く所 1 つ。keys が null なら params のキーが分からない（式 1 つで渡す）。 */
interface Opener {
  route: string;
  keys: string[] | null;
}

/** 画面が読む env.route のキー。whole なら丸ごと・式の添字で読む（どのキーを読むか分からない）。 */
interface RouteReads {
  keys: Map<string, string>;
  whole: boolean;
}

function readsIn(value: Json, path: string, out: RouteReads, depth: number): void {
  if (depth > MAX_DEPTH) return;
  if (typeof value === "string") {
    if (!value.includes("${")) return;
    for (const part of segments(value)) {
      if (part.kind !== "expression") continue;
      for (const chain of memberChains(part.source, ["env"])) {
        const [first, second] = chain.steps;
        if (first === undefined || first === null || !("key" in first) || first.key !== "route") continue;
        if (second === undefined || second === null || !("key" in second)) {
          out.whole = true;
          continue;
        }
        if (!out.keys.has(second.key)) out.keys.set(second.key, path);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => readsIn(item, `${path}/${i}`, out, depth + 1));
    return;
  }
  if (!isObject(value)) return;
  for (const [key, child] of Object.entries(value)) readsIn(child as Json, `${path}/${pointerKey(key)}`, out, depth + 1);
}

/** params のキー（式 1 つ・オブジェクトでない値なら null。無い・null なら空）。 */
function paramKeys(params: Json | undefined): string[] | null {
  if (params === undefined || params === null) return [];
  return isObject(params) ? Object.keys(params) : null;
}

function navigationsIn(value: Json, out: Opener[], depth: number): void {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) navigationsIn(item, out, depth + 1);
    return;
  }
  if (!isObject(value)) return;
  if (value.type === "navigate" && typeof value.route === "string" && !value.route.includes("${")) {
    out.push({ route: value.route, keys: paramKeys(value.params) });
  }
  for (const child of Object.values(value)) navigationsIn(child as Json, out, depth + 1);
}

/**
 * env.route を読むのに、組・骨格・部品の束に開く所が 1 つも無い画面の名前（渡し忘れを確かめられない画面。#1377）。
 * 開く画面を組に入れ忘れたか、アプリのコードが開くか。
 */
export function unopenedRouteReaders(screens: ReadonlyArray<{ name: string; document: Json }>, app: Json | null, componentLibrary: Json | null): string[] {
  const openers = openersOf(screens, app, componentLibrary);
  return screens.filter((screen) => readsRoute(screen.document) && !openers.some((o) => o.route === screen.name)).map((screen) => screen.name);
}

/** 画面（自分の components を含む）の式が env.route を読むか。 */
export function readsRoute(document: Json): boolean {
  const reads: RouteReads = { keys: new Map(), whole: false };
  readsIn(document, "", reads, 0);
  return reads.whole || reads.keys.size > 0;
}

/** 画面（自分の components を含む）の式が読む env.route のキー（出てきた順）。丸ごと・式の添字で読む分は数えない。 */
export function routeKeys(document: Json): string[] {
  const reads: RouteReads = { keys: new Map(), whole: false };
  readsIn(document, "", reads, 0);
  return [...reads.keys.keys()];
}

/** 画面の組・骨格・部品の束から、画面に渡す値の渡し忘れを見つける。 */
export function checkRouteParams(
  screens: ReadonlyArray<{ name: string; document: Json }>,
  app: Json | null,
  componentLibrary: Json | null,
): RouteIssue[] {
  const openers = openersOf(screens, app, componentLibrary);
  const issues: RouteIssue[] = [];
  for (const screen of screens) {
    const reads: RouteReads = { keys: new Map(), whole: false };
    readsIn(screen.document, "", reads, 0);
    const mine = openers.filter((o) => o.route === screen.name);
    if (reads.whole || mine.length === 0 || mine.some((o) => o.keys === null)) continue;
    const passed = new Set(mine.flatMap((o) => o.keys ?? []));
    for (const [key, path] of reads.keys) {
      if (passed.has(key)) continue;
      issues.push({
        screen: screen.name,
        path,
        message: `env.route.${key} を読むが、この画面を開く所（${mine.length} か所）のどれも params に ${key} を渡さない（いつも null）`,
      });
    }
  }
  return issues;
}

/** 組の画面・骨格のタブとリンク・部品の束の、画面を開く所。 */
function openersOf(screens: ReadonlyArray<{ name: string; document: Json }>, app: Json | null, componentLibrary: Json | null): Opener[] {
  const openers: Opener[] = [];
  for (const screen of screens) navigationsIn(screen.document, openers, 0);
  if (isObject(app)) {
    for (const key of ["tabs", "links"] as const) {
      const list = app[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (isObject(item) && typeof item.route === "string" && !item.route.includes("${")) openers.push({ route: item.route, keys: paramKeys(item.params) });
      }
    }
  }
  if (componentLibrary !== null) navigationsIn(componentLibrary, openers, 0);
  return openers;
}
