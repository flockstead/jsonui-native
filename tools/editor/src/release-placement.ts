// 公開の前の検査のうち、書いても効かない所に書いたキーを見つける純粋な関数。
//
// スキーマはノードのキーを部品ごとに縛らないので、次のものは検査を通り、両 OS で黙って読み飛ばす（パースで invalidNode を報告するか、何もしない）。
// - `menu`: 効くのは button・icon だけ（仕様 13.5 節の menu）。ほかの部品に書くと、空の配列でも読まない。
// - 項目のある `menu` を持つ button・icon の `onTap`・`onLongPress`: 押すとメニューが開き、列は走らない。
// - `swipeActions`: 効くのは縦の list の template のルートだけ（14.1 節）。grid・横の list・scroll の子などでは何もしない。部品の中身のルートには書けない。
// - `onRefresh`: 横の list・scroll では引っ張れない（14.1 節）。
// - `zoomable: true` の image の `onTap`・`onLongPress`: 押す操作は拡大に使うので走らない（13 節の image の拡大）。
// - 締め切りのイベント: `expiresAt` だけで `onExpire` が無い（空）・`onExpire` だけで `expiresAt` が無いノードは、何も起きない（1.1 節）。
// - 部品を使うノード（`@component/<名前>`）に書けるのは type・args・id・visible・sticky・transition・appear・swipeActions だけ（1.6 節）。
//   ほかのキー（props・children・on*・expiresAt など）は読まない。
// - `progress` の絵より小さい `width`・`height`: 絵の大きさは決まっていて（円は 40×40、バーは高さ 4）、枠を小さくしても縮まず、
//   枠の左上からはみ出して隣と重なる（13 節の progress の読み方）。
//
// - `list` の `reorder`: 指で並べ替えられるのは見出しで区切らない縦の `list` だけ（14.1 節）。`items` が `bind` と別の配列だと行をつかめない。
//   行（template のルート）の `onLongPress` とは、どちらが走るか決めない。`key` が無いと、動かした後に行の状態（入力中の文字など）が項目に付いていかない。
//
// 式で書いた値（axis が `${…}` など）は決められないので見ない。React に触れない。

import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";
import { parseStatePath } from "./screen-doc.ts";

export interface PlacementIssue {
  path: string;
  message: string;
}

const MENU_TYPES = new Set(["button", "icon"]);
/** progress の絵の大きさ（仕様 13 節。円の直径とバーの高さ）。 */
const RING_SIZE = 40;
const BAR_HEIGHT = 4;
const COMPONENT_NODE_KEYS = new Set(["type", "args", "id", "visible", "sticky", "transition", "appear", "swipeActions"]);
const PREFIX = "@component/";

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** JSON Pointer の場所の値（無ければ undefined）。 */
function at(document: Json, pointer: string): Json | undefined {
  let value: Json | undefined = document;
  for (const raw of pointer.split("/").slice(1)) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(value)) value = value[Number(key)];
    else if (isObject(value)) value = value[key];
    else return undefined;
  }
  return value;
}

/** props.axis の値（書いていなければ vertical、式なら null）。 */
function axisOf(node: Readonly<Record<string, Json>>): string | null {
  const axis = isObject(node.props) ? node.props.axis : undefined;
  if (axis === undefined || axis === null) return "vertical";
  if (typeof axis !== "string" || axis.includes("${")) return null;
  return axis;
}

