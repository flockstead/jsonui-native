import assert from "node:assert/strict";
import type { Json } from "../src/json.ts";
import { test } from "node:test";
import { withDataSources } from "../src/sample-data.ts";
import { readsNow, replacedNow, visibleAtSomeTime } from "../src/any-time.ts";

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

test("同じ枠で入れ替わりに出る部品は、今出ないほうを描かない", () => {
  const at = Date.parse("2026-12-31T00:00:00+09:00");
  const text = (visible?: string, words = "あと ${env.now} 秒") => ({ type: "text", props: { text: words }, ...(visible === undefined ? {} : { visible }) });
  const before = "${env.now < timestamp('2026-12-31T00:00:00+09:00')}";
  const after = "${env.now >= timestamp('2026-12-31T00:00:00+09:00')}";
  const page = (...children: object[]) => ({ type: "column", children }) as unknown as Json;
  const paths = (root: Json, now: number) => [...replacedNow(root, now)].map((path) => (JSON.parse(path) as Array<{ index: number }>).at(-1)?.index);
  assert.deepEqual(paths(page(text(before), text(), text(after)), at - 1), [2]);
  assert.deepEqual(paths(page(text(before), text(), text(after)), at), [0]);
  // 入れ替わる相手が無い・時刻がずれている・ほかの条件が付くなら、今までどおり描く。
  assert.deepEqual(paths(page(text(after), text()), at - 1), []);
  assert.deepEqual(paths(page(text(before), text("${env.now >= timestamp('2027-01-05T00:00:00+09:00')}")), at - 1), []);
  assert.deepEqual(paths(page(text(before), text("${env.now >= timestamp('2026-12-31T00:00:00+09:00') && (state.a)}")), at - 1), []);
  // 「期間の外だけ出す」と期間の組。
  const during = "${env.now >= timestamp('2026-12-31T00:00:00+09:00') && env.now < timestamp('2027-01-05T00:00:00+09:00')}";
  assert.deepEqual(paths(page(text(during), text(during.replace("${", "${!(").replace("}", ")}"))), at - 1), [0]);
  // 残り時間を出さない予約どうしの入れ替えは、両方とも描く。
  assert.deepEqual(paths(page(text(before, "年末"), text(), text(after, "新年")), at), []);
});
