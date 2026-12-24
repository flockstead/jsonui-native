// 画面ドキュメントのノードの木を、そのまま（JSON のまま）編集するための純粋な関数。React に触れない。
//
// 決まり:
// - 編集は元の JSON を直接書き換えた新しい値を返す（元の値は変えない）。触っていない所は同じ値・同じキーの順のまま。
//   読めない形（子に読めない値が混じる・props がオブジェクトでない など）も、触らなければそのまま残る。
// - ノードの場所は「パス」で表す。パスは根からの一歩ずつの並びで、一歩は `{ slot, index? }`。
//   `children` のような配列の置き場所は index 付き、`template` のようなノード 1 つの置き場所は index 無し。
// - 置けない場所（子を持てないノード・埋まっているノード 1 つの置き場所・自分の中）への挿入・移動は null を返す（何も変えない）。

import { NODE_SLOTS, isAppComponent, isBuiltin } from "./catalog.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { withOwnBinds } from "./input-bind.ts";
import { SAMPLE_IMAGE } from "./sample-media.ts";
import { shownWords } from "./shown-words.ts";
import { templateNode } from "./templates.ts";

export interface Step {
  slot: string;
  /** 配列の置き場所（children）のときの位置。ノード 1 つの置き場所では無い。 */
  index?: number;
}

export type Path = readonly Step[];

/** 子を `children` の配列に持つ組み込みのコンポーネント。アプリのカスタムコンポーネントも子を持てる（部品の使い方は持てない）。 */
const CONTAINERS: ReadonlySet<string> = new Set(["column", "row", "stack", "firstFit", "scroll", "marquee", "panel"]);

/** そのノードが `children` を持てるか。 */
export function hasChildren(type: string): boolean {
  return CONTAINERS.has(type) || isAppComponent(type);
}

/** そのノードが持てる、ノード 1 つの置き場所（list の template など）。 */
export function nodeSlotsOf(type: string): readonly string[] {
  return isBuiltin(type) ? (NODE_SLOTS[type] ?? []) : [];
}

/** `template` を項目の数だけ繰り返す `row`・`column` か（`children` は描かない。仕様 13 節「並びの繰り返し」）。 */
export function repeatsTemplate(node: JsonObject): boolean {
  return (node.type === "row" || node.type === "column") && isNode(node.template);
}

/** [node] が使っている置き場所も含めた、ノード 1 つの置き場所（`row`・`column` の `template` は書いてあるときだけ）。 */
export function slotsIn(node: JsonObject & { type: string }): readonly string[] {
  return repeatsTemplate(node) ? ["template"] : nodeSlotsOf(node.type);
}

export function isNode(value: unknown): value is JsonObject & { type: string } {
  return isObject(value) && typeof value.type === "string" && value.type.length > 0;
}

/**
 * 新しく置く部品の初めの形。スキーマの必須（入力の bind、list の template、async の source・content）を満たす。
 * `template:<id>` はテンプレ（templates.ts）の写し。
 */
/**
 * 部品の一覧から置くときの新しい部品。画像は幅いっぱい・横長にする（大きさが決まらないと 0 になり、置いたそばに知らせが出る）。
 * 箱の入れ替え（box.ts）は newNode を使い、大きさは箱のものを残す。
 */
export function placedNode(type: string): JsonObject {
  const node = newNode(type);
  const repeated = REPEATED[type];
  if (repeated !== undefined) return { type, ...structuredClone(repeated) };
  // 空の流れる帯は、何も流れず高さも無い。
  if (type === "marquee") return { ...node, children: [{ type: "text", props: { text: "ここにお知らせの文字を書くと、横に流れます", padding: { horizontal: 16, vertical: 8 } } }] };
  // タブの中身は、写真などを続けて足しても同じタブの中に入るように、タブごとの縦の枠に入れる。
  if (type === "template:segmentTabs" && Array.isArray(node.children)) {
    return { ...node, children: node.children.map((child) => {
      if (!isObject(child) || child.visible === undefined) return child;
      const { visible, ...content } = child;
      return { type: "column", props: { spacing: 12, width: "fill" }, visible, children: [content] };
    }) };
  }
  const starter = STARTERS[type];
  return starter !== undefined && isObject(node.props) ? { ...node, props: { ...node.props, ...structuredClone(starter) } } : node;
}

