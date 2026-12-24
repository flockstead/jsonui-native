// キャンバス（画面を並べて、画面どうしの遷移を矢印で見せる面）の判定。
// React・React Flow に触れない（Node のテストで確かめる）。
//
// 決まり:
// - 矢印は画面の JSON から毎回作る（JSON の外に遷移を持たない。JSON と図がずれない）。
// - 遷移は `{"type": "navigate", "route": "<画面名>"}` のアクション。JSON のどこに書かれていても拾う
//   （onTap・actions の定義・if の then/else など、置き場所は今後も増えるため）。
// - route が式（`${…}` を含む）・文字列でないものは、行き先が決まらないので矢印にしない（数えて知らせる）。
// - 行き先がキャンバスに無い画面名なら、矢印にせずに知らせる。
// - コンポーネント（仕様 1.6 節）の中の navigate が行き先を引数で受ける（route がちょうど `${args.名前}`）なら、使う所ごとに
//   その引数の値を行き先として拾う（入口のバナーなど。場所は使う所の `args/名前`）。定義の中の遷移そのものは知らせない。

import { isObject, type Json, type JsonObject } from "./json.ts";

export interface BoardScreen {
  name: string;
  /** 下書きの JSON。下書きが無い画面は null。 */
  document: Json | null;
  /** 下書きのハッシュ（キャンバスから書き直すときに、ほかの保存を上書きしないよう If-Match に使う）。無ければ null・省略。 */
  draftHash?: string | null;
  /** 取れなかった画面（中身は null だが、サーバには下書きがあるかもしれない）。 */
  failed?: boolean;
}

export type Presentation = "push" | "modal" | "sheet" | "root";

/** 出し方と呼び名（仕様の navigate の presentation。省略・null・読めない値は push として読む）。 */
export const PRESENTATIONS: ReadonlyArray<readonly [Presentation, string]> = [
  ["push", "プッシュ（横から重ねる）"],
  ["modal", "モーダル（下から出す）"],
  ["sheet", "シート（下から半分ほど出す）"],
  ["root", "入れ替え（履歴を消してこの画面だけにする）"],
];

/** JSON の presentation の値を出し方として読む。 */
export function presentationOf(value: unknown): Presentation {
  return value === "modal" || value === "sheet" || value === "root" ? value : "push";
}

/** 出し方の短い呼び名（矢印・選んだ遷移に出す）。プッシュは空文字。 */
export function presentationLabel(presentation: Presentation): string {
  return presentation === "modal" ? "モーダル" : presentation === "sheet" ? "シート" : presentation === "root" ? "入れ替え" : "";
}

/** 画面の JSON の中の遷移 1 つ。 */
export interface Navigation {
  route: string;
  presentation: Presentation;
  /** JSON の中の場所（JSON Pointer）。 */
  path: string;
  /** 使う所に書いた行き先。args: コンポーネントの引数（path は使う所の `args/名前`）、item: 一覧に直に書いた中身（path は `props/items/番号/名前`）。 */
  via?: "args" | "item";
}

export interface NavigationScan {
  navigations: Navigation[];
  /** 行き先が式などで決まらない遷移の場所。 */
  dynamic: string[];
  /** 両方を JSON の中の順に並べたもの（編集面の欄に出す）。 */
  all: Array<{ path: string; dynamic: boolean }>;
}

/** 入れ子の深さの上限。これより深い所は見ない（サーバの JSON の深さは保存の時点で制限されているが、念のため止める）。 */
export const MAX_SCAN_DEPTH = 256;

