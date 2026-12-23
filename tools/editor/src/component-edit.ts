// 部品の定義（`components.<名前>.body`。仕様 1.6 節）を、キャンバスでほかの画面と同じ道具で直す。React に触らない。
// Figma のメインコンポーネントを開くのにならう。直している間は、その画面の代わりに「body が部品の中身の写し」を見せ、
// 写しへの変更を本物の部品の定義に書き戻す（取り消しの段・保存は本物のドキュメントのまま）。

import { componentName, componentsOf, declaredArgs } from "./components.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { isNode } from "./tree.ts";
import { withDoc, type Docs } from "./workspace.ts";

/**
 * 中身を直している部品（画面の名前と部品の名前）。`library` があれば、画面に無い部品を配信の部品の束から直している
 * （写しはその束から作って画面の枠に見せ、変更は束に書き戻す。画面は変えない）。
 */
export interface EditingComponent {
  screen: string;
  name: string;
  library?: string;
}

/** 写しごとの、見本で使う引数（宣言した既定値）。写しの JSON には書かない（保存しないため）。 */
const viewArgs = new WeakMap<object, JsonObject>();

/**
 * 画面 [document] の部品 [name] の中身を直すための写し。body を部品の body にする。ほかのキー（navigation・state・data・
 * components など）はそのまま見え、右の画面の欄で直せる。部品が無い・body がノードでなければ null。
 */
export function componentView(document: Json | null | undefined, name: string): JsonObject | null {
  if (!isObject(document)) return null;
  const components = componentsOf(document);
  if (!Object.hasOwn(components, name)) return null;
  const definition = components[name];
  const body = isObject(definition) ? definition.body : undefined;
  if (!isNode(body)) return null;
  const view = copyObject(document);
  put(view, "body", body);
  viewArgs.set(view, declaredArgs(definition));
  return view;
}

/** [document] が部品の中身の写しなら、見本で使う引数（宣言した既定値）。写しでなければ undefined。 */
export function componentViewArgs(document: Json | null | undefined): JsonObject | undefined {
  return isObject(document) ? viewArgs.get(document) : undefined;
}

/**
 * 写し [view] への変更を、本物の画面 [real] に書き戻す。写しの body は `components.<name>.body` に入り、画面の body は
 * 本物のまま。ほかのキー（navigation・state・data・ほかの部品。中で「部品にする」と増える）は写しのものを使う。
 * 写しが読めなければ本物をそのまま返す。
 */
export function writeBackComponent(real: Json | null | undefined, name: string, view: Json | null | undefined): Json | null {
  if (!isObject(real) || !isObject(view)) return real ?? null;
  const next = copyObject(view);
  put(next, "body", real.body ?? null);
  const components = copyObject(componentsOf(view));
  const definition = components[name] ?? componentsOf(real)[name];
  const updated = isObject(definition) ? copyObject(definition) : {};
  put(updated, "body", view.body ?? null);
  put(components, name, updated);
  put(next, "components", components);
  // キーの順は本物に合わせる（保存する JSON の差を小さくする）。
  const ordered: JsonObject = {};
  for (const key of Object.keys(real)) if (Object.hasOwn(next, key)) put(ordered, key, next[key] ?? null);
  for (const key of Object.keys(next)) if (!Object.hasOwn(ordered, key)) put(ordered, key, next[key] ?? null);
  return ordered;
}

/**
 * [node] を部品の中身のルートに置けるか。部品の使い方・`visible`・`sticky`・`swipeActions` を持つノードは置けない
 * （仕様 1.6 節。アプリは中身を無いものとし、または報告して読まない。スキーマの componentDefinition.body も断る）。
 */
export function canBeComponentRoot(node: Json | null | undefined): boolean {
  if (!isNode(node) || componentName(node.type) !== null) return false;
  return !["visible", "sticky", "swipeActions"].some((key) => Object.hasOwn(node, key));
}

