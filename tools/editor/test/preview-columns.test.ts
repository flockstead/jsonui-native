import assert from "node:assert/strict";
import { test } from "node:test";
import { gridColumns, wrapStyle } from "../src/preview-columns.ts";

test("折り返しの並び: minColumnWidth は同じ幅の列（子の数まで）、無ければ行を寄せる", () => {
  assert.deepEqual(wrapStyle({ wrap: true }), { display: "flex", flexWrap: "wrap" });
  assert.deepEqual(wrapStyle({ wrap: true, lineAlignment: "center" }), { display: "flex", flexWrap: "wrap", justifyContent: "center" });
  assert.deepEqual(wrapStyle({ wrap: true, lineAlignment: "end" }), { display: "flex", flexWrap: "wrap", justifyContent: "flex-end" });
  assert.deepEqual(wrapStyle({ wrap: true, lineAlignment: "middle" }), { display: "flex", flexWrap: "wrap" });
  const columns = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 159.75px), 1fr))", justifyItems: "start" };
  assert.deepEqual(wrapStyle({ wrap: true, minColumnWidth: 160, lineAlignment: "center" }), columns);
});

test("grid の列: minColumnWidth は columns より優先し、読めない値は columns で並べる", () => {
  assert.equal(gridColumns({}), "repeat(2, minmax(0, 1fr))");
  assert.equal(gridColumns({ columns: 3, minColumnWidth: 160 }), "repeat(auto-fill, minmax(min(100%, 159.75px), 1fr))");
  assert.equal(gridColumns({ columns: 3, minColumnWidth: 1 }), "repeat(auto-fill, minmax(min(100%, 0.75px), 1fr))");
  for (const bad of [0.5, 0, -1, 10001, "160", "@space/m", null]) assert.equal(gridColumns({ columns: 3, minColumnWidth: bad }), "repeat(3, minmax(0, 1fr))");
  assert.equal(gridColumns({ columns: 13 }), "repeat(2, minmax(0, 1fr))");
});

test("横に上限の無い所では、minColumnWidth を書かないときと同じに並べる", () => {
  assert.deepEqual(wrapStyle({ wrap: true, minColumnWidth: 160, lineAlignment: "center" }, true), { display: "flex", flexWrap: "nowrap" });
  assert.equal(gridColumns({ columns: 3, minColumnWidth: 160 }, true), "repeat(3, minmax(0, 1fr))");
});
