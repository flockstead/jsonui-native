// 見本の描画で、縦の list の項目を `section` の値でかたまりに分ける（仕様 14.1 節の「見出しで区切る」。コアの JsonUIListSection.sections と同じ考え）。
// React に触れない。
import { canonicalJson } from "./canonical-json.ts";
import { valueAt } from "./array-functions.ts";
import type { Json } from "./json.ts";

/**
 * 見出しを描く項目の番号（かたまりの先頭）。`section` が読めない（文字列でない・空・空の区切り）なら null（区切らない）。
 * 値は正規化した JSON で比べ、無いキーは null とみなす。
 */
export function sectionStarts(items: readonly Json[], section: Json | undefined): Set<number> | null {
  if (typeof section !== "string" || section === "" || section.split(".").some((s) => s === "")) return null;
  const path = section.split(".");
  const starts = new Set<number>();
  let previous: string | null = null;
  items.forEach((item, i) => {
    const key = canonicalJson(valueAt(item, path) ?? null);
    if (i === 0 || key !== previous) starts.add(i);
    previous = key;
  });
  return starts;
}
