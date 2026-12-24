import assert from "node:assert/strict";
import { test } from "node:test";
import { differsFrom, endFromText } from "../src/end-days.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { periodOf } from "../src/period.ts";
import { periodOffer, staleDays, staleDayTexts, stalePeriodTexts } from "../src/written-dates.ts";

const ZONE = "Asia/Tokyo";
const NOW = Date.parse("2026-12-23T12:00:00+09:00");

test("文字の終わりの日から、期間の終わりを決める", () => {
  const end = (text: string) => endFromText(text, NOW, ZONE);
  assert.equal(end("12 月 31 日まで❤️"), "2027-01-01T00:00");
  assert.equal(end("１／１０（日）まで"), "2027-01-11T00:00");
  assert.equal(end("12.31 (木) 23:59 まで"), "2026-12-31T23:59");
  assert.equal(end("12/1〜12/25 まで"), "2026-12-26T00:00");
  assert.equal(end("12/23まで"), "2026-12-24T00:00");
  assert.equal(end("2027年2月28日終了"), "2027-03-01T00:00");
  assert.equal(end("12月28日〜31日まで"), "2027-01-01T00:00");
  assert.equal(end("12/28(月)〜31(木)まで"), "2027-01-01T00:00");
  assert.equal(end("2026年12月24日〜31日まで"), "2027-01-01T00:00");
  assert.equal(end("12/31 10:00〜18:00 まで"), "2026-12-31T18:00");
  assert.equal(end("12月31日 10:00から18:00まで"), "2026-12-31T18:00");
  assert.equal(end("12/31 6:00 PM まで"), "2026-12-31T18:00");
  assert.equal(end("12月31日 午後6時30分まで"), "2026-12-31T18:30");
  assert.equal(end("12/31の18時半まで"), "2026-12-31T18:30");
  assert.equal(end("12月31日 0時まで"), "2026-12-31T00:00");
  assert.equal(end("12/31 24:00 まで"), "2027-01-01T00:00");
  assert.equal(end("12/31 (木・祝) 23:59 まで"), "2026-12-31T23:59");
  assert.equal(end("締切：12/31"), "2027-01-01T00:00");
  assert.equal(end("12月31日迄"), "2027-01-01T00:00");
  assert.equal(endFromText("12/31まで", Date.parse("2027-01-02T09:00:00+09:00"), ZONE), null);
  assert.equal(endFromText("2/29まで", Date.parse("2028-02-01T09:00:00+09:00"), ZONE), "2028-03-01T00:00");
  assert.equal(endFromText("12/31まで", Date.parse("2027-01-01T01:00:00+09:00"), "America/New_York"), "2027-01-01T00:00");
  // 過ぎた日・無い日・2 つある・日付が無い。
  for (const text of ["2025年12月31日まで", "12/23 11:00 まで", "2/30まで", "A は 12/25 まで、B は 12/31 まで", "本日まで", "12/31 発売", "", "12/22まで", "本セールは12/20に終了しました", "12月31日の正午まで", "12/24 発送分のご注文締切は12/23 15:00 です", "12/25 発売。在庫がなくなり次第終了", "最大1/2まで割引", "2/29まで"]) assert.equal(end(text), null, text);
});

test("0 時ちょうどの終わりは、前の日とも合う", () => {
  const end = Date.parse("2027-01-01T00:00:00+09:00");
  assert.deepEqual(["12/31まで", "1/1まで", "12/30まで", "終了しました"].map((text) => differsFrom(text, [end], ZONE)), [false, true, true, false]);
  assert.deepEqual(["12/31まで", "1/1まで"].map((text) => differsFrom(text, [end], ZONE, true)), [false, false]);
  assert.equal(differsFrom("12月28日〜31日まで", [end], ZONE), false);
  assert.equal(differsFrom("12/31まで", [Date.parse("2026-12-31T00:00:00+09:00")], ZONE), true);
});

