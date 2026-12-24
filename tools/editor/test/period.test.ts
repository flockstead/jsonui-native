import assert from "node:assert/strict";
import { test } from "node:test";
import { hiddenByPeriod, localOf, periodOf, periodPhase, stampOf, visibleOf, stampIn } from "../src/period.ts";

const A = "2026-12-20T00:00:00+09:00";
const B = "2026-12-31T23:59:00+09:00";

test("期間を visible の先頭に書き、読み戻す。ほかの条件はかっこで包んで残す", () => {
  const visible = visibleOf({ start: A, end: B, rest: "state.open || data.x.status == 'success'" });
  assert.equal(visible, `\${env.now >= timestamp('${A}') && env.now < timestamp('${B}') && (state.open || data.x.status == 'success')}`);
  assert.deepEqual(periodOf(visible), { start: A, end: B, rest: "state.open || data.x.status == 'success'" });
  // 始まりだけ・終わりだけ。
  assert.deepEqual(periodOf(visibleOf({ start: null, end: B, rest: null })), { start: null, end: B, rest: null });
  assert.deepEqual(periodOf(visibleOf({ start: A, end: null, rest: "(a) && (b)" })), { start: A, end: null, rest: "(a) && (b)" });
  // 全部消すと書かない（いつも出す）。
  assert.equal(visibleOf({ start: null, end: null, rest: "  " }), undefined);
  assert.equal(visibleOf({ start: null, end: null, rest: "state.open" }), "${state.open}");
});

test("期間の形でない条件は rest に全部入れる。式でない visible は期間とつなげない", () => {
  assert.deepEqual(periodOf("${state.open}"), { start: null, end: null, rest: "state.open" });
  assert.deepEqual(periodOf("${(a) && (b)}"), { start: null, end: null, rest: "(a) && (b)" });
  assert.deepEqual(periodOf(undefined), { start: null, end: null, rest: null });
  assert.equal(periodOf(true), null);
  assert.equal(periodOf("a${x}"), null);
  // 時差の無い日時は期間として読まない（timestamp が読めない）。
  assert.equal(periodOf("${env.now >= timestamp('2026-12-20T00:00')}")?.start, null);
});

test("端末の時刻と時差から日時を作る・戻す", () => {
  assert.equal(stampOf("2026-12-20T00:00", 540), A);
  assert.equal(stampOf("2026-12-20T00:00", -300), "2026-12-20T00:00:00-05:00");
  assert.equal(stampOf("2026-12-20T00:00", 330), "2026-12-20T00:00:00+05:30");
  assert.equal(stampOf("", 540), null);
  assert.equal(stampOf("12/20", 540), undefined);
  assert.equal(localOf(null), "");
  assert.equal(localOf("x"), "");
  // 往復（どの時差の端末でも同じ瞬間を指す）。
  const local = localOf(A);
  assert.equal(Date.parse(stampOf(local, -new Date(Date.parse(A)).getTimezoneOffset()) ?? ""), Date.parse(A));
});

test("段階：始まりの前・期間中・終わりちょうどからは終了", () => {
  const p = { start: A, end: B };
  assert.equal(periodPhase(p, Date.parse(A) - 1), "upcoming");
  assert.equal(periodPhase(p, Date.parse(A)), "live");
  assert.equal(periodPhase(p, Date.parse(B) - 1), "live");
  assert.equal(periodPhase(p, Date.parse(B)), "ended");
  assert.equal(periodPhase({ start: null, end: null }, 0), "none");
});

test("期間の外だけ出す（開催前・終了のお知らせ）：!(期間) と書き、読み戻す", () => {
  const visible = visibleOf({ start: A, end: B, rest: "state.lang == 'ja'", outside: true });
  assert.equal(visible, `\${!(env.now >= timestamp('${A}') && env.now < timestamp('${B}')) && (state.lang == 'ja')}`);
  assert.deepEqual(periodOf(visible), { start: A, end: B, rest: "state.lang == 'ja'", outside: true });
  assert.deepEqual(periodOf(visibleOf({ start: null, end: B, rest: null, outside: true })), { start: null, end: B, rest: null, outside: true });
  // 期間が無ければ外側の印は書かない。
  assert.equal(visibleOf({ start: null, end: null, rest: "a", outside: true }), "${a}");
  // 期間の形でない否定はそのまま条件。
  assert.deepEqual(periodOf("${!(state.open) && state.x}"), { start: null, end: null, rest: "!(state.open) && state.x" });
});

