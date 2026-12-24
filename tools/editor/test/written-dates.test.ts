import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { countDate, datesAt, hasAfter, keepSeconds, pastCountdowns, replaceDate, staleDayTexts, staleDays, writtenDates } from "../src/written-dates.ts";
import { COUNTDOWN_END } from "../src/templates.ts";
import { placedNode } from "../src/tree.ts";

const END = "2026-12-31T23:59:59+09:00";
const NEXT = "2027-03-10T23:59:59+09:00";
const countdown = `あと${"か\u3099"}❤️ \${durationParts(timestamp('${END}') - env.now).days}日 \${formatDuration(timestamp( "${END}" ) - env.now, 'HH')}`;

test("式の中の日時を、同じものは 1 つにして抜き出す", () => {
  assert.deepEqual(writtenDates({ text: countdown, more: [`\${timestamp('${NEXT}') > env.now}`] }), [END, NEXT]);
  assert.deepEqual(writtenDates({ text: countdown, more: [`\${timestamp('${NEXT}') > env.now}`] }, true), [END]);
});

test("読めない日時・式でない文字・空は抜き出さない", () => {
  assert.deepEqual(writtenDates(`\${timestamp('あした')}\${timestamp('2026-12-31')}`), []);
  assert.deepEqual(writtenDates(`timestamp('${END}')`), []);
  for (const value of ["", null, 3, [], {}, undefined] as Array<Json | undefined>) assert.deepEqual(writtenDates(value), []);
});

test("同じ日時だけを、日本語・絵文字・結合文字を残したまま全部替える", () => {
  const document: Json = { body: { type: "text", visible: `\${env.now < timestamp('${END}')}`, props: { text: countdown, note: `timestamp('${END}')` } } };
  assert.equal(countDate(document, END), 2);
  const next = replaceDate(document, END, NEXT) as { body: { visible: string; props: { text: string; note: string } } };
  assert.equal(next.body.props.text, countdown.replaceAll(END, NEXT));
  assert.equal(next.body.visible, `\${env.now < timestamp('${NEXT}')}`);
  assert.equal(next.body.props.note, `timestamp('${END}')`);
  assert.equal(countDate(next, END), 0);
  assert.deepEqual(replaceDate(document, NEXT, END), document);
});

test("分が同じなら元の秒を残す", () => {
  assert.equal(keepSeconds("2027-03-10T23:59:00+09:00", END), NEXT);
  assert.equal(keepSeconds("2027-03-10T10:00:00+09:00", END), "2027-03-10T10:00:00+09:00");
});

test("もう過ぎたカウントダウンを、画面ごとに 1 つ知らせる", () => {
  const draft = (part: Json): Json => ({ body: { type: "column", children: [{ type: "text", props: { text: "春のセール" } }, part] } });
  const run = (part: Json, now: number) => pastCountdowns([{ name: "spring", draft: draft(part) }, { name: "broken", draft: null }], now, () => "春", (stamp) => stamp.slice(0, 10));
  const end = Date.parse(END);
  const part: Json = { type: "text", props: { text: countdown } };
  assert.deepEqual(run(part, end - 1), []);
  const [found] = run(part, end);
  assert.equal(found?.at, "/body/children/1");
  assert.match(found?.text ?? "", /画面「春」.*2026-12-31/);
  // 始まりの日時など、残り時間を数えていないもの・期間が終わって出ない部品は知らせない。
  assert.deepEqual(run({ type: "text", props: { text: `\${env.now >= timestamp('${END}') ? '開催中' : 'まもなく'}` } }, end), []);
  assert.deepEqual(run({ ...(part as object), visible: `\${env.now < timestamp('${END}')}` } as Json, end), []);
});

