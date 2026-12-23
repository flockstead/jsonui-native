import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_HISTORY, record, redo, startHistory, undo } from "../src/history.ts";

test("取り消し・やり直し: 戻って進み、新しい変更でやり直しの先を捨てる", () => {
  let h = startHistory(0);
  h = record(h, 1);
  h = record(h, 2);
  h = undo(h);
  assert.equal(h.present, 1);
  h = redo(h);
  assert.equal(h.present, 2);
  h = undo(undo(h));
  assert.equal(h.present, 0);
  assert.equal(undo(h), h, "これ以上戻れない");
  h = record(h, 5);
  assert.deepEqual([h.past, h.present, h.future], [[0], 5, []]);
  assert.equal(redo(h), h, "やり直す先が無い");
  assert.equal(record(h, 5), h, "同じ値は段を作らない");
});

test("取り消し: 同じまとまりの変更は 1 段。別のまとまり・取り消しで区切る", () => {
  let h = startHistory("");
  h = record(h, "a", "props text");
  h = record(h, "ab", "props text");
  h = record(h, "abc", "props text");
  assert.deepEqual(h.past, [""]);
  h = record(h, "abc!", "props title");
  assert.deepEqual(h.past, ["", "abc"]);
  h = undo(h);
  h = record(h, "abcd", "props title");
  assert.deepEqual(h.past, ["", "abc"], "取り消しの後は新しい段");
  // まとまりの無い変更は毎回 1 段。
  h = record(record(h, "x"), "y");
  assert.equal(h.past.length, 4);
});

test("取り消し: 戻れる数の上限（cap-1・cap・cap+1）", () => {
  for (const [changes, kept] of [
    [MAX_HISTORY - 1, MAX_HISTORY - 1],
    [MAX_HISTORY, MAX_HISTORY],
    [MAX_HISTORY + 1, MAX_HISTORY],
  ] as const) {
    let h = startHistory(0);
    for (let i = 1; i <= changes; i++) h = record(h, i);
    assert.equal(h.past.length, kept, String(changes));
    // 一番古いものから捨てる。
    assert.equal(h.past[0], changes - kept);
  }
});
