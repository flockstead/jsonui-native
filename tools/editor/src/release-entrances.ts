// 公開する前に、押しても移らない入口（行き先をまだ選んでいないバナー・ボタン）と、お客さんがたどり着けない新しい画面を見つける。
// どちらも画面は正しく描けるので、公開の前の検査（release-check.ts）には掛からず、公開してから気づきやすい。React・通信に触れない。

import { BAR_BUTTON_KEYS } from "./screen-bar.ts";
import { unchosenMediaArgs } from "./blank-component.ts";
import { componentName } from "./components.ts";
import { repeatOf } from "./repeat-items.ts";
import { isUnchosenMedia } from "./sample-media.ts";
import { scanNavigations, valueAt, type NavigationScan } from "./board.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { escapeToken, isObject, put, type Json, type JsonObject } from "./json.ts";
import { navigationOrigins } from "./navigation.ts";
import { usedComponents } from "./release.ts";
import { UNSET_ROUTE, type CheckIssue } from "./release-check.ts";

export interface UnchosenTarget {
  screen: string;
  /** 行き先を選んでいない部品（「◆ お知らせのバナー「冬のセール」」など）。 */
  origin: string;
  /** 部品の場所（JSON Pointer）。直しに行くのに使う。 */
  at: string;
}

const isExpression = (value: Json | undefined): boolean => typeof value === "string" && value.includes("${");

/** 行き先を選んでいない（空・書いていない）部品。式で決まる行き先は、選んであるものとして数えない。同じ画面・部品は 1 つ。 */
export function unchosenTargets(screens: ReadonlyArray<{ name: string; draft: Json | null }>, library: JsonObject | null = null): UnchosenTarget[] {
  const found = new Map<string, UnchosenTarget>();
  for (const { name, draft: written } of screens) {
    if (written === null) continue;
    const draft = withoutHidden(written);
    const empty = scanNavigations(draft, library).dynamic.filter((path) => {
      const value = valueAt(draft, path);
      return !isExpression(isObject(value) ? value.route : value);
    });
    for (const { label, pointer, path } of navigationOrigins(draft, empty)) {
      const key = `${name}\u0000${path === null ? label || pointer : JSON.stringify(path)}`;
      if (!found.has(key)) found.set(key, { screen: name, origin: label, at: pointer });
    }
  }
  return [...found.values()];
}

/** 公開の前の検査の知らせのうち、行き先を選んでいない部品（[unchosen]）として別に出すものを除く（同じ所を 2 度知らせない）。 */
export function withoutUnchosen<T extends Pick<CheckIssue, "screen" | "message">>(issues: readonly T[], unchosen: readonly UnchosenTarget[]): T[] {
  const told = new Set(unchosen.map((target) => target.screen));
  return issues.filter((issue) => issue.message !== UNSET_ROUTE || issue.screen === null || !told.has(issue.screen));
}

/**
 * タップしても何も起きないボタン（呼び名で。画面の中の順）。押せなくしてあるもの・メニューを開くもの・文字か出す条件が
 * データで決まるもの（「売り切れ」「送っています…」の表示など）と、押せる箱の中のものは、わざとそうしていることがあるので数えない。
 * 画面の上の帯のボタンも見る。
 */
export function idleButtons(screens: ReadonlyArray<{ name: string; draft: Json | null }>): UnchosenTarget[] {
  const out: UnchosenTarget[] = [];
  const steps = (value: Json | undefined): boolean => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null);
  for (const { name, draft } of screens) {
    const visit = (value: Json, at: string, depth: number): void => {
      if (depth > 256) return;
      if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      if (!isObject(value)) return;
      const typed = typeof value.type === "string";
      if (typed && (steps(value.onTap) || steps(value.onRowTap) || (value.visible !== undefined && value.visible !== null))) return;
      if (value.type === "button") {
        const props = isObject(value.props) ? value.props : {};
        const off = props.disabled !== undefined && props.disabled !== null && props.disabled !== false;
        if (!off && !steps(value.menu) && !steps(value.onLongPress) && typeof props.title === "string" && !isExpression(props.title)) out.push({ screen: name, origin: `ボタン「${props.title}」`, at });
        return;
      }
      for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
    };
    const bar = isObject(draft) && isObject(draft.navigation) && draft.navigation.bar !== "hidden" ? draft.navigation : {};
    for (const key of BAR_BUTTON_KEYS) {
      const buttons = bar[key];
      if (!Array.isArray(buttons)) continue;
      buttons.forEach((action, i) => {
        if (!isObject(action) || steps(action.onTap) || steps(action.menu) || (action.visible !== undefined && action.visible !== null) || (action.disabled !== undefined && action.disabled !== null && action.disabled !== false)) return;
        if (typeof action.label === "string" && !isExpression(action.label)) out.push({ screen: name, origin: `画面の上の帯のボタン「${action.label}」`, at: `/navigation/${key}/${i}` });
      });
    }
    if (isObject(draft)) visit(draft.body ?? draft, draft.body === undefined || draft.body === null ? "" : "/body", 0);
  }
  return out;
}

