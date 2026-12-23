// 公開の前の検査の入口（src/release-gate.ts、#1753）。段の順・渡さない画面の扱い・見ていないものの報告と、CLI（scripts/check-screens.ts）から使えること。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ExploreAborted } from "../src/explore-runs.ts";
import type { Json } from "../src/json.ts";
import { screensIn } from "../src/release-check-files.ts";
import { checkForRelease, GATE_FORMAT, MAX_GATE_DEPTH, type GateInput, type GateOptions } from "../src/release-gate.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const samples = join(repo, "tools", "editor", "samples");
const read = (...path: string[]): Json => JSON.parse(readFileSync(join(repo, ...path), "utf8")) as Json;
const validators = createReleaseValidators(read("schema", "jsonui.schema.json"));
const run = (input: GateInput, options: Partial<GateOptions> = {}) => checkForRelease(input, { validators, ...options });

const good: Json = { version: 1, state: { n: 0 }, body: { type: "column", children: [{ type: "text", id: "n", props: { text: "${state.n}" } }, { type: "button", id: "up", props: { title: "足す" }, onTap: [{ type: "setState", path: "n", value: "${1 - state.n}" }] }] } };
const broken: Json = { version: 1, body: { type: "column", props: { padding: { leading: 34 } } } };
const suite = (screen: string, text: string) => ({ screen, document: { screen, tests: [{ name: "足す", steps: [{ tap: "up" }, { expect: { text: { n: text } } }] }] } as Json });

test("見本の部品カタログは、骨格・テーマ・契約・画面のテストを付けて全部の検査を通る", async () => {
  const folder = join(repo, "tools", "editor", "screen-tests", "catalog");
  const tests = readdirSync(folder).sort().map((f) => {
    const document = read("tools/editor/screen-tests/catalog", f);
    return { screen: (document as { screen: string }).screen, document };
  });
  const report = await run({
    screens: screensIn(join(samples, "catalog")),
    apps: [{ document: read("tools/editor/samples/catalog.app.json") }],
    themes: [{ document: read("tools/editor/samples/catalog.theme.json") }],
    contract: read("examples/shared/data-contract.json"),
    tests,
  }, { explore: { limits: { maxStates: 60 } } });
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.skipped.filter((s) => s.stage === "tests"), []);
  assert.ok(report.tests.passed >= 14, `${report.tests.passed}`);
  assert.equal(report.tests.failed, 0);
});

test("スキーマに通らない画面はテストとたどる検査に渡さず、見ていないと返す。ほかの画面は見る", async () => {
  const report = await run({ screens: [{ name: "a", document: broken }, { name: "b", document: good }], tests: [suite("a", "1"), suite("b", "1")] });
  assert.deepEqual([...new Set(report.issues.map((i) => `${i.stage} ${i.screen}`))].filter((l) => l.startsWith("schema")), ["schema a"]);
  assert.deepEqual(report.skipped.map((s) => `${s.stage} ${s.screen}`), ["tests a", "explore a"]);
  assert.deepEqual(report.tests, { passed: 1, failed: 0 });
});

test("画面が JSON のオブジェクトでなくても投げない", async () => {
  for (const document of [null, 3, "x", [], { version: 1 }, { body: 3 }, { version: 1, body: { type: "constructor" }, tabs: [{ type: "__proto__" }], components: 3, colors: 3 }] as Json[]) {
    const report = await run({ screens: [{ name: "a", document }], apps: [{ document }], libraries: [{ document }], themes: [{ document }], tests: [{ screen: "a", document }], contract: document, capabilities: document });
    assert.ok(report.issues.some((i) => i.stage === "schema"), JSON.stringify(document));
  }
  assert.deepEqual((await run({ screens: [] })).issues, []);
});

test("落ちたテスト・形の違うテスト・無い画面のテストを知らせる", async () => {
  const report = await run({ screens: [{ name: "a", document: good }], tests: [suite("a", "5"), { screen: "a", document: [] }, suite("zz", "1")] }, { explore: false });
  assert.deepEqual(report.issues.map((i) => `${i.stage} ${i.screen} ${i.path}`), ["tests a 足す", "tests a ", "tests zz "]);
  assert.deepEqual(report.tests, { passed: 0, failed: 1 });
  assert.deepEqual((await run({ screens: [{ name: "a", document: good }], tests: [{ screen: "a", document: { tests: [] } }] }, { explore: false })).skipped.map((s) => `${s.stage} ${s.screen}`), ["tests a"]);
});

