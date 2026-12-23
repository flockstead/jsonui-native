import assert from "node:assert/strict";
import { test } from "node:test";
import { withDataSources } from "../src/sample-data.ts";
import { readsNow, visibleAtSomeTime } from "../src/any-time.ts";

const period = "env.now >= timestamp('2026-12-20T00:00:00+09:00') && env.now < timestamp('2027-01-01T00:00:00+09:00')";

test("readsNow は env.now を読む式だけ", () => {
  assert.equal(readsNow("${env.now > 0}"), true);
  assert.equal(readsNow("${ env . now > 0}"), true);
  assert.equal(readsNow("${state.env.now}"), false);
  assert.equal(readsNow("${myenv.now}"), false);
  assert.equal(readsNow("${env.nowX}"), false);
  assert.equal(readsNow("env.now"), false);
  assert.equal(readsNow(true), false);
});

test("期間・期間の外・終わった後は、どれかの時刻で出るので出す", () => {
  assert.equal(visibleAtSomeTime(`\${${period}}`, {}), true);
  assert.equal(visibleAtSomeTime(`\${!(${period})}`, {}), true);
  assert.equal(visibleAtSomeTime("${env.now >= timestamp('2027-01-01T00:00:00+09:00')}", {}), true);
  assert.equal(visibleAtSomeTime("${env.now < 1797000000000}", {}), true);
});

test("時刻のほかの条件はそのまま評価する", () => {
  assert.equal(visibleAtSomeTime(`\${${period} && state.loggedIn}`, { state: { loggedIn: false } }), false);
  assert.equal(visibleAtSomeTime(`\${${period} && state.loggedIn}`, { state: { loggedIn: true } }), true);
  assert.equal(visibleAtSomeTime("${env.now < 0}", {}), false);
  assert.equal(visibleAtSomeTime("${state.open}", { state: { open: false } }), false);
});

test("公開期間を付けた、届いた中身があれば出す部品も出す。ほかの条件で決まるなら出さない", () => {
  const scope = { state: { off: false }, data: withDataSources(undefined, { items: { request: { endpoint: "x" } } }) ?? null };
  const shelf = "(data.items.status != 'success' || length(data.items.value.items) > 0)";
  assert.equal(visibleAtSomeTime(`\${${period} && ${shelf}}`, scope), true);
  assert.equal(visibleAtSomeTime(`\${env.now < 0 && ${shelf}}`, scope), false);
  assert.equal(visibleAtSomeTime(`\${${period} && state.off && ${shelf}}`, scope), false);
});
