// 部品の一覧から部品を置く。文字・ボタンなどをそのまま置くと、余白の無い画面では端にぴったり付き、ボタンは OS 標準の青になる。
// 運営の人がこれに気づいて直すのは難しいので、置くときに画面の端の余白と、店のボタンの見た目を付ける。React に触れない。

import { withOpenLinks } from "./text-links.ts";
import { splits } from "./page-places.ts";
import { boxOf } from "./box.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { componentName, componentsOf, declaredArgs } from "./components.ts";
import { headedPage, HIDING_HEADER, underHeader } from "./hiding-header.ts";
import { withOwnBinds } from "./input-bind.ts";
import { BOXED, EDGE, innerPath, isCard, isMarginBox, unitPath } from "./margin-box.ts";
import { switchFrame } from "./panel.ts";
import { localOf, stampIn } from "./period.ts";
import { COUNTDOWN_END, TEMPLATE_PREFIX, templateOf } from "./templates.ts";
import { dropTarget, insertAt, nodeAt, placedNode, updateAt, type Drop, type Path } from "./tree.ts";
import { keepSeconds, replaceDate } from "./written-dates.ts";

/** 中に足していくテンプレ（ほかのテンプレは、枠や地が付いていても中身がそろっている）。 */
const CARD_TEMPLATE = `${TEMPLATE_PREFIX}card`;

/** 地の無い部品。画面の端に置くとき、自分の padding で端から離す（地のあるものは余白の箱で包む。BOXED）。 */
const PADDED: ReadonlySet<string> = new Set(["text", "markdown", "html", "table", "chart", "icon"]);

/** `placeNew` がボタンの見た目としてそろえるキー（幅・押せない条件など、そのボタンだけのものは写さない）。 */
const LOOK = ["background", "color", "cornerRadius", "fontSize", "fontWeight", "padding"] as const;

/** 左右のどちらかに余白を取っているか。上下だけなら端に付く。式など読めない形は、取っているとみなす。 */
function padsSides(padding: Json | undefined): boolean {
  if (padding === undefined || padding === null || padding === 0) return false;
  if (!isObject(padding)) return true;
  return ["horizontal", "start", "end"].some((key) => padding[key] !== undefined && padding[key] !== null && padding[key] !== 0);
}

/** 中身をそのまま縦に並べる部品と、その置き場所（読み込みの中身・縦の list の下も、画面の端に付く）。 */
const STACKED: ReadonlySet<string> = new Set(["column", "scroll", "async", "list"]);
const STACKED_SLOTS: ReadonlySet<string> = new Set(["children", "content", "footer"]);