test("targets の外の画面は、組の検査では見て、テストとたどる検査では回さない", async () => {
  const report = await run(
    { screens: [{ name: "a", document: good }, { name: "b", document: broken }], tests: [suite("a", "1"), suite("b", "1")] },
    { targets: ["a"] },
  );
  assert.ok(report.issues.some((i) => i.stage === "schema" && i.screen === "b"));
  assert.deepEqual(report.skipped, []);
  assert.equal(report.tests.passed, 1);
  const typo = await run({ screens: [{ name: "a", document: good }], tests: [suite("a", "5")] }, { targets: ["A"] });
  assert.deepEqual(typo.issues.map((i) => `${i.stage} ${i.screen}`), ["input A"]);
});

test("深さは上限までは見て、超えたらどの検査も回さずに断る", async () => {
  // state の値の深さで決める（文書の根と state の 2 段を引く）。
  const nested = (levels: number): Json => {
    let value: Json = [];
    for (let i = 0; i < levels; i++) value = [value];
    return value;
  };
  const at = (depth: number) => run({ screens: [{ name: "a", document: { version: 1, state: { v: nested(depth - 2) }, body: { type: "text", props: { text: "x" } } } as Json }] });
  assert.ok(!(await at(MAX_GATE_DEPTH)).issues.some((i) => i.stage === "input"));
  const over = await at(MAX_GATE_DEPTH + 1);
  assert.deepEqual(over.issues.map((i) => `${i.stage} ${i.screen}`), ["input a"]);
  assert.deepEqual(over.skipped.map((s) => s.stage), ["schema", "check", "tests", "explore"]);
  const deep = nested(20000);
  const all = await run({ screens: [{ name: "a", document: good }], apps: [{ document: deep }], libraries: [{ document: deep }], themes: [{ document: deep }], tests: [{ screen: "a", document: deep }], contract: deep, capabilities: deep });
  assert.deepEqual(all.issues.map((i) => i.screen), ["(app)", "(束)", "(テーマ)", "(tests a)", "(data)", "(capabilities)"]);
});

test("渡した材料はどれも検査に届く（材料ごとに 1 件ずつ見つかる）", async () => {
  const text = (value: string, props: object = {}): Json => ({ version: 1, body: { type: "text", props: { text: value, ...props } } });
  const found = async (input: Partial<GateInput>, options: Partial<GateOptions> = {}) =>
    (await run({ screens: [], ...input }, { explore: false, ...options })).issues.map((i) => `${i.stage} ${i.screen} ${i.path}: ${i.message}`);
  const items = { version: 1, data: { items: { request: { api: "items" } } }, body: { type: "text", props: { text: "${data.items.value.nope}" } } } as Json;
  const contract = { responses: [{ match: { api: "items" }, sample: { name: "x" } }] } as Json;
  assert.doesNotMatch((await found({ screens: [{ name: "a", document: items }] })).join(), /nope/);
  assert.match((await found({ screens: [{ name: "a", document: items }], contract })).join(), /check a .*nope/);

  const env = text("${env.member}");
  assert.deepEqual(await found({ screens: [{ name: "a", document: env }] }), []);
  assert.match((await found({ screens: [{ name: "a", document: env }], capabilities: { env: ["other"] } as Json })).join(), /^check a .*member/);
  assert.match((await found({ capabilities: { nope: 1 } as Json })).join(), /^input \(capabilities\)/);

  const called = text("${shout('x')}");
  assert.match((await found({ screens: [{ name: "a", document: called }] })).join(), /^check a .*shout/);
  assert.deepEqual(await found({ screens: [{ name: "a", document: called }] }, { check: { functions: new Set(["shout"]) } }), []);

  const colored = text("x", { color: "@color/nope" });
  assert.match((await found({ screens: [{ name: "a", document: colored }], themes: [{ document: { colors: { ink: "#000000" } } as Json }] })).join(), /^check a .*nope/);
  assert.match((await found({ themes: [{ name: "t", document: { defaults: { text: "@style/nope" } } as Json }] })).join(), /^check \(app\) \(テーマ t\).*nope/);
  // 地に溶けた色は、どのテーマで描くか決まる 1 つのときだけ比べる。
  const faint: Json = { version: 1, body: { type: "column", props: { background: "@color/bg" }, children: [{ type: "text", props: { text: "x", color: "@color/ink" } }] } };
  const flat = { colors: { ink: "#FFFFFF", bg: "#FFFFFF" } } as Json;
  assert.equal((await found({ screens: [{ name: "a", document: faint }], themes: [{ document: flat }] })).length, 1);
  assert.deepEqual(await found({ screens: [{ name: "a", document: faint }], themes: [{ name: "x", document: flat }, { name: "y", document: flat }] }), []);

  const tabs = (route: string): Json => ({ version: 1, tabs: [{ id: "t", route, label: "x", icon: "home" }] });
  const two = await found({ screens: [{ name: "a", document: good }], apps: [{ name: "x", document: tabs("a") }, { name: "y", document: tabs("nope") }] });
  assert.match(two.join(), /^check \(app y\) .*nope/);
});