/** 画面ドキュメント（か骨格・部品の束）の中の、書いても効かない所のキーを返す。 */
export function checkPlacement(document: Json): PlacementIssue[] {
  const issues: PlacementIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      const type = node.type as string;
      if (type.startsWith(PREFIX)) {
        for (const key of Object.keys(node)) {
          if (COMPONENT_NODE_KEYS.has(key)) continue;
          issues.push({ path: `${path}/${pointerKey(key)}`, message: `部品を使うノードに ${key} は書けない（読まない。部品の中身に書くか、args で渡す）` });
        }
      }
      if (node.menu !== undefined && node.menu !== null && !type.startsWith(PREFIX)) {
        if (!MENU_TYPES.has(type)) {
          issues.push({ path: `${path}/menu`, message: `menu は button・icon だけに効く（${type} では読まない）` });
        } else if (Array.isArray(node.menu) && node.menu.length > 0) {
          for (const event of ["onTap", "onLongPress"]) {
            if (node[event] !== undefined) issues.push({ path: `${path}/${event}`, message: `項目のある menu を持つ ${type} の ${event} は走らない（押すとメニューが開く）` });
          }
        }
      }
      if (node.swipeActions !== undefined && node.swipeActions !== null) {
        const where = swipeActionsPlace(document, path);
        if (where !== null) issues.push({ path: `${path}/swipeActions`, message: where });
      }
      if (!type.startsWith(PREFIX)) {
        const deadline = node.expiresAt !== undefined && node.expiresAt !== null;
        const run = Array.isArray(node.onExpire) ? node.onExpire.length > 0 : node.onExpire !== undefined && node.onExpire !== null;
        if (deadline && !run) issues.push({ path: `${path}/expiresAt`, message: "expiresAt があるが onExpire が無い（締め切りに達しても何も起きない）" });
        if (run && !deadline) issues.push({ path: `${path}/onExpire`, message: "onExpire があるが expiresAt が無い（いつまでも走らない）" });
      }
      if (node.onRefresh !== undefined && (type === "list" || type === "scroll") && axisOf(node) === "horizontal") {
        issues.push({ path: `${path}/onRefresh`, message: `横の ${type} の onRefresh は走らない（引っ張って更新は縦だけ）` });
      }
      if (type === "list" && isObject(node.props) && isObject(node.props.reorder)) {
        for (const issue of reorderIssues(node, node.props, node.props.reorder)) issues.push({ path: `${path}/${issue.path}`, message: issue.message });
      }
      if (type === "progress" && isObject(node.props)) {
        const props = node.props;
        const shape = props.shape === undefined || props.shape === null ? "bar" : props.shape;
        const sizes: ReadonlyArray<[string, number]> = shape === "circle" ? [["width", RING_SIZE], ["height", RING_SIZE]] : shape === "bar" ? [["height", BAR_HEIGHT]] : [];
        for (const [key, drawn] of sizes) {
          const value = props[key];
          if (typeof value === "number" && value < drawn) {
            const what = shape === "circle" ? `円は ${RING_SIZE}×${RING_SIZE}` : `バーは高さ ${BAR_HEIGHT}`;
            issues.push({ path: `${path}/props/${key}`, message: `progress の${what} で描き、${key}: ${value} で小さくしても縮まない（枠からはみ出して隣と重なる）` });
          }
        }
      }
      if (type === "image" && isObject(node.props) && node.props.zoomable === true) {
        for (const event of ["onTap", "onLongPress"]) {
          if (node[event] !== undefined && node[event] !== null) issues.push({ path: `${path}/${event}`, message: `拡大できる（zoomable）image の ${event} は走らない（押す操作は拡大に使う）` });
        }
      }
    },
  });
  return issues;
}

/** 並べ替えられない・組み合わせの悪い `reorder`（path は list から）。 */
function reorderIssues(node: Readonly<Record<string, Json>>, props: Readonly<Record<string, Json>>, reorder: Readonly<Record<string, Json>>): PlacementIssue[] {
  if (axisOf(node) === "horizontal") return [{ path: "props/reorder", message: "横の list の reorder は効かない（指で並べ替えられるのは縦の list だけ）" }];
  if (typeof props.section === "string" && parseStatePath(props.section) !== null) return [{ path: "props/reorder", message: "見出しで区切る（section）list の reorder は効かない（区切らない list に書く）" }];
  const issues: PlacementIssue[] = [];
  const read = typeof props.items === "string" ? /^\$\{\s*state\.([^\s{}()[\]?:|&!=<>+*/%-]+)\s*\}$/.exec(props.items)?.[1] : undefined;
  const bind = reorder.bind;
  if (typeof bind === "string" && !bind.includes("${") && (Array.isArray(props.items) || (typeof props.items === "string" && !/\bstate\b/.test(props.items)) || (read !== undefined && read !== bind))) {
    issues.push({ path: "props/reorder/bind", message: `reorder の bind（${bind}）が items と別の配列で、行をつかめない（items に "\${state.${bind}}" を書く。data の値なら、先に setState で state に写す）` });
  }
  if (props.key === undefined || props.key === null) issues.push({ path: "props/reorder", message: "key の無い list を並べ替えると、行の状態（入力中の文字など）が項目に付いていかない（key に id などを書く）" });
  const template = node.template;
  if (isObject(template) && template.onLongPress !== undefined && template.onLongPress !== null) {
    issues.push({ path: "template/onLongPress", message: "並べ替えられる list の行の onLongPress は、長押しが並べ替えと重なる（どちらが走るか決まらない。別の操作にする）" });
  }
  return issues;
}

/** swipeActions が効かない所なら理由を、効く（か決められない）なら null を返す。 */
function swipeActionsPlace(document: Json, path: string): string | null {
  if (/^\/components\/[^/]+\/body$/.test(path)) return "部品の中身のルートに swipeActions は書けない（読まない。部品を使うノードに書く）";
  if (path.endsWith("/template")) {
    const parent = at(document, path.slice(0, -"/template".length));
    if (isObject(parent) && parent.type === "list") {
      const axis = axisOf(parent);
      if (axis !== "horizontal") return null;
      return "横の list の行の swipeActions は何もしない（効くのは縦の list の template のルートだけ）";
    }
    if (isObject(parent) && typeof parent.type === "string") return `${parent.type} の template の swipeActions は何もしない（効くのは縦の list の template のルートだけ）`;
    return null;
  }
  return "swipeActions は縦の list の template のルートでだけ効く（ここでは何もしない）";
}
