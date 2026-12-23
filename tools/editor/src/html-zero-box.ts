// 大きさ 0 の absolute の入れ物を、中の absolute の子の範囲に広げる前処理（純粋な関数。DOM に触らない）。
// 候補の語を縦に送る検索欄のように、ul を absolute・大きさ 0 にして中の li も absolute で並べる形では、取り込みが ul を幅 0 の層にし、
// 中の語が 1 字ずつ縦に折れていた。CSS では子は入れ物の大きさに縛られず、自分の大きさで描かれる。
// 流れの中の高さ 0 の枠（写真の上に浮かせたヘッダー：sticky で高さ 0、中身は下へはみ出す）も、中身が次の兄弟に重なって描かれるので、
// 中身の範囲の absolute の層にする（取り込みは枠を中身の高さに伸ばし、写真を下へ押していた）。
import type { SnapshotBox } from "./html-snapshot-types.ts";

const MAX_DEPTH = 512;

const positioned = (box: SnapshotBox): boolean => box.style.position === "absolute" || box.style.position === "fixed";
const shown = (box: SnapshotBox): boolean => box.style.display !== "none" && box.style.visibility !== "hidden" && box.width > 0 && box.height > 0;
const cuts = (value: string | undefined): boolean => value !== undefined && value !== "visible";

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  const children = box.children.map((child) => {
    const next = visit(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  const lifted = overlayZeroFlows(children);
  if (lifted !== children) changed = true;
  const out = changed ? { ...box, children: lifted } : box;
  // 大きさ 0 で、はみ出しを切り取らない absolute の入れ物の、子がみな absolute・fixed なら、見えている子の範囲を入れ物の大きさにする。
  if (box.style.position !== "absolute" || (box.width > 0 && box.height > 0) || cuts(box.style["overflow-x"]) || cuts(box.style["overflow-y"])) return out;
  if (!children.every(positioned)) return out;
  const kids = children.filter(shown);
  if (kids.length === 0) return out;
  const x = Math.min(...kids.map((k) => k.x));
  const y = Math.min(...kids.map((k) => k.y));
  const width = Math.max(...kids.map((k) => k.x + k.width)) - x;
  const height = Math.max(...kids.map((k) => k.y + k.height)) - y;
  return { ...out, x, y, width, height };
}

/** 流れの中で場所を取る（absolute・fixed でない）か。 */
const inFlow = (box: SnapshotBox): boolean => !positioned(box) && box.style.display !== "none" && box.style.display !== "contents";

/**
 * 流れの中の高さ 0 の枠で、中身が下へはみ出して次の兄弟（同じ高さから始まる）に重なるものを、中身の範囲の absolute の層にする。
 * 高さ 0 の枠は自分の地の色を描かないので、地の色・地の画像も外す。
 */
function overlayZeroFlows(children: SnapshotBox[]): SnapshotBox[] {
  let out = children;
  children.forEach((child, i) => {
    if (!inFlow(child) || child.height > 0.5 || child.width <= 0 || cuts(child.style["overflow-x"]) || cuts(child.style["overflow-y"])) return;
    if (child.style.visibility === "hidden") return;
    const kids = child.children.filter(shown);
    // absolute の子だけなら、今までどおりその子を重ねる（入れ物ごと層にすると、層の中の層になって位置がずれる）。
    if (kids.length === 0 || !kids.every(inFlow)) return;
    // 横に並ぶ子があれば、float で並べた枠（高さに float を数えない）かもしれないので触らない（float は読み取りに無い）。
    if (kids.some((a, j) => kids.some((b, k) => k > j && a.y < b.y + b.height && b.y < a.y + a.height))) return;
    const top = Math.min(...kids.map((k) => k.y));
    const bottom = Math.max(...kids.map((k) => k.y + k.height));
    // 中身は枠の位置から下へはみ出す（上へずらした中身や、ずっと下に置いた中身は別の形）。
    if (top < child.y - 1 || top > child.y + 1 || bottom - child.y < 8) return;
    const next = children.slice(i + 1).find((c) => inFlow(c) && shown(c));
    if (next === undefined || Math.abs(next.y - child.y) > 1 || next.y + next.height < bottom) return;
    const style = { ...child.style, position: "absolute" };
    delete style["background-color"];
    delete style["background-image"];
    if (out === children) out = [...children];
    out[i] = { ...child, height: bottom - child.y, style };
  });
  return out;
}

/** 大きさ 0 の absolute の入れ物を、中の absolute の子の範囲に広げた木を返す（変わらなければ同じ箱）。 */
export function growZeroBoxes(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
