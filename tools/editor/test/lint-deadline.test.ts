// 読み込む JSON は信用できない入力。崩れやすい書き方の検査（lintDocument）は、選んでいる画面が変わるたびに
// 描く途中で同期に走るので、長い visible の式があっても止まらない（長さに比例する時間で終わる）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { lintDocument } from "../src/lint.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

/** 期限（ミリ秒）。長さに比例する実装なら 1 ミリ秒もかからない。 */
const DEADLINE_MS = 1000;

/** 括弧を n 重にくくった条件。 */
const wrapped = (n: number, inner: string): string => `\${${"(".repeat(n)}${inner}${")".repeat(n)}}`;

test("括弧を何重にもくくった visible でも、検査の答えは変わらない（外側の括弧は外して比べる）", () => {
  for (const n of [0, 1, 2, 255, 256, 257]) {
    const document: Json = {
      version: 1,
      body: {
        type: "column",
        children: [
          { type: "text", props: { text: "開く ☕" }, visible: wrapped(n, "state.open") },
          { type: "text", props: { text: "閉じる" }, visible: "${!state.open}", transition: "fade" },
        ],
      },
    };
    assert.deepEqual(
      lintDocument(document).map((warning) => warning.path),
      ["/body/children/1"],
      `括弧 ${n} 重`,
    );
  }
});

test("括弧だけが並ぶ長い visible（スキーマに通り、保存できる大きさ）でも、期限までに終わる", () => {
  // 80KB ほど。配信の Worker が受ける上限（256KB）より小さい。
  const document: Json = {
    version: 1,
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "開く" }, visible: wrapped(40_000, "state.open") },
        { type: "text", props: { text: "閉じる" }, visible: "${!state.open}", transition: "fade" },
      ],
    },
  };
  assert.ok(JSON.stringify(document).length < 256 * 1024);
  assert.deepEqual(validate(document), [], "スキーマには通る（visible に長さの決まりは無い）");
  const started = performance.now();
  const warnings = lintDocument(document);
  const elapsed = performance.now() - started;
  assert.ok(Array.isArray(warnings));
  assert.ok(elapsed < DEADLINE_MS, `lintDocument に ${Math.round(elapsed)} ミリ秒かかった（期限 ${DEADLINE_MS} ミリ秒）`);
});
