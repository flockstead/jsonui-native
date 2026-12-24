// 自動保存の様子（DraftSaver が知らせる SaveStatus）は、送り終えた時点の「今の中身」で決める。
// 送っている間に変わった中身が送れない（スキーマに合わない）なら「保存できない」、保存済みに戻っていれば「保存済み」。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { DraftSaver, type SaveStatus, type SendResult } from "../src/workspace.ts";

const doc = (text: string): Json => ({ version: 1, body: { type: "text", props: { text } } });

/** 送る関数を外から進められる偽物（workspace.test.ts と同じ）。 */
function harness(problems: (document: Json) => number = () => 0) {
  const sent: Array<{ name: string; document: Json; baseHash: string | null }> = [];
  const waiting: Array<(result: SendResult) => void> = [];
  const statuses: Array<[string, SaveStatus["kind"]]> = [];
  const saver = new DraftSaver({
    send: (name, document, baseHash) => {
      sent.push({ name, document, baseHash });
      return new Promise((resolve) => waiting.push(resolve));
    },
    problems,
    onStatus: (name, status) => statuses.push([name, status.kind]),
  });
  /** 待っている送信を 1 つ返す（マイクロタスクを回してから）。 */
  const answer = async (result: SendResult) => {
    const resolve = waiting.shift();
    assert.ok(resolve, "送っている要求が無い");
    resolve(result);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { saver, sent, statuses, answer, waiting };
}

test("送っている間にスキーマに合わない中身に変わったら、送り終えても「保存できない」のまま（「保存中」に戻さない）", async () => {
  const h = harness((document) => (JSON.stringify(document).includes("bad") ? 1 : 0));
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b ☕")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "saving"]);
  // 送っている間に、スキーマに合わない中身にした。
  void h.saver.update(new Map([["home", doc("bad")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "invalid"]);
  await h.answer({ ok: true, draftHash: "h2" });
  // 前の中身は保存できたが、今の中身は直すまで送らない。
  assert.equal(h.sent.length, 1, "スキーマに合わない中身は送らない");
  assert.equal(h.waiting.length, 0, "もう何も送っていない");
  assert.equal(h.saver.hasUnsaved, true);
  // 「保存中」（pending）と知らせると、何も送っていないのに上の帯が「保存中…」のまま止まり、「保存できない画面がある」が出ない。
  assert.deepEqual(h.statuses.at(-1), ["home", "invalid"]);
});

test("送っている間に保存済みの中身に戻したら、断られても「保存済み」（送っていない変更は無い）", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "saving"]);
  // 送っている間に取り消して、保存済みの中身に戻した。
  void h.saver.update(new Map([["home", doc("a")]]));
  await h.answer({ ok: false, status: 400, message: "boom" });
  assert.equal(h.waiting.length, 0);
  assert.deepEqual(h.saver.dirty(), []);
  assert.equal(h.saver.hasUnsaved, false);
  // 今の中身は保存済みと同じ。「送れなかった」のままだと、上の帯が「保存できない画面がある: home」のまま残る。
  assert.deepEqual(h.statuses.at(-1), ["home", "saved"]);
});

test("答えが届かなかった保存の後に元へ戻したら、サーバに残っていないかを送って確かめるまで「保存済み」と言わない", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  assert.equal(h.saver.touched("home", doc("a")), true, "送っている間は、元に戻していても、ほかの人の版に替えない");
  void h.saver.update(new Map([["home", doc("a")]]));
  await h.answer({ ok: false, status: 0, message: "切れた" });
  assert.equal(h.waiting.length, 1);
  assert.equal(h.saver.savedHash("home", doc("a")), null);
  assert.equal(h.saver.touched("home", doc("a")), true);
  await h.answer({ ok: true, draftHash: "h3" });
  assert.deepEqual(h.statuses.at(-1), ["home", "saved"]);
  assert.equal(h.saver.savedHash("home", doc("a")), "h3");
  assert.equal(h.saver.touched("home", doc("a")), false);
});

test("止まった画面を合わせるための読み込みが通信で失敗したら、止めたままにせず後で送り直す", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  await h.answer({ ok: false, status: 412, message: "ほか" });
  h.saver.postpone("home", "切れた");
  assert.deepEqual(h.statuses.at(-1), ["home", "failed"]);
  assert.equal(h.saver.conflicted("home"), false);
  void h.saver.retry();
  assert.equal(h.waiting.length, 1);
});

test("スキーマに合わない中身から、前に送れなかった中身に戻したら、「スキーマに合わない」のままにしない", async () => {
  const h = harness((document) => (JSON.stringify(document).includes("bad") ? 1 : 0));
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  await h.answer({ ok: false, status: 500, message: "boom" });
  assert.deepEqual(h.statuses.at(-1), ["home", "failed"]);
  // スキーマに合わない中身にしてから、取り消して、送れなかった中身に戻した。
  void h.saver.update(new Map([["home", doc("bad")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "invalid"]);
  void h.saver.update(new Map([["home", doc("b")]]));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.saver.hasUnsaved, true);
  // 今の中身はスキーマに合う。同じ中身を送り直さないなら「送れなかった」、送り直すなら「保存中」。
  // 「スキーマに合わない所が 1 件あるので保存しない（直すと保存する）」のままだと、直っているのに保存されず、理由も違う。
  const last = h.statuses.at(-1);
  assert.ok(last !== undefined && (last[1] === "failed" || last[1] === "saving"), `今の様子: ${JSON.stringify(last)}（送った回数 ${h.sent.length}）`);
});
