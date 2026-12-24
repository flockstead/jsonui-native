// 画面の `components` に書いた部品（仕様 1.6 節）を、エディタで扱う。React に触らない。
// - 見本の描画: `{"type": "@component/名前", "args": {…}}` を部品の body に置き換え、args を使う側の見本の値で埋める。
// - 部品にする: 選んだノードを `components.<名前>.body` に移し、元の場所を部品の使い方に置き換える（Figma の「コンポーネントを作成」）。
// 書き出す JSON は手で書いたものと同じ（パースのときに両実装が展開する）。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { isNode, nodeAt, rootOf, updateAt, type Path } from "./tree.ts";
import { UNKNOWN_ENV } from "./pending-visible.ts";
import { withSampledShape } from "./preview-props.ts";
import { resolve, type Scope } from "./sample.ts";
import { liftChangeable } from "./component-args.ts";
import { CALLER_LOCALS, callerLocals, outerArgReads, rewriteLocals, type CallerLocal } from "./caller-locals.ts";

export const COMPONENT_PREFIX = "@component/";

/** 部品の中で部品を使う入れ子の深さの上限（両実装の SduiComponentLimits と同じ）。 */
export const MAX_COMPONENT_DEPTH = 8;

/**
 * 使う側に書くキー（部品の body から使う側へ移す）。type・args は除く。swipeActions は行を部品にしたときの払うボタンで、
 * visible・sticky と同じく使う側のスコープで読む（仕様 1.6・14.1 節。部品の中身のルートには書けない）。
 */
const USE_KEYS = ["id", "visible", "sticky", "transition", "swipeActions"] as const;

/** 部品の中から見える、画面のスコープ（使う側の item・index などは見えない）。 */
const SCREEN_SCOPE_KEYS = ["state", "data", "env"] as const;

/** `@component/名前` なら名前、そうでなければ null（空の名前もそのまま返す）。 */
export function componentName(type: unknown): string | null {
  return typeof type === "string" && type.startsWith(COMPONENT_PREFIX) ? type.slice(COMPONENT_PREFIX.length) : null;
}

/** ドキュメントの `components`（オブジェクトでなければ空）。 */
export function componentsOf(document: Json): JsonObject {
  return isObject(document) && isObject(document.components) ? document.components : {};
}

/** 部品の名前の一覧（UTF-16 の順。両実装が報告する順と同じ）。 */
export function componentNames(document: Json): string[] {
  return Object.keys(componentsOf(document)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** 部品の宣言した引数と既定値。 */
export function declaredArgs(definition: Json | undefined): JsonObject {
  return isObject(definition) && isObject(definition.args) ? definition.args : {};
}

/** 値の中の `${式}` を、深くたどって見本の値で埋める（配列・オブジェクトの中も）。 */
function resolveDeep(value: Json, scope: Scope, depth = 0): Json {
  if (depth > 64) return null;
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, scope, depth + 1));
  if (isObject(value)) {
    const out: JsonObject = {};
    for (const [key, v] of Object.entries(value)) put(out, key, resolveDeep(v, scope, depth + 1));
    return out;
  }
  return resolve(value, scope) ?? null;
}

export interface Expanded {
  name: string;
  body: JsonObject & { type: string };
  /** 部品の中のスコープ（画面の state・data・env と args だけ）。 */
  scope: Scope;
}

/**
 * 見本の描画のために、部品の使い方 [use] を展開する。[stack] は外側で展開している部品の名前（循環と深さを見る）。
 * 無い部品・body が読めない・自分を使う・深すぎるときは null（描く側が目印を出す）。
 * args は宣言したキーだけを使う側の [scope] で評価し、書かなかった引数は既定値にする（既定値の式は評価しない）。
 */
