import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { sliderPosition, sliderRange, sliderTrack } from "../src/slider-stops.ts";

interface Case {
  readonly name: string;
  readonly fn: string;
  readonly props: JsonObject;
  readonly value: Json;
  readonly expected: Json;
}

/** 両実装と同じ表（模型が期待値を決めた行も）で、つまみの位置を比べる。 */
for (const file of ["slider.json", "slider-model-random.json"]) {
  test(`${file}: つまみの位置`, () => {
    const cases = JSON.parse(readFileSync(new URL(`../../../schema/samples/inputs/${file}`, import.meta.url), "utf8")).cases as Case[];
    let compared = 0;
    for (const c of cases) {
      if (c.fn === "sliderValue") assert.equal(sliderPosition(sliderTrack(c.props), c.value), c.expected, c.name);
      else if (c.fn === "sliderBounds") assert.deepEqual(sliderRange(sliderTrack(c.props), c.value), c.expected, c.name);
      else continue;
      compared++;
    }
    assert.ok(compared > 20, `比べた行が少ない: ${compared}`);
  });
}
