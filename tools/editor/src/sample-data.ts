// キャンバスで、データソース（仕様の 11 節。画面・ノードの `data`）から取ってきて出す所を描くための見本の値と目印。
// エディタは取得しないので、`data.<名前>` は「取得できた（success）・値は initial（無ければ null）」として式に見せる。
// 値が無い所は空にせず、「取得したデータの何を出すか」が分かる目印（product.name など）にする。React に触れない（Node のテストで確かめる）。

import { dataLabel, envLabel } from "./arg-labels.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { markValue } from "./inline-markdown.ts";
import { embedText, evaluate, MAX_DEPTH, parseExpression, segments, type ExpressionAst, type Scope } from "./sample.ts";

/** 文字の中の 1 片。text はそのまま、data は取得したデータ（item を含む）の目印、missing は値の無い式（‹名前›）。 */
export type SamplePart = { kind: "text"; text: string } | { kind: "data"; label: string } | { kind: "missing"; name: string };

/**
 * 絵の道具（MCP の render_sdui_screen）が、データソースの宣言に書き足す「取得の様子」のキー。
 * 値は `{status, error}`（画面のテストの given.data と同じ名前）で、あれば success の代わりにそれを式に見せる。`$` で始まるので式からは引けない。
 */
export const PREVIEW_DATA_STATE = "$previewState";

/** `async` が描くスロット（仕様 14.2 節の表。`SduiAsyncPhase.of`）。 */
export function asyncSlotOf(source: Json | undefined): "content" | "loading" | "error" {
  if (!isObject(source)) return "loading";
  const hasValue = source.value !== undefined && source.value !== null;
  if (source.status === "success") return "content";
  if (source.status === "idle" || source.status === "loading") return hasValue ? "content" : "loading";
  if (source.status === "error") return hasValue ? "content" : "error";
  return "loading";
}

/**
 * 外側の `data`（式から見える data の値）に、宣言 `declarations`（{ 名前: { request, initial, … } }）を足したもの。
 * 宣言した名前は、外側の同じ名前を隠す（11.1 節）。取得はしないので status は success、value は initial（無ければ null）。
 * 宣言に PREVIEW_DATA_STATE があれば、その status・error にする。
 */
export function withDataSources(outer: Json | undefined, declarations: Json | undefined): Json | undefined {
  if (!isObject(declarations)) return outer;
  const data: JsonObject = isObject(outer) ? { ...outer } : {};
  for (const name of Object.keys(declarations)) {
    const declaration = declarations[name];
    const initial = isObject(declaration) && declaration.initial !== undefined ? declaration.initial : null;
    const given = isObject(declaration) ? declaration[PREVIEW_DATA_STATE] : undefined;
    data[name] = isObject(given) && typeof given.status === "string" ? { status: given.status, value: initial, error: given.error ?? null } : { status: "success", value: initial, error: null };
  }
  return data;
}

/**
 * 右の欄の async の「描く見た目」で選んだ、データソースの見せ方。content は取得後（success）、loading は初めての読み込み中（値なし）、
 * reloading は値を残した読み直し（status が loading で value はそのまま。仕様 14.2 節の表の右の列）、error は失敗（値なし）。
 */
export type ChosenDataState = "content" | "loading" | "reloading" | "error";

/**
 * 式から見える data（[withDataSources] の結果）に、右の欄で選んだ見せ方 [chosen]（{ 名前: 見せ方 }）を重ねた写し。選んだ名前は
 * 画面のどこの式（async の外の `data.<名前>.status` を読む visible など）からも同じに見える。
 */
export function withChosenStates(data: Json | undefined, chosen: Readonly<Record<string, ChosenDataState>>): Json | undefined {
  if (!isObject(data)) return data;
  const copy: JsonObject = { ...data };
  for (const [name, state] of Object.entries(chosen)) {
    const entry = copy[name];
    if (!isObject(entry) || state === "content") continue;
    const value = state === "reloading" ? (entry.value ?? null) : null;
    copy[name] = { status: state === "error" ? "error" : "loading", value, error: state === "error" ? { message: "取得できませんでした" } : null };
  }
  return copy;
}

// `data.<名前>(.value)?.<パス>` か `item.<パス>`。前が `.`・名前の文字なら別の名前の一部（state.data など）なので取らない。
const REFERENCE = /(?<![.\w$])(?:data\.([A-Za-z_]\w*)(?:\.value(?![\w$]))?|(item)(?![\w$]))((?:\.(?:[A-Za-z_]\w*|\d+))*)/g;

