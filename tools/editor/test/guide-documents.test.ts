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
const contract: Json = {
  responses: [
    { match: { endpoint: "products" }, sample: { items: [{ id: "p-1", name: "リネンのシャツ", price: 4900 }] } },
    { match: { endpoint: "product" }, sample: { id: "p-1", name: "深煎りブレンド", price: 680, imageUrl: "https://images.example/coffee.jpg" } },
    { match: { endpoint: "cart.add" }, sample: { count: 1 } },
  ],
};
const target: Json = { version: 1, body: { type: "text", props: { text: "${env.route.id}" } } };
const targets = ["product", "reviews", "menu"].map((name) => ({ name, document: target }));

/** ```json の囲みのうち、画面ドキュメント（version と body がある）だけ。JSON として読めなければここで落ちる。 */
function documentsIn(path: string): Json[] {
  const text = readFileSync(join(repo, path), "utf8");
  return [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)]
    .map((match) => match[1] as string)
    .filter((body) => body.includes('"version"') && body.includes('"body"'))
    .map((body) => JSON.parse(body) as Json);
}

for (const [path, count] of [["README.md", 1], ["README.en.md", 1], ["docs/guide/getting-started.md", 1], ["docs/guide/getting-started.en.md", 1], ["docs/guide/writing-screens.md", 8], ["docs/guide/complete-example.md", 1]] as const) {
  test(`${path} の画面は検査を通る`, async () => {
    const documents = documentsIn(path);
    assert.equal(documents.length, count);
    const screens = [...documents.map((document, i) => ({ name: `screen-${i}`, document })), ...targets];
    const report = await checkForRelease({ screens, contract }, { validators, explore: {} });
    assert.deepEqual(report.issues, []);
  });
}

test("1 画面の完成形のコードは、見本のアプリでビルドして動かしているものと同じ", () => {
  const text = readFileSync(join(repo, "docs/guide/complete-example.md"), "utf8");
  const blocks = [...text.matchAll(/^<!-- (examples\/\S+) -->\n```\w+\n([\s\S]*?)^```/gm)];
  assert.equal(blocks.length, 3);
  // Kotlin の package は、写す人が自分のものを書くので載せない。
  for (const [, path, code] of blocks) assert.equal(code, readFileSync(join(repo, path as string), "utf8").replace(/^package .*\n\n/, ""), path);
});
