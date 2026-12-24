// 公開の前の検査のうち、スクロールの入れ子と組み合わせで決まる「書いても効かない」キーを見つける純粋な関数。
//
// 仕様が「書いても今までどおり・報告もしない」と決めている所で、両 OS とも黙って読み飛ばす。
// - `sticky`・`scrollEffect`: 効くのは自分でスクロールする縦の `scroll` のすぐ中の子だけ（1 節の表・13.9 節）。
//   `column` の子・`list` の行・横の `scroll` の子・同じ向きの `scroll` の中でスクロールしない `scroll` の子では何もしない。
//   `scrollEffect` は `sticky` を書いた子（値が偽でも）では効かない。
// - 同じ向き（縦）の `scroll` の中に、高さを書いたノードを挟まずに置いた縦の `scroll`・`list`・`grid` は
//   大きさの上限が無く自分でスクロールしないので、
//   `scrollState`・`onRefresh`・`anchor`・`reorder`・`stickyInset` が効かない（14.1 節・13.8 節。外の `scroll` に書く）。
// - 横の `scroll` の `stickyInset`（13.9 節。縦の `scroll` だけ）。
// - `sheet` でない `navigate` の `detents`（読まない。報告もしない）。
// - `panel` の `appear`（1 節の表）・`transition`（13 節の panel。置いた場所では効かない）。
// - `wrap` が真でない `row` の `lineSpacing`・`minColumnWidth`・`lineAlignment` と、`minColumnWidth` と一緒の `lineAlignment`
//   （13 節。読むが効かない）。
// - 縦の `scroll` の中で `height` を数で決めず `aspectRatio` でも決めない `pager`（14.3 節。大きさが決まらず、置いたときの描き方は決めない。
//   Android ではページが高さ 0 で出ない）。高さを書いた祖先の中・`list` の行の中・横の `scroll` の中は見ない。
//
// どこに置かれるか分からない所（部品の中身のルート、`list`・`pager` の行や `panel` の中身から下の入れ子）と、
// 式で書いた `axis`・`wrap`・`presentation` は決められないので見ない。React に触れない。

import { isObject, type Json } from "./json.ts";
import { NODE_SLOTS, walkDocument } from "./release-types.ts";
import { repeatsTemplate } from "./tree.ts";

