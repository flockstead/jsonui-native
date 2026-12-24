// 部品を「縦に並べる」「横に並べる」で包む・並べる枠を外す（Figma の Auto layout の追加・削除にならう）。
// React に触れない（Node のテストで確かめる）。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { isHorizontal, isInside, isNode, nodeAt, removeAt, samePath, updateAt, type Path } from "./tree.ts";

/** 包む枠の種類。 */
export type GroupType = "row" | "column";

/** 外せる枠（子を並べるだけの組み込み）。 */
const UNWRAPPABLE: ReadonlySet<string> = new Set(["row", "column", "stack"]);

type Step = Path[number];

function lastStep(path: Path): Step | undefined {
  return path[path.length - 1];
}

/**
 * 選んだ部品をまとめて包めるか。包めるのは次のどちらか。
 * - 1 つ（根・`template` などノード 1 つの置き場所も含む）
 * - 同じ親の `children` に並ぶ 2 つ以上（間が空いていてもよい。包んだ枠は先頭の位置に置き、中は元の順）
 */
export function canWrap(root: Json, paths: readonly Path[]): boolean {
  return plan(root, paths) !== null;
}

function unique(paths: readonly Path[]): Path[] {
  const out: Path[] = [];
  for (const path of paths) if (!out.some((seen) => samePath(seen, path))) out.push(path);
  return out;
}

function plan(root: Json, paths: readonly Path[]): { parent: Path; indices: number[] } | { single: Path } | null {
  const list = unique(paths);
  if (list.length === 0 || list.some((path) => nodeAt(root, path) === null)) return null;
  if (list.length === 1) return { single: list[0] as Path };
  // 入れ子（親と子を一緒に選んだ）は包めない。
  if (list.some((a) => list.some((b) => a !== b && isInside(a, b)))) return null;
  const first = list[0] as Path;
  const parent = first.slice(0, -1);
  const indices: number[] = [];
  for (const path of list) {
    const step = lastStep(path);
    if (step === undefined || step.slot !== "children" || step.index === undefined || !samePath(path.slice(0, -1), parent)) return null;
    indices.push(step.index);
  }
  return { parent, indices: indices.sort((a, b) => a - b) };
}

function container(type: GroupType, children: JsonObject[]): JsonObject {
  return { type, props: { spacing: 8 }, children };
}

/** 子を縦に並べる枠（縦の scroll を含む）。 */
const VERTICAL: ReadonlySet<string> = new Set(["column", "scroll"]);

/**
 * Shift+A で包む向き。見た目が変わる向きにする（縦に並んだ中の部品は横に、横に並んだ中なら縦に）。
 * 親が並べる枠でない（根・重ねる・ノード 1 つの置き場所）ときは縦。
 */
export function wrapDirection(root: Json, paths: readonly Path[]): GroupType {
  const first = paths[0];
  if (first === undefined || first.length === 0) return "column";
  if (isHorizontal(root, first)) return "column";
  const parent = nodeAt(root, first.slice(0, -1));
  return lastStep(first)?.slot === "children" && parent !== null && VERTICAL.has(parent.type) ? "row" : "column";
}

/** 選んだ部品を枠で包む。新しい根と、包んだ枠のパス。包めなければ null。 */
export function wrapNodes(root: Json, paths: readonly Path[], type: GroupType): { root: JsonObject; path: Path } | null {
  const how = plan(root, paths);
  if (how === null) return null;
  if ("single" in how) {
    const node = nodeAt(root, how.single);
    if (node === null) return null;
    const next = updateAt(root, how.single, () => container(type, [node]));
    return next === null ? null : { root: next, path: how.single };
  }
  const { parent, indices } = how;
  const at = indices[0] as number;
  const next = updateAt(root, parent, (holder) => {
    const list = Array.isArray(holder.children) ? holder.children : [];
    const picked = indices.map((i) => list[i] as JsonObject);
    const rest = list.filter((_, i) => !indices.includes(i));
    rest.splice(at, 0, container(type, picked));
    const copy = copyObject(holder);
    put(copy, "children", rest);
    return copy;
  });
  return next === null ? null : { root: next, path: [...parent, { slot: "children", index: at }] };
}

/** 外しても失うのが見た目だけのキー。ほか（data・visible・on… など）を持つ枠は外さない（黙って消さない）。 */
const LOOK_ONLY: ReadonlySet<string> = new Set(["type", "props", "children", "id"]);

/** 枠が見た目以外（データ・表示の条件・イベントなど）を持っているか。持っていれば外せない。 */
export function carriesMoreThanLook(node: JsonObject): boolean {
  return Object.keys(node).some((key) => !LOOK_ONLY.has(key));
}

/**
 * 並べる枠（`row`・`column`・`stack`）を外して、中の部品を枠のあった所へ出す。枠の見た目（余白・背景など）は消える。
 * 重ねる（`stack`）の中は、外すと親の並びに沿って並ぶ（Figma で枠を外したときと同じ）。
 * `children` に並んでいる枠ならいくつでも出せる。根・ノード 1 つの置き場所の枠は、中が 1 つのときだけ外せる。
 * 見た目以外（`data`・`visible`・イベントなど）を持つ枠は外さない。
 * 新しい根と、出した部品のパス。外せなければ null。
 */
