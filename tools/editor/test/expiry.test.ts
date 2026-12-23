import assert from "node:assert/strict";
import { test } from "node:test";
import { expiresAtStamp, expiresAtText, expiresAtValue, isExpiresAt, withExpiresAt } from "../src/expiry.ts";

test("締め切りの欄の文字と値（空は書かない・数字だけは数にする）", () => {
  assert.equal(expiresAtText(undefined), "");
  assert.equal(expiresAtText(null), "");
  assert.equal(expiresAtText(1798729200000), "1798729200000");
  assert.equal(expiresAtText("2026-12-31T23:59:00+09:00"), "2026-12-31T23:59:00+09:00");
  assert.equal(expiresAtText(true), "true");
  assert.equal(expiresAtValue(""), undefined);
  assert.equal(expiresAtValue("   "), undefined);
  assert.equal(expiresAtValue(" 1798729200000 "), 1798729200000);
  assert.equal(expiresAtValue("2026-12-31T23:59:00Z"), "2026-12-31T23:59:00Z");
  assert.equal(expiresAtValue("${data.sale.value.endsAt}"), "${data.sale.value.endsAt}");
});

test("ライブラリが読める締め切りか（仕様 1.1 節。時差の無い日時・日付だけ・10^15 を超える数は読めない）", () => {
  for (const ok of ["", "0", "-5", "1798729200000", "1000000000000000", "-1000000000000000", "2026-12-31T23:59:00+09:00", "2026-12-31T14:59:00Z", "${data.sale.value.endsAt}", "${timestamp(state.end) + 60000}"]) {
    assert.equal(isExpiresAt(ok), true, ok);
  }
  for (const ng of ["1000000000000001", "2026-12-31T23:59:00", "2026-12-31", "true", "あした", "２０２６-12-31T23:59:00Z", "${state.}", "締切 ⏰"]) {
    assert.equal(isExpiresAt(ng), false, ng);
  }
});

test("expiresAt を書き換えた写し（ほかのキーと順はそのまま、undefined なら消す）", () => {
  const node = { type: "text", props: { text: "残り" }, onExpire: [] };
  const set = withExpiresAt(node, "2026-12-31T23:59:00+09:00");
  assert.deepEqual(Object.keys(set), ["type", "props", "onExpire", "expiresAt"]);
  assert.equal("expiresAt" in node, false, "元は変えない");
  assert.equal("expiresAt" in withExpiresAt(set, undefined), false);
});

test("日時を選ぶ欄で出せる締め切りか（式・読めない値・遠すぎる年は文字の欄）", () => {
  assert.equal(expiresAtStamp(undefined), null);
  assert.equal(expiresAtStamp(null), null);
  assert.equal(expiresAtStamp("2026-12-31T23:59:00+09:00"), "2026-12-31T14:59:00.000Z");
  assert.equal(expiresAtStamp(Date.UTC(2026, 11, 31, 14, 59)), "2026-12-31T14:59:00.000Z");
  for (const value of ["${data.sale.value.endsAt}", "あした", "2026-12-31", "", true, {}, 1e15, -1e15]) assert.equal(expiresAtStamp(value), undefined, String(value));
});