export interface ScrollPlaceIssue {
  path: string;
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

/**
 * いちばん近いスクロールする祖先の様子。
 * - none: 祖先にスクロールするものが無い（画面のルートから column などだけ）
 * - self: 自分でスクロールする縦の scroll
 * - nested: 同じ向きの scroll の中でスクロールしない縦の scroll
 * - unknown: 決められない（横の並び・list・pager の中、部品の中身など）
 */
type Scrolling = "none" | "self" | "nested" | "unknown";

/** 親から見た子の置き場所。sticky・scrollEffect の判定に使う。 */
type Parent =
  | { kind: "scroll"; scrolling: Scrolling }
  | { kind: "other"; type: string }
  | { kind: "unknown" };

/** 縦の大きさを決めうる props（書いてあれば、外の scroll の中でも上限がありうる）。 */
const HEIGHT_KEYS = ["height", "maxHeight", "aspectRatio"];

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** props.axis の値（書いていなければ vertical、式・読めない値なら null）。 */
function axisOf(node: Readonly<Record<string, Json>>): string | null {
  const axis = isObject(node.props) ? node.props.axis : undefined;
  if (axis === undefined || axis === null) return "vertical";
  if (typeof axis !== "string" || axis.includes("${")) return null;
  return axis;
}

/** 長さが数で決まっているか（数・@space/ などのトークン・式は決まっているとみなす。fill・fit・書いていないは決まらない）。 */
function isFixedLength(value: Json | undefined): boolean {
  if (typeof value === "number") return true;
  if (typeof value !== "string") return false;
  return value.startsWith("@") || value.includes("${");
}

/** 書いていないか（null も同じ）。 */
const isUnset = (value: Json | undefined): boolean => value === undefined || value === null;

/** sticky の値が偽と決まっているか（null・false・書いていない）。 */
const isOff = (value: Json | undefined): boolean => value === undefined || value === null || value === false;

/** 縦の scroll が自分でスクロールするか（祖先の様子から）。 */
function scrollingOf(outer: Scrolling): Scrolling {
  if (outer === "self" || outer === "nested") return "nested";
  if (outer === "none") return "self";
  return "unknown";
}

/** 画面ドキュメント（か骨格・部品の束）の中の、スクロールの入れ子と組み合わせで効かないキーを返す。 */
export function checkScrollPlaces(document: Json): ScrollPlaceIssue[] {
  const issues: ScrollPlaceIssue[] = [];
  const push = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  const visit = (node: Json, path: string, outer: Scrolling, parent: Parent, depth: number): void => {
    if (depth > MAX_DEPTH || !isObject(node) || typeof node.type !== "string") return;
    const type = node.type;
    const props = isObject(node.props) ? node.props : {};
    // 縦の scroll の中の pager は、height を数で決めるか、height を書かずに aspectRatio で決める（14.3 節）。
    if (type === "pager" && (outer === "self" || outer === "nested") && !isFixedLength(props.height) && !(isUnset(props.height) && !isUnset(props.aspectRatio))) {
      push(`${path}/props/height`, "縦の scroll の中の pager は height を数で決めるか aspectRatio で決める（決めないと大きさが決まらず、ページが出ないことがある。14.3 節）");
    }
    // 高さを書いたノードの中は、外の scroll の中でも大きさの上限があり、自分でスクロールしうる（13 節の scroll）。
    if ((outer === "self" || outer === "nested") && HEIGHT_KEYS.some((key) => props[key] !== undefined && props[key] !== null)) outer = "unknown";

    // sticky・scrollEffect は親で決まる。
    const sticky = node.sticky;
    const effect = node.scrollEffect;
    for (const [key, value] of [["sticky", sticky], ["scrollEffect", effect]] as const) {
      if (isOff(value)) continue;
      const why = placeOfScrollChild(parent);
      if (why !== null) push(`${path}/${key}`, `${key} は${why}`);
    }
    // sticky を書いた子は、値が偽でも scrollEffect を効かせない（13.9 節）。
    if (!isOff(effect) && sticky !== undefined && sticky !== null && parent.kind === "scroll" && parent.scrolling === "self") {
      push(`${path}/scrollEffect`, "sticky を書いた子の scrollEffect は効かない（貼り付く子は動かさない）");
    }

    // 自分のスクロール。
    const axis = type === "scroll" || type === "list" ? axisOf(node) : type === "grid" ? "vertical" : null;
    let mine: Scrolling = outer;
    if ((type === "scroll" || type === "list" || type === "grid") && axis === "vertical") {
      mine = scrollingOf(outer);
      if (mine === "nested") {
        const where = `同じ向きの scroll の中の ${type} は自分でスクロールしないので`;
        if (props.scrollState !== undefined && props.scrollState !== null) push(`${path}/props/scrollState`, `${where} scrollState は書かれない（外の scroll に書く）`);
        if (node.onRefresh !== undefined && node.onRefresh !== null) push(`${path}/onRefresh`, `${where} onRefresh は走らない（引っ張れない。外の scroll に書く）`);
        if (type === "list" && props.anchor !== undefined && props.anchor !== null) push(`${path}/props/anchor`, `${where} anchor は効かない（上から並べる）`);
        if (type === "list" && !isUnset(props.reorder)) push(`${path}/props/reorder`, `${where} reorder は効かない（行をつかめない。list に高さを書くか、画面の主の list にする）`);
        if (type === "scroll" && props.stickyInset !== undefined && props.stickyInset !== null) push(`${path}/props/stickyInset`, `${where} stickyInset は効かない（外の scroll に書く）`);
      }
    }
    if (type === "scroll" && axis === "horizontal" && props.stickyInset !== undefined && props.stickyInset !== null) {
      push(`${path}/props/stickyInset`, "横の scroll の stickyInset は効かない（縦の scroll だけ）");
    }
    if (type === "panel") {
      for (const key of ["appear", "transition"]) {
        if (node[key] !== undefined && node[key] !== null) push(`${path}/${key}`, `panel の ${key} は効かない（panel は置いた場所に描かない）`);
      }
    }
    if (type === "row" && (isUnset(props.wrap) || props.wrap === false)) {
      if (!isUnset(props.lineSpacing)) push(`${path}/props/lineSpacing`, "wrap が真でない row の lineSpacing は効かない（折り返さないので行の間が無い）");
      for (const key of ["minColumnWidth", "lineAlignment"]) {
        if (!isUnset(props[key])) push(`${path}/props/${key}`, `wrap が真でない row の ${key} は効かない（wrap: true と一緒に書く）`);
      }
    } else if (type === "row" && !isUnset(props.minColumnWidth) && !isUnset(props.lineAlignment)) {
      push(`${path}/props/lineAlignment`, "minColumnWidth のある row の lineAlignment は効かない（同じ幅の列が行を埋める）");
    }

    // 子へ。
    let childOuter: Scrolling;
    let childParent: Parent;
    if (type === "scroll" && axis === "vertical") {
      // 子孫の縦の並びは、この scroll がどこにあっても同じ向きの scroll の中（自分がスクロールするかは決まらなくてよい）。
      childOuter = mine === "unknown" ? "self" : mine;
      childParent = { kind: "scroll", scrolling: mine };
    } else if (type === "scroll" && axis === "horizontal") {
      childOuter = "unknown";
      childParent = { kind: "other", type: "横の scroll" };
    } else if (type === "scroll") {
      childOuter = "unknown";
      childParent = { kind: "unknown" };
    } else if (type === "panel" || type.startsWith("@component/")) {
      // panel の中身は窓に重ねて描く。部品を使うノードの子は無い。
      childOuter = "unknown";
      childParent = { kind: "other", type };
    } else {
      childOuter = outer;
      childParent = { kind: "other", type };
    }
    if (Array.isArray(node.children)) node.children.forEach((child, i) => visit(child, `${path}/children/${i}`, childOuter, childParent, depth + 2));
    for (const slot of NODE_SLOTS) {
      if (node[slot] === undefined || node[slot] === null) continue;
      // template を繰り返す row・column は、children と同じ所に並べる（仕様 13 節）。
      if (slot === "template" && repeatsTemplate(node)) {
        visit(node[slot] as Json, `${path}/template`, childOuter, childParent, depth + 1);
        continue;
      }
      // list・grid・pager などの行・見出し。並びの中の入れ子は決めない。
      visit(node[slot] as Json, `${path}/${pointerKey(slot)}`, "unknown", { kind: "other", type: `${type} の ${slot}` }, depth + 1);
    }
  };

  if (!isObject(document)) return issues;
  if (document.body === undefined && typeof document.type === "string") visit(document, "", "none", { kind: "other", type: "画面のルート" }, 0);
  else visit(document.body as Json, "/body", "none", { kind: "other", type: "画面のルート" }, 1);
  if (isObject(document.components)) {
    for (const [name, def] of Object.entries(document.components)) {
      // 部品の中身のルートの sticky などはライブラリが報告する。中身はどこに置かれるか分からない。
      if (isObject(def)) visit(def.body as Json, `/components/${pointerKey(name)}/body`, "unknown", { kind: "unknown" }, 3);
    }
  }

  // sheet でない navigate の detents。
  walkDocument(document, {
    action: (action, path) => {
      if (action.type !== "navigate") return;
      const presentation = action.presentation;
      if (typeof presentation === "string" && presentation.includes("${")) return;
      const how = typeof presentation === "string" ? presentation : "push";
      // sheet・root の transition（標準でないもの）。シートは下から出る動きそのもの、root は履歴を入れ替える。
      const transition = action.transition;
      if ((how === "sheet" || how === "root") && typeof transition === "string" && transition !== "standard") {
        push(`${path}/transition`, `navigate（${how}）の transition は読まない（push か modal で使う）`);
      }
      const detents = action.detents;
      if (!Array.isArray(detents) || detents.length === 0) return;
      if (how === "sheet") return;
      push(`${path}/detents`, `sheet でない navigate（${how}）の detents は読まない（presentation を sheet にする）`);
    },
  });
  return issues;
}

/** sticky・scrollEffect を書いた子の親から、効かない理由（効く・決められないなら null）。 */
function placeOfScrollChild(parent: Parent): string | null {
  if (parent.kind === "unknown") return null;
  if (parent.kind === "scroll") {
    if (parent.scrolling === "nested") return "同じ向きの scroll の中でスクロールしない scroll の子では効かない（外の scroll のすぐ中に置く）";
    return null;
  }
  return `自分でスクロールする縦の scroll のすぐ中の子だけに効く（${parent.type} の中では何もしない）`;
}
