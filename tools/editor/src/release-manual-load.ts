// 公開の前の検査のうち、`load: "manual"` のデータソースを読み始める `reload` が無いものを見つける純粋な関数。
//
// `manual` のデータソースは画面が出ても読まず（仕様 11 節の `start`）、`reloadOn` の変化・`refreshInterval` も `idle` の間は
// 読まない。読み始めるのは `reload` アクションだけなので、画面（と部品の束）のどこにもその名前の `reload` が無いと、
// いつまでも `idle` のまま（読み込み中・失敗・成功のどれも出ない）。両 OS とも報告しない。
// 式で書いた名前の `reload` があれば、どれを読むか決められないので見ない。React に触れない。

import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface ManualLoadIssue {
  path: string;
  message: string;
}

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 文書の中の reload の source を集める。式の名前があれば dynamic を真にする。 */
function reloads(document: Json, names: Set<string>): boolean {
  let dynamic = false;
  walkDocument(document, {
    action: (action) => {
      if (action.type !== "reload") return;
      const source = action.source;
      if (typeof source !== "string") return;
      if (source.includes("${")) dynamic = true;
      else names.add(source);
    },
  });
  return dynamic;
}

/** 画面ドキュメントの中の、reload する所の無い manual のデータソースを返す。 */
export function checkManualLoad(document: Json, library: Json | null = null): ManualLoadIssue[] {
  if (!isObject(document)) return [];
  const names = new Set<string>();
  if (reloads(document, names)) return [];
  if (library !== null && reloads(library, names)) return [];
  const issues: ManualLoadIssue[] = [];
  const look = (data: Json | undefined, at: string): void => {
    if (!isObject(data)) return;
    for (const [name, source] of Object.entries(data)) {
      if (!isObject(source) || source.load !== "manual" || names.has(name)) continue;
      issues.push({
        path: `${at}/${pointerKey(name)}/load`,
        message: `load が manual のデータソース ${name} を読み始める reload が画面に無い（いつまでも読まない）`,
      });
    }
  };
  look(document.data, "/data");
  walkDocument(document, {
    node: (node, path) => {
      if (path !== "" && isObject(node.data)) look(node.data, `${path}/data`);
    },
  });
  return issues;
}