/** 並べる中身の見本。 */
const titles = (name: string, count: number, image = false): Json[] => Array.from({ length: count }, (_, i) => ({ ...(image ? { image: SAMPLE_IMAGE } : {}), title: `${name} ${i + 1}` }));
const photos = (count: number): Json[] => Array.from({ length: count }, () => ({ image: SAMPLE_IMAGE }));
const PHOTO: JsonObject = { type: "image", props: { url: "${item.image}", width: "fill", height: "fill", contentMode: "fill" } };

/**
 * 置いたときに足す初めの値。入力は、何も書かないと枠も文字も無くて見えず、カレンダーは英語で出る。
 * 見える文字は直してもらう前提の、そのまま出しても通じるもの。
 */
const STARTERS: Readonly<Record<string, JsonObject>> = {
  image: { width: "fill", aspectRatio: 1.7778 },
  textField: { placeholder: "入力してください", width: "fill", padding: 12, cornerRadius: 8, border: { width: 1, color: "#8E8E93" } },
  toggle: { label: "スイッチの名前" },
  picker: { placeholder: "選んでください", options: [{ value: "option1", label: "選択肢 1" }, { value: "option2", label: "選択肢 2" }] },
  datePicker: { placeholder: "日付を選んでください", locale: "ja" },
  calendar: { locale: "ja" },
};

/**
 * 並べる部品を置いたときの形。中身を右の欄で直せるように、直に書く（repeat-items.ts）。
 * `${items}` のままだと、アプリが読み込む中身を決めるまで何も出ず、運営の人だけでは使えない。
 */
const REPEATED: Readonly<Record<string, { props: JsonObject; template: JsonObject }>> = {
  list: {
    props: { items: titles("項目", 3) },
    template: { type: "text", props: { text: "${item.title}", padding: { horizontal: 16, vertical: 12 } } },
  },
  grid: {
    props: { items: titles("項目", 4, true), columns: 2, spacing: 12, padding: { horizontal: 16, vertical: 8 } },
    template: {
      type: "column",
      props: { spacing: 6 },
      children: [
        { type: "image", props: { url: "${item.image}", width: "fill", aspectRatio: 1, contentMode: "fill", cornerRadius: 8 } },
        { type: "text", props: { text: "${item.title}" } },
      ],
    },
  },
  pager: { props: { items: photos(3), width: "fill", aspectRatio: 1.7778 }, template: PHOTO },
  swipeCards: { props: { items: photos(3), width: "fill", height: 420 }, template: PHOTO },
};

/** 置いたばかりの「読み込み」に書く取得データの名前（スキーマで空にできない）。 */
export const NEW_SOURCE = "source";

export function newNode(type: string): JsonObject {
  const template = templateNode(type);
  if (template !== null) return template;
  switch (type) {
    case "text":
      return { type, props: { text: "テキスト" } };
    case "markdown":
      return { type, props: { text: "## 見出し\n\n本文の **太字** と [リンク](https://example.com)。\n\n- 箇条書き" } };
    case "html":
      return { type, props: { text: "<h2>見出し</h2><p>本文の <b>太字</b> と <a href=\"https://example.com\">リンク</a>。</p><ul><li>箇条書き</li></ul>" } };
    case "button":
      return { type, props: { title: "ボタン" } };
    case "image":
      return { type, props: { url: "https://example.com/image.png" } };
    case "video":
      return { type, props: { url: "https://example.com/video.mp4", width: "fill", aspectRatio: 1.7778 } };
    case "map":
      return { type, props: { latitude: 35.6812, longitude: 139.7671, zoom: 14, pins: [{ latitude: 35.6812, longitude: 139.7671, title: "ピン" }], width: "fill", height: 200 } };
    case "icon":
      return { type, props: { name: "star" } };
    case "textField":
    case "toggle":
    case "datePicker":
      return { type, props: { bind: `form.${type}` } };
    case "calendar":
      return { type, props: { bind: "form.calendar" } };
    case "slider":
      return { type, props: { bind: "form.slider", min: 0, max: 100, step: 1 } };
    case "skeleton":
      return { type, props: { shape: "text", lines: 3 } };
    case "qrCode":
      return { type, props: { value: "https://example.com" } };
    case "barcode":
      return { type, props: { value: "SDUI-0042" } };
    case "chart":
      return {
        type,
        props: {
          items: [
            { label: "1月", value: 120 },
            { label: "2月", value: 98 },
            { label: "3月", value: 143 },
          ],
          label: "label",
          series: [{ name: "売上", value: "value" }],
        },
      };
    case "table":
      return { type, props: { columns: ["項目", "内容"], rows: [["サイズ", "M"], ["色", "ネイビー"]] } };
    case "confetti":
      return { type, props: { width: "fill", height: "fill" } };
    case "picker":
      return { type, props: { bind: "form.picker", options: [{ value: "a", label: "A" }] } };
    case "panel":
      // 開いているかを書く置き場所（bool）。閉じた形で置き、ボタンの setState などで true にして開く。
      return { type, props: { bind: "ui.panel" }, children: [] };
    case "list":
    case "grid":
    case "pager":
    case "swipeCards":
      return { type, props: { items: "${items}" }, template: newNode("text") };
    case "async":
      return { type, source: NEW_SOURCE, content: newNode("text") };
  }
  return CONTAINERS.has(type) || isAppComponent(type) ? { type, children: [] } : { type };
}