function pointer(parent: string, key: string | number): string {
  return `${parent}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** アクションの列を値に持つキー（イベント `on…`、if の then・else、列の do・finally）。 */
const EVENT_KEY = /^on[A-Z]/;

/**
 * 画面の JSON から遷移を拾う。拾う順は JSON の中の順（深さ優先）。
 * 拾うのはアクションの列の位置（イベント `on…` の値、ドキュメントの `actions` の定義、if の then・else、
 * `{ do, finally }` の do・finally、request の onSuccess など）にある navigate だけ。state・data・params などの中の
 * 「navigate に見える値」はデータなので拾わない（矢印にも、書き換えの対象にもしない）。
 */
export function scanNavigations(document: Json | null, library: JsonObject | null = null): NavigationScan {
  const navigations: Navigation[] = [];
  const dynamic: string[] = [];
  const all: Array<{ path: string; dynamic: boolean }> = [];
  const local = isObject(document) && isObject(document.components) ? document.components : null;
  const routeArgs = new Map<string, ArgRoute[]>();
  const argRoutesOf = (name: string): ArgRoute[] => {
    const known = routeArgs.get(name);
    if (known !== undefined) return known;
    // 自分を使う定義などで回らないよう、先に空を入れておく。
    routeArgs.set(name, []);
    const definition = (local !== null && Object.hasOwn(local, name) ? local[name] : undefined) ?? (library !== null && Object.hasOwn(library, name) ? library[name] : undefined);
    const defaults = isObject(definition) && isObject(definition.args) ? definition.args : {};
    // 宣言していない引数は使う所が書いても渡らない（仕様 1.6 節）ので、宣言した引数だけを行き先として拾う。
    const found =
      isObject(definition) && definition.body !== undefined
        ? argRoutes(definition.body)
            .filter((r) => Object.hasOwn(defaults, r.arg))
            .map((r) => ({ ...r, fallback: defaults[r.arg] }))
        : [];
    routeArgs.set(name, found);
    return found;
  };
  /** 画面の components の定義の中（`/components/名前/…`）で、route がその定義の宣言した引数そのものか。 */
  const passesDeclaredArg = (path: string, route: unknown): boolean => {
    const arg = argRouteName(route);
    if (arg === null || local === null || !path.startsWith("/components/")) return false;
    const name = (path.split("/")[2] ?? "").replaceAll("~1", "/").replaceAll("~0", "~");
    const definition = Object.hasOwn(local, name) ? local[name] : undefined;
    return isObject(definition) && isObject(definition.args) && Object.hasOwn(definition.args, arg);
  };
  /** 行き先が `${item.名前}` で、一覧の中身が画面に直に書いてあれば、1 件ごとの行き先として拾う。 */
  const passesItem = (route: unknown, presentation: Presentation, rows: ItemRows | null): boolean => {
    const key = rows === null ? null : itemRouteName(route);
    if (rows === null || key === null) return false;
    rows.items.forEach((row, i) => {
      const at = pointer(pointer(rows.path, i), key);
      const given = isObject(row) && Object.hasOwn(row, key) ? row[key] : undefined;
      const known = typeof given === "string" && given.length > 0 && !given.includes("${");
      if (known) navigations.push({ route: given, presentation, path: at, via: "item" });
      else dynamic.push(at);
      all.push({ path: at, dynamic: !known });
    });
    return true;
  };
  /** list: アクションの列の位置。data: それ以外（中のイベントのキーだけ列として見る）。rows は、今いる template が並べる中身。 */
  const visit = (value: Json, path: string, depth: number, mode: "list" | "data", rows: ItemRows | null = null): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, pointer(path, i), depth + 1, mode, rows));
      return;
    }
    if (!isObject(value)) return;
    const isAction = mode === "list" && typeof value.type === "string";
    if (isAction && value.type === "navigate") {
      const route = value.route;
      if (typeof route === "string" && route.length > 0 && !route.includes("${")) {
        navigations.push({ route, presentation: presentationOf(value.presentation), path });
        all.push({ path, dynamic: false });
      } else if (!passesItem(route, presentationOf(value.presentation), rows)) {
        // コンポーネントの定義の中で行き先を引数で受ける遷移は、使う所で拾うので知らせない。
        if (!passesDeclaredArg(path, route)) dynamic.push(path);
        all.push({ path, dynamic: true });
      }
    }
    const component = mode === "data" && typeof value.type === "string" && value.type.startsWith("@component/") ? value.type.slice("@component/".length) : null;
    if (component !== null) {
      const args = isObject(value.args) ? value.args : {};
      for (const { arg, presentation, fallback } of argRoutesOf(component)) {
        const at = pointer(pointer(path, "args"), arg);
        const written = Object.hasOwn(args, arg);
        const given = written ? args[arg] : fallback;
        // 既定値の `${}` は評価しない（仕様 1.6 節）ので、既定値はそのまま画面名として読む。
        if (typeof given === "string" && given.length > 0 && (!written || !given.includes("${"))) {
          navigations.push({ route: given, presentation, path: at, via: "args" });
          all.push({ path: at, dynamic: false });
        } else if (!passesItem(given, presentation, rows)) {
          // 定義の中で外の引数をそのまま渡す中継（`${args.名前}`）は、定義の中の遷移と同じく知らせない（中継の先は矢印にしない）。
          if (!(written && passesDeclaredArg(path, given))) dynamic.push(at);
          all.push({ path: at, dynamic: true });
        }
      }
    }
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child === undefined) continue;
      const list =
        EVENT_KEY.test(key) ||
        (isAction && value.type === "if" && (key === "then" || key === "else")) ||
        (mode === "list" && !isAction && (key === "do" || key === "finally")) ||
        (depth === 0 && key === "actions");
      if (depth === 0 && key === "actions" && isObject(child)) {
        // ドキュメントの名前付きアクション: 値ごとに列。
        for (const name of Object.keys(child)) {
          const entry = child[name];
          if (entry !== undefined) visit(entry, pointer(pointer(path, key), name), depth + 2, "list");
        }
        continue;
      }
      const inner = key === "template" && mode === "data" ? (isObject(value.props) && Array.isArray(value.props.items) ? { items: value.props.items, path: pointer(pointer(path, "props"), "items") } : null) : rows;
      visit(child, pointer(path, key), depth + 1, list ? "list" : "data", inner);
    }
  };
  if (document !== null) visit(document, "", 0, "data");
  return { navigations, dynamic, all };
}

/** 一覧の template が並べる、画面に直に書いた中身。 */
interface ItemRows {
  items: readonly Json[];
  /** `props/items` の場所（JSON Pointer）。 */
  path: string;
}

/** route がちょうど `${item.名前}` なら、その名前。 */
export function itemRouteName(route: unknown): string | null {
  return typeof route === "string" ? (/^\$\{\s*item\.(\w+)\s*\}$/.exec(route)?.[1] ?? null) : null;
}

/** コンポーネントの定義の中で、行き先を引数で受ける遷移 1 つ。 */
interface ArgRoute {
  arg: string;
  presentation: Presentation;
  /** 使う所が引数を書かなかったときの値（定義の args の既定値）。 */
  fallback: Json | undefined;
}

/** route がちょうど `${args.名前}` なら、その名前。 */
export function argRouteName(route: unknown): string | null {
  if (typeof route !== "string") return null;
  const match = /^\$\{\s*args\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\}$/.exec(route);
  return match === null ? null : (match[1] ?? null);
}

/** コンポーネントの定義が行き先として受ける引数の名前（右の欄で、その引数に画面の候補を出す）。 */
export function routeArgsOf(definition: Json | undefined): string[] {
  const declared = isObject(definition) && isObject(definition.args) ? definition.args : {};
  return isObject(definition) && definition.body !== undefined ? [...new Set(argRoutes(definition.body).map((r) => r.arg))].filter((arg) => Object.hasOwn(declared, arg)) : [];
}

/** 定義の body の中の、行き先を引数で受ける遷移（同じ引数・同じ出し方は 1 つ）。`${args["名前"]}` などほかの書き方は拾わない。 */
function argRoutes(body: Json): ArgRoute[] {
  const scan = scanNavigations({ body });
  const found = new Map<string, ArgRoute>();
  for (const path of scan.dynamic) {
    const action = valueAt({ body }, path);
    if (!isObject(action)) continue;
    const arg = argRouteName(action.route);
    const presentation = presentationOf(action.presentation);
    const key = `${arg} ${presentation}`;
    if (arg !== null && !found.has(key)) found.set(key, { arg, presentation, fallback: undefined });
  }
  return [...found.values()];
}

/** JSON Pointer の所の値（読めなければ undefined）。 */
export function valueAt(document: Json | null, path: string): Json | undefined {
  let current: Json | undefined = document ?? undefined;
  for (const raw of path === "" ? [] : path.slice(1).split("/")) {
    const token = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) current = /^\d+$/.test(token) ? current[Number(token)] : undefined;
    else if (isObject(current) && Object.hasOwn(current, token)) current = current[token];
    else return undefined;
  }
  return current;
}

/** キャンバスの矢印 1 本（同じ画面の組・同じ出し方の遷移は 1 本にまとめる）。 */
export interface BoardEdge {
  id: string;
  source: string;
  target: string;
  presentation: Presentation;
  /** まとめた遷移の数。 */
  count: number;
}

export interface BoardIssue {
  screen: string;
  /** 場所（JSON Pointer）。知らせでは部品の呼び名にして出す（place-label.ts）。 */
  path: string;
  message: string;
}

export interface BoardGraph {
  edges: BoardEdge[];
  issues: BoardIssue[];
}

/** 画面の一覧から、矢印と、矢印にできなかった遷移の知らせを作る。 */
export function buildGraph(screens: readonly BoardScreen[], library: JsonObject | null = null): BoardGraph {
  const names = new Set(screens.map((screen) => screen.name));
  const edges = new Map<string, BoardEdge>();
  const issues: BoardIssue[] = [];
  for (const screen of screens) {
    const scan = scanNavigations(screen.document, library);
    for (const navigation of scan.navigations) {
      if (!names.has(navigation.route)) {
        issues.push({ screen: screen.name, path: navigation.path, message: `タップすると移る画面「${navigation.route}」がキャンバスにありません` });
        continue;
      }
      // 画面名は SCREEN_NAME の形（英数字・_・-）なので、空白で区切れば重ならない。
      const id = `${screen.name} ${navigation.route} ${navigation.presentation}`;
      const found = edges.get(id);
      if (found) found.count += 1;
      else edges.set(id, { id, source: screen.name, target: navigation.route, presentation: navigation.presentation, count: 1 });
    }
    for (const path of scan.dynamic) {
      const found = valueAt(screen.document ?? null, path);
      const route = isObject(found) ? found.route : found;
      // 式でなければ、空・書いていない（置いたばかりのバナーなど）。
      const chosen = typeof route === "string" && route.includes("${");
      issues.push({ screen: screen.name, path, message: chosen ? "行き先がその時の様子で変わるので、矢印にしていません（決まった画面へ移すなら行き先を選び直す）" : "タップすると移る画面を、まだ選んでいません（タップしても移らない。右の欄で選ぶ）" });
    }
  }
  return { edges: [...edges.values()], issues };
}

/** 画面 `name` へ遷移するほかの画面（名前の順。同じ画面は 1 つ）。画面を消す前に、行き先が無くなる遷移を知らせるのに使う。 */
export function screensLinkingTo(graph: BoardGraph, name: string): string[] {
  const sources = new Set<string>();
  for (const edge of graph.edges) if (edge.target === name && edge.source !== name) sources.add(edge.source);
  return Array.from(sources).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** 画面の枠の大きさ（スマホの幅）。見た目の正は実機なので、幅だけを合わせる。 */
export const FRAME_WIDTH = 390;
export const FRAME_HEIGHT = 844;
/** 枠どうしの間（名前の帯の分も含む）。 */
export const GAP_X = 160;
export const GAP_Y = 200;
/** どことも遷移でつながらない画面を、1 行に並べる数。 */
export const PER_ROW = 4;

export interface Point {
  x: number;
  y: number;
}

/** 並べるときに見る矢印（遷移の元と先）。 */
export interface FlowLink {
  source: string;
  target: string;
  /** まとめた遷移の数（根の順を決めるのに使う。無ければ 1）。 */
  count?: number;
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 位置が決まっていない画面を、遷移の流れに沿って並べる（Figma のフローのように）。位置が決まっている画面（`known`）はそのまま。
 * - 遷移でつながった画面は、入ってくる矢印の無い画面（無ければ出ていく矢印の一番多い画面）を一番上の段にして、
 *   行き先を下の段へ、枝分かれを右へ置く（初めの行き先は元と同じ横の位置）。段は元からの近さ（たどる数の最小）。
 *   同じ元の行き先は、元の画面の中で遷移が出てくる順。根は、たどれる画面の多い順・遷移の多い順・名前の順で左から。
 * - どこともつながらない画面は、その下に名前の順で 1 行 PER_ROW 個ずつ。
 * - 新しい画面は、決まっている画面の一番下より下の行から置く（重ならないように）。
 * 矢印は位置の決まっていない画面どうしの分だけ見る。
 */
export function layoutScreens(names: readonly string[], known: ReadonlyMap<string, Point> = new Map(), links: readonly FlowLink[] = []): Map<string, Point> {
  const result = new Map<string, Point>();
  let bottom = -Infinity;
  for (const name of names) {
    const point = known.get(name);
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      result.set(name, { x: point.x, y: point.y });
      bottom = Math.max(bottom, point.y + FRAME_HEIGHT + GAP_Y);
    }
  }
  const top = bottom === -Infinity ? 0 : bottom;
  const rest = new Set(names.filter((name) => !result.has(name)));
  const out = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  const weight = new Map<string, number>();
  for (const { source, target, count } of links) {
    if (source === target || !rest.has(source) || !rest.has(target)) continue;
    weight.set(source, (weight.get(source) ?? 0) + (count ?? 1));
    const list = out.get(source) ?? [];
    if (list.includes(target)) continue;
    list.push(target);
    out.set(source, list);
    incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const linked = [...rest].filter((name) => out.has(name) || incoming.has(name)).sort(byName);
  // 根から幅優先でたどり、初めて届いた元を親にする（列は親の右）。
  const children = new Map<string, string[]>();
  const column = new Map<string, number>();
  const roots: string[] = [];
  const reach = (root: string) => {
    roots.push(root);
    column.set(root, 0);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const name = queue[i] as string;
      for (const target of out.get(name) ?? []) {
        if (column.has(target)) continue;
        column.set(target, (column.get(name) ?? 0) + 1);
        children.set(name, [...(children.get(name) ?? []), target]);
        queue.push(target);
      }
    }
  };
  // 根は、たどれる画面の多い順（同じなら遷移の多い順、名前の順）。入口の画面が上に来るように。
  const reachable = (root: string) => {
    const seen = new Set([root]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) for (const target of out.get(queue[i] as string) ?? []) if (!seen.has(target)) (seen.add(target), queue.push(target));
    return seen.size;
  };
  const starts = linked.filter((name) => !incoming.has(name)).map((name) => ({ name, size: reachable(name), weight: weight.get(name) ?? 0 }));
  starts.sort((a, b) => b.size - a.size || b.weight - a.weight || byName(a.name, b.name));
  for (const { name } of starts) if (!column.has(name)) reach(name);
  // 輪だけでできたかたまり：出ていく矢印の一番多い画面（同じなら名前の順）を根にする。
  for (;;) {
    const left = linked.filter((name) => !column.has(name));
    if (left.length === 0) break;
    const root = left.reduce((best, name) => ((out.get(name)?.length ?? 0) > (out.get(best)?.length ?? 0) ? name : best));
    reach(root);
  }
  // 深さ優先で横の位置を割り当てる：葉ごとに 1 つ右へ、親は初めの子と同じ位置。段（縦）は元からの近さ。
  // 画面の枠は縦に長いので、枝分かれを横へ広げる（縦へ広げると、行き先の多い画面で縦に長い 1 列になる）。
  let slot = 0;
  let depth = 0;
  const place = (name: string) => {
    const level = column.get(name) ?? 0;
    depth = Math.max(depth, level + 1);
    result.set(name, { x: slot * (FRAME_WIDTH + GAP_X), y: top + level * (FRAME_HEIGHT + GAP_Y) });
    const kids = children.get(name) ?? [];
    if (kids.length === 0) slot += 1;
    for (const kid of kids) place(kid);
  };
  for (const root of roots) place(root);
  const alone = [...rest].filter((name) => !column.has(name)).sort(byName);
  alone.forEach((name, i) => {
    result.set(name, {
      x: (i % PER_ROW) * (FRAME_WIDTH + GAP_X),
      y: top + (depth + Math.floor(i / PER_ROW)) * (FRAME_HEIGHT + GAP_Y),
    });
  });
  return result;
}

/** キャンバスが使う、配信の Worker の管理 API（hosting-client.ts の一部。テストでは偽物を渡す）。 */
export interface BoardSource {
  me(): Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;
  list(): Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;
  get(name: string): Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;
  /** 保存済みの枠の位置。 */
  board(): Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;
}

export type BoardLoad =
  /** updated: 画面を最後に保存した日時（一覧の応答にあるものだけ）。 */
  | { kind: "ready"; screens: BoardScreen[]; positions: Map<string, Point>; failures: string[]; updated: Map<string, string> }
  | { kind: "error"; message: string }
  /** 配信の Worker に届かない（vite だけで開いた・ログインしていない）。 */
  | { kind: "offline" };

/** 読めなかった画面の知らせの頭（読み直せたら、これで始まる知らせを消す）。 */
export const unreadHead = (name: string): string => `画面「${name}」を読めませんでした：`;

/** 一度に取りに行く画面の数（Worker に一度に投げすぎない）。 */
export const LOAD_CONCURRENCY = 6;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 保存済みの画面を全部取る。結果の並びは一覧の順。取れなかった画面も枠は出す（中は null）ので、
 * `failures` に入れて知らせる。応答の形がおかしくても投げずに `error` を返す（サーバの応答は信用できない入力）。
 */
export async function loadBoard(source: BoardSource, onProgress: (done: number, total: number) => void = () => {}): Promise<BoardLoad> {
  try {
    const me = await source.me();
    if (!me.ok) return { kind: "offline" };
    // 位置が取れなくても画面は出す（並べ直すだけ）。
    const board = await source.board();
    const positions = board.ok ? parsePositions(board.value) : new Map<string, Point>();
    const failures: string[] = board.ok ? [] : [`画面の枠の位置を読めませんでした：${board.message}`];
    const list = await source.list();
    if (!list.ok) return { kind: "error", message: `画面の一覧を読めませんでした：${list.message}` };
    const raw = isObject(list.value) ? list.value.screens : undefined;
    if (!Array.isArray(raw)) return { kind: "error", message: "画面の一覧の形が違う（screens が配列でない）" };
    const names: string[] = [];
    const updated = new Map<string, string>();
    for (const entry of raw) {
      if (!isObject(entry) || typeof entry.name !== "string") continue;
      names.push(entry.name);
      // 日時が読めない画面を、作ったばかりの画面と取り違えないよう、空でも入れる。
      updated.set(entry.name, typeof entry.updatedAt === "string" ? entry.updatedAt : "");
    }
    const screens: BoardScreen[] = names.map((name) => ({ name, document: null }));
    if (names.length < raw.length) failures.push(`画面の一覧のうち ${raw.length - names.length} 件は、名前を読めないので出していません`);
    let next = 0;
    let done = 0;
    const worker = async (): Promise<void> => {
      while (next < names.length) {
        const i = next++;
        const name = names[i] as string;
        let got: Awaited<ReturnType<BoardSource["get"]>>;
        try {
          got = await source.get(name);
        } catch (error) {
          got = { ok: false, message: message(error) };
        }
        if (!got.ok) {
          failures.push(`${unreadHead(name)}${got.message}`);
          screens[i] = { name, document: null, failed: true };
        } else if (isObject(got.value) && "draft" in got.value) {
          const hash = got.value.draftHash;
          screens[i] = { name, document: got.value.draft ?? null, draftHash: typeof hash === "string" ? hash : null };
        }
        else {
          failures.push(`${unreadHead(name)}サーバの答えの形が違います`);
          screens[i] = { name, document: null, failed: true };
        }
        onProgress(++done, names.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, names.length) }, worker));
    return { kind: "ready", screens, positions, failures, updated };
  } catch (error) {
    return { kind: "error", message: `画面を読み込めない: ${message(error)}` };
  }
}

/**
 * 保存済みの枠の位置（`{ positions: { name: { x, y } } }`）を読む。読めない行は飛ばす
 * （位置が無い画面は layoutScreens が並べるので、壊れた行で全部を捨てない）。
 */
export function parsePositions(value: unknown): Map<string, Point> {
  const result = new Map<string, Point>();
  const positions = isObject(value) ? value.positions : undefined;
  if (!isObject(positions)) return result;
  for (const [name, point] of Object.entries(positions)) {
    if (!isObject(point)) continue;
    const { x, y } = point;
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) result.set(name, { x, y });
  }
  return result;
}

/** 動かした枠を、保存 API に渡す形にする（数でない位置は送らない）。 */
export function positionsBody(moved: ReadonlyArray<{ name: string; point: Point }>): Record<string, Point> {
  const body: Record<string, Point> = {};
  for (const { name, point } of moved) {
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
      Object.defineProperty(body, name, { value: { x: point.x, y: point.y }, enumerable: true, writable: true, configurable: true });
    }
  }
  return body;
}

/**
 * 枠を動かしたときに保存する位置。動かした枠と、まだ位置が保存されていない枠（`saved` に無い）だけ。
 * 位置が保存されていない枠は読み込むたびに並べ直されるので、1 つ動かしただけで他の枠が飛ばないよう一緒に保存する。
 * 保存済みの枠は送らない（他の人・先の保存が書いた位置を、古い位置で上書きしない）。
 */
export function positionsToSave(
  all: ReadonlyArray<{ name: string; point: Point }>,
  moved: ReadonlyArray<{ name: string; point: Point }>,
  saved: ReadonlySet<string>,
): Array<{ name: string; point: Point }> {
  const movedNames = new Set(moved.map((m) => m.name));
  return [...moved, ...all.filter((item) => !movedNames.has(item.name) && !saved.has(item.name))];
}

/** 保存を待つ位置の列。続けて動かしても、送るのは一度に 1 つ（後から送った古い位置で上書きしない）。 */
export class PositionQueue {
  private readonly pending = new Map<string, Point>();
  private inFlight = false;
  private readonly send: (body: Record<string, Point>) => Promise<{ ok: true } | { ok: false; message: string }>;
  private readonly onStatus: (status: { kind: "saving" } | { kind: "saved"; names: string[] } | { kind: "failed"; message: string }) => void;
  /** 一度に送る数（配信の Worker の MAX_BOARD_POSITIONS）。 */
  static readonly BATCH = 500;

  constructor(send: PositionQueue["send"], onStatus: PositionQueue["onStatus"]) {
    this.send = send;
    this.onStatus = onStatus;
  }

  /** 位置を足す（同じ画面は新しい位置で置き換える）。送っている最中なら、終わってから次に送る。 */
  push(items: ReadonlyArray<{ name: string; point: Point }>): Promise<void> {
    for (const { name, point } of items) this.pending.set(name, point);
    return this.flush();
  }

  private async flush(): Promise<void> {
    if (this.inFlight || this.pending.size === 0) return;
    this.inFlight = true;
    const batch = [...this.pending].slice(0, PositionQueue.BATCH);
    for (const [name] of batch) this.pending.delete(name);
    this.onStatus({ kind: "saving" });
    let result: { ok: true } | { ok: false; message: string };
    try {
      result = await this.send(positionsBody(batch.map(([name, point]) => ({ name, point }))));
    } catch (error) {
      result = { ok: false, message: message(error) };
    }
    this.inFlight = false;
    if (result.ok) {
      this.onStatus({ kind: "saved", names: batch.map(([name]) => name) });
    } else {
      // 送れなかった位置は、まだ新しい位置が来ていなければ戻す（次に動かしたときに一緒に送る）。
      for (const [name, point] of batch) if (!this.pending.has(name)) this.pending.set(name, point);
      this.onStatus({ kind: "failed", message: result.message });
      return;
    }
    await this.flush();
  }
}

// ---- 選んだ部品を見える所へ ----

/** 画面の座標の四角。 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 下に重なる道具の帯の分。ここに隠れている部品も、見えていないものとして動かす。 */
const TOOLBAR_SPACE = 110;

/** 部品（part）が、画面の枠（frame）の中で、何か分かるくらい見えているか（高さ・幅の半分か、見える所の 3 分の 1 以上）。編集の後に、見ている所をむやみに動かさないために使う。 */
export function seenEnough(view: Box, frame: Box, part: Box): boolean {
  const seen = (from: number, to: number, low: number, high: number): boolean => Math.min(to, high) - Math.max(from, low) >= Math.min((to - from) / 2, (high - low) / 3);
  return (
    seen(part.left, part.right, Math.max(view.left, frame.left), Math.min(view.right, frame.right)) &&
    seen(part.top, part.bottom, Math.max(view.top, frame.top), Math.min(view.bottom - TOOLBAR_SPACE, frame.bottom))
  );
}

/**
 * 部品（part）を見える所へ出すのに、キャンバスをどれだけ動かすか。見えていれば 0。
 * 画面の枠（frame）からはみ出して切れている部品は、枠の端までで止める（何も無い所へ動かさない）。見える所より大きい部品は、頭をそろえる。
 */
export function revealShift(view: Box, frame: Box, part: Box): { dx: number; dy: number } {
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
  const shift = (from: number, to: number, low: number, high: number): number => {
    if (from >= low && to <= high) return 0;
    return to - from > high - low ? low - from : (low + high) / 2 - (from + to) / 2;
  };
  return {
    dx: shift(clamp(part.left, frame.left, frame.right), clamp(part.right, frame.left, frame.right), view.left, view.right),
    dy: shift(clamp(part.top, frame.top, frame.bottom), clamp(part.bottom, frame.top, frame.bottom), view.top, view.bottom - TOOLBAR_SPACE),
  };
}