test("たどる検査に、束・契約・止める合図が届く。画面のデータソースの 1 つにでも見本が無ければ「ずっと押せない」を出さない", async () => {
  const explored = async (input: GateInput) => (await run(input)).issues.filter((i) => i.stage === "explore").map((i) => i.kind);
  const library = { components: { Dead: { body: { type: "button", props: { title: "x", disabled: "${!state.ok}" }, onTap: [{ type: "back" }] } } } } as Json;
  const screens = [{ name: "a", document: { version: 1, state: { ok: false }, body: { type: "@component/Dead" } } as Json }];
  assert.deepEqual(await explored({ screens, libraries: [{ document: library }] }), ["neverOperable"]);

  const button = { type: "button", props: { title: "x", disabled: "${data.items.value.ok != true}" }, onTap: [{ type: "back" }] };
  const reads = (data: object) => [{ name: "a", document: { version: 1, data, body: button } as Json }];
  const items = { request: { api: "items" } };
  const contract = (ok: boolean) => ({ responses: [{ match: { api: "items" }, sample: { ok } }] }) as Json;
  assert.deepEqual(await explored({ screens: reads({ items }), contract: contract(true) }), []);
  assert.deepEqual(await explored({ screens: reads({ items }), contract: contract(false) }), ["neverOperable"]);
  assert.deepEqual(await explored({ screens: reads({ items, other: { request: { api: "other" } } }), contract: contract(false) }), []);

  const toggles = Array.from({ length: 6 }, (_, i) => ({ type: "toggle", props: { bind: `t${i}`, label: "x" } }));
  const wide = { version: 1, state: Object.fromEntries(toggles.map((_, i) => [`t${i}`, false])), body: { type: "column", children: toggles } } as Json;
  await assert.rejects(run({ screens: [{ name: "a", document: wide }] }, { explore: { signal: AbortSignal.abort() } }), ExploreAborted);
});

test("契約が読めない・束がスキーマに通らないときは、どの画面も動かさない", async () => {
  const screens = [{ name: "a", document: good }];
  const contract = await run({ screens, tests: [suite("a", "1")], contract: { responses: 3 } as Json });
  assert.ok(contract.issues.some((i) => i.stage === "input" && i.screen === "(data)"));
  assert.deepEqual(contract.skipped.map((s) => s.stage), ["tests", "explore"]);
  const library = await run({ screens, tests: [suite("a", "1")], libraries: [{ name: "x", document: { components: { Card: 3 } } as Json }] });
  assert.ok(library.issues.some((i) => i.stage === "schema" && i.screen === "(束 x)"));
  assert.deepEqual(library.skipped.map((s) => s.stage), ["tests", "explore"]);
});

test("たどる検査は回数の上限で途中までになったことを返し、同じ入力なら同じ結果になる", async () => {
  const toggles = Array.from({ length: 6 }, (_, i) => ({ type: "toggle", id: `t${i}`, props: { bind: `t${i}`, label: "x" } }));
  const document = { version: 1, state: Object.fromEntries(toggles.map((_, i) => [`t${i}`, false])), body: { type: "column", children: toggles } } as Json;
  const once = () => run({ screens: [{ name: "a", document }] }, { explore: { limits: { maxStates: 5 } } });
  const report = await once();
  assert.deepEqual(report.skipped.map((s) => `${s.stage} ${s.screen}`), ["explore a"]);
  assert.deepEqual(await once(), report);
});

