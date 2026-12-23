import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { confettiPieces } from "../src/confetti.ts";

type Row = { count: number; colors: string[]; origin: "bottom" | "top"; duration: number; seed: number; width: number | string; height: number | string; ms: number | string; pieces: Array<Record<string, number | string>> };

const table = JSON.parse(readFileSync(new URL("../../../schema/samples/confetti/frames.json", import.meta.url), "utf8")) as { rows: Row[] };
const number = (v: number | string): number => (typeof v === "number" ? v : v === "Infinity" ? Infinity : v === "-Infinity" ? -Infinity : NaN);

test("キャンバスの紙吹雪は、共有の表（両 OS のコアと同じ式）と同じ片を出す", () => {
  let compared = 0;
  for (const row of table.rows) {
    const actual = confettiPieces(row, number(row.width), number(row.height), number(row.ms));
    assert.deepEqual(actual.map((p) => p.index), row.pieces.map((p) => p.index), `ms ${row.ms}`);
    actual.forEach((piece, i) => {
      const expected = row.pieces[i];
      assert.ok(expected !== undefined);
      assert.equal(piece.shape, expected.shape);
      for (const key of ["x", "y", "width", "height", "rotation", "squash"] as const) {
        assert.ok(Math.abs(piece[key] - (expected[key] as number)) < 1e-5, `${key} of piece ${piece.index} at ${row.ms}`);
      }
      const a = [1, 3, 5, 7].map((k) => parseInt(piece.color.slice(k, k + 2), 16));
      const e = [1, 3, 5, 7].map((k) => parseInt((expected.color as string).slice(k, k + 2), 16));
      a.forEach((v, k) => assert.ok(Math.abs(v - (e[k] ?? -1)) <= 1, `color of piece ${piece.index}: ${piece.color} vs ${expected.color}`));
      compared += 1;
    });
  }
  assert.ok(compared > 50);
});