export function expandForPreview(components: JsonObject, use: JsonObject, scope: Scope, stack: readonly string[]): Expanded | null {
  const name = componentName(use.type);
  if (name === null || !Object.hasOwn(components, name)) return null;
  if (stack.includes(name) || stack.length >= MAX_COMPONENT_DEPTH) return null;
  const definition = components[name];
  const body = isObject(definition) ? definition.body : undefined;
  if (!isNode(body) || componentName(body.type) !== null) return null;
  const declared = declaredArgs(definition);
  const given = isObject(use.args) ? use.args : {};
  const args: JsonObject = {};
  for (const key of Object.keys(given)) {
    if (Object.hasOwn(declared, key)) put(args, key, resolveDeep(given[key] ?? null, scope));
  }
  for (const [key, value] of Object.entries(declared)) {
    if (!Object.hasOwn(args, key)) put(args, key, value);
  }
  const inner: Record<string, Json> = { args };
  // env が端末でないと分からない印（pending-visible.ts）は、env と一緒に渡す。
  for (const key of [...SCREEN_SCOPE_KEYS, UNKNOWN_ENV]) {
    const value = scope[key];
    if (value !== undefined) inner[key] = value;
  }
  // visible・sticky は使う側に書く（body の値は両実装が読まない）。
  const shown = copyObject(body) as JsonObject & { type: string };
  delete shown.visible;
  delete shown.sticky;
  return { name, body: shown, scope: inner };
}

/**
 * `@component/名前` を探す表。画面（か、外で展開している束の部品）の表 [table] にあればそれ、無ければ部品の束の表 [library]
 * （仕様 1.6 節「部品の束」。束の部品の中で使う部品は、表も束になるので束の中だけから探す）。
 */
export function componentTable(table: JsonObject, library: JsonObject, name: string | null): JsonObject {
  return name !== null && !Object.hasOwn(table, name) ? library : table;
}

/**
 * 親が子の大きさ（`fill`・広がる部品か）で並べ方を決めるときに見る形。部品の使い方は部品の body の形で見る
 * （両実装は展開した後の木で並べるので、使う側に書いていない body の `fill` も親を満たす）。大きさの式は、端末と同じく
 * 評価した値にする（部品の body は `args` を足した範囲で）。
 * 部品が無い・body が読めないときは使い方のまま返す。中の部品の使い方は展開しない（大きさは body の根で決まる）。
 */
export function layoutShape(child: Json, table: JsonObject, library: JsonObject, scope: Scope): Json {
  if (!isObject(child)) return child;
  const expanded = expandForPreview(componentTable(table, library, componentName(child.type)), child, scope, []);
  return expanded === null ? withSampledShape(child, scope) : withSampledShape(expanded.body, expanded.scope);
}

/** [document] にも店の共通のもの [library] にも無い部品の名前（[base]、使われていれば base2, base3 …）。 */
export function uniqueComponentName(document: Json, base: string, library: JsonObject = {}): string {
  const taken = { ...library, ...componentsOf(document) };
  const stem = base === "" ? "component" : base;
  if (!Object.hasOwn(taken, stem)) return stem;
  for (let i = 2; ; i++) {
    const name = `${stem}${i}`;
    if (!Object.hasOwn(taken, name)) return name;
  }
}

/**
 * [path] のノードを部品 [name] にする。ノードは `components.<name>.body` に移り、元の場所は部品の使い方になる。
 * id・visible・sticky・transition・swipeActions は使う側に残す（部品の body には書けない・使う所ごとに違うもの）。
 * 中の式が使う側の `item`・`index`（list などの項目）を読むなら、同じ名前の引数（既定値 null）を宣言して使う側から
 * `"${item}"`・`"${index}"` で渡し、中の式を `args.item`・`args.index` に書き換える（一覧の行ごと部品にできる）。
 * [options] の outerArgs が真（部品の中身を直している間の写し）なら、中の式が読む外側の部品の `args.<名前>` も、同じ名前の
 * 引数を宣言して使う側から `"${args.<名前>}"` で渡す（外側の args は新しい部品の中から見えない。仕様 1.6 節）。
 * changeable が真なら、中の決まった文字・写真・行き先も、使う所ごとに変えられる引数にする（component-args.ts）。
 * 根のノード・ノード単体のドキュメント・既にある名前・部品の使い方は部品にできない（null）。写しで、外側の args を名前で
 * 引かずに読む・外側の args の名前が item・index と重なるときも null。
 */