/**
 * まだ選んでいない写真・動画（置いたときの見本のまま・URL が空）の数と、初めの場所を、画面ごとに。無い画面は出さない。
 * [definitionOf] は画面で使うコンポーネントの定義を引く（渡せば、コンポーネントに渡す写真も数える）。
 */
export function unchosenMedia(screens: ReadonlyArray<{ name: string; draft: Json | null }>, definitionOf: (draft: Json, component: string) => Json | undefined = () => undefined): Array<{ screen: string; count: number; at: string }> {
  return screens.flatMap(({ name, draft: written }) => {
    const draft = written === null ? null : withoutHidden(written);
    const places: string[] = [];
    const visit = (value: Json, at: string, depth: number): void => {
      if (depth > 256) return;
      if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      if (!isObject(value)) return;
      if ((value.type === "image" || value.type === "video") && isObject(value.props) && isUnchosenMedia(value.props.url)) places.push(at);
      const component = draft === null ? null : componentName(value.type);
      if (component !== null) for (let n = unchosenMediaArgs(definitionOf(draft as Json, component), value); n > 0; n--) places.push(at);
      const repeat = repeatOf(value);
      if (repeat !== null) for (const { key } of repeat.fields.filter((field) => field.use === "image")) for (const row of repeat.rows) if (isUnchosenMedia(row[key] ?? undefined)) places.push(at);
      for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
    };
    if (draft !== null) visit(draft, "", 0);
    return places.length === 0 ? [] : [{ screen: name, count: places.length, at: places[0] as string }];
  });
}

/** 新しい画面へ移る入口の様子。none: どこにも無い。waiting: 入口のある画面（sources）に、まだ出していない変更がある（入口がその変更で付けたものかは分からない）。 */
export type EntranceGap = { screen: string; kind: "none" } | { screen: string; kind: "waiting"; sources: string[] };

/**
 * 初めて公開する画面 [fresh] のうち、公開した後のアプリに入口が無いもの。
 * screens は全部の画面の下書き、live は公開した後に下書きのとおりに出ている画面（一緒に公開するものと、公開中と同じもの）、
 * apps はアプリの骨格（下のタブ・URL の対応表）、named はアプリが名前で開く画面。
 * 行き先が式で決まる遷移がどこかにあれば、それが入口かもしれないので何も言わない。
 */
export function entranceGaps(fresh: readonly string[], screens: ReadonlyMap<string, Json | null>, live: ReadonlySet<string>, apps: Iterable<Json | null>, named: ReadonlySet<string>, library: JsonObject | null = null): EntranceGap[] {
  const opened = new Set(named);
  for (const app of apps) {
    if (!isObject(app)) continue;
    for (const list of [app.tabs, app.links]) if (Array.isArray(list)) for (const item of list) if (isObject(item) && typeof item.route === "string") opened.add(item.route);
  }
  // 店の共通のコンポーネントに直に書いた行き先（画面の側には出てこない）。どの画面にも置いていないものは入口にならない。
  const shared = usedLibrary(screens.values(), library);
  const sharedScan = scanNavigations(shared);
  if (hasDynamicRoute(shared, sharedScan)) return [];
  for (const { route } of sharedScan.navigations) opened.add(route);
  const targets = fresh.filter((name) => !opened.has(name));
  if (targets.length === 0) return [];
  const sources = new Map<string, Set<string>>();
  for (const [name, written] of screens) {
    // 隠した部品は、入口にならない。
    const document = written === null ? null : withoutHidden(written);
    const scan = scanNavigations(document, library);
    if (hasDynamicRoute(document, scan)) return [];
    for (const { route } of scan.navigations) if (route !== name) sources.set(route, (sources.get(route) ?? new Set()).add(name));
  }
  return targets.flatMap((screen): EntranceGap[] => {
    const from = [...(sources.get(screen) ?? [])];
    if (from.length === 0) return [{ screen, kind: "none" }];
    return from.some((name) => live.has(name)) ? [] : [{ screen, kind: "waiting", sources: from }];
  });
}

/** [documents] で使っている店の共通のコンポーネントだけを持つ文書（行き先を画面と同じように拾うため）。 */
export function usedLibrary(documents: Iterable<Json | null>, library: JsonObject | null): JsonObject {
  const components: JsonObject = {};
  if (library !== null) for (const name of usedComponents(documents, library)) if (Object.hasOwn(library, name)) put(components, name, library[name] as Json);
  return { components };
}

/** 行き先が式で決まる遷移があるか（あれば、どの画面へも移りうる）。コンポーネントの中で、別のコンポーネントへ行き先を渡す所も含む。 */
export function hasDynamicRoute(document: Json | null, scan: Pick<NavigationScan, "dynamic" | "all">): boolean {
  return scan.dynamic.some((path) => dynamicRoute(document, path)) || scan.all.some((entry) => entry.dynamic && entry.path.startsWith("/components/") && entry.path.includes("/args/"));
}

function dynamicRoute(document: Json | null, path: string): boolean {
  const value = valueAt(document, path);
  return isExpression(isObject(value) ? value.route : value);
}