// ---- ドキュメントと根 ----

export type DocumentForm = "document" | "node";

/** ドキュメントの根のノード。`body` を持つ画面ドキュメントか、ノード単体の JSON。読めなければ null。 */
export function rootOf(document: Json): { node: JsonObject & { type: string }; form: DocumentForm } | null {
  if (!isObject(document)) return null;
  if (Object.hasOwn(document, "body")) return isNode(document.body) ? { node: document.body, form: "document" } : null;
  return isNode(document) ? { node: document, form: "node" } : null;
}

/** 根のノードを差し替えたドキュメント（キーの順は元のまま）。 */
export function withRoot(document: Json, form: DocumentForm, node: JsonObject): Json {
  if (form === "node" || !isObject(document)) return node;
  const next = copyObject(document);
  put(next, "body", node);
  return next;
}

// ---- 読む ----

export function nodeAt(root: Json, path: Path): (JsonObject & { type: string }) | null {
  let current: Json | undefined = root;
  for (const step of path) {
    if (!isObject(current)) return null;
    const holder: Json | undefined = current[step.slot];
    current = step.index === undefined ? holder : Array.isArray(holder) ? holder[step.index] : undefined;
  }
  return isNode(current) ? current : null;
}

/** 親のノードの種類と、自分の置き場所（slot）。根・たどれないパスは null。 */
export function parentOf(root: Json, path: Path): { type: string; slot: string } | null {
  const last = path[path.length - 1];
  if (last === undefined) return null;
  const parent = nodeAt(root, path.slice(0, -1));
  return parent === null ? null : { type: parent.type, slot: last.slot };
}

export function samePath(a: Path, b: Path): boolean {
  return a.length === b.length && a.every((step, i) => step.slot === b[i]?.slot && step.index === b[i]?.index);
}

/** a が b と同じか、b の中にあるか。 */
export function isInside(a: Path, b: Path): boolean {
  return a.length >= b.length && b.every((step, i) => step.slot === a[i]?.slot && step.index === a[i]?.index);
}

/** レイヤーの木の 1 行。 */
export interface TreeRow {
  path: Path;
  depth: number;
  type: string;
  /** 親の中の置き場所の名前（children 以外のとき。template など）。 */
  slot: string | null;
  /** 中身を短く（text の文字・button の title・id）。 */
  label: string;
}

/** 入れ子の深さの上限（これより深い所は木に出さない）。 */
export const MAX_TREE_DEPTH = 256;

function labelOf(node: JsonObject): string {
  const props = isObject(node.props) ? node.props : {};
  for (const key of ["text", "title", "label", "placeholder"]) {
    // グラフの label は、項目の名前を引くキー（見える文字ではない）。
    if (key === "label" && node.type === "chart") continue;
    const value = props[key];
    if (typeof value === "string" && value.length > 0) return key === "text" ? shownWords(node.type, props.format, value) : value;
  }
  // 「この画面の中の場所へ移る」で自動で付けた名前（page-places.ts）は、見ても何か分からないので出さない。
  return typeof node.id === "string" && !/^(?:page|place)[0-9]+$/.test(node.id) ? `#${node.id}` : "";
}

