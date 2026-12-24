// 遷移（navigate のアクション）を JSON の上で足す・変える・外す。キャンバスの矢印と、編集面の「タップしたときの遷移」の欄が使う。
// React に触れない（Node のテストで確かめる）。触っていない所のキーの順・値はそのまま残す。

import { itemRouteName, presentationOf, routeArgsOf, scanNavigations, type Navigation, type Presentation } from "./board.ts";
import { isAppComponent, partInfo } from "./catalog.ts";
import { componentLabel } from "./component-labels.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { firstWords } from "./layer-words.ts";
import { extraOf, nodeAt, rootOf, treeRows, updateAt, withRoot, type Path, type TreeRow } from "./tree.ts";

/** JSON Pointer（RFC 6901）を区切りに分ける。`""` は全体。読めなければ null。 */
export function parsePointer(pointer: string): string[] | null {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) return null;
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

function arrayIndex(token: string, length: number): number | null {
  if (!/^(0|[1-9][0-9]*)$/.test(token)) return null;
  const index = Number(token);
  return index < length ? index : null;
}

/** pointer の所の値。無ければ undefined。 */
export function valueAtPointer(document: Json, pointer: string): Json | undefined {
  const tokens = parsePointer(pointer);
  if (tokens === null) return undefined;
  let current: Json | undefined = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const index = arrayIndex(token, current.length);
      if (index === null) return undefined;
      current = current[index];
    } else if (isObject(current) && Object.hasOwn(current, token)) {
      current = current[token];
    } else {
      return undefined;
    }
  }
  return current;
}

/**
 * pointer の所の値を fn の結果で置き換える。fn が undefined を返したら、その値を外す（配列なら詰め、オブジェクトならキーを消す）。
 * pointer の所が無い・全体を外そうとしたときは null。
 */
export function updateAtPointer(document: Json, pointer: string, fn: (value: Json) => Json | undefined): Json | null {
  const tokens = parsePointer(pointer);
  if (tokens === null) return null;
  const visit = (current: Json, rest: string[]): Json | undefined | null => {
    const [token, ...tail] = rest;
    if (token === undefined) return fn(current);
    if (Array.isArray(current)) {
      const index = arrayIndex(token, current.length);
      if (index === null) return null;
      const child = visit(current[index] as Json, tail);
      if (child === null) return null;
      const next = [...current];
      if (child === undefined) next.splice(index, 1);
      else next[index] = child;
      return next;
    }
    if (!isObject(current) || !Object.hasOwn(current, token)) return null;
    const child = visit(current[token] as Json, tail);
    if (child === null) return null;
    const next: JsonObject = {};
    for (const key of Object.keys(current)) {
      if (key !== token) put(next, key, current[key] as Json);
      else if (child !== undefined) put(next, key, child);
    }
    return next;
  };
  const result = visit(document, tokens);
  return result === undefined ? null : result;
}

const EVENT_KEY = /^on[A-Z]/;

/** pointer の所が navigate のアクションか。 */
function isNavigateAt(document: Json, pointer: string): boolean {
  const value = valueAtPointer(document, pointer);
  return isObject(value) && value.type === "navigate" && scanNavigations(document).all.some((n) => n.path === pointer);
}

/**
 * 結果を受け取る遷移か（`onResult` が空でない）。入れ替え（`root`）では戻る先の画面が残らず結果を受け取れないので、
 * 出し方を `root` にできない（スキーマも断る。仕様 1.3・1.5 節）。
 */
export function waitsForResult(action: Json | undefined): boolean {
  if (!isObject(action)) return false;
  const result = action.onResult;
  return result !== undefined && result !== null && !(Array.isArray(result) && result.length === 0);
}

/**
 * 遷移の出し方を変える（`presentation` のキーがあればその位置で値を変え、無ければ後ろに足す）。
 * 結果を受け取る遷移を入れ替え（`root`）にするなら null（`onResult` を黙って消さない）。
 */
export function setPresentation(document: Json, pointers: readonly string[], presentation: Presentation): Json | null {
  let current: Json = document;
  for (const pointer of pointers) {
    // コンポーネントの引数で渡した行き先の出し方は、コンポーネントの定義が決める（使う所ごとには変えない）。
    if (!isNavigateAt(current, pointer)) return null;
    if (presentation === "root" && waitsForResult(valueAtPointer(current, pointer))) return null;
    const next = updateAtPointer(current, pointer, (value) => {
      const copy = copyObject(value as JsonObject);
      put(copy, "presentation", presentation);
      return copy;
    });
    if (next === null) return null;
    current = next;
  }
  return current;
}

