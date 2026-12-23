// 古いライブラリのアプリに配る画面と部品の束の組み合わせを食い違わせない（#1083）。
// 画面が使う束の部品（画面の components に無い "@component/名前"）と、束が持つ部品の名前を本文から読む。
// 公開の時には記録しない（古いライブラリのアプリで何かが古い版に戻るときだけ要るので、そのときに本文から読む）。

import { isRecord } from "../../editor/src/json.ts";

const COMPONENT_TYPE_PREFIX = "@component/";

/** 読めない本文は null（中身の検査を通して置いた本文なので、ふつうは起きない）。 */
function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/**
 * 画面の本文が部品の束から使う部品の名前。画面の `components` が持つ名前は画面の中で片づくので入れない
 * （画面の部品の定義の中から束の部品を使うものは入る）。ノード単体の JSON も同じ。読めない本文は null（制約なし）。
 */
export function libraryComponentsUsedBy(body: string): Set<string> | null {
  const parsed = parse(body);
  if (parsed === null) return null;
  const own = isRecord(parsed) && isRecord(parsed.components) ? new Set(Object.keys(parsed.components)) : new Set<string>();
  const used = new Set<string>();
  const stack: unknown[] = [parsed];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (const child of current) stack.push(child);
    } else if (isRecord(current)) {
      const type = current.type;
      if (typeof type === "string" && type.startsWith(COMPONENT_TYPE_PREFIX)) {
        const name = type.slice(COMPONENT_TYPE_PREFIX.length);
        if (!own.has(name)) used.add(name);
      }
      for (const child of Object.values(current)) stack.push(child);
    }
  }
  return used;
}

/** 部品の束の本文が持つ部品の名前。読めない本文は null。 */
export function componentNamesOf(body: string): Set<string> | null {
  const parsed = parse(body);
  if (!isRecord(parsed) || !isRecord(parsed.components)) return null;
  return new Set(Object.keys(parsed.components));
}