test("データの見本が無いときは、データを読む画面の「ずっと押せない」を出さない。見本があれば出す", async () => {
  const document = { version: 1, state: { ok: false }, data: { items: { request: { api: "items" } } }, body: { type: "button", id: "b", props: { title: "買う", disabled: "${!state.ok}" }, onTap: [{ type: "back" }] } } as Json;
  const contract = { responses: [{ match: { api: "items" }, sample: [] }] } as Json;
  const kinds = async (input: Partial<GateInput>) => (await run({ screens: [{ name: "a", document }], ...input })).issues.filter((i) => i.stage === "explore").map((i) => i.kind);
  assert.deepEqual(await kinds({}), []);
  assert.deepEqual(await kinds({ contract }), ["neverOperable"]);
  // 別の API の見本しか無ければ、見本が無いのと同じ。
  assert.deepEqual(await kinds({ contract: { responses: [{ match: { api: "other" }, sample: [] }] } as Json }), []);
});

test("2 つの束に同じ名前の部品があれば知らせる", async () => {
  const library = { components: { Card: { body: { type: "text", props: { text: "x" } } } } } as Json;
  const report = await run({ screens: [], libraries: [{ name: "x", document: library }, { name: "y", document: library }] });
  assert.deepEqual(report.issues.filter((i) => i.stage === "input").map((i) => i.message), ["同じ名前の部品が 2 つの束にある: Card（x・y）"]);
});

test("入口が読むコードは Node・React に依存しない（配信のサーバから呼べる）", () => {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!file.endsWith(".ts")) return;
    for (const [, from] of readFileSync(file, "utf8").matchAll(/^(?:import|export) (?!type )[^;]*?from "([^"]+)"/gms)) {
      if (from === undefined) continue;
      // ajv は validate.ts だけが読み、入口は型しか使わない。
      assert.ok(from.startsWith("."), `${file} が ${from} を読む`);
      visit(join(dirname(file), from));
    }
  };
  visit(join(repo, "tools", "editor", "src", "release-gate.ts"));
  assert.ok(seen.size > 10, `${seen.size}`);
  assert.ok(![...seen].some((f) => f.endsWith("validate.ts") || f.endsWith(".tsx")));
});

test("check-screens は --tests・--explore で同じ入口を回し、落ちたテストで終了コード 1 にする", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-gate-"));
  const tests = mkdtempSync(join(tmpdir(), "check-gate-tests-"));
  writeFileSync(join(dir, "a.json"), JSON.stringify(good));
  const cli = (...flags: string[]): { code: number; output: string } => {
    try {
      return { code: 0, output: execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", join(import.meta.dirname, "..", "scripts", "check-screens.ts"), dir, ...(flags.length > 0 ? flags : ["--tests", tests, "--explore"])], { encoding: "utf8" }) };
    } catch (error) {
      const failed = error as { status: number; stdout: string };
      return { code: failed.status, output: failed.stdout };
    }
  };
  writeFileSync(join(tests, "a.json"), JSON.stringify(suite("a", "1").document));
  assert.deepEqual(cli(), { code: 0, output: "画面のテスト: 1 件が通り、0 件が落ちた\n問題なし\n" });
  writeFileSync(join(tests, "a.json"), JSON.stringify(suite("a", "5").document));
  const failed = cli();
  assert.equal(failed.code, 1);
  assert.match(failed.output, /^a 足す: /m);
  // テストを 1 件も回していないのに「問題なし」にしない。中身が null の契約は、渡していないのと同じにしない。
  assert.equal(cli("--tests", mkdtempSync(join(tmpdir(), "check-gate-empty-"))).code, 2);
  writeFileSync(join(tests, "null.txt"), "null");
  const none = cli("--data", join(tests, "null.txt"));
  assert.equal(none.code, 1);
  assert.match(none.output, /^\(data\): 契約はオブジェクトで書く/m);
});
