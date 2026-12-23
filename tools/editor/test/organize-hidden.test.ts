import assert from "node:assert/strict";
import { test } from "node:test";
import { archivedCount, archivedScreenNames, hiddenScreens } from "../src/organize.ts";

const at = "2026-12-14T03:00:00.000Z";

test("アーカイブした画面の名前は画面の札だけ（部品の束の札は入れない）", () => {
  const meta = {
    "sale-2025": { archivedAt: at },
    "sale-2026": { archivedAt: null },
    "_components.sale": { archivedAt: at },
    "日本語-画面": { archivedAt: at },
  };
  assert.deepEqual([...archivedScreenNames(meta)].sort(), ["sale-2025", "日本語-画面"]);
  assert.deepEqual([...archivedScreenNames(new Map(Object.entries(meta)))].sort(), ["sale-2025", "日本語-画面"]);
  assert.equal(archivedScreenNames({}).size, 0);
});

test("隠すのは今ある画面のうちアーカイブしたものだけ、出すときは何も隠さない", () => {
  const archived = new Set(["sale-2025", "gone"]);
  const screens = ["sale-2025", "sale-2026", "home"];
  assert.deepEqual([...hiddenScreens(archived, screens, false)], ["sale-2025"]);
  assert.equal(hiddenScreens(archived, screens, true).size, 0);
  assert.equal(hiddenScreens(new Set(), screens, false).size, 0);
  assert.equal(hiddenScreens(archived, [], false).size, 0);
  // 消した画面の札が残っていても数えない
  assert.equal(archivedCount(archived, screens), 1);
  assert.equal(archivedCount(archived, []), 0);
});
