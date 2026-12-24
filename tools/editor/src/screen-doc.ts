// 画面ドキュメントを、画面のテストの実行器（screen-test.ts）が使う形に読む。両実装の SduiDocument.parse・SduiNode.parse・
// 部品の展開（SduiComponentUse）・SduiNavigation.parse のうち、テストが見るもの（ノードの木・id・props・visible・イベント・
// menu・部品の args、state・data の宣言・名前付きのアクション・バーのボタンと検索欄）だけを同じ決まりで読む。報告は出さない
// （読み込みの報告は公開の前の検査 check-screens が受け持つ）。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { parseActionList, type ActionList, type Issue } from "./action-parse.ts";
import { MAX_STATE_PATH_SEGMENTS } from "./action-run.ts";

/** 部品を使うノードの args（使う側のスコープで評価する given と、書かなかった引数に入れる既定値）。 */
export interface ComponentArgs {
  readonly given: JsonObject;
  readonly defaults: JsonObject;
}

export interface ScreenNode {
  readonly type: string;
  readonly id: string | null;
  readonly props: JsonObject;
  /** 書いた visible（無い・null なら undefined）。 */
  readonly visible: Json | undefined;
  readonly events: Readonly<Record<string, ActionList>>;
  readonly children: readonly ScreenNode[];
  /** スロット（ノードの形の値）。キーの UTF-16 の順。 */
  readonly slots: ReadonlyArray<readonly [string, ScreenNode]>;
  /** 項目のある menu を持つ（button・icon だけ）。 */
  readonly hasMenu: boolean;
  /** menu の項目の onTap（読めない項目を飛ばして詰めた順）。button・icon だけ。 */
  readonly menu: readonly ActionList[];
  /** 行を払うと出すボタンの onTap（読めないボタンを飛ばして詰めた順）。両側とも無ければ null。部品は使う側に書いたもの。 */
  readonly swipeActions: { readonly leading: readonly ActionList[]; readonly trailing: readonly ActionList[] } | null;
  readonly componentArgs: ComponentArgs | null;
  /** `async` の `source`（文字列でなければ null）。ほかの部品は null。 */
  readonly source: string | null;
  /** ノードの `data` で宣言したデータソース（子孫の式から見える。11.1 節）。たどる検査は取得しない。 */
  readonly nodeData: ReadonlyArray<readonly [string, DataDeclaration]>;
}

export interface NavigationButton {
  readonly id: string;
  /** 場所（`navigation.actions.0`・`navigation.leadingActions.0`）。 */
  readonly place: string;
  readonly label: Json;
  readonly onTap: ActionList;
}

export interface NavigationSearch {
  /** `state` の下のパス。 */
  readonly bind: string[];
  readonly onChange: ActionList;
  readonly onSubmit: ActionList;
  readonly onCancel: ActionList;
}

export interface ScreenNavigation {
  readonly barHidden: boolean;
  /** バーのボタン。右（actions）の後に左（leadingActions）。 */
  readonly actions: readonly NavigationButton[];
  readonly search: NavigationSearch | null;
}

export interface DataDeclaration {
  readonly request: Json;
  readonly initial: Json;
  readonly paging: boolean;
  /** 読めた paging（無い・読めないなら null）。 */
  readonly pagingSpec: PagingSpec | null;
}

/** データソースの paging（仕様 11.2 節）。items・hasMore は値の中のパス（items の空の並びは値そのもの）。 */
export interface PagingSpec {
  readonly items: string[];
  readonly hasMore: string[] | null;
  readonly direction: "append" | "prepend";
}

export interface ScreenDocument {
  readonly state: JsonObject;
  /** データソースの名前（UTF-16 の順）→ 宣言。 */
  readonly data: ReadonlyArray<readonly [string, DataDeclaration]>;
  readonly actions: Readonly<Record<string, ActionList>>;
  readonly body: ScreenNode;
  readonly navigation: ScreenNavigation | null;
}

export class ScreenDocumentError extends Error {}

