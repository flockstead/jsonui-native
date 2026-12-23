// 部品の一覧から部品を置く。文字・ボタンなどをそのまま置くと、余白の無い画面では端にぴったり付き、ボタンは OS 標準の青になる。
// 運営の人がこれに気づいて直すのは難しいので、置くときに画面の端の余白と、店のボタンの見た目を付ける。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { componentsOf } from "./components.ts";
import { withOwnBinds } from "./input-bind.ts";
import { BOXED, isMarginBox, unitPath } from "./margin-box.ts";
import { dropTarget, insertAt, nodeAt, placedNode, type Drop, type Path } from "./tree.ts";

/** 画面の端との間（左右）と、前後の部品との間（上下）。 */
const EDGE: JsonObject = { horizontal: 16, vertical: 8 };

/** 地の無い部品。画面の端に置くとき、自分の padding で端から離す（地のあるものは余白の箱で包む。BOXED）。 */
const PADDED: ReadonlySet<string> = new Set(["text", "markdown", "table", "chart", "icon"]);

/** `placeNew` がボタンの見た目としてそろえるキー（幅・押せない条件など、そのボタンだけのものは写さない）。 */
const LOOK = ["background", "color", "cornerRadius", "fontSize", "fontWeight", "padding"] as const;

/** 左右のどちらかに余白を取っているか。上下だけなら端に付く。式など読めない形は、取っているとみなす。 */
function padsSides(padding: Json | undefined): boolean {
  if (padding === undefined || padding === null || padding === 0) return false;
  if (!isObject(padding)) return true;
  return ["horizontal", "start", "end"].some((key) => padding[key] !== undefined && padding[key] !== null && padding[key] !== 0);
}

/** この枠の中に置くと画面の端に付くか（根からの枠がどれも縦に並べるだけで、余白を取っていない）。 */
export function touchesEdge(root: Json, parent: Path): boolean {
  for (let depth = 0; depth <= parent.length; depth++) {
    const step = parent[depth - 1];
    if (step !== undefined && step.slot !== "children") return false;
    const node = nodeAt(root, parent.slice(0, depth));
    if (node === null || (node.type !== "column" && node.type !== "scroll")) return false;
    const props = isObject(node.props) ? node.props : {};
    if (props.axis !== undefined && props.axis !== null && props.axis !== "vertical") return false;
    if (padsSides(props.padding)) return false;
    // 名前付きのスタイルが余白を取っているかもしれないので、付けない（余白が二重になるより、端に付くほうが直しやすい）。
    if (props.style !== undefined && props.style !== null) return false;
    // 幅が決まった枠は、画面の端に付くとは限らない。
    if (props.width !== undefined && props.width !== null && props.width !== "fill") return false;
  }
  return true;
}

/**
 * ほかの画面のボタンにいちばん多い見た目（テーマの色で塗ったもの）。2 つ以上で使っていなければ null（標準の見た目のまま）。
 * 枠線のあるボタンは「キャンセル」などの脇役なので数えない。画面に写っているコンポーネントの定義も数えない（同じボタンを画面の数だけ数えるため）。
 */
export function commonButtonLook(documents: Iterable<Json | null>): JsonObject | null {
  /** 塗り・文字・角の組ごとの、見た目と数。 */
  const groups = new Map<string, { count: number; looks: Map<string, { count: number; look: JsonObject }> }>();
  const visit = (value: Json | undefined): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isObject(value)) return;
    if (value.type === "button" && isObject(value.props)) count(value.props);
    for (const key of Object.keys(value)) visit(value[key]);
  };
  const count = (props: JsonObject): void => {
    if (typeof props.background !== "string" || !props.background.startsWith("@color/")) return;
    if (props.border !== undefined && props.border !== null) return;
    const look: JsonObject = {};
    for (const key of LOOK) {
      const value = props[key];
      if (value !== undefined && value !== null && !JSON.stringify(value).includes("${")) look[key] = value;
    }
    const key = JSON.stringify([look.background, look.color ?? null, look.cornerRadius ?? null]);
    const group = groups.get(key) ?? { count: 0, looks: new Map() };
    groups.set(key, group);
    group.count += 1;
    const lookKey = JSON.stringify(look);
    const same = group.looks.get(lookKey);
    if (same === undefined) group.looks.set(lookKey, { count: 1, look });
    else same.count += 1;
  };
  for (const document of documents) if (isObject(document)) visit(document.body ?? document);
  // 同じ数なら先に出たもの（画面の並びで決まる）。
  const most = <T extends { count: number }>(items: Iterable<T>): T | null => [...items].reduce<T | null>((best, item) => (best === null || item.count > best.count ? item : best), null);
  const group = most(groups.values());
  if (group === null || group.count < 2) return null;
  return structuredClone(most(group.looks.values())?.look ?? null);
}

const OUTER_KEYS = ["visible", "transition", "sticky", "scrollEffect", "swipeActions"] as const;

