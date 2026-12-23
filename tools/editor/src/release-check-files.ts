// 画面ドキュメントを置いたフォルダを読み、checkRelease に渡す組にする（CLI scripts/check-screens.ts とテストが使う。Node だけ）。
// 画面の名前はファイル名から .json を除いたもの（`navigate` の `route` と同じ）。`<名前>.app.json`・`*.theme.json`・`*.components.json` は画面に数えない。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Json } from "./json.ts";
import type { CheckScreen } from "./release-check.ts";

export function screensIn(dir: string): CheckScreen[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".app.json") && !f.endsWith(".theme.json") && !f.endsWith(".components.json"))
    .sort()
    .map((f) => ({ name: f.slice(0, -".json".length), document: JSON.parse(readFileSync(join(dir, f), "utf8")) as Json }));
}
