import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { Json } from "../src/json.ts";
import { mergeEquivalentKeys } from "../src/json-keys.ts";
import { parseDataContract } from "../src/release-data.ts";
import { parseScreenDocument } from "../src/screen-doc.ts";
import { nearIds, runScreenTest, withContractDefaults } from "../src/screen-test.ts";

// 両実装の ScreenTestTableTest・見本の画面のテスト（SampleScreenTestsTest・SampleScreenTestTests）と同じものを、エディタの実行器で回す。

const ROOT = new URL("../../../", import.meta.url);
/** 両実装のパーサと同じく、正規等価なキーを 1 つにまとめて読む。 */
const load = (url: URL): Json => mergeEquivalentKeys(JSON.parse(readFileSync(url, "utf8")) as Json);

test("共有の表 schema/samples/screen-tests を回す（失敗は手順・確かめ・先で比べる）", async () => {
  const dir = new URL("schema/samples/screen-tests/", ROOT);
  const failures: string[] = [];
  let total = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const cases = (load(new URL(file, dir)) as { cases: Array<{ name: string; screen: Json; test: Json; expect: { failures: Array<{ step: number; check: string; target: string }> } }> }).cases;
    for (const c of cases) {
      total++;
      const result = await runScreenTest(parseScreenDocument(c.screen), c.test);
      const actual = result.failures.map((f) => `${f.step} ${f.check} ${f.target}`);
      const expected = c.expect.failures.map((f) => `${f.step} ${f.check} ${f.target}`);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(`${file}: ${c.name}: ${JSON.stringify(actual)} ${JSON.stringify(result.failures.map((f) => f.message))}, expected ${JSON.stringify(expected)}`);
    }
  }
  assert.deepEqual(failures, []);
  assert.ok(total >= 20, `${total}`);
});

test("見本の画面のテスト tools/editor/screen-tests が通る（データの契約と部品の束を使う）", async () => {
  const tests = new URL("tools/editor/screen-tests/", ROOT);
  const samples = new URL("tools/editor/samples/", ROOT);
  const { contract, errors } = parseDataContract(load(new URL("examples/shared/data-contract.json", ROOT)));
  assert.deepEqual(errors, []);
  const failures: string[] = [];
  let total = 0;
  for (const app of readdirSync(tests).sort()) {
    const libraryUrl = new URL(`${app}.components.json`, samples);
    const library = existsSync(libraryUrl) ? load(libraryUrl) : null;
    // jar と同じく入れ子のフォルダも、パスの順に読む。
    const files = (readdirSync(new URL(`${app}/`, tests), { recursive: true }) as string[]).filter((f) => f.endsWith(".json")).sort();
    assert.ok(files.length > 0, `${app}: テストのファイルが無い`);
    for (const file of files) {
      const suite = load(new URL(`${app}/${file}`, tests)) as { screen: string; tests: Json[] };
      const doc = parseScreenDocument(load(new URL(`${app}/${suite.screen}.json`, samples)), library);
      for (const t of suite.tests) {
        total++;
        const result = await runScreenTest(doc, withContractDefaults(doc, t, contract.responses));
        if (result.failures.length > 0) failures.push(`${app}/${file}: ${result.name}: ${JSON.stringify(result.failures)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
  assert.ok(total >= 14, `${total}`);
});

test("無い id には近い id を添える：表 schema/samples/screen-test-ids/near.json（#1405）", () => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/samples/screen-test-ids/near.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; target: string; ids: string[]; near: string[] }> };
  for (const c of table.cases) assert.deepEqual(nearIds(c.target, c.ids), c.near, c.name);
});
