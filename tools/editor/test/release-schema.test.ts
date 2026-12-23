// 公開の前の検査のスキーマの検査（src/release-schema.ts、#1397）。check-screens がスキーマに通らない画面を「問題なし」にしない。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { screensIn } from "../src/release-check-files.ts";
import { checkSchema } from "../src/release-schema.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json;
const validators = createReleaseValidators(schema);
const doc = (body: unknown) => [{ name: "a", document: { version: 1, body } as Json }];
const lines = (issues: { screen: string; path: string; message: string }[]) => issues.map((i) => `${i.screen} ${i.path}: ${i.message}`);

test("padding の知らないキーは、anyOf の枝ごとの誤りでなく知らないキーの 1 行にする", () => {
  const issues = checkSchema(validators, doc({ type: "column", props: { padding: { leading: 34 } } }), [], [], []);
  assert.equal(issues.length, 1);
  assert.match(lines(issues)[0] ?? "", /^a \/body\/props\/padding: スキーマに合わない: must NOT have additional properties \{"additionalProperty":"leading"\}/);
});

test("選べない値は入れ子の深い所でもその場所で知らせ、通る画面は何も出さない", () => {
  const issues = checkSchema(
    validators,
    doc({ type: "column", children: [{ type: "text", props: { text: "x", fontWeight: "heavyy" } }, { type: "text", props: { text: "y", padding: 8 } }] }),
    [],
    [],
    [],
  );
  // 文字の値は「選べる値」か「式」のどちらかなので、両方の誤りが同じ場所に出る（絞り込みは validate.ts）。
  assert.deepEqual([...new Set(issues.map((i) => i.path))], ["/body/children/0/props/fontWeight"]);
  assert.ok(issues.some((i) => /allowedValues/.test(i.message)));
  assert.deepEqual(checkSchema(validators, doc({ type: "text", props: { text: "ok" } }), [], [], []), []);
});

test("骨格・部品の束・テーマもそれぞれの形で見る", () => {
  const issues = checkSchema(validators, [], [{ document: { tabs: "x" } }], [{ document: { components: 3 } }], [{ document: { colors: { a: 5 } } }]);
  assert.deepEqual([...new Set(issues.map((i) => i.screen))], ["(app)", "(束)", "(テーマ)"]);
});

test("見本の画面・骨格・部品の束・テーマはどれもスキーマに通る", () => {
  const samples = join(repo, "tools", "editor", "samples");
  const read = (file: string): { document: Json }[] => (readdirSync(samples).includes(file) ? [{ document: JSON.parse(readFileSync(join(samples, file), "utf8")) as Json }] : []);
  for (const entry of readdirSync(samples, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    const found = checkSchema(validators, screensIn(join(samples, name)), read(`${name}.app.json`), read(`${name}.components.json`), read(`${name}.theme.json`));
    assert.deepEqual(lines(found), [], name);
  }
});

test("check-screens はスキーマに通らない画面で終了コード 1 にする", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-schema-"));
  writeFileSync(join(dir, "a.json"), JSON.stringify({ version: 1, body: { type: "column", props: { padding: { leading: 34 } } } }));
  const script = join(import.meta.dirname, "..", "scripts", "check-screens.ts");
  let output = "";
  let code = 0;
  try {
    output = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", script, dir, "--no-routes"], { encoding: "utf8" });
  } catch (error) {
    const failed = error as { status: number; stdout: string };
    code = failed.status;
    output = failed.stdout;
  }
  assert.equal(code, 1);
  assert.match(output, /a \/body\/props\/padding: スキーマに合わない/);
});