/** この枠の中に置くと画面の端に付くか（根からの枠がどれも縦に並べるだけで、余白を取っていない）。 */
export function touchesEdge(root: Json, parent: Path): boolean {
  for (let depth = 0; depth <= parent.length; depth++) {
    const step = parent[depth - 1];
    if (step !== undefined && !STACKED_SLOTS.has(step.slot)) return false;
    const node = nodeAt(root, parent.slice(0, depth));
    if (headedPage(node) !== null && parent[depth]?.index === 0) continue;
    if (node === null || !STACKED.has(node.type)) return false;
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
 * 読み込み（async）は、読み込んだ後に出る中身の中に足す（店の画面のほとんどがこの形で、根そのものには足せない）。
 */
function stackOf(root: Json): Path {
  if (isObject(root) && root.type === "async" && isObject(root.content)) return [{ slot: "content" }, ...stackOf(root.content)];
  const under = headedPage(root);
  if (under !== null) {
    // 上の余白だけの枠は、足す前には無かったもの。その中を、足す前の画面と同じに見る。
    const inset = under.inset.children as Json[];
    const inner = stackOf({ ...under.page, children: [...inset, ...(under.page.children as Json[]).slice(1)] });
    const page = { slot: "children", index: 0 };
    const [first, ...rest] = inner;
    // 枠の後ろに並んだ子（行き先のある画面）は、scroll のすぐ中にある。
    if (first?.index !== undefined && first.index >= inset.length) return [page, { slot: "children", index: first.index - inset.length + 1 }, ...rest];
    return first === undefined && inset.length === 0 ? [page] : [page, { slot: "children", index: 0 }, ...inner];
  }
  if (isObject(root) && root.type === "column" && Array.isArray(root.children) && root.children.length === 1) {
    // 読み込みだけを包む枠。中にスクロールする所が見つかるときだけ入る（無ければ、今までどおり枠の最後）。
    const only = root.children[0] as Json;
    if (isObject(only) && only.type === "async" && (only.visible === undefined || only.visible === null)) {
      const inner = stackOf(only);
      const scrolls = inner.some((_, depth) => ["scroll", "list", "grid"].includes(nodeAt(only, inner.slice(0, depth + 1))?.type ?? ""));
      return scrolls ? [{ slot: "children", index: 0 }, ...inner] : [];
    }
  }
  if (isObject(root) && root.type === "column" && Array.isArray(root.children)) {
    const scrolls = root.children.flatMap((child, index) => (isObject(child) && child.type === "scroll" && (child.visible === undefined || child.visible === null) && isObject(child.props) && child.props.height === "fill" && child.props.axis !== "horizontal" ? [index] : []));
    const index = scrolls[0];
    if (scrolls.length !== 1 || index === undefined) return [];
    return [{ slot: "children", index }, ...stackOf(root.children[index] as Json)];
  }
  if (!isObject(root) || root.type !== "scroll" || !Array.isArray(root.children) || root.children.length === 0) return [];
  // 行き先を選ぶために分けた column（page-places.ts）が並んでいれば、最後の column の続きに足す。
  const last = root.children.length - 1;
  if (last > 0 && (typeof root.id !== "string" || !root.children.every(splits))) return [];
  const only = root.children[last];
  if (!isObject(only) || only.type !== "column" || isMarginBox(only) || (only.visible !== undefined && only.visible !== null)) return [];
  if (isObject(root.props) && root.props.axis === "horizontal") return [];
  const props = isObject(only.props) ? only.props : {};
  if (padsSides(props.padding) || ["background", "height", "border", "style"].some((key) => props[key] !== undefined && props[key] !== null)) return [];
  return [{ slot: "children", index: last }];
}

/**
 * 部品の一覧を押したときの置き場所。選んでいる部品の中（入らなければ後ろ）。
 * 余白だけの箱か、その中の部品を選んでいるときは、箱の後ろにする（続けて足した部品が、前のボタンの箱に入っていかないように）。
 * [fresh] は、その部品が一覧から置いたばかりのものなら、その type。テンプレ（押すと開く質問・手順など）は中身がそろっているので、続けて足した
 * 部品は中でなく後ろに置く（カードは中に足していくものなので、今までどおり中）。
 */
export function addTarget(root: Json, path: Path, fresh: string | null = null): Drop {
  if (path.length === 0) {
    const stack = stackOf(root);
    const node = nodeAt(root, stack);
    // 縦の list・grid が画面いっぱいなら、最後の行の下（footer）に足す。いつも出る縦の枠がもうあればその中、ほかの物（続きを
    // 読んでいる印など）があれば、それを残して後ろに足す（insertDrop・placeNew が縦の枠で包む）。
    if ((node?.type === "list" || node?.type === "grid") && !(isObject(node.props) && node.props.axis === "horizontal")) {
      const footer = node.footer;
      const open = isObject(footer) && footer.type === "column" && (footer.visible === undefined || footer.visible === null);
      return open ? dropTarget(root, [...stack, { slot: "footer" }], 0.5) : { parent: stack, slot: "footer", index: isObject(footer) ? 1 : 0 };
    }
    return dropTarget(root, stack, 0.5);
  }
  if (fresh !== null && fresh.startsWith(TEMPLATE_PREFIX) && fresh !== CARD_TEMPLATE) {
    // 隠れるヘッダーは本文に重ねてあるので、本文の最後に足す。
    return fresh === HIDING_HEADER ? addTarget(root, []) : dropTarget(root, unitPath(root, path), 1);
  }
  // カードは、余白の箱に入っていても、選んで足せば中に入る。
  const unit = isCard(nodeAt(root, path) ?? undefined) ? path : unitPath(root, path);
  const target = dropTarget(root, unit, unit.length > 0 && isMarginBox(nodeAt(root, unit)) ? 1 : 0.5);
  if (target !== null) return target;
  // 一覧の 1 件の形など、部品が 1 つしか入らない所を選んでいるときは、それを持つ部品の後ろにする。
  for (let depth = unit.length - 1; depth > 0; depth--) {
    const outer = unit.slice(0, depth);
    if (outer[depth - 1]?.index !== undefined) return dropTarget(root, outer, 1);
  }
  // それも無ければ（読み込みの中身いっぱいの list など）、画面の最後にする。
  return addTarget(root, []);
}

/**
 * drop の場所へ部品を入れる。list の下（footer）は部品が 1 つしか入らないので、縦の枠を先に置いて（もうある物は枠の初めに
 * 残して）、その中に入れる（続けて足せるように）。
 */
export function insertDrop(root: Json, drop: NonNullable<Drop>, node: JsonObject): { root: JsonObject; path: Path } | null {
  const ready = withStack(root, drop);
  return ready === null ? null : insertAt(ready.root, ready.drop.parent, ready.drop.slot, ready.drop.index, node);
}

/** 箱に初めの部品を入れるときに付ける余白と間隔。小さく作った箱（丸い地など。どちらかの大きさがこれ未満）には、余白を付けると中身の場所が無くなる。 */
const CARD = { padding: 16, spacing: 8, tooSmall: 96 } as const;

/**
 * 空の箱（子の無い stack）に初めの部品を入れる前に、縦に並べる枠にする。重ねる枠のままだと、続けて入れた文字や写真が
 * 同じ場所に重なって読めない。揃えを決めてある箱は、重ねるつもりで作ったものなので変えない。箱でなければそのまま返す。
 */
export function openedBox(root: Json, parent: Path): Json {
  const node = nodeAt(root, parent);
  if (node === null || boxOf(node)?.content !== "empty") return root;
  const props = isObject(node.props) ? node.props : {};
  if (props.alignment !== undefined && props.alignment !== null) return root;
  const next = copyObject(props);
  const set = (key: string) => props[key] !== undefined && props[key] !== null;
  const small = ["width", "height"].some((key) => typeof props[key] === "number" && props[key] < CARD.tooSmall);
  // 横並び・重ねる枠の中で幅いっぱいにすると、隣の部品を押しのけ、写真の上の札が端まで広がる。高さと縦横比で幅が決まる箱もそのまま。
  const across = ["row", "stack"].includes(nodeAt(root, parent.slice(0, -1))?.type ?? "") && parent.length > 0;
  // 幅・余白を名前付きのスタイルで決めてあるかもしれないなら、上書きしない。
  if (!set("width") && !set("style") && !across && !(set("height") && set("aspectRatio"))) put(next, "width", "fill");
  if (!set("padding") && !set("style") && !small) put(next, "padding", CARD.padding);
  if (!set("spacing")) put(next, "spacing", CARD.spacing);
  return updateAt(root, parent, (box) => switchFrame({ ...box, props: next, type: "stack" }, "column")) ?? root;
}

/** 置く前の下ごしらえ。空の箱を縦の枠にし、list の下（footer）には縦の枠を置く。返す drop は、下ごしらえの後の置き場所。 */
export function withStack(root: Json, drop: NonNullable<Drop>): { root: Json; drop: NonNullable<Drop> } | null {
  if (drop.slot !== "footer") return { root: drop.slot === "children" ? openedBox(root, drop.parent) : root, drop };
  const before = nodeAt(root, drop.parent)?.footer;
  const children = isObject(before) ? [before] : [];
  const stacked = updateAt(root, drop.parent, (list) => ({ ...list, footer: { type: "column", props: { width: "fill" }, children } }));
  return stacked === null ? null : { root: stacked, drop: { parent: [...drop.parent, { slot: "footer" }], slot: "children", index: children.length } };
}

/** 塗りを決めていないボタン（テンプレの中のものも）を、店のボタンの見た目にする。 */
function withButtonLook(node: JsonObject, look: JsonObject): JsonObject {
  const props = isObject(node.props) ? node.props : {};
  if (node.type === "button") return props.background === undefined ? { ...node, props: { ...props, ...look } } : node;
  return Array.isArray(node.children) ? { ...node, children: node.children.map((child) => (isObject(child) ? withButtonLook(child, look) : child)) } : node;
}

/**
 * 画面の端に置くとき、外側に余白が要るコンポーネントか：角の丸いまとまり・ボタンや文字 1 つだけのもの・自分の幅を決めていて左右の
 * 余白を取っていないもの（商品のカードなど）。ほかの、画面いっぱいに広がるものは、中で余白を取っている。
 */
function needsMargin(type: string, library: JsonObject): boolean {
  const name = componentName(type);
  const definition = name !== null && Object.hasOwn(library, name) ? library[name] : undefined;
  const body = isObject(definition) ? definition.body : undefined;
  if (!isObject(body)) return false;
  if (isCard(body) || (typeof body.type === "string" && BOXED.has(body.type))) return true;
  if (typeof body.type === "string" && PADDED.has(body.type)) return !isObject(body.props) || !padsSides(body.props.padding);
  if (!isObject(body.props)) return false;
  const { padding } = body.props;
  // 幅を引数で受けるなら、宣言した既定値で見る（置いたときは何も渡さない）。
  const arg = typeof body.props.width === "string" ? /^\$\{\s*args\.(\w+)\s*\}$/.exec(body.props.width)?.[1] : undefined;
  const width = arg === undefined ? body.props.width : declaredArgs(definition)[arg];
  return width !== undefined && width !== null && width !== "fill" && !padsSides(padding);
}

/** 横に並べる枠を、間を空けて置く。空きも余白も無いままだと、続けて入れた写真どうしがくっつき、画面の端まで付く。 */
function withRoom(row: JsonObject, edge: boolean): JsonObject {
  const props = isObject(row.props) ? row.props : {};
  return { ...row, props: { spacing: CARD.spacing, ...(edge ? { padding: structuredClone(EDGE) } : {}), ...props } };
}

/** 中身の無い縦の枠か。 */
const isEmpty = (root: Json): boolean => isObject(root) && root.type === "column" && (!Array.isArray(root.children) || root.children.length === 0);

/** カウントダウンの終わりを、今から 1 週間後の日の終わり（[timeZone] の 23:59:59。無ければ端末の時刻）にする。 */
function withFreshEnd(node: JsonObject, { now, timeZone }: Clock): JsonObject {
  const [year, month, date] = localOf(new Date(now).toISOString(), timeZone).slice(0, 10).split("-").map(Number);
  // 日付に足す（7 × 24 時間を足すと、夏時間の終わりの週に 6 日後になることがある）。
  const day = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + 7)).toISOString().slice(0, 10);
  const end = stampIn(`${day}T23:59`, timeZone);
  return end === null || end === undefined ? node : (replaceDate(node, COUNTDOWN_END, keepSeconds(end, COUNTDOWN_END)) as JsonObject);
}

