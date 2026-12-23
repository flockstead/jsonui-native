// 配信の部品の束（仕様 1.6 節、#757）をエディタの見本の描画に渡す。React に触らない。
// エディタは画面がどの束を使うかを知らない（どの束を読むかはアプリのコードが決める）ので、配信にある束の部品をまとめて 1 つの表にする。

import { isObject, type Json, type JsonObject } from "./json.ts";

/** 読んだ束 1 つ（名前と、下書きか公開中の中身）。 */
export interface LoadedLibrary {
  name: string;
  document: Json;
}

/**
 * 束の部品を 1 つの表（部品の名前 → 定義）にまとめる。束は名前の順に見て、同じ部品の名前が 2 つの束にあれば先の束のものを使い、
 * 後の束の名前を `duplicates` に返す（エディタが知らせる）。`components` がオブジェクトでない束は飛ばす。
 * `owners` は表に入れた部品ごとの束の名前（右の欄で「束「shop」の部品」と出し、中身を直す先を決める）。
 */
export function mergeLibraries(libraries: readonly LoadedLibrary[]): { table: JsonObject; owners: Map<string, string>; duplicates: string[] } {
  const table: JsonObject = {};
  const owner = new Map<string, string>();
  const duplicates: string[] = [];
  for (const library of [...libraries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const components = isObject(library.document) && isObject(library.document.components) ? library.document.components : null;
    if (components === null) continue;
    for (const [name, definition] of Object.entries(components)) {
      const first = owner.get(name);
      if (first !== undefined) {
        duplicates.push(`${name}（${first}・${library.name}）`);
        continue;
      }
      owner.set(name, library.name);
      table[name] = definition;
    }
  }
  return { table, owners: owner, duplicates };
}
