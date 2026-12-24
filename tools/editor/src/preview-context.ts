// キャンバスの描画で、部品の木を下へ伝える値（文字の倍率と、入れ替わりで今は出ない子）。

import { createContext, useContext } from "react";
import type { Json } from "./json.ts";
import { samePath, type Path } from "./tree.ts";

/** 今の場所の文字の倍率（外側の textScaling を重ねたもの）と、スマホの設定のとおりの倍率（viewer-phone.ts）。 */
export const TextScaleContext = createContext<{ scale: number; full: number }>({ scale: 1, full: 1 });

/** 大きさを数で決めて描く文字（目盛り・曜日など）に掛ける倍率。 */
export const useTextScale = (): number => useContext(TextScaleContext).scale;

/** 入れ替わりで出る子のうち、今は描かないもの（take-turns.ts）。parent は並べている部品の場所。エディタのキャンバスだけ。 */
export interface Turns {
  parent: Path;
  hidden: ReadonlySet<number>;
}
export const TurnsContext = createContext<Turns | null>(null);
export const NO_TURNS: ReadonlySet<number> = new Set();

/** [path] の部品が、同じ枠の別の部品に番を譲って、今は出ないか。 */
export function waitsTurn(turns: Turns | null, path: Path): boolean {
  const step = path[path.length - 1];
  return turns !== null && step?.slot === "children" && path.length === turns.parent.length + 1 && turns.hidden.has(step.index ?? -1) && samePath(path.slice(0, -1), turns.parent);
}

/** テーマ（色の名前と、ライト・ダークのどちらを使うか）。無ければ null。右の欄が色の見え方を見るのに使う。 */
export const ThemeDocumentContext = createContext<Json | null>(null);