test("終わりの日を書いた文字が、残り時間の終わりと違うものだけを知らせる", () => {
  const zone = "Asia/Tokyo";
  const run = (texts: string[], end = NEXT) => staleDayTexts({ body: { type: "column", children: [...texts.map((text) => ({ type: "text", props: { text } })), { type: "text", props: { text: countdown.replaceAll(END, end) } }] } }, zone).map(({ text }) => text);
  const old = ["12.31 (木) 23:59 まで", "2026年12月31日終了❤️", "１２／３１まで", "2026/12/31 締め切り", "12/1〜12/31 まで", "2026年3月10日まで", "2026-12-31 まで", "締切：12/31", "3/10〜3/20 まで"];
  assert.deepEqual(run(old), old);
  assert.deepEqual(run(["3.10 (水) まで", "3/1〜3/10 まで", "3月10日終了", "12/31 発売", "最大 1.5倍 まで", "5.10円まで", "4.5インチまで", "サイズ 7.5 まで", "10.5号まで", "Ver 2.1 まで", "品番 12-31 まで", "2027年3月10日まで", "2027-03-10 まで", "締切：3/10", "12/20 発売、3/10 まで", "14/31 まで", "ポイント 2.5 % まで", ""]), []);
  // 0 時ちょうどに終わるなら前の日でもよい。
  assert.deepEqual(run(["12/31まで", "1/1 0:00 まで", "1/2まで"], "2027-01-01T00:00:00+09:00"), ["1/2まで"]);
  // 残り時間の無い画面では何も言わない。
  assert.deepEqual(staleDayTexts({ body: { type: "text", props: { text: old[0] as string } } }, zone), []);
  const draft: Json = { body: { type: "column", children: [{ type: "text", props: { text: old[0] as string } }, { type: "text", props: { text: old[1] as string } }, { type: "text", props: { text: countdown.replaceAll(END, NEXT) } }] } };
  const [found, ...rest] = staleDays([{ name: "spring", draft }, { name: "broken", draft: null }], zone, () => "春");
  assert.equal(rest.length, 0);
  assert.equal(found?.at, "/body/children/0/props/text");
  assert.match(found?.text ?? "", /「春」の「12\.31.*など 2 か所/);
});

test("部品の締め切り（expiresAt）も同じ日時なら一緒に替える", () => {
  const at = (stamp: string): Json => ({ body: { type: "column", expiresAt: stamp, children: [{ type: "text", props: { text: countdown.replaceAll(END, stamp), expiresAt: END } }] } });
  const next = replaceDate(at(END), END, NEXT) as { body: { expiresAt: string; children: Array<{ props: { expiresAt: string } }> } };
  assert.equal(next.body.expiresAt, NEXT);
  // 部品のキーでない同じ名前の文字は触らない。
  assert.equal(next.body.children[0]?.props.expiresAt, END);
  assert.equal(countDate(at(END), END), 2);
});

const at = (...indexes: number[]) => indexes.map((index) => ({ slot: "children", index }));

test("カウントダウンは、外の枠・中の文字のどれを選んでも、まとまりごと終わりを選び直せる", () => {
  const countdown = placedNode("template:countdown");
  const root: JsonObject = { type: "column", children: [countdown, countdown] };
  assert.deepEqual(datesAt(root, at(1)), { dates: [COUNTDOWN_END], scope: at(1) });
  assert.deepEqual(datesAt(root, at(1, 0)), { dates: [COUNTDOWN_END], scope: at(1) });
  assert.deepEqual(datesAt(root, at(1, 2)), { dates: [COUNTDOWN_END], scope: at(1) });
  assert.deepEqual(datesAt(root, at(1, 1)), { dates: [COUNTDOWN_END], scope: null }, "残り時間そのものは画面の中で全部");
  assert.equal(hasAfter(countdown, COUNTDOWN_END), true);
  assert.equal(hasAfter({ type: "column", children: [{ type: "text", props: { text: `あと\${timestamp('${COUNTDOWN_END}') - env.now}` } }] }, COUNTDOWN_END), false);
});

test("大きな枠・期間だけの部品では、残り時間の欄を出さない", () => {
  const texts = Array.from({ length: 7 }, (_, i): JsonObject => ({ type: "text", props: { text: `文 ${i}` } }));
  assert.deepEqual(datesAt({ type: "column", children: [placedNode("template:countdown"), ...texts] }, []).dates, []);
  assert.deepEqual(datesAt({ type: "column", children: [{ type: "text", visible: `\${env.now < timestamp('${COUNTDOWN_END}')}` }] }, at(0)).dates, []);
  assert.deepEqual(datesAt({ type: "text" }, at(3)).dates, []);
});

test("終わりに自分で消える残り時間も、過ぎていれば知らせる。外の期間が終わったものは知らせない", () => {
  const countdown = placedNode("template:countdown");
  const past = (body: JsonObject) => pastCountdowns([{ name: "a", draft: { version: 1, body } }], Date.parse(COUNTDOWN_END) + 1, () => "春", (stamp) => stamp).map((found) => found.at);
  assert.deepEqual(past(countdown), ["/body/children/1"]);
  assert.deepEqual(past({ type: "column", children: [{ ...countdown, visible: `\${env.now < timestamp('${COUNTDOWN_END}')}` }] }), []);
});