/**
 * pointer がコンポーネントの使う所の引数（`…/args/名前`）なら、使う所の pointer と引数の名前。
 * 行き先を引数で受けるコンポーネント（入口のバナーなど）の遷移は、この引数を書き換えて付け替える（board.ts の scanNavigations）。
 */
export function argRoutePointer(document: Json, pointer: string): { use: string; arg: string } | null {
  const tokens = parsePointer(pointer);
  if (tokens === null || tokens.length < 2 || tokens[tokens.length - 2] !== "args") return null;
  const arg = tokens[tokens.length - 1] as string;
  const use = pointer.slice(0, pointer.lastIndexOf("/args/"));
  const node = valueAtPointer(document, use);
  if (!isObject(node) || typeof node.type !== "string" || !node.type.startsWith("@component/")) return null;
  const value = isObject(node.args) && Object.hasOwn(node.args, arg) ? node.args[arg] : undefined;
  return value === undefined || typeof value === "string" ? { use, arg } : null;
}

/**
 * pointer が、一覧に直に書いた中身の行き先（`…/props/items/番号/名前`）か。template が、その名前を navigate の行き先か
 * コンポーネントの引数に渡しているかで見る（店の共通のコンポーネントの定義が無くても分かるように、scanNavigations に頼らない）。
 */
function isItemRoute(document: Json, pointer: string): boolean {
  const at = /^(.*)\/props\/items\/\d+\/[^/]+$/.exec(pointer)?.[1];
  const owner = at === undefined ? undefined : valueAtPointer(document, at);
  const key = (parsePointer(pointer) ?? []).at(-1);
  if (!isObject(owner) || owner.template === undefined || !isObject(valueAtPointer(document, pointer.slice(0, pointer.lastIndexOf("/"))))) return false;
  const passes = (value: Json, depth: number): boolean => {
    if (depth > 128) return false;
    if (Array.isArray(value)) return value.some((child) => passes(child, depth + 1));
    if (!isObject(value)) return false;
    if (value.type === "navigate" && itemRouteName(value.route) === key) return true;
    if (typeof value.type === "string" && value.type.startsWith("@component/") && isObject(value.args) && Object.values(value.args).some((arg) => itemRouteName(arg) === key)) return true;
    return Object.values(value).some((child) => passes(child as Json, depth + 1));
  };
  return passes(owner.template, 0);
}

/** 遷移の行き先を変える。コンポーネントの引数で渡した行き先なら、その引数を書き換える。 */
export function setRoute(document: Json, pointer: string, route: string): Json | null {
  const viaArgs = argRoutePointer(document, pointer);
  if (viaArgs !== null) {
    return updateAtPointer(document, viaArgs.use, (value) => {
      const copy = copyObject(value as JsonObject);
      const args = isObject(copy.args) ? copyObject(copy.args) : {};
      put(args, viaArgs.arg, route);
      put(copy, "args", args);
      return copy;
    });
  }
  if (isItemRoute(document, pointer)) {
    const at = pointer.lastIndexOf("/");
    const key = (parsePointer(pointer) ?? []).at(-1) as string;
    return updateAtPointer(document, pointer.slice(0, at), (value) => {
      const row = isObject(value) ? copyObject(value) : {};
      put(row, key, route);
      return row;
    });
  }
  if (!isNavigateAt(document, pointer)) return null;
  return updateAtPointer(document, pointer, (value) => {
    const copy = copyObject(value as JsonObject);
    put(copy, "route", route);
    return copy;
  });
}

/** いくつかの遷移の行き先をまとめて変える（同じ行き先のボタンをまとめて付け替える）。どれかが遷移でなければ null。 */
export function setRoutes(document: Json, pointers: readonly string[], route: string): Json | null {
  let current: Json = document;
  for (const pointer of pointers) {
    const next = setRoute(current, pointer, route);
    if (next === null) return null;
    current = next;
  }
  return current;
}

