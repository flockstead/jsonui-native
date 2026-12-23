import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chartAxis, chartSmooth } from "../src/chart-layout.ts";

// 両実装の ChartLayoutTest と同じ共有の表 schema/samples/chart/layout.json の、エディタの見た目が使う所（縦の軸・なめらかな線）。
type Row = { name: string; kind: string; [key: string]: unknown };
const table = JSON.parse(readFileSync(new URL("../../../schema/samples/chart/layout.json", import.meta.url), "utf8")) as { cases: Row[] };

const close = (actual: number | undefined, expected: number | undefined, name: string): void => {
  assert.ok(actual !== undefined && expected !== undefined, name);
  assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${name}: ${actual} != ${expected}`);
};

test("なめらかな線の制御点が共有の表と同じ", () => {
  const rows = table.cases.filter((c) => c.kind === "smooth");
  assert.ok(rows.length >= 5);
  for (const row of rows) {
    const expected = row.expect as [number, number][];
    const actual = chartSmooth(row.values as number[]);
    assert.equal(actual.length, expected.length, row.name);
    actual.forEach(([c1, c2], i) => {
      close(c1, expected[i]?.[0], row.name);
      close(c2, expected[i]?.[1], row.name);
    });
  }
});

test("1 つの系列のグラフの縦の軸が共有の表と同じ", () => {
  // 積み上げ・複合でない行だけ（積み上げの合計はエディタの見た目の側で作る）。
  const rows = table.cases.filter((c) => c.kind === "chart" && c.stacked !== true && (c.values as unknown[]).length === 1 && c.seriesVariants === undefined);
  assert.ok(rows.length >= 5);
  for (const row of rows) {
    const values = (row.values as (number | null)[][])[0]?.filter((v): v is number => v !== null) ?? [];
    const expect = row.expect as { lower: number; upper: number; ticks: number[] };
    const axis = chartAxis(values, row.variant !== "line", (row.min as number | null) ?? undefined, (row.max as number | null) ?? undefined);
    close(axis.lower, expect.lower, row.name);
    close(axis.upper, expect.upper, row.name);
    assert.equal(axis.ticks.length, expect.ticks.length, row.name);
    axis.ticks.forEach((t, i) => close(t, expect.ticks[i], row.name));
  }
});
