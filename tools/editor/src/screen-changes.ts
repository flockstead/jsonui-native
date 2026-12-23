// 公開の窓で「前の公開から何が変わったか」を、運営の人が読める短い文の並びにする。React に触れない。
// 画面の部品を書いてある順に並べ、前と後で同じ部品を最長の共通の並びで対にし、残りを「足した・消した・変えた」にする。

import { isObject, type Json } from "./json.ts";
import { placeLabel } from "./place-label.ts";
import { rootOf } from "./tree.ts";
import { screenTitle } from "./component-labels.ts";

/** 並べる文の上限（多いときは「ほか N か所」にまとめる）。 */
export const MAX_CHANGES = 8;
/** 比べる部品の数の上限（これを超える画面は、部品ごとには比べない）。 */
const MAX_PARTS = 1500;

/** 変わった所 1 つ。 */
export interface ScreenChange {
  kind: "added" | "removed" | "changed" | "title";
  /** 運営の人が読む文（「足した: 画像」「変えた: 文字「冬のセール」→ 文字「冬の大セール」」）。 */
  text: string;
}

interface Part {
  /** 部品の場所（JSON Pointer。呼び名を作るのに使う）。 */
  pointer: string;
  /** 部品の種類。 */
  type: string;
  /** 子を除いた部品の中身（同じ部品かを比べる）。 */
  own: string;
}

/**
 * 公開中の版 [before] と下書き [after] の違いを、運営の人が読める文の並びにする。同じなら空。
 * 部品が多すぎる画面は、部品ごとに比べずに「画面の中身が変わった」の 1 つにする。
 */
export function screenChanges(before: Json, after: Json): ScreenChange[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  const changes: ScreenChange[] = [];
  const titleBefore = screenTitle(before);
  const titleAfter = screenTitle(after);
  if (titleBefore !== titleAfter && titleAfter !== null) changes.push({ kind: "title", text: `画面の見出し: ${titleBefore === null ? "なし" : `「${titleBefore}」`} → 「${titleAfter}」` });
  const a = partsOf(before);
  const b = partsOf(after);
  if (a === null || b === null || a.length > MAX_PARTS || b.length > MAX_PARTS) return [...changes, { kind: "changed", text: "画面の中身が変わった" }];
  const pairs = commonPairs(a, b);
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as const]) {
    const removed = a.slice(i, pi);
    const added = b.slice(j, pj);
    // 同じ所で同じ種類の部品が消えて足されたら、「変えた」にまとめる。
    while (removed[0] !== undefined && added[0] !== undefined && removed[0].type === added[0].type) {
      const from = removed.shift() as Part;
      const to = added.shift() as Part;
      const fromLabel = placeLabel(before, from.pointer) ?? "部品";
      const toLabel = placeLabel(after, to.pointer) ?? "部品";
      changes.push({ kind: "changed", text: fromLabel === toLabel ? `変えた: ${toLabel}` : `変えた: ${fromLabel} → ${toLabel}` });
    }
    for (const part of removed) changes.push({ kind: "removed", text: `消した: ${placeLabel(before, part.pointer) ?? "部品"}` });
    for (const part of added) changes.push({ kind: "added", text: `足した: ${placeLabel(after, part.pointer) ?? "部品"}` });
    i = pi + 1;
    j = pj + 1;
  }
  // 部品は同じで、画面のほかの所（データの読み方・タップしたときの動きの名前など）だけが変わったとき。
  if (changes.length === 0) changes.push({ kind: "changed", text: "見た目に出ない所（読み込む中身・動きの設定など）が変わった" });
  return changes;
}

/** 文の並びを、上限までに縮める（超えた分は「ほか N か所」）。 */
export function shownChanges(changes: readonly ScreenChange[], max = MAX_CHANGES): string[] {
  if (changes.length <= max) return changes.map((c) => c.text);
  return [...changes.slice(0, max - 1).map((c) => c.text), `ほか ${changes.length - (max - 1)} か所`];
}

/** 画面の部品を、書いてある順に並べる（読めない画面は null）。 */
function partsOf(document: Json): Part[] | null {
  const found = rootOf(document);
  if (found === null) return null;
  const out: Part[] = [];
  walk(found.node, found.form === "document" ? "/body" : "", out, 0);
  return out;
}

function walk(node: Json, pointer: string, out: Part[], depth: number): void {
  if (depth > 64 || !isObject(node) || typeof node.type !== "string") return;
  const own: Record<string, Json> = {};
  for (const [key, value] of Object.entries(node)) if (key !== "children" && key !== "child" && key !== "template") own[key] = value;
  out.push({ pointer, type: node.type, own: JSON.stringify(own) });
  if (Array.isArray(node.children)) node.children.forEach((child, index) => walk(child, `${pointer}/children/${index}`, out, depth + 1));
  if (isObject(node.child)) walk(node.child, `${pointer}/child`, out, depth + 1);
  if (isObject(node.template)) walk(node.template, `${pointer}/template`, out, depth + 1);
}

/** 前と後で同じ部品の対（最長の共通の並び。位置の小さい順）。 */
function commonPairs(a: readonly Part[], b: readonly Part[]): Array<readonly [number, number]> {
  const n = a.length;
  const m = b.length;
  // 後ろから数えた共通の長さの表（n・m は MAX_PARTS まで）。平たい配列で持つ（行 x・列 y は x * (m + 1) + y）。
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  const at = (x: number, y: number): number => table[x * width + y] ?? 0;
  const same = (x: number, y: number): boolean => a[x]?.type === b[y]?.type && a[x]?.own === b[y]?.own;
  for (let x = n - 1; x >= 0; x--) {
    for (let y = m - 1; y >= 0; y--) table[x * width + y] = same(x, y) ? at(x + 1, y + 1) + 1 : Math.max(at(x + 1, y), at(x, y + 1));
  }
  const pairs: Array<readonly [number, number]> = [];
  let x = 0;
  let y = 0;
  while (x < n && y < m) {
    if (same(x, y)) {
      pairs.push([x, y]);
      x++;
      y++;
    } else if (at(x + 1, y) >= at(x, y + 1)) x++;
    else y++;
  }
  return pairs;
}