/** 画面のコンポーネントの、行き先の引数のもとの値も付け替える（次に置いたものが、消した画面へ移らないように）。 */
function withDefaultRoutes(document: Json, from: string, to: string): Json {
  if (!isObject(document) || !isObject(document.components)) return document;
  const components = copyObject(document.components);
  let found = false;
  for (const [name, definition] of Object.entries(document.components)) {
    const args = isObject(definition) && isObject(definition.args) ? definition.args : null;
    const keys = args === null ? [] : routeArgsOf(definition).filter((key) => args[key] === from);
    if (args === null || keys.length === 0) continue;
    found = true;
    const next = copyObject(args);
    for (const key of keys) put(next, key, to);
    put(components, name, { ...(definition as JsonObject), args: next });
  }
  if (!found) return document;
  const copy = copyObject(document);
  put(copy, "components", components);
  return copy;
}

/**
 * 画面の組の中で、from へ移る遷移（行き先が決まっているもの）を全部 to へ付け替える。変わった画面だけを返す
 * （画面を消すときに、そこへ移るボタンの行き先を別の画面にする）。
 */
export function retargetScreens(docs: ReadonlyMap<string, Json | null>, from: string, to: string, library: JsonObject | null = null): Map<string, Json> {
  const changed = new Map<string, Json>();
  if (from === to) return changed;
  for (const [name, document] of docs) {
    if (document === null || name === from) continue;
    const pointers = scanNavigations(document, library).navigations.filter((n) => n.route === from).map((n) => n.path);
    const routed = pointers.length === 0 ? document : setRoutes(document, pointers, to);
    const next = routed === null ? null : withDefaultRoutes(routed, from, to);
    if (next !== null && next !== document) changed.set(name, next);
  }
  return changed;
}

/** 遷移が書かれている所（運営の人に見せる形）。node は画面の中の部品（押すと選べる）、無ければ名前付きのアクションなど。 */
export interface NavigationOrigin {
  pointer: string;
  /** 遷移を持つ部品（body から数える）。部品の外（名前付きのアクションなど）なら null。 */
  path: Path | null;
  /** 部品の種類の名前と文字（「ボタン「セールを見る」」）、または「アクション checkout」など。 */
  label: string;
  /** どのイベントか（「タップ」「表示されたとき」など）。分からなければ空。 */
  event: string;
}

const EVENT_NAMES: Readonly<Record<string, string>> = {
  onTap: "タップ",
  onLongPress: "長押し",
  onAppear: "表示されたとき",
  onDisappear: "消えたとき",
  onChange: "値が変わったとき",
  onSubmit: "確定したとき",
  onResult: "結果を受け取ったとき",
  onRefresh: "引っ張って更新",
  onExpire: "締め切りのとき",
};

function argsLabel(node: JsonObject): string {
  const args = isObject(node.args) ? node.args : {};
  for (const key of ["title", "label", "text", "heading", "name"]) {
    const value = args[key];
    if (typeof value === "string" && value.length > 0 && !value.includes("${")) return value;
  }
  return "";
}

/**
 * 部品（components の定義）の中の遷移：画面でその部品を使っている所を指す（押すと使っている所を選ぶ）。
 * 部品の中を直すと、その部品を使う所すべての行き先が変わる。
 */
function componentOrigin(document: Json, rows: readonly TreeRow[], pointer: string, name: string): NavigationOrigin {
  const use = rows.find((row) => row.type === `@component/${name}`);
  const definition = valueAtPointer(document, `/components/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`);
  const body = isObject(definition) ? definition.body : undefined;
  const inner = body === undefined ? [] : treeRows(body as Json);
  const tokens = parsePointer(pointer) ?? [];
  const key = tokens.find((token) => EVENT_NAMES[token] !== undefined) ?? "";
  const node = use === undefined ? null : nodeAt(rootOf(document)?.node ?? null, use.path);
  // 使っている所の引数の文字（タイトルなど）を先に、無ければ中身の式でない文字。
  const holder = (node === null ? "" : argsLabel(node)) || inner.map((row) => row.label).find((text) => text !== "" && !text.includes("${"));
  const label = `◆ ${name}${holder === undefined || holder === "" ? "" : `「${holder}」`}${use === undefined ? "（この画面では使っていない）" : ""}`;
  return { pointer, path: use?.path ?? null, label, event: EVENT_NAMES[key] ?? "" };
}

