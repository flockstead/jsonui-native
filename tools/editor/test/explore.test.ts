import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { canonicalJson } from "../src/canonical-json.ts";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { mergeEquivalentKeys } from "../src/json-keys.ts";
import { parseScreenDocument } from "../src/screen-doc.ts";
import { exploreScreen } from "../src/explore.ts";
import { runScreenTest } from "../src/screen-test.ts";

// 両実装の ScreenExploreTableTest と同じ表を、エディタの探索器で回す（文言 message は比べない）。

const ROOT = new URL("../../../", import.meta.url);
const load = (url: URL): Json => mergeEquivalentKeys(JSON.parse(readFileSync(url, "utf8")) as Json);
const toMap = (v: Json | undefined): Map<string, Json[]> => new Map(isObject(v) ? Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x : []]) : []);

test("共有の表 schema/samples/screen-explore を全部回し、出したテストを画面のテストの実行器で流し直す", async () => {
  const dir = new URL("schema/samples/screen-explore/", ROOT);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  assert.ok(files.length >= 1, "screen-explore tables are missing");
  const failures: string[] = [];
  let total = 0;
  for (const file of files) {
    const table = load(new URL(file, dir)) as { cases: JsonObject[] };
    for (const c of table.cases) {
      total++;
      const name = `${file}: ${String(c.name)}`;
      const doc = parseScreenDocument(c.screen as Json);
      const result = await exploreScreen(doc, {
        ...(c.given === undefined ? {} : { given: c.given as Json }),
        ...(isObject(c.limits) ? { limits: c.limits as never } : {}),
        responses: toMap(c.responses as Json),
        requests: Array.isArray(c.requests) ? c.requests : [],
        results: toMap(c.results as Json),
      });
      const actual = { ...result, findings: result.findings.map(({ message: _m, ...rest }) => rest) };
      const want = canonicalJson(c.expect as Json);
      const got = canonicalJson(actual as unknown as Json);
      if (want !== got) failures.push(`${name}\n  want ${want}\n  got  ${got}`);
      // 出したテストは手順を走らせられる。報告を確かめるテスト（expect.issues）は、直す前のこの画面では報告の確かめだけで落ちる（#1484）。
      for (const f of result.findings) {
        if (f.test === null) continue;
        const replay = await runScreenTest(doc, f.test);
        const steps = isObject(f.test) && Array.isArray(f.test.steps) ? f.test.steps : [];
        const last = steps[steps.length - 1];
        const checksIssues = isObject(last) && isObject(last.expect) && Object.hasOwn(last.expect, "issues");
        const failed = replay.failures.map((x) => x.check);
        if (checksIssues && canonicalJson(failed) !== canonicalJson(["issues"])) failures.push(`${name}: the test for ${f.code} should fail only on issues: ${JSON.stringify(replay.failures)}`);
        if (!checksIssues && failed.length > 0) failures.push(`${name}: the test for ${f.code} does not replay: ${JSON.stringify(replay.failures)}`);
      }
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  assert.ok(total >= 100);
});

test("見本 tools/editor/samples をフォルダごとに（部品の束とデータの契約を付けて）たどり、見つけたもの 0（jar のテストと同じ）", async () => {
  const { existsSync, readdirSync } = await import("node:fs");
  const { exploreScreens } = await import("../src/explore-screens.ts");
  const samples = new URL("tools/editor/samples/", ROOT);
  const contract = load(new URL("examples/shared/data-contract.json", ROOT));
  const folders = readdirSync(samples, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.ok(folders.includes("catalog"));
  const problems: string[] = [];
  let screens = 0;
  for (const folder of folders) {
    const libraryUrl = new URL(`${folder}.components.json`, samples);
    const library = existsSync(libraryUrl) ? load(libraryUrl) : undefined;
    const files = (readdirSync(new URL(`${folder}/`, samples), { recursive: true }) as string[]).filter((f) => f.endsWith(".json")).sort();
    const list = files.map((f) => ({ name: f.replace(/\.json$/, ""), json: load(new URL(`${folder}/${f}`, samples)) }));
    for (const o of await exploreScreens(list, { ...(library === undefined ? {} : { library }), contract })) {
      screens++;
      if (o.error !== null || o.timedOut || (o.result?.findings.length ?? 0) > 0) {
        problems.push(`${folder}/${o.name}: ${o.error ?? (o.timedOut ? "timedOut" : JSON.stringify(o.result?.findings.map((f) => [f.kind, f.code, f.location])))}`);
      }
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(screens >= 60, `${screens}`);
});

test("まとめてたどり直すとき、開いた画面の returns は 1 回目のものを使う（jar と同じ）", async () => {
  const { exploreScreens } = await import("../src/explore-screens.ts");
  const button = (onTap: Json): Json => ({ type: "button", props: { title: "go" }, onTap });
  const screens = [
    { name: "a", json: { state: { got: null }, body: { type: "column", children: [button([{ type: "navigate", route: "c", onResult: [{ type: "setState", path: "got", value: "${result}" }] }]), button([{ type: "back", result: "${state.got}" }])] } } },
    { name: "b", json: { state: { v: null }, body: button([{ type: "navigate", route: "a", onResult: [{ type: "setState", path: "v", value: "${result + 1}" }] }]) } },
    { name: "c", json: { body: button([{ type: "back", result: "x" }]) } },
  ] as Array<{ name: string; json: Json }>;
  const outcomes = await exploreScreens(screens);
  const b = outcomes.find((o) => o.name === "b");
  assert.deepEqual(b?.result?.findings.map((f) => [f.kind, f.location]), []);
});

test("1 画面の時間の上限は、順を譲らなくても効く", async () => {
  const { exploreScreens } = await import("../src/explore-screens.ts");
  const toggles = Array.from({ length: 8 }, (_, i) => ({ type: "toggle", props: { bind: `t${i}` } }));
  const state = Object.fromEntries(toggles.map((_, i) => [`t${i}`, false]));
  const [o] = await exploreScreens([{ name: "s", json: { state, body: { type: "column", children: toggles } } as Json }], { timeoutMs: 1 });
  assert.equal(o?.timedOut, true);
});

test("データの契約の形が違えば、jar と同じく契約ごと断る", async () => {
  const { exploreScreens, DataContractError } = await import("../src/explore-screens.ts");
  const screen = [{ name: "s", json: { body: { type: "text", props: { text: "a" } } } as Json }];
  await assert.rejects(exploreScreens(screen, { contract: { responses: [{ match: {}, sample: 1 }] } }), DataContractError);
  await assert.rejects(exploreScreens(screen, { contract: { responses: [{ match: { url: "/a" } }] } }), DataContractError);
  await assert.rejects(exploreScreens(screen, { contract: { responses: [{ match: { url: "/a" }, sample: 1, errors: [{}] }] } }), DataContractError);
  assert.equal((await exploreScreens(screen, { contract: { responses: [{ match: { url: "/a" }, sample: null }] } })).length, 1);
});
