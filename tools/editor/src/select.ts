// キャンバスで部品をタップしたとき・キーで動かしたときに、どの部品を選ぶか（Figma の選び方にならう）。
// - 押す: 今いる深さ（選んでいる部品の親。何も選んでいなければ画面のすぐ下）で、押した所を含む部品を選ぶ。
//   画面のすぐ下から選ぶときは、ただ 1 つの子として画面いっぱいを包むだけの部品（読み込み・スクロール・縦に並べるの重なり）は
//   飛ばして、その中の区切りを選ぶ（包みを選んでも画面全体が選ばれるだけで、押した物に届かない）。押した所が ◆ コンポーネントの
//   中なら、いちばん外側のコンポーネント（バナー・商品の段など）を選ぶ。縦のスクロール・一覧は、上の帯や下のボタンと並んでいても飛ばす
// - ダブルクリック・Enter: 選んでいる部品の 1 つ内側へ入る
// - ⌘・Ctrl を押しながら押す: いちばん内側の部品を選ぶ
// - Shift+Enter: 親へ出る。Tab・Shift+Tab: 同じ親の中の次・前へ
// React に触れない（Node のテストで確かめる）。

import { isObject, type Json } from "./json.ts";
import { nodeAt, samePath, treeRows, type Path } from "./tree.ts";

export type ClickKind = "click" | "enter" | "deep";

/** 画面いっぱいを包むだけになりうる部品（タップしたときに飛ばしてよい）。 */
const WRAPPERS: ReadonlySet<string> = new Set(["async", "scroll", "list", "column", "row", "stack"]);

/** 一覧がくり返すひな形の置き場所（中の 1 つを押しても、一覧を選ぶ）。 */
const REPEATED: ReadonlySet<string> = new Set(["template", "sectionHeader"]);

function sameStep(a: Path[number] | undefined, b: Path[number] | undefined): boolean {
  return a !== undefined && b !== undefined && a.slot === b.slot && a.index === b.index;
}

/** 押した部品（いちばん内側）のパスから、選ぶ部品のパス。root（画面の木）を渡すと、画面のすぐ下の包みを飛ばす。 */
export function clickTarget(clicked: Path, selected: Path | null, kind: ClickKind, root: Json | null = null): Path {
  if (kind === "deep" || clicked.length === 0) return clicked;
  if (kind === "enter" && selected !== null && clicked.length > selected.length && selected.every((step, i) => sameStep(step, clicked[i]))) {
    return clicked.slice(0, selected.length + 1);
  }
  // 今いる深さ: 選んでいる部品の親。押した所がその外なら、共通の祖先の深さまで戻る。
  const context = selected === null ? [] : selected.slice(0, -1);
  let depth = 0;
  while (depth < context.length && depth < clicked.length - 1 && sameStep(context[depth], clicked[depth])) depth++;
  if (root !== null) {
    const rows = treeRows(root);
    // 同じ親・同じ置き場所の部品の数（読み込みの content と loading・error のように、置き場所が違えば同時には出ない）。
    const siblings = (path: Path) => {
      const parent = path.slice(0, -1);
      const slot = path[path.length - 1]?.slot;
      return rows.filter((r) => r.path.length === path.length && r.path[r.path.length - 1]?.slot === slot && parent.every((step, i) => sameStep(step, r.path[i]))).length;
    };
    const key = (path: Path) => JSON.stringify(path);
    const types = new Map(rows.map((r) => [key(r.path), r.type]));
    // 押した所が ◆ コンポーネント（バナー・商品の段など、運営の人が置いて直す単位）の中なら、いちばん外側のコンポーネントを選ぶ。
    for (let d = 0; depth === 0 && d < clicked.length; d++) {
      if (types.get(key(clicked.slice(0, d + 1)))?.startsWith("@component/") === true) return clicked.slice(0, d + 1);
    }
    // 画面のすぐ下から、置き場所の中のただ 1 つの子（親と同じ広さの包み）である間は 1 つ内側へ入る。
    // 飛ばすのは並べる・包む部品だけ（一覧の行・区切りの見出しのひな形の中へは入らない）。包みそのもの（画面いっぱいの一覧など）を
    // 選んでいるときも同じ（一覧の行を押した後に、一覧の下に置いた欄を押せるように）。
    const wrapper = (path: Path) => WRAPPERS.has(types.get(key(path)) ?? "") && !REPEATED.has(clicked[path.length]?.slot ?? "");
    // 縦のスクロール・一覧は、上の帯や下のボタンと並んでいても画面の中身を入れる包みなので、押した中の部品を選ぶ。
    const pane = (path: Path) => {
      const node = nodeAt(root, path);
      return (node?.type === "scroll" || node?.type === "list") && !(isObject(node.props) && node.props.axis === "horizontal");
    };
    let skipped = 0;
    for (; skipped < clicked.length - 1; skipped++) {
      const path = clicked.slice(0, skipped + 1);
      if (!wrapper(path) || (siblings(path) !== 1 && !pane(path))) break;
    }
    depth = Math.max(depth, skipped);
  }
  return clicked.slice(0, depth + 1);
}

/** つかむ部品: 選んでいる部品（一緒に選んだ [others] も）の上をつかんだら、それごと（中の部品を押しても）。ほかは押したときに選ばれる部品。 */
export function dragTarget(clicked: Path, selected: Path | null, kind: "click" | "deep", root: Json | null = null, others: readonly Path[] = []): Path {
  const held = [selected, ...others].find((path) => path !== null && path.length > 0 && path.every((step, i) => sameStep(step, clicked[i])));
  if (kind === "click" && held !== undefined && held !== null) return held;
  return clickTarget(clicked, selected, kind, root);
}

/** 部品のすぐ内側の最初の部品（無ければ null）。 */
export function firstChild(root: Json, path: Path): Path | null {
  const row = treeRows(root).find((r) => r.path.length === path.length + 1 && path.every((step, i) => sameStep(step, r.path[i])));
  return row === undefined ? null : row.path;
}

/** 同じ親の中の次（delta 1）・前（-1）の部品。端では反対の端へ回る。親が無い（根）・兄弟が無ければ null。 */
export function sibling(root: Json, path: Path, delta: 1 | -1): Path | null {
  if (path.length === 0) return null;
  const parent = path.slice(0, -1);
  const siblings = treeRows(root)
    .filter((r) => r.path.length === path.length && parent.every((step, i) => sameStep(step, r.path[i])))
    .map((r) => r.path);
  const at = siblings.findIndex((p) => samePath(p, path));
  if (at < 0 || siblings.length < 2) return null;
  return siblings[(at + delta + siblings.length) % siblings.length] ?? null;
}
