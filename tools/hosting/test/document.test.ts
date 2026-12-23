import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkDocument, depthOf, MAX_DEPTH, MAX_DOCUMENT_BYTES, sha256Hex } from "../src/document.ts";

const samples = join(import.meta.dirname, "../../../schema/samples/documents");

/** 深さ n の、配列だけの入れ子（`[[[]]]` の形）。 */
function nested(depth: number): string {
  return "[".repeat(depth) + "]".repeat(depth);
}

test("共有サンプルのドキュメントは全部通り、空白を除いた本文とそのハッシュになる", async () => {
  for (const file of readdirSync(samples)) {
    const text = readFileSync(join(samples, file), "utf8");
    const checked = await checkDocument(text);
    assert.ok(checked.ok, `${file}: ${JSON.stringify(checked)}`);
    assert.equal(checked.body, JSON.stringify(JSON.parse(text)));
    assert.equal(checked.hash, await sha256Hex(checked.body));
  }
});

test("版は version を読み、無ければ 1。ノード単体の JSON も 1", async () => {
  const v2 = await checkDocument(JSON.stringify({ version: 2, body: { type: "text", props: { text: "a" } } }));
  assert.ok(v2.ok && v2.version === 2);
  const none = await checkDocument(JSON.stringify({ body: { type: "text" } }));
  assert.ok(none.ok && none.version === 1);
  const single = await checkDocument(JSON.stringify({ type: "text", props: { text: "a" } }));
  assert.ok(single.ok && single.version === 1);
});

test("キーの順を変えず、日本語・絵文字・結合文字をそのまま保つ", async () => {
  const text = `{"body":{"type":"text","props":{"text":"が❤️👨‍👩‍👧 全角ＡＢＣ"}},"version":1}`;
  const checked = await checkDocument(text);
  assert.ok(checked.ok);
  assert.equal(checked.body, text);
});

test("JSON として読めないものは 400", async () => {
  for (const text of ["", "{", "{'a':1}", "undefined"]) {
    const checked = await checkDocument(text);
    assert.ok(!checked.ok && checked.status === 400 && checked.code === "invalidJson", text);
  }
});

test("スキーマに合わないものは 422 で、問題の場所を返す。ノード単体なら場所から /body を外す", async () => {
  const doc = await checkDocument(JSON.stringify({ body: { type: "column", children: [{ type: 5 }] } }));
  assert.ok(!doc.ok && doc.status === 422);
  assert.deepEqual(doc.problems?.map((problem) => problem.path), ["/body/children/0/type"]);
  const rootArray = await checkDocument("[]");
  assert.ok(!rootArray.ok && rootArray.status === 422);
  const single = await checkDocument(JSON.stringify({ type: "column", children: [{ type: 5 }] }));
  assert.ok(!single.ok && single.status === 422);
  assert.deepEqual(single.problems?.map((problem) => problem.path), ["/children/0/type"]);
});

test("大きさの上限: cap-1・cap は検査に進み、cap+1 は 413", async () => {
  // `{"body":{"type":"text","props":{"text":"aaa…"}}}` を、指定のバイト数ちょうどにする。
  const make = (bytes: number) => {
    const shell = '{"body":{"type":"text","props":{"text":""}}}';
    return shell.replace('""', `"${"a".repeat(bytes - shell.length)}"`);
  };
  for (const bytes of [MAX_DOCUMENT_BYTES - 1, MAX_DOCUMENT_BYTES]) {
    const checked = await checkDocument(make(bytes));
    assert.ok(checked.ok, `${bytes}`);
  }
  const over = await checkDocument(make(MAX_DOCUMENT_BYTES + 1));
  assert.ok(!over.ok && over.status === 413);
  // 文字数ではなく UTF-8 のバイト数で数える（「あ」は 3 バイト）。
  const multibyte = await checkDocument(`{"body":{"type":"text","props":{"text":"${"あ".repeat(MAX_DOCUMENT_BYTES / 3)}"}}}`);
  assert.ok(!multibyte.ok && multibyte.status === 413);
});

test("深さの上限: cap-1・cap は検査に進み（スキーマで弾かれる）、cap+1 は 400 tooDeep。空入力は 0", async () => {
  assert.equal(depthOf(null), 0);
  assert.equal(depthOf({}), 1);
  assert.equal(depthOf(JSON.parse(nested(MAX_DEPTH))), MAX_DEPTH);
  for (const depth of [MAX_DEPTH - 1, MAX_DEPTH]) {
    const checked = await checkDocument(nested(depth));
    assert.ok(!checked.ok && checked.code === "schemaViolation", `${depth}`);
  }
  const over = await checkDocument(nested(MAX_DEPTH + 1));
  assert.ok(!over.ok && over.code === "tooDeep");
  // JSON.parse の再帰を超える深さでも落ちない（400 で返す）。
  const huge = await checkDocument(nested(100_000));
  assert.ok(!huge.ok && huge.status === 400);
});

test("保存すると値が変わる数は 422: 有限でない数・±2^53 以上の整数。2^53-1 と小数は受ける", async () => {
  const doc = (n: string) => `{"state":{"n":${n}},"body":{"type":"text"}}`;
  for (const n of ["1e400", "-1e400", "9007199254740992", "-9007199254740992", "1e300"]) {
    const checked = await checkDocument(doc(n));
    assert.ok(!checked.ok && checked.code === "unstableNumber", n);
    assert.deepEqual(checked.problems?.map((problem) => problem.path), ["/state/n"]);
  }
  for (const n of ["9007199254740991", "-9007199254740991", "0.1", "1.5e-300"]) {
    const checked = await checkDocument(doc(n));
    assert.ok(checked.ok, n);
    assert.equal(checked.body, doc(String(Number(n))));
  }
  // JSON Pointer の ~ と / を符号化した場所を返す。
  const escaped = await checkDocument(`{"body":{"type":"text"},"state":{"a/b~c":1e400}}`);
  assert.ok(!escaped.ok);
  assert.deepEqual(escaped.problems?.map((problem) => problem.path), ["/state/a~1b~0c"]);
});
test("datePicker の format に ' を並べても、検査は決まった時間で終わる（スキーマの正規表現が後戻りし続けない）", { timeout: 60_000 }, () => {
  // 正規表現の後戻りは同じスレッドからは止められないので、別のプロセスで検査し、終わらなければ時間切れで落とす。
  const source = `
    import { checkDocument } from ${JSON.stringify(new URL("../src/document.ts", import.meta.url).href)};
    const format = "'".repeat(200) + "a";
    const checked = await checkDocument(JSON.stringify({ body: { type: "datePicker", props: { bind: "day", format } } }));
    console.log(checked.ok ? "ok" : checked.code);
  `;
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", source], {
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(run.error, undefined, `検査が 10 秒で終わらない（${String(run.error)}）`);
  assert.equal(run.status, 0, run.stderr.slice(-2000));
  // 英字の a は書式に書けないので、スキーマ違反として断る。
  assert.equal(run.stdout.trim(), "schemaViolation");
});

