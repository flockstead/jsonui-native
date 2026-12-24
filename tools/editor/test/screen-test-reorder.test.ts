import assert from "node:assert/strict";
import { test } from "node:test";
import { screenTestReorder } from "../src/screen-test-reorder.ts";

// 両実装はコアの List が項目を切るので、エディタだけ自分で数える。
for (const [count, moves] of [[0, false], [1, false], [2, true], [9_999, true], [10_000, true], [10_001, false]] as const) {
  test(`${count} 行の list を並べ替え${moves ? "られる" : "られない"}`, () => {
    const rows = Array.from({ length: count }, (_, i) => i);
    const result = screenTestReorder("list", { items: rows, reorder: { bind: "rows" } }, 0, 1, { rows });
    assert.equal(typeof result === "object" && "value" in result, moves);
  });
}
