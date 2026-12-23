import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json;
const validate = createValidator(schema);

test("共有の見本はスキーマに通る（ノード単体の JSON も）", () => {
  const dir = join(repo, "schema", "samples", "documents");
  const names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  assert.ok(names.length > 0);
  for (const name of names) {
    const document = JSON.parse(readFileSync(join(dir, name), "utf8")) as Json;
    assert.deepEqual(validate(document), [], name);
  }
});

test("スキーマに合わない場所を JSON Pointer で返す", () => {
  const problems = validate({ body: { type: "column", children: [{ type: "image" }] } });
  assert.ok(problems.some((p) => p.path === "/body/children/0"), JSON.stringify(problems));
  assert.ok(validate({ version: 0, body: { type: "text" } }).some((p) => p.path === "/version"));
  assert.ok(validate({ version: 1 }).length > 0);
  // ノード単体の JSON は、書き出す JSON の場所（body を付けない）で返す。
  assert.ok(validate({ type: "column", children: [{ type: "image" }] }).some((p) => p.path === "/children/0"));
});

test("スキーマを読めないときは、検査の失敗として返す（落ちない）", () => {
  assert.equal(createValidator({})({ body: { type: "text" } }).length, 1);
  assert.equal(createValidator({ $id: "https://example.com/x" })({ body: { type: "text" } }).length, 1);
});

test("深い画面（JSON の 512 段近く）も、小さいスタックで検査しきれる", () => {
  // ノードの種類ごとの決まりを node の中に直接書くと、検査器が入れ子 1 段ごとに大きなスタックを使い、
  // 部品が増えるたびに深い画面の検査が「深すぎて検査できない」に落ちていた（#696）。
  // Node の既定（約 984 KB）より小さい 500 KB のスタックで、ノードを 250 段入れ子にした画面が通ることを確かめる。
  const script = `
    import { readFileSync } from "node:fs";
    import { createValidator } from ${JSON.stringify(join(import.meta.dirname, "..", "src", "validate.ts"))};
    const validate = createValidator(JSON.parse(readFileSync(${JSON.stringify(join(repo, "schema", "jsonui.schema.json"))}, "utf8")));
    let node = { type: "text", props: { text: "が❤️" } };
    for (let i = 0; i < 250; i++) node = { type: "column", children: [node] };
    process.stdout.write(JSON.stringify(validate({ version: 1, body: node })));
  `;
  const out = execFileSync(process.execPath, ["--stack-size=500", "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out), []);
});

test("node の種類ごとの決まりは nodeRules に分けて参照する（スタックを使い切らないため）", () => {
  const defs = (schema as { $defs: Record<string, { allOf?: unknown[] }> }).$defs;
  assert.deepEqual(defs.node?.allOf, [{ $ref: "#/$defs/nodeRules" }]);
  assert.ok((defs.nodeRules?.allOf ?? []).length > 0);
});

test("いくつかの形のどれかの値は、直す所の誤りだけを返し、知らないキーには使えるキーを添える（#1377）", () => {
  const problems = validate({ version: 1, body: { type: "text", props: { text: "x", padding: { leading: 8 } } } });
  assert.deepEqual(problems.map((p) => p.path), ["/body/props/padding"], JSON.stringify(problems));
  assert.match(problems[0]?.message ?? "", /leading/);
  assert.match(problems[0]?.message ?? "", /使えるキー: .*start.*end/);
  // 型だけが違う値（どの形にも合わない）は、型の誤りを残す。
  const wrongType = validate({ version: 1, body: { type: "text", props: { text: "x", padding: true } } });
  assert.ok(wrongType.some((p) => p.path === "/body/props/padding" && /must be number/.test(p.message)), JSON.stringify(wrongType));
  // 同じ場所・同じ文言は 1 つ。
  const keys = wrongType.map((p) => `${p.path} ${p.message}`);
  assert.equal(new Set(keys).size, keys.length);
});