/** 遷移の場所（JSON Pointer）を、それを持つ部品とイベントにする。部品は一番深いものを選ぶ。 */
export function navigationOrigins(document: Json, pointers: readonly string[]): NavigationOrigin[] {
  const found = rootOf(document);
  const rows =
    found === null
      ? []
      : treeRows(found.node).map((row) => ({ row, pointer: nodePointer(document, row.path) ?? "\u0000" })).sort((a, b) => b.pointer.length - a.pointer.length);
  return pointers.map((pointer): NavigationOrigin => {
    const owner = rows.find(({ pointer: at }) => pointer.startsWith(`${at}/`));
    if (owner === undefined) {
      const tokens = parsePointer(pointer) ?? [];
      if (tokens[0] === "components" && tokens[1] !== undefined) return componentOrigin(document, rows.map(({ row }) => row), pointer, tokens[1]);
      const label = tokens[0] === "actions" && tokens[1] !== undefined ? `アクション ${tokens[1]}` : "画面の設定";
      return { pointer, path: null, label, event: "" };
    }
    const node = found === null ? null : nodeAt(found.node, owner.row.path);
    const kind = owner.row.type.startsWith("@component/") ? `◆ ${componentLabel(owner.row.type.slice("@component/".length))}` : (partInfo(owner.row.type)?.label ?? owner.row.type);
    // 「横に並べる」だけでは、どの部品か分からない。文字の無いまとまりには、中のはじめの文字を添える。
    const text = owner.row.label || (node === null ? "" : argsLabel(node) || (firstWords(node) ?? ""));
    const key = (parsePointer(pointer.slice(owner.pointer.length)) ?? [])[0] ?? "";
    return { pointer, path: owner.row.path, label: text === "" ? kind : `${kind}「${text}」`, event: key === "args" || key === "props" ? "" : (EVENT_NAMES[key] ?? key) };
  });
}

/** 区切りを比べる（配列の位置は数で比べる）。後ろの位置から外せば、前の位置の pointer はずれない。 */
function comparePointers(a: string, b: string): number {
  const x = parsePointer(a) ?? [];
  const y = parsePointer(b) ?? [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i] as string;
    const q = y[i] as string;
    if (p === q) continue;
    const m = /^\d+$/.test(p) && /^\d+$/.test(q) ? Number(p) - Number(q) : p < q ? -1 : 1;
    return m;
  }
  return x.length - y.length;
}

/**
 * 遷移を外す。配列の中なら詰め、イベントの値そのもの（`"onTap": {"type":"navigate",…}`）ならキーを消す。
 * それ以外の列の値そのもの（do・finally・then・else・actions の定義）は、キーを消すとスキーマに合わない・
 * 名前付きアクションが無くなるので、空の列 `[]` にする。
 * どれかがアクションの列の位置の navigate でなければ（state などの中のデータを含む）、何も変えずに null。
 */
export function removeNavigations(document: Json, pointers: readonly string[]): Json | null {
  const actions = new Set(scanNavigations(document).all.map((n) => n.path));
  // コンポーネントの引数で渡した行き先は外さない（引数を空にすると行き先の無いボタンが残る）。
  if (pointers.length === 0 || pointers.some((pointer) => !actions.has(pointer) || argRoutePointer(document, pointer) !== null || isItemRoute(document, pointer))) return null;
  let current: Json = document;
  // 後ろから外す（同じ配列の前の位置がずれない）。
  for (const pointer of [...new Set(pointers)].sort(comparePointers).reverse()) {
    const tokens = parsePointer(pointer) ?? [];
    const key = tokens[tokens.length - 1] ?? "";
    const parent = valueAtPointer(current, pointer.slice(0, pointer.lastIndexOf("/")));
    const replacement = Array.isArray(parent) || EVENT_KEY.test(key) ? undefined : [];
    const next = updateAtPointer(current, pointer, () => replacement);
    if (next === null) return null;
    current = next;
  }
  return current;
}

/** 新しい遷移のアクション。 */
export function navigateAction(route: string, presentation: Presentation): JsonObject {
  return { type: "navigate", route, presentation };
}

/**
 * ノードの onTap の最後に遷移を足す。onTap が無い・null なら配列にして置き、アクション 1 つなら配列に包み、
 * `{ do, finally }` の形なら do の最後に足す。読めない形なら null。
 */