/** 木を上から順に平らにした行の一覧（読めないノードは飛ばす）。 */
export function treeRows(root: Json): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (node: Json, path: Path, depth: number, slot: string | null): void => {
    if (!isNode(node) || depth > MAX_TREE_DEPTH) return;
    rows.push({ path, depth, type: node.type, slot, label: labelOf(node) });
    for (const name of slotsIn(node)) {
      if (Object.hasOwn(node, name)) visit(node[name] as Json, [...path, { slot: name }], depth + 1, name);
    }
    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => visit(child, [...path, { slot: "children", index }], depth + 1, null));
    }
  };
  visit(root, [], 0, null);
  return rows;
}

// ---- 書く ----

/** パスのノードを fn で置き換えた新しい根。ノードが無ければ null。 */
export function updateAt(root: Json, path: Path, fn: (node: JsonObject & { type: string }) => JsonObject): JsonObject | null {
  const target = nodeAt(root, path);
  if (target === null) return null;
  const replaced = fn(target);
  return replaceAt(root, path, replaced);
}

function replaceAt(current: Json, path: Path, value: Json): JsonObject | null {
  if (!isObject(current)) return null;
  if (path.length === 0) return isObject(value) ? value : null;
  const [step, ...rest] = path as [Step, ...Step[]];
  const holder = current[step.slot];
  const next = copyObject(current);
  if (step.index === undefined) {
    const child = replaceAt(holder as Json, rest, value);
    if (child === null) return null;
    put(next, step.slot, child);
  } else {
    if (!Array.isArray(holder) || step.index < 0 || step.index >= holder.length) return null;
    const child = replaceAt(holder[step.index] as Json, rest, value);
    if (child === null) return null;
    const list = [...holder];
    list[step.index] = child;
    put(next, step.slot, list);
  }
  return next;
}

/** パスのノードの props を差し替える（無ければ足す）。 */
export function setProps(root: Json, path: Path, props: JsonObject): JsonObject | null {
  return updateAt(root, path, (node) => {
    const next = copyObject(node);
    put(next, "props", props);
    return next;
  });
}

/**
 * パスのノードの type・props・子の置き場所以外のキー（id・visible・onTap・data など）を差し替える。
 * extra に type・props・子の置き場所のキーがあっても使わない。
 */
export function setExtra(root: Json, path: Path, extra: JsonObject): JsonObject | null {
  return updateAt(root, path, (node) => {
    const kept = new Set(["type", "props", ...structuralKeys(node)]);
    const next: JsonObject = {};
    // 元のキーの順を保ち、消えたキーは落とし、新しいキーは後ろに足す。
    for (const key of Object.keys(node)) {
      if (kept.has(key)) put(next, key, node[key] as Json);
      else if (Object.hasOwn(extra, key)) put(next, key, extra[key] as Json);
    }
    for (const key of Object.keys(extra)) {
      if (!kept.has(key) && !Object.hasOwn(next, key)) put(next, key, extra[key] as Json);
    }
    return next;
  });
}

/** type・props・子の置き場所以外のキー。子の置き場所でも、読めない値（木に出せない値）はここに出して直せるようにする。 */
export function extraOf(node: JsonObject & { type: string }): JsonObject {
  const kept = new Set(["type", "props", ...structuralKeys(node)]);
  const result: JsonObject = {};
  for (const key of Object.keys(node)) if (!kept.has(key)) put(result, key, node[key] as Json);
  return result;
}

/** 木で編集する子の置き場所のキー。読める値（children はノードだけの配列、置き場所はノード。無い・null も含む）のものだけ。 */
function structuralKeys(node: JsonObject & { type: string }): string[] {
  const empty = (value: unknown) => value === undefined || value === null;
  const keys: string[] = [];
  if (hasChildren(node.type) && !repeatsTemplate(node) && (empty(node.children) || (Array.isArray(node.children) && node.children.every(isNode)))) keys.push("children");
  for (const slot of slotsIn(node)) if (empty(node[slot]) || isNode(node[slot])) keys.push(slot);
  return keys;
}