/** 部品の定義を持つドキュメント（画面か、束を直しているなら束）。 */
function definingDoc(docs: Docs, editing: EditingComponent, libraries: Docs): Json | null | undefined {
  return editing.library === undefined ? docs.get(editing.screen) : libraries.get(editing.library);
}

/** 直している部品の写しが作れるか（画面・束・部品が消えていないか）。 */
export function canViewComponent(docs: Docs, editing: EditingComponent, libraries: Docs = new Map()): boolean {
  return docs.has(editing.screen) && componentView(definingDoc(docs, editing, libraries), editing.name) !== null;
}

/** 見せる画面の表: 直している部品の画面だけを写しに差し替える（直していない・部品が無ければ本物のまま）。 */
export function viewDocs(docs: Docs, editing: EditingComponent | null, libraries: Docs = new Map()): Docs {
  if (editing === null || !docs.has(editing.screen)) return docs;
  const view = componentView(definingDoc(docs, editing, libraries), editing.name);
  return view === null ? docs : withDoc(docs, editing.screen, view);
}

/**
 * 束の部品を直しているとき、見せる表 [view] の写しの変更を束に書き戻した中身（束の名前と新しい中身）。束を直していない・
 * 写しが変わっていない・書き戻せない（写しのルートを部品の中身のルートに置けないものにした）なら null。
 */
export function libraryEdit(view: Docs, editing: EditingComponent | null, libraries: Docs): { library: string; document: Json } | null {
  if (editing === null || editing.library === undefined) return null;
  const original = libraries.get(editing.library);
  if (componentView(original, editing.name) === null) return null;
  const edited = view.get(editing.screen);
  const before = isObject(original) ? componentsOf(original)[editing.name] : undefined;
  if (isObject(before) && canBeComponentRoot(before.body) && isObject(edited) && !canBeComponentRoot(edited.body)) return null;
  // 写しの body を部品の body に入れ、束に要らないキー（写しの body）は落とす。部品の中で「部品にする」で増えた部品も束に入る。
  const written = writeBackComponent(original, editing.name, edited);
  if (!isObject(written)) return null;
  const document = copyObject(written);
  if (!(isObject(original) && Object.hasOwn(original, "body"))) delete document.body;
  return JSON.stringify(document) === JSON.stringify(original) ? null : { library: editing.library, document };
}

/** 見せる表 [view] を本物の表に戻す（直している部品の画面だけを、本物 [real] に書き戻す）。 */
export function realDocs(real: Docs, view: Docs, editing: EditingComponent | null): Docs {
  if (editing === null) return view;
  // 束の部品を直している画面は変えない（変更は libraryEdit で束へ）。ほかの画面の変更はそのまま。
  if (editing.library !== undefined) {
    const next = withDoc(view, editing.screen, real.get(editing.screen) ?? null);
    return [...next].every(([name, document]) => Object.is(real.get(name), document)) && next.size === real.size ? real : next;
  }
  const original = real.get(editing.screen);
  if (componentView(original, editing.name) === null) return real;
  // 写しのルートを、部品の中身のルートに置けないもの（根の枠を外したなど）に変えたなら書き戻さない（App の「外す」も先に
  // 断って知らせる）。元から置けない中身（手で書いた JSON）は、ほかの直しを止めないよう、そのまま書き戻す。
  const edited = view.get(editing.screen);
  const before = isObject(original) ? componentsOf(original)[editing.name] : undefined;
  const wasRoot = isObject(before) && canBeComponentRoot(before.body);
  if (wasRoot && isObject(edited) && !canBeComponentRoot(edited.body)) return real;
  const written = writeBackComponent(original, editing.name, edited);
  // 写しが変わっていなければ本物の値をそのまま使う（同じ中身の別の値で、取り消しの段や保存を増やさない）。
  const next = withDoc(view, editing.screen, JSON.stringify(written) === JSON.stringify(original) ? (original ?? null) : written);
  if (next.size === real.size && [...next].every(([name, document]) => real.has(name) && Object.is(real.get(name), document))) return real;
  return next;
}