export function addNavigationToNode(node: JsonObject, route: string, presentation: Presentation): JsonObject | null {
  // 部品の使い方（@component/…）には onTap を書けない（仕様 1.6 節）。
  if (typeof node.type === "string" && node.type.startsWith("@component/")) return null;
  const action = navigateAction(route, presentation);
  const current = node.onTap;
  let onTap: Json;
  if (current === undefined || current === null) onTap = [action];
  else if (Array.isArray(current)) onTap = [...current, action];
  else if (isObject(current) && typeof current.type === "string") onTap = [current, action];
  else if (isObject(current) && !Object.hasOwn(current, "type")) {
    const body = current.do;
    const list = body === undefined || body === null ? [] : Array.isArray(body) ? body : isObject(body) ? [body] : null;
    if (list === null) return null;
    const wrapped = copyObject(current);
    put(wrapped, "do", [...list, action]);
    onTap = wrapped;
  } else return null;
  const next = copyObject(node);
  put(next, "onTap", onTap);
  return next;
}

/** 画面ドキュメントの path のノードに遷移を足す。 */
export function addNavigation(document: Json, path: Path, route: string, presentation: Presentation): Json | null {
  const found = rootOf(document);
  if (found === null) return null;
  let failed = false;
  const root = updateAt(found.node, path, (node) => {
    const next = addNavigationToNode(node, route, presentation);
    if (next === null) failed = true;
    return next ?? node;
  });
  return root === null || failed ? null : withRoot(document, found.form, root);
}

/** ノードに書かれた遷移 1 つ（編集面の欄に出す）。 */
export interface NodeNavigation extends Navigation {
  /** 行き先が式などで決まらない（route が空・式・文字列でない）。route はそのときも書いたままの文字にする。 */
  dynamic: boolean;
  /** 欄で行き先を書き換えてよいか（route が文字列か無い。数などは型を変えないよう読むだけ）。 */
  editable: boolean;
  /** どのイベントの遷移か（onTap・onAppear など。ノードの直下のキー）。 */
  event: string;
}

/** ノードに書かれた遷移（子のノードの分は含めない）。path はノードからの JSON Pointer で、JSON の中の順。 */
export function navigationsOfNode(node: JsonObject & { type: string }): NodeNavigation[] {
  const extra = extraOf(node);
  return scanNavigations(extra).all.map(({ path, dynamic }) => {
    const action = valueAtPointer(extra, path) as JsonObject;
    const route = typeof action.route === "string" ? action.route : JSON.stringify(action.route ?? null);
    const presentation: Presentation = presentationOf(action.presentation);
    return { path, route, presentation, dynamic, editable: action.route === undefined || typeof action.route === "string", event: parsePointer(path)?.[0] ?? "" };
  });
}

/** 根からノードまでの JSON Pointer（画面ドキュメントなら /body から）。 */
export function nodePointer(document: Json, path: Path): string | null {
  const found = rootOf(document);
  if (found === null || nodeAt(found.node, path) === null) return null;
  const escape = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");
  let pointer = found.form === "document" ? "/body" : "";
  for (const step of path) pointer += `/${escape(step.slot)}${step.index === undefined ? "" : `/${step.index}`}`;
  return pointer;
}

/**
 * 遷移を付けられる部品の候補（キャンバスで矢印を引いたときに選ぶ）。onTap を起こすのは button だけ（仕様 13 節）なので、
 * button と、アプリのカスタムコンポーネント（onTap をどう使うかはアプリ次第）だけを、木の順に出す。
 */
export interface TapTarget {
  path: Path;
  type: string;
  label: string;
  /** 今 onTap に書かれている遷移の数。 */
  navigations: number;
}

export function tapTargets(document: Json): TapTarget[] {
  const found = rootOf(document);
  if (found === null) return [];
  const rows = treeRows(found.node).map((row) => {
    const node = nodeAt(found.node, row.path);
    return { path: row.path, type: row.type, label: row.label, navigations: node === null ? 0 : navigationsOfNode(node).filter((n) => n.event === "onTap").length };
  });
  return [...rows.filter((row) => row.type === "button"), ...rows.filter((row) => row.type !== "button" && isAppComponent(row.type))];
}