const byUtf16 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sortedKeys = (o: JsonObject) => Object.keys(o).sort(byUtf16);
const has = (o: JsonObject, key: string) => Object.hasOwn(o, key);
const present = (o: JsonObject, key: string): Json | undefined => (has(o, key) && o[key] !== null ? (o[key] as Json) : undefined);

const COMMON_KEYS = new Set(["type", "id", "props", "children", "visible", "transition", "appear", "sticky", "expiresAt", "data", "menu", "swipeActions", "scrollEffect"]);
const isEventKey = (key: string) => key.length > 2 && key.startsWith("on") && key[2] !== undefined && key[2] >= "A" && key[2] <= "Z";
const looksLikeNode = (v: Json | undefined): v is JsonObject => isObject(v) && typeof v.type === "string";

const PREFIX = "@component/";
/** 部品の展開の上限（両実装の SduiComponentLimits）。 */
const MAX_COMPONENT_DEPTH = 8;
const MAX_EXPANSIONS = 1000;
const MAX_EXPANDED_NODES = 10_000;
const MAX_TREE_DEPTH = 512;

type Definition = { args: JsonObject; body: Json | null; fromLibrary: boolean };

/** `state` の下のパス（`a.b.0`）。空の区切り・区切りが多すぎるものは null。 */
export function parseStatePath(text: string): string[] | null {
  const parts = text.split(".");
  return parts.some((p) => p === "") || parts.length > MAX_STATE_PATH_SEGMENTS ? null : parts;
}

class Components {
  readonly definitions = new Map<string, Definition>();
  library = new Map<string, Definition>();
  readonly stack: Array<{ name: string; fromLibrary: boolean }> = [];
  checkingOnly = false;
  expansions = 0;
  expandedNodes = 0;
  depth = 0;

  definition(name: string): Definition | undefined {
    if (this.stack[this.stack.length - 1]?.fromLibrary === true) return this.library.get(name);
    return this.definitions.get(name) ?? this.library.get(name);
  }
}

function readDefinitions(value: Json | undefined, fromLibrary: boolean, table: Components): Map<string, Definition> {
  const out = new Map<string, Definition>();
  if (!isObject(value)) return out;
  for (const name of sortedKeys(value)) {
    const f = value[name];
    if (!isObject(f)) continue;
    const args = isObject(f.args) ? f.args : {};
    let body = present(f, "body") ?? null;
    const bodyType = isObject(body) ? body.type : undefined;
    if (typeof bodyType === "string" && bodyType.startsWith(PREFIX)) body = null;
    out.set(name, { args, body, fromLibrary });
  }
  // 中身が読めない定義は使う所で展開しない（両実装は定義の場所に報告して中身を消す）。
  table.checkingOnly = true;
  for (const definition of out.values()) {
    if (definition.body === null) continue;
    const b = isObject(definition.body) ? { ...definition.body } : definition.body;
    if (isObject(b)) for (const key of ["visible", "sticky", "swipeActions"]) delete b[key];
    if (parseNode(b, table) === null) definition.body = null;
  }
  table.checkingOnly = false;
  return out;
}

/** menu・swipeActions のボタンの並び：オブジェクトで label（null でない）のあるものの onTap。ほかは読み飛ばして詰める（両実装と同じ）。 */
function parseButtons(value: Json | undefined): ActionList[] {
  if (!Array.isArray(value)) return [];
  const issues: Issue[] = [];
  const out: ActionList[] = [];
  value.forEach((entry, i) => {
    if (isObject(entry) && present(entry, "label") !== undefined) out.push(parseActionList(entry.onTap, `${i}.onTap`, issues));
  });
  return out;
}

function menuFields(menu: ActionList[]): { hasMenu: boolean; menu: ActionList[] } {
  return { hasMenu: menu.length > 0, menu };
}

function parseMenu(value: Json | undefined, type: string): ActionList[] {
  if (value === undefined || value === null || (type !== "button" && type !== "icon")) return [];
  return parseButtons(value);
}

