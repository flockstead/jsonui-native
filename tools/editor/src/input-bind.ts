// 入力の置き場所（bind）の名前。置いた入力がどれも同じ名前だと、1 つに打った文字がほかの欄にも出るので、画面の中で重ならない名前にする。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";

/** 値を入れてもらう部品（bind に書く）。 */
const INPUTS: ReadonlySet<string> = new Set(["textField", "toggle", "picker", "datePicker", "calendar", "slider"]);

/** エディタが付けた名前（tree.ts の newNode）。人が決めた名前は、わざと同じにしていることがあるので変えない。 */
const AUTO = /^(form\.(?:textField|toggle|picker|datePicker|calendar|slider)|ui\.panel|tab|faq)(\d*)$/;

/** 式の中の `state.<パス>` を読む所（`state.tab.x` のような、その中を読むものも）。`tab2` は別の物。 */
const readerOf = (path: string, flags = "") => new RegExp(`(?<![\\w.])state\\.${path.replaceAll(".", "\\.")}(?!\\w)`, flags);

/** [value] の中の `bind`・`path`（setState の書き先）に書いた置き場所の名前。 */
function placesIn(value: Json, inputsOnly = false, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const child of value) placesIn(child, inputsOnly, found);
  else if (isObject(value)) {
    const input = typeof value.type === "string" && INPUTS.has(value.type) && isObject(value.props) ? value.props.bind : undefined;
    if (typeof input === "string") found.add(input);
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string") {
        if (!inputsOnly && (key === "bind" || key === "path")) found.add(child);
      } else placesIn(child as Json, inputsOnly, found);
    }
  }
  return found;
}

/** [value] の中で、タブ・押すと開く質問の組がまるごと入っているもの（書き先と、それで出し分ける中身の両方がある）の名前。 */
function wholeTabs(value: Json): string[] {
  const conditions: string[] = [];
  const visit = (node: Json): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isObject(node)) return;
    if (typeof node.visible === "string") conditions.push(node.visible);
    for (const child of Object.values(node)) visit(child as Json);
  };
  visit(value);
  return [...placesIn(value)].filter((place) => /^(?:tab|faq)\d*$/.test(place) && conditions.some((visible) => readerOf(place).test(visible)));
}

/** 名前を付け替えた写し（`bind`・`path` と、式の中の `state.<名前>`）。 */
function renamed(value: Json, names: ReadonlyMap<string, string>, key = ""): Json {
  if (typeof value === "string") {
    if (key === "bind" || key === "path") return names.get(value) ?? value;
    if (!value.includes("${")) return value;
    return [...names].reduce((text, [from, to]) => text.replace(readerOf(from, "g"), `state.${to}`), value);
  }
  if (Array.isArray(value)) return value.map((child) => renamed(child, names));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, child]) => [k, renamed(child as Json, names, k)]));
}

/**
 * [root] に足す部品 [added] の、エディタが付けた置き場所の名前を、[root] で使っていない名前にした写し（重ならなければそのまま返す）。
 * [inputsOnly] なら入力の値だけ（複製・貼り付け。タブのボタンを 1 つ複製したときに、別のタブの組にしない。中身ごと複製した組は、別々に切り替わるようにする）。
 * [components] は一緒に出るコンポーネントの定義（画面のものと店の共通のもの）。中の入力も画面の置き場所に書くので、名前を避ける。
 */
export function withOwnBinds(root: Json, added: JsonObject, { inputsOnly = false, components = [] }: { inputsOnly?: boolean; components?: readonly Json[] } = {}): JsonObject {
  const taken = placesIn(root);
  for (const table of components) placesIn(table, false, taken);
  const names = new Map<string, string>();
  const own = placesIn(added);
  for (const place of new Set([...placesIn(added, inputsOnly), ...(inputsOnly ? wholeTabs(added) : [])])) {
    const base = AUTO.exec(place)?.[1];
    if (base === undefined || !taken.has(place)) continue;
    let n = 2;
    while (taken.has(`${base}${n}`) || own.has(`${base}${n}`)) n++;
    names.set(place, `${base}${n}`);
    taken.add(`${base}${n}`);
  }
  return names.size === 0 ? added : (renamed(added, names) as JsonObject);
}

/** 入力の部品 [node] に入れた値を、画面のどこも読まず、変わったときの動きも無いか（公開しても、お客さんが入れた値は捨てられる）。 */
export function isUnusedInput(document: Json, node: JsonObject, library: JsonObject = {}): boolean {
  if (typeof node.type !== "string" || !INPUTS.has(node.type) || !isObject(node.props) || typeof node.props.bind !== "string" || node.props.disabled === true) return false;
  if ([node.onChange, node.onSubmit].some((action) => action !== undefined && action !== null)) return false;
  const bind = node.props.bind;
  if (!/^[\w.]+$/.test(bind)) return false;
  // 値そのもの（か、その中・それを含む親）を読む式か、同じ置き場所を使うほかの部品（ページ送りなど）があれば、使っている。
  const parts = bind.split(".");
  const own = readerOf(bind);
  const parents = ["", ...parts.slice(0, -1).map((_, i) => `.${parts.slice(0, i + 1).join(".")}`)].map((path) => new RegExp(`(?<![\\w.])state${path.replaceAll(".", "\\.")}(?![\\w.])`));
  let places = 0;
  const reads = (value: Json): boolean => {
    if (typeof value === "string") return value.includes("${") && (own.test(value) || parents.some((parent) => parent.test(value)));
    if (Array.isArray(value)) return value.some(reads);
    if (!isObject(value)) return false;
    if (value.bind === bind || value.path === bind) places++;
    return Object.values(value).some((child) => reads(child as Json));
  };
  return !reads(document) && !reads(library) && places <= 1;
}
