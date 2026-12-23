// 公開の前の検査のうち、画面のテストから指せない id を見つける純粋な関数（#1184）。React・D1 に触れない。
//
// 画面のテスト（docs/spec/screen-tests.md の「ノードの指し方」）は、ノードを id で指し、同じ id が 2 つ以上ある（本文とバーを
// またいでも）ものは指せない。部品の中のノードは、囲む部品を使うノードの id を外側から `/` でつないだ名前（`"card-a/fav"`）でも
// 引ける。ここでは、そのままの id もつないだ名前も重なって、どの名前でも指せないノードを知らせる。テストを書こうとして初めて
// 気づくと、画面を直して公開し直すことになるため、公開の前に出す。
//
// 部品は画面の components と部品の束（library）から展開する（画面のテストの実行器と同じ screen-doc.ts）。部品の中のノードは、
// 画面の JSON に場所が無いので、いちばん外の部品を使うノードの場所で知らせる。読めない画面は見ない（ほかの検査が知らせる）。

import type { Json } from "./json.ts";
import { parseScreenDocument, type ScreenNode } from "./screen-doc.ts";

export interface IdIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "id";
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる。実行器の NodeIndex と同じ桁）。 */
const MAX_DEPTH = 512;

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

interface Named {
  id: string;
  /** 引ける名前（そのままの id と、部品の中ならつないだ名前）。 */
  names: string[];
  /** 知らせる場所。部品の中なら、いちばん外の部品を使うノードの場所。 */
  path: string;
  /** 部品の中のノードか（部品を使うノード自身は含まない）。 */
  inComponent: boolean;
}

/** document の中で、画面のテストからどの名前でも指せないノードを知らせる。library は部品の束（`{ components }`）。 */
export function checkIds(document: Json, library: Json | null = null): IdIssue[] {
  let parsed;
  try {
    parsed = parseScreenDocument(document, library);
  } catch {
    return [];
  }
  const nodes: Named[] = [];
  const count = new Map<string, number>();
  const add = (name: string) => count.set(name, (count.get(name) ?? 0) + 1);
  const bodyPath = Object.hasOwn(document as object, "body") ? "/body" : "";
  // raw は画面の JSON の場所。部品の中に入ったら null にして、外の部品を使うノードの場所 at を使い続ける。
  const visit = (node: ScreenNode, raw: string | null, at: string, owners: string[], inComponent: boolean, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    const here = raw ?? at;
    if (node.id !== null) {
      const names = owners.length > 0 ? [node.id, [...owners, node.id].join("/")] : [node.id];
      for (const name of names) add(name);
      nodes.push({ id: node.id, names, path: here, inComponent });
    }
    const isUse = node.componentArgs !== null;
    const inner = isUse && node.id !== null ? [...owners, node.id] : owners;
    const childRaw = (suffix: string) => (isUse || raw === null ? null : `${raw}${suffix}`);
    const childInComponent = inComponent || isUse;
    node.children.forEach((child, i) => visit(child, childRaw(`/children/${i}`), here, inner, childInComponent, depth + 1));
    for (const [key, slot] of node.slots) visit(slot, childRaw(`/${pointerKey(key)}`), here, inner, childInComponent, depth + 1);
  };
  visit(parsed.body, bodyPath, bodyPath, [], false, 0);
  for (const action of parsed.navigation?.actions ?? []) add(action.id);
  if (parsed.navigation?.search) add("navigation.search");

  const issues: IdIssue[] = [];
  const reported = new Set<string>();
  for (const node of nodes) {
    if (node.names.some((name) => count.get(name) === 1)) continue;
    const once = `${node.path}\u0000${node.id}`;
    if (reported.has(once)) continue;
    reported.add(once);
    const n = count.get(node.id) ?? 0;
    const message = node.inComponent
      ? `部品の中の id ${node.id} が画面に ${n} 個あり、画面のテストから指せない（部品を使う側に重ならない id を付けると「使う側の id/${node.id}」で指せる）`
      : `id ${node.id} が画面に ${n} 個あり（バーのボタンも数える）、画面のテストから指せない`;
    issues.push({ path: node.path, kind: "id", message });
  }
  return issues;
}