/** 部品を、余白だけの箱で包む。幅いっぱいの部品は、包んでも幅いっぱいのままにする。 */
export function withOuterMargin(node: JsonObject, padding: Json = EDGE, extra: JsonObject = {}): JsonObject {
  const props = isObject(node.props) ? node.props : {};
  const fill: JsonObject = {};
  if (props.width === "fill") fill.width = "fill";
  if (props.height === "fill") fill.height = "fill";
  const box: JsonObject = { type: "column", props: { ...fill, ...extra, padding: structuredClone(padding) }, children: [node] };
  // 出す条件（出さないときに余白だけが残らないように）と、親が子のすぐ下だけを見て読むもの（貼り付き・払うボタンなど）は箱へ移す。
  const inner: JsonObject = { ...node };
  for (const key of OUTER_KEYS) {
    if (node[key] === undefined) continue;
    box[key] = node[key] as Json;
    delete inner[key];
  }
  return { ...box, children: [inner] };
}

/**
 * 画面を選んでいるときに足す枠。縦の scroll の中が、部品を縦に並べる column 1 つだけならその column（部品の間の空きが効くように）。
 * 余白・地のある column は、画面の一部のまとまり（見出しなど）なので入れず、根に足す。
 * 縦の column の根に、残り全部を取る縦の scroll（いつも出るもの）が 1 つあるとき（下に動かない帯のある画面）は、その scroll の中に足す
 * （根に足すと、動かない帯の下に貼り付き、スクロールする所が狭くなる）。
 */
function stackOf(root: Json): Path {
  if (isObject(root) && root.type === "column" && Array.isArray(root.children)) {
    const scrolls = root.children.flatMap((child, index) => (isObject(child) && child.type === "scroll" && (child.visible === undefined || child.visible === null) && isObject(child.props) && child.props.height === "fill" && child.props.axis !== "horizontal" ? [index] : []));
    const index = scrolls[0];
    if (scrolls.length !== 1 || index === undefined) return [];
    return [{ slot: "children", index }, ...stackOf(root.children[index] as Json)];
  }
  if (!isObject(root) || root.type !== "scroll" || !Array.isArray(root.children) || root.children.length !== 1) return [];
  const only = root.children[0];
  if (!isObject(only) || only.type !== "column" || isMarginBox(only) || (only.visible !== undefined && only.visible !== null)) return [];
  if (isObject(root.props) && root.props.axis === "horizontal") return [];
  const props = isObject(only.props) ? only.props : {};
  if (padsSides(props.padding) || ["background", "height", "border", "style"].some((key) => props[key] !== undefined && props[key] !== null)) return [];
  return [{ slot: "children", index: 0 }];
}

/**
 * 部品の一覧を押したときの置き場所。選んでいる部品の中（入らなければ後ろ）。
 * 余白だけの箱か、その中の部品を選んでいるときは、箱の後ろにする（続けて足した部品が、前のボタンの箱に入っていかないように）。
 */
export function addTarget(root: Json, path: Path): Drop {
  if (path.length === 0) return dropTarget(root, stackOf(root), 0.5);
  const unit = unitPath(root, path);
  const target = dropTarget(root, unit, unit.length > 0 && isMarginBox(nodeAt(root, unit)) ? 1 : 0.5);
  if (target !== null) return target;
  // 一覧の 1 件の形など、部品が 1 つしか入らない所を選んでいるときは、それを持つ部品の後ろにする。
  for (let depth = unit.length - 1; depth > 0; depth--) {
    const outer = unit.slice(0, depth);
    if (outer[depth - 1]?.index !== undefined) return dropTarget(root, outer, 1);
  }
  return null;
}

/** 新しい部品を置く。返す path は、置いた部品（余白の箱で包んだときは中の部品）。置けなければ null。 */
export function placeNew(root: Json, drop: NonNullable<Drop>, type: string, documents: Iterable<Json | null>, library: JsonObject = {}): { root: JsonObject; path: Path } | null {
  const all = [...documents];
  let node = withOwnBinds(root, placedNode(type), { components: [library, ...all.map((document) => componentsOf(document))] });
  if (type === "button") {
    const look = commonButtonLook(all);
    if (look !== null) node = { ...node, props: { ...(isObject(node.props) ? node.props : {}), ...look } };
  }
  const edge = drop.slot === "children" && touchesEdge(root, drop.parent);
  if (edge && PADDED.has(type)) node = { ...node, props: { ...(isObject(node.props) ? node.props : {}), padding: structuredClone(EDGE) } };
  const boxed = edge && BOXED.has(type);
  if (boxed) {
    // 親の寄せ方（真ん中など）を、間に入る箱でも守る。
    const parent = nodeAt(root, drop.parent);
    const alignment = isObject(parent?.props) ? parent.props.alignment : undefined;
    node = withOuterMargin(node, EDGE, { width: "fill", ...(typeof alignment === "string" ? { alignment } : {}) });
  }
  const placed = insertAt(root, drop.parent, drop.slot, drop.index, node);
  if (placed === null) return null;
  return boxed ? { root: placed.root, path: [...placed.path, { slot: "children", index: 0 }] } : placed;
}
