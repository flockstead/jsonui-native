import assert from "node:assert/strict";
import { test } from "node:test";
import { localInputOf, msOfLocalInput, nextMidnight } from "../src/preview-time.ts";

test("datetime-local の値とミリ秒を行き来する（端末の時刻）", () => {
  const ms = new Date(2026, 11, 20, 0, 0).getTime();
  assert.equal(localInputOf(ms), "2026-12-20T00:00");
  assert.equal(msOfLocalInput("2026-12-20T00:00"), ms);
  assert.equal(msOfLocalInput(""), null);
  assert.equal(msOfLocalInput("2026-12-20"), null);
  assert.equal(msOfLocalInput("2026-13-40T99:99"), null);
});

test("選び始めは次の 0:00", () => {
  assert.equal(nextMidnight(new Date(2026, 11, 19, 9, 30).getTime()), new Date(2026, 11, 20, 0, 0).getTime());
  assert.equal(nextMidnight(new Date(2026, 11, 31, 23, 59).getTime()), new Date(2027, 0, 1, 0, 0).getTime());
});
