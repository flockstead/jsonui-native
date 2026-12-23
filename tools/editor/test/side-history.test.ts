import assert from "node:assert/strict";
import { test } from "node:test";
import { record, redo, startHistory, undo } from "../src/history.ts";
import { historyStep, mapHistory, recordSide, type SideChange } from "../src/side-history.ts";
import { withDoc, withoutDoc, type Docs } from "../src/workspace.ts";

const docs = (home: string): Docs => new Map([["home", { text: home }]]);
const theme = (before: string, after: string): SideChange => ({ kind: "theme", name: null, before, after });

test("画面と画面の外の変更を、した順に 1 つずつ戻し・やり直す", () => {
  let h = startHistory(docs("a"));
  h = recordSide(h, theme("t0", "t1"));
  h = record(h, withDoc(h.present, "home", { text: "b" }));

  const first = historyStep(h, undo, "undo");
  assert.equal(first?.side, null);
  assert.deepEqual(first?.history.present.get("home"), { text: "a" });
  const second = historyStep(first!.history, undo, "undo");
  assert.equal(second?.side?.value, "t0");
  assert.equal(historyStep(second!.history, undo, "undo"), null, "これ以上戻れない");

  const again = historyStep(second!.history, redo, "redo");
  assert.equal(again?.side?.value, "t1");
  const last = historyStep(again!.history, redo, "redo");
  assert.equal(last?.side, null);
  assert.deepEqual(last?.history.present.get("home"), { text: "b" });
});

test("同じまとまりの続けた変更は 1 段。別の下書き・別のまとまりは分ける", () => {
  let h = startHistory(docs("a"));
  h = recordSide(h, theme("t0", "t1"), "side 1");
  h = recordSide(h, theme("t1", "t2"), "side 1");
  assert.equal(h.past.length, 1);
  assert.equal(historyStep(h, undo, "undo")?.side?.value, "t0");
  h = recordSide(h, { kind: "app", name: "main", before: "x", after: "y" }, "side 1");
  assert.equal(h.past.length, 2, "まとまりの名前が同じでも、違う下書きなら分ける");
  h = recordSide(h, theme("t2", "t3"), "side 2");
  assert.equal(h.past.length, 3);
});

test("画面を一緒に変えた段は、画面も下書きも戻る", () => {
  const start = startHistory(docs("a"));
  const h = recordSide(start, { kind: "components", name: "store", before: "c0", after: "c1" }, null, withDoc(start.present, "home", { text: "b" }));
  const back = historyStep(h, undo, "undo");
  assert.equal(back?.side?.value, "c0");
  assert.deepEqual(back?.history.present.get("home"), { text: "a" });
});

test("中身の変わらない段は飛ばす（⌘Z を押して何も起きないことが無い）", () => {
  let h = startHistory(docs("a"));
  h = record(h, docs("b"));
  h = record(h, docs("b"));
  assert.deepEqual(historyStep(h, undo, "undo")?.history.present.get("home"), { text: "a" });
});

test("画面を足しても消しても、画面の外の変更は戻せる", () => {
  let h = recordSide(startHistory(docs("a")), theme("t0", "t1"));
  h = mapHistory(h, (d) => withDoc(d, "sale", { text: "s" }));
  h = mapHistory(h, (d) => withoutDoc(d, "sale"));
  assert.equal(historyStep(h, undo, "undo")?.side?.value, "t0");
});
