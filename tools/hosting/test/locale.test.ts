import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { matchLocale, normalizeLocale } from "../src/locale.ts";

const samples = join(import.meta.dirname, "../../../schema/samples/locale");
const load = (name: string) => JSON.parse(readFileSync(join(samples, name), "utf8"));

test("言語タグの読み方は Swift・Kotlin と同じ表（tags.json）", () => {
  const rows = load("tags.json").tags as Array<{ input: string; tag: string | null }>;
  assert.ok(rows.length > 30);
  for (const row of rows) assert.equal(normalizeLocale(row.input), row.tag, row.input);
});

test("版の選び方（match.json）", () => {
  const cases = load("match.json").cases as Array<{ name: string; available: string[]; query: string | null; acceptLanguage: string | null; expect: string | null }>;
  assert.ok(cases.length > 20);
  for (const c of cases) assert.equal(matchLocale(c.available, c.query, c.acceptLanguage), c.expect, c.name);
});