export function makeComponent(
  document: Json,
  path: Path,
  name: string,
  options: { outerArgs?: boolean; changeable?: boolean } = {},
): { document: JsonObject; path: Path } | null {
  const found = rootOf(document);
  if (found === null || found.form !== "document" || !isObject(document) || path.length === 0) return null;
  if (name === "" || Object.hasOwn(componentsOf(document), name)) return null;
  const node = nodeAt(found.node, path);
  if (node === null || componentName(node.type) !== null) return null;
  const moved = copyObject(node);
  const use: JsonObject = { type: `${COMPONENT_PREFIX}${name}` };
  for (const key of USE_KEYS) {
    if (Object.hasOwn(moved, key)) {
      put(use, key, moved[key] ?? null);
      delete moved[key];
    }
  }
  // 外側の部品の args を読む式は、書き換えずに同じ名前の引数で渡す（中は args.<名前> のまま読める）。
  const outer = options.outerArgs === true ? outerArgReads(moved) : [];
  if (outer === null) return null;
  // 中の式が読む item・index は、同じ名前の引数で渡す（中は args.item・args.index で読む。使う側に残した visible などはそのまま）。
  const lifted = new Set<CallerLocal>();
  const rewritten = rewriteLocals(moved, lifted, (local) => `args.${local}`);
  if (outer.some((arg) => lifted.has(arg as CallerLocal))) return null;
  const { body, args: own } = options.changeable === true && isObject(rewritten) ? liftChangeable(rewritten, [...outer, ...CALLER_LOCALS]) : { body: rewritten, args: {} };
  const definition: JsonObject = {};
  if (lifted.size > 0 || outer.length > 0 || Object.keys(own).length > 0) {
    const declared: JsonObject = {};
    const given: JsonObject = {};
    for (const local of CALLER_LOCALS) {
      if (!lifted.has(local)) continue;
      put(declared, local, null);
      put(given, local, "${" + local + "}");
    }
    for (const arg of outer) {
      put(declared, arg, null);
      put(given, arg, "${args." + arg + "}");
    }
    // 元の値は既定値にも入れる（部品のタブから置いた 2 つ目も、空で出ない）。
    for (const [arg, value] of Object.entries(own)) {
      put(declared, arg, value);
      put(given, arg, value);
    }
    put(definition, "args", declared);
    put(use, "args", given);
  }
  put(definition, "body", body);
  const root = updateAt(found.node, path, () => use);
  if (root === null) return null;
  const next = copyObject(document);
  put(next, "body", root);
  const components = copyObject(componentsOf(document));
  put(components, name, definition);
  put(next, "components", components);
  return { document: next, path };
}

/**
 * 部品の使い方 [path] で、使う側が書いた引数を [args] にする（空なら args ごと消す）。
 * 書くのは、部品が宣言した引数と、使う所に前から書いてあった引数（店が見分けに使う slot など、宣言に無くても消さない）だけ。
 * 部品は画面の components から引き、無ければ [library]（配信の部品の束。仕様 1.6 節）から引く。
 */
export function setComponentArgs(document: Json, path: Path, args: JsonObject, library: Readonly<Record<string, Json>> = {}): JsonObject | null {
  const found = rootOf(document);
  if (found === null || found.form !== "document" || !isObject(document)) return null;
  const node = nodeAt(found.node, path);
  const name = node === null ? null : componentName(node.type);
  if (node === null || name === null) return null;
  const declared = declaredArgs(componentsOf(document)[name] ?? (Object.hasOwn(library, name) ? library[name] : undefined));
  const before = isObject(node.args) ? node.args : {};
  const kept: JsonObject = {};
  for (const [key, value] of Object.entries(args)) if (Object.hasOwn(declared, key) || Object.hasOwn(before, key)) put(kept, key, value);
  const root = updateAt(found.node, path, (current) => {
    const out = copyObject(current);
    if (Object.keys(kept).length === 0) delete out.args;
    else put(out, "args", kept);
    return out;
  });
  if (root === null) return null;
  const next = copyObject(document);
  put(next, "body", root);
  return next;
}

/**
 * ノードの中の式が、使う側の一時スコープ（list などの `item`・`index`）を読むか。部品にすると、同じ名前の引数で渡す
 * （makeComponent）。中の `list` などの項目の置き場所の中は数えない。
 */
export function readsCallerLocals(value: Json | undefined): boolean {
  return callerLocals(value).length > 0;
}

/** 部品の使い方の印の色（Figma のインスタンスと同じ紫）。 */
export const COMPONENT_PURPLE = "#9747ff";