/** 式が読む、取得したデータの所（最初の 1 つ）。式として評価できる形 expression と、目印の名前 label（添字は外す）。 */
export function dataReference(source: string): { expression: string; label: string; fromItem: boolean; source: string | null } | null {
  // 文字列リテラルの中は見ない（'data.x' は名前ではない）。
  const code = source.replace(/'(?:\\.|[^'\\])*'/g, (literal) => " ".repeat(literal.length));
  // 名前の無い item（`item == null` など）は飛ばして、その後ろを探す。
  for (const match of code.matchAll(REFERENCE)) {
    const [expression, name, item, rest = ""] = match;
    const path = rest.replace(/\.\d+(?=\.|$)/g, "");
    if (item === undefined) return { expression, label: `${name}${path}`, fromItem: false, source: name ?? null };
    if (path !== "") return { expression, label: path.slice(1), fromItem: true, source: null };
  }
  return null;
}

/**
 * 見本の項目（取得したデータの list をまだ取れていないので並べる項目）の中のスコープに付ける印。
 * `$` で始まる名前は式から引けない（5 節の名前は英字か _ で始まる）ので、式の値は変わらない。
 */
export const SAMPLE_ITEM = "$sampleItem";

/** 式が読む取得したデータ（見本の項目の中なら item も）がまだ無ければ、その目印の名前。値がある・データを読まないなら null。 */
export function pendingSource(source: string, scope: Scope): string | null {
  const reference = dataReference(source);
  if (reference === null || (reference.fromItem && scope[SAMPLE_ITEM] !== true) || givenState(reference.source, scope) || hasValue(reference.source, scope)) return null;
  return evaluate(reference.expression, scope) === null ? reference.label : null;
}

/**
 * データソースに値（initial・契約の見本）があるか。値があれば、その中の null・無いキーは本当に null なので、目印にせず式のまま評価する
 * （`x != null` と `x == null` の出し分けが両方出ないように）。値がまだ無い（エディタの initial なし）ときだけ目印にする。
 */
function hasValue(name: string | null, scope: Scope): boolean {
  if (name === null || !isObject(scope.data)) return false;
  const entry = scope.data[name];
  return isObject(entry) && entry.value !== null && entry.value !== undefined;
}

/**
 * 取得の様子を渡されたデータソース（絵の道具の読み込み中・失敗。status が loading か error）か。値が無いのはその様子のためなので、
 * 目印にせず式の値（null など）のまま描く。エディタではいつも success なので、今までどおり目印にする。
 */
function givenState(name: string | null, scope: Scope): boolean {
  if (name === null || !isObject(scope.data)) return false;
  const entry = scope.data[name];
  return isObject(entry) && (entry.status === "loading" || entry.status === "error");
}

/** 宣言したデータソースのうち、値がまだ無いもの（取得すれば何かが入る所）か。取得の様子を渡されたものは、その様子のまま描くので数えない。 */
export function awaitsValue(name: string, scope: Scope): boolean {
  return isObject(scope.data) && isObject(scope.data[name]) && !givenState(name, scope) && !hasValue(name, scope);
}

/** 値の中に、まだ無い取得したデータを読む `${式}` があれば、その目印の名前（visible・画像の url・list の items に使う）。 */
export function pendingValue(value: Json | undefined, scope: Scope): string | null {
  if (typeof value !== "string" || !value.includes("${")) return null;
  for (const part of segments(value)) {
    if (part.kind !== "expression") continue;
    const label = pendingSource(part.source, scope);
    if (label !== null) return label;
  }
  return null;
}

/**
 * キャンバスに出す文字を、片に分けて見本の値で埋める（sample.ts で式を評価する。見た目の目安だけ）。
 * - 取得したデータ（`data.*`・`item.*`）を読む式で、その値がまだ無ければ目印（`?? '既定'` があっても、取得した値の所として出す）
 * - 値が文字・数・真偽なら、その値（3 節の埋め込みと同じ形）
 * - それ以外は ‹名前›（式の最後の名前。無ければ ‹…›）
 */
export function sampleParts(value: Json | undefined, scope: Scope): SamplePart[] {
  if (typeof value !== "string") return [];
  if (!value.includes("${")) return value === "" ? [] : [{ kind: "text", text: value }];
  const written = segments(value);
  const parts = written.map((part): SamplePart => (part.kind === "text" ? { kind: "text", text: part.text } : expressionPart(part.source, scope)));
  // ほかの文字に添える「+」などは、目印にすると同じ名前が 2 つ並ぶので出さない。ほかに見える物が無ければ、押して選べるように残す。
  const extra = written.map((part, i) => part.kind !== "text" && parts[i]?.kind === "data" && addsWords(part.source));
  if (!parts.some((part, i) => extra[i] !== true && (part.kind !== "text" || part.text.trim() !== ""))) return parts;
  return parts.map((part, i) => (extra[i] === true ? { kind: "text", text: "" } : part));
}