export function unwrapNode(root: Json, path: Path): { root: JsonObject; paths: Path[] } | null {
  const node = nodeAt(root, path);
  if (node === null || !UNWRAPPABLE.has(node.type) || carriesMoreThanLook(node)) return null;
  const children = Array.isArray(node.children) ? (node.children as Json[]) : [];
  const step = lastStep(path);
  if (step === undefined || step.index === undefined) {
    const only = children[0];
    if (children.length !== 1 || !isNode(only)) return null;
    const next = updateAt(root, path, () => only);
    return next === null ? null : { root: next, paths: [path] };
  }
  const parent = path.slice(0, -1);
  const index = step.index;
  const next = updateAt(root, parent, (holder) => {
    const list = Array.isArray(holder[step.slot]) ? [...(holder[step.slot] as Json[])] : [];
    list.splice(index, 1, ...children);
    const copy = copyObject(holder);
    put(copy, step.slot, list);
    return copy;
  });
  return next === null ? null : { root: next, paths: children.map((_, i) => [...parent, { slot: step.slot, index: index + i }]) };
}

/** 画面に並ぶ順での置き場所（一覧の上の header がはじめ、下の footer が終わり）。 */
const slotRank = (slot: string): number => (slot === "header" ? 0 : slot === "footer" ? 2 : 1);

function comparePaths(a: Path, b: Path): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as Step;
    const y = b[i] as Step;
    if (x.slot !== y.slot) return slotRank(x.slot) - slotRank(y.slot) || (x.slot < y.slot ? -1 : 1);
    const d = (x.index ?? -1) - (y.index ?? -1);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/** ある部品だけを、重なりを除いて（親と子を一緒に選んでいたら親だけ）上から順に並べる。 */
export function outermost(root: Json, paths: readonly Path[]): Path[] {
  const list = unique(paths).filter((path) => nodeAt(root, path) !== null);
  return list.filter((a) => !list.some((b) => a !== b && isInside(a, b))).sort(comparePaths);
}

/**
 * 選んだ部品をまとめて消す。ほかに選んだ部品の中にあるものは、外側と一緒に消えるので数えない。
 * 後ろから消すので、前のパスはずれない。新しい根。1 つも消せなければ null。
 */
export function removeNodes(root: Json, paths: readonly Path[]): JsonObject | null {
  const outer = outermost(root, paths).filter((path) => path.length > 0).reverse();
  let current: Json = root;
  let removed = false;
  for (const path of outer) {
    const result = removeAt(current, path);
    if (result === null) continue;
    current = result.root;
    removed = true;
  }
  return removed ? (current as JsonObject) : null;
}

/** 画面いっぱいの塗りと、画面の端に接する指定を、包んだ外の scroll に移すキー（中の枠は中身の高さになり、下が空くため）。 */
const SCREEN_FILL_KEYS = ["background", "material", "ignoresSafeArea", "backgroundIgnoresSafeArea"] as const;

/** 根を `wrapRootInScroll` で包めるか（縦の `scroll`・自分でスクロールする一覧でない部品）。 */
export function canWrapRootInScroll(root: Json): boolean {
  if (!isNode(root)) return false;
  // 自分でスクロールする一覧は包まない（外の scroll の中では、全部を並べてスクロールしなくなる。13 節）。
  if (SELF_SCROLLING.has(root.type)) return false;
  return !(root.type === "scroll" && (isObject(root.props) ? root.props.axis : undefined) !== "horizontal");
}

/** 自分の中身をスクロールする部品。 */
const SELF_SCROLLING: ReadonlySet<string> = new Set(["list", "grid", "pager"]);

/**
 * 画面の根を縦の `scroll` で包む（画面の下にはみ出した部品をスクロールで見せる）。サンプルの画面と同じ
 * 「`scroll`（幅・高さ fill）の中に元の根」の形にする。
 * 元の根の `height: "fill"` は外す（スクロールの向きには上限が無く、中身の高さを取る。中の `spacer` は minLength だけを
 * 取り、`fill` の子は広がらなくなる）。高さ fill の根の背景は
 * 外の `scroll` に移す（画面の下まで塗る。安全領域を無視する指定も、画面の端に接する外の `scroll` に移す）。
 * 根がもう縦の `scroll` なら null。
 */
export function wrapRootInScroll(root: Json): JsonObject | null {
  if (!isNode(root) || !canWrapRootInScroll(root)) return null;
  const props = isObject(root.props) ? root.props : {};
  const inner = copyObject(root);
  const innerProps = copyObject(props);
  const outerProps: JsonObject = { width: "fill", height: "fill" };
  if (innerProps.height === "fill") {
    delete innerProps.height;
    for (const key of SCREEN_FILL_KEYS) {
      if (innerProps[key] === undefined) continue;
      put(outerProps, key, innerProps[key] as Json);
      delete innerProps[key];
    }
  }
  if (innerProps.width === undefined) put(innerProps, "width", "fill");
  put(inner, "props", innerProps);
  return { type: "scroll", props: outerProps, children: [inner] };
}