test("店の時間帯で日時を読み書きする（端末の時刻によらない）", async () => {
  const { localOf, stampOf, zoneOffsetAt, zoneName } = await import("../src/period.ts");
  // 東京は +9 時間（夏時間なし）
  assert.equal(zoneOffsetAt("Asia/Tokyo", "2026-12-20T00:00"), 540);
  assert.equal(stampOf("2026-12-20T00:00", 540), "2026-12-20T00:00:00+09:00");
  assert.equal(localOf("2026-12-19T15:00:00Z", "Asia/Tokyo"), "2026-12-20T00:00");
  // ニューヨークは冬 -5・夏 -4（切り替わりの前後）
  assert.equal(zoneOffsetAt("America/New_York", "2026-01-15T12:00"), -300);
  assert.equal(zoneOffsetAt("America/New_York", "2026-07-15T12:00"), -240);
  assert.equal(localOf("2026-07-15T16:00:00Z", "America/New_York"), "2026-07-15T12:00");
  // 読めない時間帯・値
  assert.equal(zoneOffsetAt("Nowhere/Land", "2026-12-20T00:00"), null);
  assert.equal(zoneOffsetAt("Asia/Tokyo", "きのう"), null);
  assert.equal(zoneName("Nowhere/Land"), "Nowhere/Land");
  assert.notEqual(zoneName("Asia/Tokyo"), "");
});

test("stampIn は、選んだ日時を時間帯の時刻として読む（空は null、読めない値・時間帯は undefined）", () => {
  assert.equal(stampIn("2026-12-31T23:59", "Asia/Tokyo"), "2026-12-31T23:59:00+09:00");
  assert.equal(stampIn("", "Asia/Tokyo"), null);
  assert.equal(stampIn("2026-12-31", "Asia/Tokyo"), undefined);
  assert.equal(stampIn("2026-12-31T23:59", "Nowhere/None"), undefined);
});

test("期間の外では、ほかの条件がまだ決まらなくても出ないと決まる。ちょうど始まりは出て、ちょうど終わりは出ない", () => {
  const [a, b] = [Date.parse(A), Date.parse(B)];
  const inside = visibleOf({ start: A, end: B, rest: "data.x.value.on == true" });
  assert.deepEqual([a - 1, a, b - 1, b].map((now) => hiddenByPeriod(inside, now)), [true, false, false, true]);
  const outside = visibleOf({ start: A, end: B, rest: null, outside: true });
  assert.deepEqual([a - 1, a, b - 1, b].map((now) => hiddenByPeriod(outside, now)), [false, true, true, false]);
  assert.equal(hiddenByPeriod("${data.x.value.on == true}", a), false);
  assert.equal(hiddenByPeriod(undefined, a), false);
  assert.equal(hiddenByPeriod(false, a), false);
});

test("期間の後ろに || や ? : がかっこ無しで続く式は、期間とは読まない（期間の外でも出ることがある）", () => {
  const period = `env.now >= timestamp('${A}')`;
  for (const source of [`${period} && state.a || state.b`, `${period} && state.a ? false : true`, `!(${period}) && state.a || state.b`, `${period} && (state.q == '(') || (state.b)`]) {
    assert.deepEqual(periodOf(`\${${source}}`), { start: null, end: null, rest: source });
    assert.equal(hiddenByPeriod(`\${${source}}`, Date.parse(A) - 1), false);
  }
  assert.equal(periodOf(`\${${period} && state.a && (state.b || state.c)}`)?.start, A);
});