/** 取得したデータ（`data.…`・`item.…`）の中の所なら、添字を外した名前（`screen.product.byTitle.price`）。ほかは null。 */
function dataLabelOf(node: ExpressionAst): string | null {
  const names: string[] = [];
  let at = node;
  for (; at.kind === "member"; at = at.target) if (typeof at.key === "string" && !/^\d+$/.test(at.key)) names.unshift(at.key);
  if (names.length === 0) return null;
  // 関数が返した物の中（`find(…).price`）は、最後の名前で呼ぶ。
  if (at.kind === "call") return names[names.length - 1] ?? null;
  if (at.kind !== "name") return null;
  // アプリが渡す値は、左の一覧と同じ呼び名にできるように `env.` を付けて返す。
  if (at.name === "env") return `env.${names.join(".")}`;
  if (at.name === "item") return names.join(".");
  if (at.name !== "data") return null;
  return (names[1] === "value" ? [names[0], ...names.slice(2)] : names).join(".");
}

/**
 * 式 [node] が出すデータの、目印の名前。出し分けの条件や、添字の中で読むデータ（割引があるか・選んだ色など）の名前を目印にすると、
 * 出る物（値段など）と違う呼び名になるので、値として出る所だけを見る。無ければ null。
 */
function shownLabel(node: ExpressionAst, depth = 0): string | null {
  if (depth > MAX_DEPTH) return null;
  const first = (...nodes: ExpressionAst[]): string | null => {
    for (const child of nodes) {
      const label = shownLabel(child, depth + 1);
      if (label !== null) return label;
    }
    return null;
  };
  switch (node.kind) {
    case "lit":
    case "name":
      return null;
    case "member":
      return dataLabelOf(node);
    case "cond":
      return first(node.then, node.else);
    case "call":
      return first(...node.args);
    case "unary":
      return first(node.operand);
    case "binary":
      return first(node.left, node.right);
  }
}

/** データしだいで、決まった文字を足すか足さないかの式か（`もっとある ? '+' : ''`）。 */
function addsWords(source: string): boolean {
  const ast = parseExpression(source);
  if (ast?.kind !== "cond" || ast.then.kind !== "lit" || ast.else.kind !== "lit") return false;
  return ast.then.value === "" || ast.else.value === "";
}

function shownOf(source: string): string | null {
  const ast = parseExpression(source);
  return ast === null ? null : shownLabel(ast);
}

/** `${}` の中身 1 つの見本の片。 */
function expressionPart(source: string, scope: Scope): SamplePart {
  const reference = dataReference(source);
  if (reference !== null && !givenState(reference.source, scope) && evaluate(reference.expression, scope) === null) return { kind: "data", label: shownOf(source) ?? reference.label };
  const result = evaluate(source, scope);
  if (typeof result === "string" || typeof result === "number" || typeof result === "boolean") return { kind: "text", text: embedText(result) };
  const shown = shownOf(source);
  if (shown?.startsWith("env.") === true) return { kind: "missing", name: shown };
  const name = /([A-Za-z_$][\w$]*)\s*$/.exec(source.trim());
  return { kind: "missing", name: name?.[1] ?? "…" };
}

/**
 * `text` の `format: markdown`（13.6 節）で読む文字: 作者の書いた部分はそのまま、`${}` の値（目印を含む）は記号に印を付ける
 * （値が記法として読まれないように。コアの `SduiNode.resolvedProps` と同じ）。
 */
export function markedSampleText(value: Json | undefined, scope: Scope): string {
  if (typeof value !== "string" || !value.includes("${")) return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? embedText(value) : "";
  return segments(value)
    .map((part) => (part.kind === "text" ? part.text : markValue(partsText([expressionPart(part.source, scope)]))))
    .join("");
}

/** `text` が文の中の記法を読むか（`format` は式でもよい。13.6 節）。 */
export function readsInlineMarks(props: JsonObject, scope: Scope): boolean {
  return partsText(sampleParts(props.format, scope)) === "markdown";
}

/** 片を 1 つの文字にする（目印は ‹名前›）。 */
export function partsText(parts: readonly SamplePart[]): string {
  return parts.map((part) => (part.kind === "text" ? part.text : part.kind === "data" ? `‹${part.label}›` : `‹${part.name}›`)).join("");
}

/**
 * 取得したデータの目印（`screen.sections`・`title` など中の名前）を、運営の人に見せる呼び名にする。最後の名前がよくある名前なら
 * その呼び名（`price` → 値段）、そうでなければ「読み込む中身」。中の名前は呼ぶ側が title などで開発する人に見せる。
 */
export function friendlyDataLabel(label: string): string {
  const [root, first, ...rest] = label.split(".");
  const app = root === "env" && first !== undefined ? envLabel(first) : null;
  if (app !== null) return app;
  const last = rest[rest.length - 1] ?? first ?? label;
  const word = dataLabel(last);
  if (word !== last) return word;
  return root === "env" && first !== undefined ? "アプリが渡す値" : "読み込む中身";
}
