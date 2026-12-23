// 公開の前の検査で、画面・骨格・部品の束・テーマが sdui-json-native の JSON Schema（schema/sdui.schema.json）に通るかを見る（#1397）。
// エディタは書き出すときにスキーマで検査するが、画面 JSON をリポジトリで持つ利用者は check-screens だけを回すので、ここでも見る。
// 誤りの絞り込み（anyOf の枝ごとの誤りを外す・使えるキーを添える）は validate.ts がする（#1377）。

import type { Json } from "./json.ts";
import type { DocumentValidator, ReleaseValidators } from "./validate.ts";

export interface SchemaIssue {
  /** 画面の名前。骨格は `(app)`、部品の束は `(束)`、テーマは `(テーマ)`（名前があれば `(app 名前)` の形）。 */
  screen: string;
  /** 場所（JSON Pointer）。 */
  path: string;
  message: string;
}

/** 骨格・部品の束・テーマ。いくつもあるときは名前を付ける。 */
export interface NamedDocument {
  name?: string;
  document: Json;
}

/** 報告に出す札の名前（`(束)`・`(束 名前)`）。 */
export const documentLabel = (kind: "app" | "束" | "テーマ", name: string | undefined): string => (name === undefined ? `(${kind})` : `(${kind} ${name})`);

/** 画面・骨格・部品の束・テーマをスキーマで検査する。 */
export function checkSchema(
  validators: ReleaseValidators,
  screens: ReadonlyArray<{ name: string; document: Json }>,
  apps: readonly NamedDocument[],
  libraries: readonly NamedDocument[],
  themes: readonly NamedDocument[],
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const run = (validator: DocumentValidator, screen: string, document: Json) => {
    for (const problem of validator(document)) {
      issues.push({ screen, path: problem.path, message: `スキーマに合わない: ${problem.message}` });
    }
  };
  for (const screen of screens) run(validators.document, screen.name, screen.document);
  for (const app of apps) run(validators.app, documentLabel("app", app.name), app.document);
  for (const library of libraries) run(validators.componentLibrary, documentLabel("束", library.name), library.document);
  for (const theme of themes) run(validators.theme, documentLabel("テーマ", theme.name), theme.document);
  return issues;
}
