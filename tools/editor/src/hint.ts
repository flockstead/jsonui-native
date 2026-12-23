// 下の道具の帯に出す一言（選んでいるものから決める。React に触れない）。

import { isAppComponent } from "./catalog.ts";
import { nodeAt } from "./tree.ts";
import { screenRoot, type Docs, type Selection } from "./workspace.ts";

/** 下の道具の帯に出す、選んでいるものに応じた次にできることの一言。 */
export function hintFor(selection: Selection, docs: Docs): string | null {
  if (selection === null) return "画面か部品を押して選ぶ。下の部品は、画面の枠へドラッグして置ける";
  if (selection.kind === "part" && (selection.others ?? []).length > 0) return "Shift+A で並べる枠にまとめる（縦に並んだ中なら横に）";
  if (selection.kind === "edge") return "矢印の先の丸を別の画面へ引っ張ると、行き先を付け替えられる（右の欄で選んでもよい）";
  if (selection.kind === "screen") return "下の部品を押すと、この画面の最後に足す";
  const found = screenRoot(docs, selection.screen);
  const node = found === null ? null : nodeAt(found.node, selection.path);
  if (node !== null && (node.type === "button" || isAppComponent(node.type))) return "右の ＋ を行き先の画面へドラッグすると、タップしたときにその画面へ移る";
  return "Shift を押しながらほかの部品も押すと、まとめて並べられる（Shift+A）";
}