function parseSwipeActions(value: Json | undefined): ScreenNode["swipeActions"] {
  if (!isObject(value)) return null;
  const leading = parseButtons(present(value, "leading"));
  const trailing = parseButtons(present(value, "trailing"));
  return leading.length === 0 && trailing.length === 0 ? null : { leading, trailing };
}

function parseNode(value: Json | undefined, table: Components): ScreenNode | null {
  if (!isObject(value)) return null;
  const type = value.type;
  if (typeof type !== "string" || type === "") return null;
  if (type.startsWith(PREFIX)) return parseComponentUse(value, type.slice(PREFIX.length), table);
  if (table.stack.length > 0 && !table.checkingOnly) {
    if (table.depth + 1 > MAX_TREE_DEPTH) return null;
    table.expandedNodes++;
    if (table.expandedNodes > MAX_EXPANDED_NODES) return null;
  } else if (table.depth + 1 > MAX_TREE_DEPTH * 2) {
    return null;
  }
  table.depth++;
  try {
    const issues: Issue[] = [];
    const events: Record<string, ActionList> = {};
    const slots: Array<readonly [string, ScreenNode]> = [];
    for (const key of sortedKeys(value)) {
      if (COMMON_KEYS.has(key)) continue;
      const v = value[key] as Json;
      if (isEventKey(key)) Object.defineProperty(events, key, { value: parseActionList(v, key, issues), enumerable: true, writable: true, configurable: true });
      else if (looksLikeNode(v)) {
        const slot = parseNode(v, table);
        if (slot !== null) slots.push([key, slot]);
      }
    }
    const children: ScreenNode[] = [];
    if (Array.isArray(value.children)) {
      for (const child of value.children) {
        const node = parseNode(child, table);
        if (node !== null) children.push(node);
      }
    }
    return {
      type,
      id: typeof value.id === "string" ? value.id : null,
      props: isObject(value.props) ? value.props : {},
      visible: present(value, "visible"),
      events,
      children,
      slots,
      ...menuFields(parseMenu(present(value, "menu"), type)),
      swipeActions: parseSwipeActions(present(value, "swipeActions")),
      componentArgs: null,
      source: typeof value.source === "string" ? value.source : null,
      nodeData: parseData(value.data),
    };
  } finally {
    table.depth--;
  }
}

function parseComponentUse(f: JsonObject, name: string, table: Components): ScreenNode | null {
  const definition = table.definition(name);
  if (definition === undefined) return null;
  const given: JsonObject = {};
  if (isObject(f.args)) for (const key of Object.keys(f.args)) if (has(definition.args, key)) Object.defineProperty(given, key, { value: f.args[key], enumerable: true, writable: true, configurable: true });
  const componentArgs: ComponentArgs = { given, defaults: definition.args };
  const id = typeof f.id === "string" ? f.id : null;
  const visible = present(f, "visible");
  if (table.checkingOnly) return { type: `${PREFIX}${name}`, id, props: {}, visible, events: {}, children: [], slots: [], hasMenu: false, menu: [], swipeActions: null, componentArgs, source: null, nodeData: [] };
  if (definition.body === null) return null;
  if (table.stack.some((e) => e.name === name && e.fromLibrary === definition.fromLibrary) || table.stack.length >= MAX_COMPONENT_DEPTH || table.expansions >= MAX_EXPANSIONS) return null;
  table.expansions++;
  table.stack.push({ name, fromLibrary: definition.fromLibrary });
  const node = parseNode(definition.body, table);
  table.stack.pop();
  if (node === null) return null;
  // 行を払うボタンは使う側に書いたものだけ（中身のルートの swipeActions は読まない）。
  return { ...node, id: id ?? node.id, visible, swipeActions: parseSwipeActions(present(f, "swipeActions")), componentArgs };
}