/** そこに置けるか（parent が子を持てて、ノード 1 つの置き場所なら空いている）。 */
export function canInsert(root: Json, parentPath: Path, slot: string): boolean {
  const parent = nodeAt(root, parentPath);
  if (parent === null) return false;
  if (slot === "children") return hasChildren(parent.type) && !repeatsTemplate(parent) && (parent.children === undefined || parent.children === null || Array.isArray(parent.children));
  return nodeSlotsOf(parent.type).includes(slot) && (parent[slot] === undefined || parent[slot] === null);
}

/** 置いたノードのパスと新しい根。置けなければ null。index は 0〜長さに丸める。 */
export function insertAt(root: Json, parentPath: Path, slot: string, index: number, node: JsonObject): { root: JsonObject; path: Path } | null {
  if (!canInsert(root, parentPath, slot)) return null;
  let placed: Path = [];
  const next = updateAt(root, parentPath, (parent) => {
    const copy = copyObject(parent);
    if (slot === "children") {
      const list = Array.isArray(parent.children) ? [...parent.children] : [];
      const at = Math.max(0, Math.min(list.length, Math.trunc(index)));
      list.splice(at, 0, node);
      put(copy, "children", list);
      placed = [...parentPath, { slot, index: at }];
    } else {
      put(copy, slot, node);
      placed = [...parentPath, { slot }];
    }
    return copy;
  });
  return next === null ? null : { root: next, path: placed };
}

/** パスのノードを外す。根は外せない（null）。 */
export function removeAt(root: Json, path: Path): { root: JsonObject; removed: JsonObject } | null {
  if (path.length === 0) return null;
  const removed = nodeAt(root, path);
  if (removed === null) return null;
  const parentPath = path.slice(0, -1);
  const step = path[path.length - 1] as Step;
  const next = updateAt(root, parentPath, (parent) => {
    const copy = copyObject(parent);
    if (step.index === undefined) {
      delete copy[step.slot];
    } else {
      const list = [...(parent[step.slot] as Json[])];
      list.splice(step.index, 1);
      put(copy, step.slot, list);
    }
    return copy;
  });
  return next === null ? null : { root: next, removed };
}

/**
 * ノードを動かす。行き先は「外す前の木」での親のパスと位置で渡す（同じ配列の中で後ろへ動かすときの位置のずれはここで直す）。
 * 自分の中・置けない所へは動かせない（null）。
 */
export function moveNode(root: Json, from: Path, toParent: Path, slot: string, index: number): { root: JsonObject; path: Path } | null {
  if (from.length === 0 || isInside(toParent, from)) return null;
  const node = nodeAt(root, from);
  if (node === null) return null;
  const fromStep = from[from.length - 1] as Step;
  const fromParent = from.slice(0, -1);
  // 同じ親の同じ配列で、元より後ろへ動かすときは、外した分だけ位置が 1 つ前にずれる。
  let at = index;
  if (fromStep.index !== undefined && samePath(fromParent, toParent) && fromStep.slot === slot && fromStep.index < index) at -= 1;
  // 外すと、行き先の親のパスも、元と同じ配列の後ろにあればずれる。
  const adjustedParent = shiftAfterRemoval(toParent, from);
  const removed = removeAt(root, from);
  if (removed === null) return null;
  return insertAt(removed.root, adjustedParent, slot, at, node);
}

/** removed を外した後の木での、path の新しいパス（removed より後ろの兄弟の中なら 1 つ前へ）。 */
function shiftAfterRemoval(path: Path, removed: Path): Path {
  const last = removed[removed.length - 1] as Step;
  if (last.index === undefined || path.length < removed.length) return path;
  const parent = removed.slice(0, -1);
  if (!isInside(path, parent)) return path;
  const step = path[removed.length - 1] as Step;
  if (step.slot !== last.slot || step.index === undefined || step.index <= last.index) return path;
  return [...path.slice(0, removed.length - 1), { slot: step.slot, index: step.index - 1 }, ...path.slice(removed.length)];
}

