// 公開の前の検査（#881 の 3）：データソースを読む画面・一覧の、読み込み中・失敗・空のときの表示の書き忘れを見つける純粋な関数。
// React・D1 に触れない。release-check.ts の checkRelease が画面ごとに呼ぶ。
//
// 今見るもの（どちらも知らせるだけ。既定の表示で足りることもある）:
// - 読み込み中・失敗の表示が無い: 画面がデータソース `x` を読むのに、`source: "x"` の `async` も、`data.x.status`・`data.x.error`
//   を読む式も無い。取得の間は `initial`（無ければ null）のまま描かれ、失敗しても画面は何も変わらない（11 節・`async` の節）。
// - 空のときの表示が無い: 自分でスクロールする縦の `list`・`grid`（縦の `scroll`・`list`・`grid` の中に無いもの＝画面の主な並び）の
//   `items` がデータソースを読むのに、`empty` が無い（0 件で画面が空になる）。横の並び・ページの中の区切りの並びは見ない
//   （色・サイズの選択肢、おすすめの帯など、0 件になりにくく、隠すなら visible で書くもの）。
//
// 式の中の `data.x.status` は文字の並びで探す（`data['x'].status` のような書き方は見ない＝書いていないとみなして知らせる）。

import { isObject, type Json } from "./json.ts";
import { scopeReads, segments } from "./sample.ts";

export interface StateIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "loading" | "empty";
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 文字の値の `${}` の中の式が読むデータソースの名前。 */
function dataReads(value: string): string[] {
  if (!value.includes("${")) return [];
  const out: string[] = [];
  for (const part of segments(value)) {
    if (part.kind !== "expression") continue;
    for (const read of scopeReads(part.source)) if (read.scope === "data" && read.key !== null) out.push(read.key);
  }
  return out;
}

/** 式の中で `data.<名前>.status`・`data.<名前>.error` を読むデータソースの名前。 */
function statusReads(value: string): string[] {
  if (!value.includes("${")) return [];
  const out: string[] = [];
  for (const match of value.matchAll(/\bdata\.([^\s.()[\]{}+\-*/%!=<>&|?:,'"`]+)\.(?:status|error)\b/gu)) out.push(match[1] ?? "");
  return out;
}

/** 画面ドキュメントの、読み込み中・失敗・空の表示の書き忘れ。 */
export function checkStates(document: Json): StateIssue[] {
  /** 書いたデータソースの名前と、最初に書いた場所。 */
  const declared = new Map<string, string>();
  const read = new Set<string>();
  const shown = new Set<string>();
  const issues: StateIssue[] = [];
  const declare = (sources: Json | undefined, path: string): void => {
    if (!isObject(sources)) return;
    for (const name of Object.keys(sources)) if (!declared.has(name)) declared.set(name, `${path}/data/${pointerKey(name)}`);
  };
  if (isObject(document)) declare(document.data, "");
  const visit = (value: Json, path: string, depth: number, inScroll: boolean): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      for (const name of dataReads(value)) read.add(name);
      for (const name of statusReads(value)) shown.add(name);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1, inScroll));
      return;
    }
    if (!isObject(value)) return;
    const type = value.type;
    if (typeof type === "string" && path !== "") declare(value.data, path);
    if (type === "async" && typeof value.source === "string") shown.add(value.source);
    const vertical = (isObject(value.props) ? value.props.axis : undefined) !== "horizontal";
    if ((type === "list" || type === "grid") && vertical && !inScroll) {
      const items = isObject(value.props) ? value.props.items : undefined;
      const sources = typeof items === "string" ? [...new Set(dataReads(items))] : [];
      if (sources.length > 0 && (value.empty === undefined || value.empty === null)) {
        issues.push({
          path,
          kind: "empty",
          message: `${type} の items が data.${sources.join("・data.")} を読むが、empty が無い（0 件のとき画面が空になる）`,
        });
      }
    }
    const scrolls = inScroll || (vertical && (type === "scroll" || type === "list" || type === "grid"));
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${path}/${pointerKey(key)}`, depth + 1, scrolls);
  };
  visit(document, "", 0, false);
  for (const [name, path] of declared) {
    if (!read.has(name) || shown.has(name)) continue;
    issues.push({
      path,
      kind: "loading",
      message: `data.${name} を読むが、source が ${name} の async も、data.${name}.status・error を読む表示も無い（読み込み中・失敗が画面に出ない）`,
    });
  }
  return issues;
}