function parseNavigation(value: Json | undefined): ScreenNavigation | null {
  if (!isObject(value)) return null;
  const issues: Issue[] = [];
  const actions: NavigationButton[] = [];
  // id は左右を合わせて一意。重なったら右（actions）を使う（ライブラリと同じ）。
  const seen = new Set<string>();
  for (const key of ["actions", "leadingActions"] as const) {
    const list = value[key];
    if (!Array.isArray(list)) continue;
    list.forEach((item, index) => {
      if (!isObject(item)) return;
      const id = item.id;
      if (typeof id !== "string" || id === "") return;
      const label = item.label;
      if (!(typeof label === "string" || typeof label === "number" || typeof label === "boolean")) return;
      if (seen.has(id)) return;
      seen.add(id);
      const place = `navigation.${key}.${index}`;
      actions.push({ id, place, label, onTap: parseActionList(item.onTap, `${place}.onTap`, issues) });
    });
  }
  let search: NavigationSearch | null = null;
  if (isObject(value.search)) {
    const raw = value.search.bind;
    const bind = typeof raw === "string" && !raw.includes("${") ? parseStatePath(raw) : null;
    if (bind !== null) {
      search = {
        bind,
        onChange: parseActionList(value.search.onChange, "navigation.search.onChange", issues),
        onSubmit: parseActionList(value.search.onSubmit, "navigation.search.onSubmit", issues),
        onCancel: parseActionList(value.search.onCancel, "navigation.search.onCancel", issues),
      };
    }
  }
  return { barHidden: value.bar === "hidden", actions, search };
}

/** paging（items の `""` は値そのもの、ほかはドットのパス）。items が読めなければ null。両実装の Paging.parse と同じ。 */
function readPaging(value: Json | undefined): PagingSpec | null {
  if (!isObject(value)) return null;
  const path = (raw: Json | undefined): string[] | null => {
    if (typeof raw !== "string" || raw === "") return null;
    const parts = raw.split(".");
    return parts.some((p) => p === "") ? null : parts;
  };
  const items = value.items === "" ? [] : path(value.items);
  if (items === null) return null;
  return { items, hasMore: path(value.hasMore), direction: value.direction === "prepend" ? "prepend" : "append" };
}

function parseData(value: Json | undefined): Array<readonly [string, DataDeclaration]> {
  if (!isObject(value)) return [];
  const out: Array<readonly [string, DataDeclaration]> = [];
  for (const name of sortedKeys(value)) {
    const f = value[name];
    if (!isObject(f)) continue;
    const request = present(f, "request");
    if (request === undefined) continue;
    const pagingSpec = present(f, "paging") === undefined ? null : readPaging(f.paging);
    out.push([name, { request, initial: (f.initial ?? null) as Json, paging: pagingSpec !== null, pagingSpec }]);
  }
  return out;
}

/**
 * 画面ドキュメントを読む。library は部品の束（`{"components": {…}}`。画面の components に無い名前を引く）。
 * ルートがオブジェクトでない・body が読めないときは ScreenDocumentError。ノード単体（ルートに type があり body が無い）も読む。
 */
export function parseScreenDocument(json: Json, library: Json | null = null): ScreenDocument {
  if (!isObject(json)) throw new ScreenDocumentError("画面のルートがオブジェクトでない");
  const table = new Components();
  if (isObject(library)) table.library = readDefinitions(library.components, true, table);
  if (!has(json, "body") && has(json, "type")) {
    const body = parseNode(json, table);
    if (body === null) throw new ScreenDocumentError("body が読めない");
    return { state: {}, data: [], actions: {}, body, navigation: null };
  }
  for (const [name, definition] of readDefinitions(json.components, false, table)) table.definitions.set(name, definition);
  const issues: Issue[] = [];
  const actions: Record<string, ActionList> = {};
  if (isObject(json.actions)) {
    for (const key of sortedKeys(json.actions)) {
      Object.defineProperty(actions, key, { value: parseActionList(json.actions[key], `actions.${key}`, issues), enumerable: true, writable: true, configurable: true });
    }
  }
  const body = has(json, "body") ? parseNode(json.body, table) : null;
  if (body === null) throw new ScreenDocumentError("body が読めない");
  return {
    state: isObject(json.state) ? json.state : {},
    data: parseData(json.data),
    actions,
    body,
    navigation: parseNavigation(json.navigation),
  };
}
