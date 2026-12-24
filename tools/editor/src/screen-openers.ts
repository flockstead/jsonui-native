// ある画面を、お客さんがどこから開くか（ほかの画面の部品・下のタブ・URL・店の共通のコンポーネント）。画面を選んだときの欄に出す。
// 作った画面に入口が無いことは、公開の窓まで進まないと分からなかった。催しが終わったときに、開く所をまとめて次の画面へ付け替えるのもここ。React に触れない。

import { scanNavigations } from "./board.ts";
import { viewedComponent } from "./component-edit.ts";
import { componentLabel } from "./component-labels.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { navigationOrigins, parsePointer, retargetScreens } from "./navigation.ts";
import { hasDynamicRoute, usedLibrary } from "./release-entrances.ts";
import { routeFields, screenChoices, type ScreenChoice } from "./tap-choices.ts";
import type { Path } from "./tree.ts";

/** 開く所 1 つ。screen と path があれば、その部品を選べる。 */
export interface Opener {
  /** 開く部品のある画面。アプリ全体の設定・共通のコンポーネントなら null。 */
  screen: string | null;
  path: Path | null;
  label: string;
  /** 「タップ」など。分からなければ空。 */
  event: string;
}

export interface Openers {
  openers: Opener[];
  /** 行き先がデータで決まる部品・読めていない画面や設定があるか（あれば、開く所が無いとは言い切れない）。 */
  uncertain: boolean;
}

/** アプリ全体の設定のうち、画面 [name] を開く所（下のタブ・URL）の呼び名。 */
export function appEntrances(app: Json | null, name: string): string[] {
  if (!isObject(app)) return [];
  const entries = (value: Json | undefined): JsonObject[] => (Array.isArray(value) ? value.filter(isObject).filter((item) => item.route === name) : []);
  return [
    ...entries(app.tabs).map((tab) => (typeof tab.label === "string" && tab.label !== "" ? `下のタブ「${tab.label}」` : "下のタブ")),
    ...entries(app.links).map((link) => (typeof link.pattern === "string" ? `URL「${link.pattern}」` : "URL")),
  ];
}

/** 画面 [name] を開く所。自分自身から開くものは数えない。順は、下のタブ・URL・共通のコンポーネント・画面（[docs] の順）。 */
export function screenOpeners(name: string, docs: ReadonlyMap<string, Json | null>, app: Json | null, library: JsonObject | null): Openers {
  const openers: Opener[] = [];
  const add = (label: string): void => void openers.push({ screen: null, path: null, label, event: "" });
  appEntrances(app, name).forEach(add);
  // 読めていない設定・画面、コンポーネントの中身を直している間の写しは、開く所があっても見えない。
  let uncertain = app === null || [...docs].some(([screen, document]) => screen !== name && (document === null || viewedComponent(document) !== null));
  {
    // どの画面にも置いていない共通のコンポーネントは、開く所にならない。
    const shared = usedLibrary(docs.values(), library);
    const scan = scanNavigations(shared);
    uncertain ||= hasDynamicRoute(shared, scan);
    for (const component of new Set(scan.navigations.filter((n) => n.route === name).flatMap((n) => parsePointer(n.path)?.[1] ?? []))) add(`店の共通のコンポーネント「${componentLabel(component)}」`);
  }
  for (const [screen, document] of docs) {
    if (screen === name || document === null) continue;
    const scan = scanNavigations(document, library);
    uncertain ||= hasDynamicRoute(document, scan);
    const pointers = scan.navigations.filter((n) => n.route === name).map((n) => n.path);
    if (pointers.length === 0) continue;
    for (const { path, label, event } of navigationOrigins(document, pointers)) openers.push({ screen, path, label, event });
  }
  return { openers, uncertain };
}

export interface MovedOpeners {
  /** 変わる画面だけの、付け替えた後の中身。 */
  docs: Map<string, Json>;
  /** 付け替わる所の数と、それがある画面の数。 */
  count: number;
  screens: number;
  /** ほかの画面にあって、変わらずに残る所の数（[to] の中・[skip] の画面・中身を直している間の写し）。 */
  left: number;
}

/**
 * ほかの画面の、画面 [from] を開く所を、全部 [to] を開くようにする（冬のセールの入口を春のセールへ）。
 * [to] の中の [from] へ戻る入口は、自分自身を開くことになるので変えない。[skip] の画面（アーカイブして隠している画面など）と、中身を直している間の写しも変えない。
 * 下のタブ・URL・店の共通のコンポーネントは画面の外にあるので変わらない。
 */
export function moveOpeners(docs: ReadonlyMap<string, Json | null>, from: string, to: string, library: JsonObject | null, skip: ReadonlySet<string> = new Set()): MovedOpeners {
  const movable = new Map([...docs].filter(([name, document]) => name !== to && !skip.has(name) && viewedComponent(document) === null));
  const moved = retargetScreens(movable, from, to, library);
  const inScreens = (target: ReadonlyMap<string, Json | null>) => screenOpeners(from, target, null, library).openers.flatMap(({ screen }) => (screen === null ? [] : [screen]));
  const changed = inScreens(movable).filter((screen) => moved.has(screen));
  return { docs: moved, count: changed.length, screens: new Set(changed).size, left: inScreens(docs).length - changed.length };
}

/** 中身を直している間の写しは、画面が受け取る値が見えないので、付け替える先にしない。 */
const isMoveTarget = (name: string, document: Json | null): boolean => isObject(document) && viewedComponent(document) === null && routeFields(name, document).length === 0;

/** 付け替える先の候補（呼び名の順）。商品などの値を受け取る画面は、付け替えるだけでは開けないので出さない。 */
export function moveChoices(docs: ReadonlyMap<string, Json | null>, from: string, skip: ReadonlySet<string>): ScreenChoice[] {
  return screenChoices(docs).filter(({ name }) => name !== from && !skip.has(name) && isMoveTarget(name, docs.get(name) ?? null));
}
