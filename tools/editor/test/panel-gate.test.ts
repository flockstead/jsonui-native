import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BUILTIN_TYPES } from "../src/catalog.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { contentFields, isLength, numberGate } from "../src/panel.ts";
import { newNode } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";

const validate = createValidator(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "jsonui.schema.json"), "utf8")) as Json);

/** 部品の欄に 1 つの値を書いた画面が、スキーマに通るか。 */
function passes(type: string, key: string, value: Json): boolean {
  const node = newNode(type);
  node.props = { ...(node.props as JsonObject | undefined), [key]: value };
  return validate({ version: 1, body: node }).length === 0;
}

test("長さの欄が書ける値は、スキーマの lengthValue に通る（@space/…・@radius/…だけ。打ちかけの @ や @color/… は書かない）", () => {
  const typed = ["@", "@s", "@space", "@space/", "@color/primary", "@spacing/m", "@radius"];
  const written = typed.filter((value) => isLength(value));
  const invalid = written.filter((value) => validate({ version: 1, body: { type: "stack", props: { width: value } } }).length > 0);
  assert.deepEqual(invalid, [], "欄が書くと言った値のうち、width に書くとスキーマに通らないもの");
  // 書ける値は、スキーマにも通る（前提）。
  for (const value of ["@space/m", "@radius/card", "${w}", 8, 0, 10000]) {
    assert.ok(isLength(value), String(value));
    assert.deepEqual(validate({ version: 1, body: { type: "stack", props: { width: value } } }), [], String(value));
  }
});

// 端の前後・整数でない値・負の数・大きな数を当てる。
const PROBES: readonly number[] = [-1e15, -1000, -1, -0.5, 0, 0.5, 1, 1.5, 2, 5, 6, 12, 13, 20, 21, 100, 101, 300, 301, 999, 1000, 1001, 10000, 10001, 100000, 100001, 4294967295, 4294967296, 1e15, 1e16];

test("数の内容の欄（grid の列の数・confetti の数など）の門番は、その欄のスキーマの範囲とそろう", () => {
  const mismatched: string[] = [];
  for (const type of BUILTIN_TYPES) {
    for (const field of contentFields(type)) {
      if (field.kind !== "number") continue;
      const gate = numberGate(field);
      for (const value of [...PROBES, "${n}"]) {
        // 欄が書くと言った値はスキーマに通り、書かないと言った値はスキーマも断る。
        if (gate(value) !== passes(type, field.key, value)) mismatched.push(`${type}.${field.key} = ${value}（門番 ${gate(value)}）`);
      }
    }
  }
  assert.deepEqual(mismatched, []);
});

test("slider の最小・最大には負の数が書け、刻みの 0 や grid の列の 0 は書かない", () => {
  const field = (type: string, key: string) => contentFields(type).find((f) => f.key === key);
  const min = field("slider", "min");
  const step = field("slider", "step");
  const columns = field("grid", "columns");
  assert.ok(min && step && columns);
  assert.ok(numberGate(min)(-50));
  assert.ok(!numberGate(step)(0));
  assert.ok(!numberGate(columns)(0));
  assert.ok(!numberGate(columns)(1.5));
  assert.ok(numberGate(columns)("${cols}"));
  assert.ok(!numberGate(columns)(Number.NaN));
});
