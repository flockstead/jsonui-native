// 横に並べた札をタブの板と読まない前処理。純粋な関数（DOM に触らない）。
// カルーセルの部品（slick・splide）は、ページ送りの点を role="tablist" の role="tab"、札を aria-controls で指す role="tabpanel" にする。
// 読み取りはそれをタブ（#786）と読むので、取り込みが札ごとに「選ばれたタブのときだけ出す」条件を付け、横に送る帯の札が 1 枚を残して消えていた。
// 本当のタブの板は、選ばれていない板を出して読むと同じ場所に縦に積まれる。横に重ならずに同じ高さで並ぶ板は、帯の札なのでタブの印を外す。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 位置の比べの許し（px）。 */
const SLACK = 1.5;
/** 木をたどる深さの上限（深すぎる木で止まらないように）。 */
const MAX_DEPTH = 512;

/** 組の板が、横に重ならずに同じ高さで並んでいるか（帯の札）。 */
export function sideBySide(panels: ReadonlyArray<Pick<SnapshotBox, "x" | "y" | "width">>): boolean {
  if (panels.length < 2) return false;
  const sorted = [...panels].sort((a, b) => a.x - b.x);
  return sorted.every((p, i) => i === 0 || (p.x >= sorted[i - 1]!.x + sorted[i - 1]!.width - SLACK && Math.abs(p.y - sorted[0]!.y) <= SLACK));
}

/** 帯の札をタブの板と読んだ組から、タブと板の印を外した木（変わらなければ同じオブジェクト）。 */
export function untabStrips(root: SnapshotBox): SnapshotBox {
  const groups = new Map<number, SnapshotBox[]>();
  const collect = (box: SnapshotBox, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (box.panel !== undefined) groups.set(box.panel.group, [...(groups.get(box.panel.group) ?? []), box]);
    for (const child of box.children) collect(child, depth + 1);
  };
  collect(root, 0);
  const strips = new Set([...groups].filter(([, panels]) => sideBySide(panels)).map(([group]) => group));
  if (strips.size === 0) return root;
  const visit = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH) return box;
    let changed = false;
    const children = box.children.map((c) => {
      const next = visit(c, depth + 1);
      if (next !== c) changed = true;
      return next;
    });
    const dropTab = box.tab !== undefined && strips.has(box.tab.group);
    const dropPanel = box.panel !== undefined && strips.has(box.panel.group);
    if (!changed && !dropTab && !dropPanel) return box;
    const out: SnapshotBox = { ...box, children };
    if (dropTab) delete out.tab;
    if (dropPanel) delete out.panel;
    return out;
  };
  return visit(root, 0);
}
