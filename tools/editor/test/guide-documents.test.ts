// README と導入のガイドに載せた画面の JSON が、そのまま写して使えること（公開の前の検査と、状態をたどる検査を通る）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkForRelease } from "../src/release-gate.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validators = createReleaseValidators(JSON.parse(readFileSync(join(repo, "schema", "sdui.schema.json"), "utf8")) as Json);

/** ガイドの画面が読む API の応答と、遷移先の画面。 */
const contract: Json = { responses: [{ match: { endpoint: "products" }, sample: { items: [{ id: "p-1", name: "リネンのシャツ", price: 4900 }] } }] };
const product: Json = { version: 1, body: { type: "text", props: { text: "${env.route.id}" } } };

/** ```json の囲みのうち、画面ドキュメント（version と body がある）だけ。JSON として読めなければここで落ちる。 */
function documentsIn(path: string): Json[] {
  const text = readFileSync(join(repo, path), "utf8");
  return [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)]
    .map((match) => match[1] as string)
    .filter((body) => body.includes('"version"') && body.includes('"body"'))
    .map((body) => JSON.parse(body) as Json);
}

for (const [path, count] of [["README.md", 1], ["README.en.md", 1], ["docs/guide/getting-started.md", 1], ["docs/guide/writing-screens.md", 6]] as const) {
  test(`${path} の画面は検査を通る`, async () => {
    const documents = documentsIn(path);
    assert.equal(documents.length, count);
    const screens = [...documents.map((document, i) => ({ name: `screen-${i}`, document })), { name: "product", document: product }];
    const report = await checkForRelease({ screens, contract }, { validators, explore: {} });
    assert.deepEqual(report.issues, []);
  });
}