/** 置くときの時刻と、店の時間帯（無ければ端末の時刻）。 */
export interface Clock {
  now: number;
  timeZone?: string | undefined;
}

/** 新しい部品を置く。返す path は、置いた部品（余白の箱で包んだときは中の部品）。置けなければ null。 */
export function placeNew(before: Json, at: NonNullable<Drop>, type: string, documents: Iterable<Json | null>, library: JsonObject = {}, clock: Clock = { now: Date.now() }): { root: JsonObject; path: Path } | null {
  const ready = withStack(before, at);
  if (ready === null) return null;
  const { root, drop } = ready;
  const all = [...documents];
  let node = withOwnBinds(root, placedNode(type), { components: [library, ...all.map((document) => componentsOf(document))] });
  if (JSON.stringify(node).includes(COUNTDOWN_END)) node = withFreshEnd(node, clock);
  // 文にリンクを書いたら、そのまま開けるようにしておく（無いと、青いのにタップしても開かない文字になる）。
  if (type === "markdown" || type === "html") node = withOpenLinks(node);
  if (type === HIDING_HEADER) {
    const under = underHeader(before, node, all);
    // 空の画面には、テンプレの本文ごと置く。
    if (under !== null || !isEmpty(before)) return under;
  }
  const template = templateOf(type) !== null;
  if (type === "button" || template) {
    const look = commonButtonLook(all);
    if (look !== null) node = withButtonLook(node, look);
  }
  const edge = drop.slot === "children" && touchesEdge(root, drop.parent);
  if (edge && PADDED.has(type)) node = { ...node, props: { ...(isObject(node.props) ? node.props : {}), padding: structuredClone(EDGE) } };
  if (type === "row") node = withRoom(node, edge);
  const boxed = edge && (BOXED.has(type) || needsMargin(type, library) || (template && isCard(node)));
  if (boxed) {
    // 親の寄せ方（真ん中など）を、間に入る箱でも守る。
    const parent = nodeAt(root, drop.parent);
    const alignment = isObject(parent?.props) ? parent.props.alignment : undefined;
    node = withOuterMargin(node, EDGE, { width: "fill", ...(typeof alignment === "string" ? { alignment } : {}) });
  }
  const placed = insertAt(root, drop.parent, drop.slot, drop.index, node);
  if (placed === null) return null;
  return boxed ? { root: placed.root, path: [...placed.path, { slot: "children", index: 0 }] } : { root: placed.root, path: innerPath(placed.root, placed.path) };
}