/** ノードを同じ親の中で 1 つ前・後ろへ動かす（端なら null）。 */
export function nudge(root: Json, path: Path, delta: -1 | 1): { root: JsonObject; path: Path } | null {
  const step = path[path.length - 1];
  if (step === undefined || step.index === undefined) return null;
  const parentPath = path.slice(0, -1);
  const parent = nodeAt(root, parentPath);
  const list = parent?.[step.slot];
  if (!Array.isArray(list)) return null;
  const target = step.index + delta;
  if (target < 0 || target >= list.length) return null;
  return moveNode(root, path, parentPath, step.slot, delta > 0 ? target + 1 : target);
}

/** ノードを複製して、すぐ後ろに置く（配列の置き場所のときだけ）。 */
export function duplicateAt(root: Json, path: Path, components: readonly Json[] = []): { root: JsonObject; path: Path } | null {
  const step = path[path.length - 1];
  const node = nodeAt(root, path);
  if (step === undefined || step.index === undefined || node === null) return null;
  return insertAt(root, path.slice(0, -1), step.slot, step.index + 1, withOwnBinds(root, structuredClone(node), { inputsOnly: true, components }));
}

// ---- ドラッグで置く場所 ----

/** 落としたときの置き方（親・置き場所・位置）。置けなければ null。 */
export type Drop = { parent: Path; slot: string; index: number } | null;

/** 指している部品から見た置く向き。 */
export type Zone = "before" | "inside" | "after";

/** 前に置くのは、部品の始め（上か左）からこの割合まで。 */
const BEFORE = 0.3;
/** 中に置くのは、この割合まで（ここより後ろは、兄弟なら後ろに置く）。 */
const INSIDE = 0.7;

/**
 * 部品の上に落としたとき、どこに置くか。ratio は部品の始め（上か左）から終わりまでを 0〜1 で数えた位置。
 * 始めの 3 割は前、終わりの 3 割は後ろ、真ん中は中の最後。中に置けなければ後ろ。根の中には常に置く。
 */
export function dropTarget(root: Json, path: Path, ratio: number): Drop {
  const node = nodeAt(root, path);
  if (node === null) return null;
  const last = path[path.length - 1];
  const sibling = last !== undefined && last.index !== undefined;
  if (sibling && ratio < BEFORE) return { parent: path.slice(0, -1), slot: last.slot, index: last.index as number };
  if (hasChildren(node.type) && (ratio <= INSIDE || !sibling) && canInsert(root, path, "children")) {
    const length = Array.isArray(node.children) ? node.children.length : 0;
    return { parent: path, slot: "children", index: length };
  }
  if (sibling) return { parent: path.slice(0, -1), slot: last.slot, index: (last.index as number) + 1 };
  return null;
}

/** 置き方を、指している部品から見た向きにする（印を出すため）。 */
export function zoneOf(target: Drop, path: Path, ratio: number): Zone | null {
  if (target === null) return null;
  if (samePath(target.parent, path)) return "inside";
  return ratio < BEFORE ? "before" : "after";
}

/** その部品が横に並ぶか（row・marquee か、横の scroll の子）。前後を左右で決めるのに使う。 */
export function isHorizontal(root: Json, path: Path): boolean {
  const last = path[path.length - 1];
  if (last === undefined || last.slot !== "children") return false;
  const parent = nodeAt(root, path.slice(0, -1));
  if (parent === null) return false;
  return parent.type === "row" || parent.type === "marquee" || (parent.type === "scroll" && isObject(parent.props) && parent.props.axis === "horizontal");
}

/**
 * 画面ドキュメントの body 以外のキーを差し替える。body の位置と、残るキーの元の順を保ち、新しいキーは後ろに足す。
 * fields の body は無視する。オブジェクトでなければ null。
 */
export function withDocumentFields(document: Json, fields: JsonObject): JsonObject | null {
  if (!isObject(document)) return null;
  const next: JsonObject = {};
  for (const key of Object.keys(document)) {
    if (key === "body") put(next, key, document.body as Json);
    else if (Object.hasOwn(fields, key)) put(next, key, fields[key] as Json);
  }
  for (const key of Object.keys(fields)) if (key !== "body" && !Object.hasOwn(next, key)) put(next, key, fields[key] as Json);
  return next;
}
