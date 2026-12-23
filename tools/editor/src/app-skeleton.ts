// 右の欄の「アプリの骨格」（仕様 18 節の JSON。下のタブの並び・名前・アイコン・最初の画面・バッジ・バーの色）の読み書き。
// React に触れない。どの関数も新しい値を返し、渡した値は変えない。キーの順は元のまま（足すキーは後ろ）。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";

/** タブの数の上限（スキーマの tabs の maxItems）。 */
export const MAX_TABS = 5;

/** アプリ名の決まり（配信の Worker の SCREEN_NAME と同じ）。 */
export const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 色を書けるバー。 */
export type Bar = "tabBar" | "navigationBar";

/** バーごとに書ける色のキー（スキーマの tabBar・navigationBar）。 */
export const BAR_COLORS: Readonly<Record<Bar, readonly string[]>> = {
  tabBar: ["tint", "background"],
  navigationBar: ["background", "tint", "title"],
};

/** タブの欄で直せるキー（id は renameTab で直す）。 */
export type TabField = "label" | "icon" | "route" | "badge";

/** 新しく作るアプリの骨格。最初のタブの画面は `route`。 */
export function newApp(route: string): JsonObject {
  return { version: 1, tabs: [{ id: "home", label: "ホーム", icon: "home", route }] };
}

/** タブの並び（配列でなければ空。タブでない要素はそのまま数に入れる）。 */
export function tabsOf(app: Json | null | undefined): Json[] {
  return isObject(app) && Array.isArray(app.tabs) ? app.tabs : [];
}

/** `id` の文字（文字列でなければ空）。 */
export function tabId(tab: Json | undefined): string {
  return isObject(tab) && typeof tab.id === "string" ? tab.id : "";
}

function withTabs(app: JsonObject, tabs: Json[]): JsonObject {
  const next = copyObject(app);
  put(next, "tabs", tabs);
  return next;
}

/**
 * `index` のタブの `key` を `value` にする。`value` が空の文字（必須でない icon・badge）か `undefined` ならキーを消す。
 * label・route は必須なので空の文字でも消さずに書く（検査が知らせる）。タブが無ければ元のまま。
 */
export function setTabField(app: JsonObject, index: number, key: TabField, value: Json | undefined): JsonObject {
  const tabs = tabsOf(app);
  const tab = tabs[index];
  if (!isObject(tab)) return app;
  const nextTab = copyObject(tab);
  const optional = key === "icon" || key === "badge";
  if (value === undefined || (optional && value === "")) delete nextTab[key];
  else put(nextTab, key, value);
  return withTabs(app, tabs.map((t, i) => (i === index ? nextTab : t)));
}

/** ほかのタブと重ならない id（`tab`・`tab2`・`tab3`…）。 */
export function nextTabId(app: JsonObject): string {
  const used = new Set(tabsOf(app).map(tabId));
  if (!used.has("tab")) return "tab";
  for (let n = 2; ; n += 1) if (!used.has(`tab${n}`)) return `tab${n}`;
}

/** 末尾にタブを足す（最初の画面は `route`）。もう上限なら null。 */
export function addTab(app: JsonObject, route: string): JsonObject | null {
  const tabs = tabsOf(app);
  if (tabs.length >= MAX_TABS) return null;
  return withTabs(app, [...tabs, { id: nextTabId(app), label: "タブ", icon: "star", route }]);
}

/** `index` のタブを消す。最後の 1 つは消せない（null）。最初に選ぶタブ（initialTab）だったら、それも消す（最初のタブになる）。 */
export function removeTab(app: JsonObject, index: number): JsonObject | null {
  const tabs = tabsOf(app);
  if (tabs.length <= 1 || index < 0 || index >= tabs.length) return null;
  const removed = tabId(tabs[index]);
  const next = withTabs(app, tabs.filter((_, i) => i !== index));
  if (removed !== "" && next.initialTab === removed) delete next.initialTab;
  return next;
}

/** `from` のタブを `to` へ動かす。範囲の外なら元のまま。 */
export function moveTab(app: JsonObject, from: number, to: number): JsonObject {
  const tabs = tabsOf(app);
  if (from === to || from < 0 || to < 0 || from >= tabs.length || to >= tabs.length) return app;
  const next = [...tabs];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as Json);
  return withTabs(app, next);
}

/**
 * `index` のタブの id を `to` にする。空・ほかのタブと重なるなら null（id はアプリの中で一意）。
 * 最初に選ぶタブ（initialTab）が古い id なら、新しい id に書き換える。
 */
export function renameTab(app: JsonObject, index: number, to: string): JsonObject | null {
  const tabs = tabsOf(app);
  const tab = tabs[index];
  if (!isObject(tab) || to === "") return null;
  const from = tabId(tab);
  if (from === to) return app;
  if (tabs.some((t, i) => i !== index && tabId(t) === to)) return null;
  const nextTab = copyObject(tab);
  put(nextTab, "id", to);
  const next = withTabs(app, tabs.map((t, i) => (i === index ? nextTab : t)));
  if (from !== "" && next.initialTab === from) put(next, "initialTab", to);
  return next;
}

/** 最初に選ぶタブ。`null` は最初のタブ（キーを消す）。 */
export function setInitialTab(app: JsonObject, id: string | null): JsonObject {
  const next = copyObject(app);
  if (id === null || id === "") delete next.initialTab;
  else put(next, "initialTab", id);
  return next;
}

/** アプリ全体の見た目。`null` はテーマに従う（キーを消す）。 */
export function setAppAppearance(app: JsonObject, value: "system" | "light" | "dark" | null): JsonObject {
  const next = copyObject(app);
  if (value === null) delete next.appearance;
  else put(next, "appearance", value);
  return next;
}

/** バーの色（書いていなければ null）。 */
export function barColor(app: Json | null | undefined, bar: Bar, key: string): string | null {
  if (!isObject(app)) return null;
  const holder = app[bar];
  return isObject(holder) && typeof holder[key] === "string" ? holder[key] : null;
}

/** バーの色を書く。`null` か空の文字はキーを消し、バーに何も残らなければバーごと消す（OS の既定）。 */
export function setBarColor(app: JsonObject, bar: Bar, key: string, value: string | null): JsonObject {
  const next = copyObject(app);
  const holder = isObject(next[bar]) ? copyObject(next[bar] as JsonObject) : {};
  if (value === null || value === "") delete holder[key];
  else put(holder, key, value);
  if (Object.keys(holder).length === 0) delete next[bar];
  else put(next, bar, holder);
  return next;
}