test("期間を付けた部品の、終わりと違う日を書いた文字を知らせる", () => {
  const banner = (visible: string | undefined, text = "12 月 31 日まで"): Json => ({ type: "@component/promo", args: { title: "冬の🎄", note: text }, ...(visible === undefined ? {} : { visible }) });
  const run = (...children: Json[]) => stalePeriodTexts({ body: { type: "column", children } }, ZONE).map(({ at }) => at);
  assert.deepEqual(run(banner(until("2027-01-16T00:00:00+09:00"))), ["/body/children/0/args/note"]);
  assert.deepEqual(run(banner(until("2027-01-01T00:00:00+09:00")), banner(undefined), banner("${data.a.value}")), []);
  assert.deepEqual(run(banner("${!(env.now < timestamp('2027-01-16T00:00:00+09:00'))}")), []);
  // 包む部品に期間があるときも見る。
  assert.deepEqual(run({ type: "column", visible: until("2027-01-16T00:00:00+09:00"), children: [banner(undefined)] }), ["/body/children/0/children/0/args/note"]);
  const [found] = staleDays([{ name: "home", draft: { body: banner(until("2027-01-16T00:00:00+09:00")) } }], ZONE, () => "ホーム");
  assert.match(found?.text ?? "", /ホーム.*12 月 31 日まで.*出す期間の終わり/);
});

const text = (value: string, visible?: string): Json => ({ type: "text", props: { text: value }, ...(visible === undefined ? {} : { visible }) });
const until = (stamp: string) => `\${env.now < timestamp('${stamp}')}`;
const JAN1 = "2027-01-01T00:00:00+09:00";
const JAN16 = "2027-01-16T00:00:00+09:00";

test("入れ子の期間は、早いほうの終わりで比べる", () => {
  const outer = (child: Json): Json => ({ body: { type: "column", visible: until(JAN16), children: [child] } });
  assert.deepEqual(stalePeriodTexts(outer(text("12/31まで", until(JAN1))), ZONE), []);
  // 内側が始まりだけなら、外側の終わりを引き継ぐ。
  assert.equal(stalePeriodTexts(outer(text("12/31まで", "${env.now >= timestamp('2026-12-01T00:00:00+09:00')}")), ZONE).length, 1);
  assert.deepEqual(stalePeriodTexts(outer(text("12/31まで", `\${!(env.now < timestamp('${JAN1}'))}`)), ZONE), []);
});

test("期間か残り時間のどちらかに合う文字は知らせない", () => {
  const count = (stamp: string) => text(`\${formatDuration(timestamp('${stamp}') - env.now, 'd')} 日`);
  const page = (...children: Json[]): Json => ({ body: { type: "column", children } });
  assert.deepEqual(staleDayTexts(page(count("2026-12-25T23:59:00+09:00"), text("12/31まで", until(JAN1))), ZONE), []);
  assert.deepEqual(stalePeriodTexts(page(count("2026-12-31T23:59:00+09:00"), text("12/31まで", until("2027-01-04T00:00:00+09:00"))), ZONE), []);
});

test("終わりの無い部品に、書いてある日で消えるように勧める", () => {
  const offer = (node: Json) => periodOffer(node as JsonObject, periodOf((node as JsonObject).visible) ?? { start: null, end: null, rest: null }, NOW, ZONE);
  const banner = (...children: Json[]): Json => ({ type: "column", children });
  assert.deepEqual(offer({ type: "@component/promo", args: { title: "冬❤️", note: "12 月 31 日まで" } }), { text: "12 月 31 日まで", local: "2027-01-01T00:00", stamp: JAN1 });
  assert.equal(offer(banner(text("SALE"), text("12/31まで")))?.stamp, JAN1);
  // 広い範囲・中が自分の期間を持つ・日が 2 つ・決めきれない文字が混ざる・ほかの時刻の条件・始まりより前。
  assert.equal(offer(banner(...["a", "b", "c", "d", "e"].map((word) => text(word)), text("12/31まで"))), null);
  assert.equal(offer(banner(text("12/31まで", until(JAN1)))), null);
  assert.equal(offer(banner(text("12/31まで"), text("12/28まで"))), null);
  assert.equal(offer(banner(text("A は 12/25 まで、B は 12/28 まで"), text("12/31まで"))), null);
  assert.equal(offer(text("12/31まで", `\${timestamp('${JAN1}') > env.now}`)), null);
  assert.equal(offer(text("12/31まで", "${env.now >= timestamp('2027-02-01T00:00:00+09:00')}")), null);
  assert.equal(offer(text("12/31まで", until(JAN16))), null);
  assert.equal(offer(text("SALE")), null);
});
