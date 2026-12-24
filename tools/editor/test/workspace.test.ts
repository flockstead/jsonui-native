import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { blankScreen, DraftSaver, stoppedReason, isTemporaryFailure, dropPart, freeScreenNames, newScreenNames, nextScreenName, nextSelection, pruneSelection, selectedPaths, unreadScreens, withDoc, withoutDoc, type Docs, type SaveStatus, type Selection, type SendResult } from "../src/workspace.ts";
import type { Path } from "../src/tree.ts";

const doc = (text: string): Json => ({ version: 1, body: { type: "text", props: { text } } });

/** 送る関数を外から進められる偽物。送った順と中身を記録する。 */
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

test("withDoc は元の表を変えず、同じ値なら同じ表を返す", () => {
  const a = doc("a");
  const docs: Docs = new Map([["home", a]]);
  assert.equal(withDoc(docs, "home", a), docs);
  const next = withDoc(docs, "home", doc("b"));
  assert.notEqual(next, docs);
  assert.deepEqual(docs.get("home"), a);
  assert.deepEqual(next.get("home"), doc("b"));
  assert.equal(withDoc(docs, "new", null).has("new"), true);
});

test("nextScreenName はまだ無い名前を返す", () => {
  assert.equal(nextScreenName([]), "screen");
  assert.equal(nextScreenName(["screen"]), "screen2");
  assert.equal(nextScreenName(["screen", "screen2", "screen3"]), "screen4");
  assert.equal(nextScreenName(["a"], "detail"), "detail");
});

test("blankScreen は縦にスクロールし、中の column に見出しのテキストを 1 つ持つ画面", () => {
  const screen = blankScreen("設定") as { body: { type: string; props: Record<string, unknown>; children: Array<{ type: string; children: Array<{ props: { text: string } }> }> } };
  assert.equal(screen.body.type, "scroll");
  assert.deepEqual(screen.body.props, { width: "fill", height: "fill" });
  assert.equal(screen.body.children[0]?.type, "column");
  assert.equal(screen.body.children[0]?.children[0]?.props.text, "設定");
});

test("保存済みと違う画面だけを、編集の元にしたハッシュを付けて送る", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  h.saver.remember("detail", doc("x"), "h2");
  void h.saver.update(new Map([["home", doc("a")], ["detail", doc("x")]]));
  assert.equal(h.sent.length, 0);
  void h.saver.update(new Map([["home", doc("b")], ["detail", doc("x")]]));
  assert.deepEqual(h.sent, [{ name: "home", document: doc("b"), baseHash: "h1" }]);
  assert.equal(h.saver.savedHash("home", doc("b")), null);
  await h.answer({ ok: true, draftHash: "h3" });
  assert.equal(h.saver.savedHash("home", doc("b")), "h3");
  assert.deepEqual(h.saver.dirty(), []);
  assert.equal(h.saver.hasUnsaved, false);
});

test("送っている間に変わったら、送り終えてから新しい中身を新しいハッシュで送る", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  void h.saver.update(new Map([["home", doc("c")]]));
  // 送っている最中は、2 つ目を同時に送らない（同じハッシュで送ると後の方が断られる）。
  assert.equal(h.sent.length, 1);
  await h.answer({ ok: true, draftHash: "h2" });
  assert.deepEqual(h.sent[1], { name: "home", document: doc("c"), baseHash: "h2" });
  await h.answer({ ok: true, draftHash: "h3" });
  assert.equal(h.sent.length, 2);
  assert.equal(h.saver.savedHash("home", doc("c")), "h3");
});

test("取り消しで保存済みの中身に戻ったら、送らない", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  void h.saver.update(new Map([["home", doc("a")]]));
  await h.answer({ ok: true, draftHash: "h2" });
  // b を保存したので、a に戻した今はもう一度送る。
  assert.deepEqual(h.sent[1], { name: "home", document: doc("a"), baseHash: "h2" });
});

test("ほかで保存されていたら（412）その画面は送らなくなり、読み込み直すと戻る", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("b")]]));
  await h.answer({ ok: false, status: 412, message: "conflict" });
  assert.deepEqual(h.statuses.at(-1), ["home", "conflict"]);
  void h.saver.update(new Map([["home", doc("c")]]));
  assert.equal(h.sent.length, 1);
  h.saver.remember("home", doc("server"), "h9");
  void h.saver.update(new Map([["home", doc("d")]]));
  assert.deepEqual(h.sent[1], { name: "home", document: doc("d"), baseHash: "h9" });
});

test("止まった画面を合わせて続けると、サーバの版のハッシュで、合わせた中身を送る（替える前の中身は送らない）", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  h.saver.remember("detail", doc("x"), "h2");
  void h.saver.update(new Map([["home", doc("b")], ["detail", doc("x")]]));
  await h.answer({ ok: false, status: 412, message: "conflict" });
  assert.deepEqual([h.saver.conflicted("home"), h.saver.baseText("home")], [true, JSON.stringify(doc("a"))]);
  h.saver.settle("home", doc("theirs"), "h9", doc("merged"));
  assert.deepEqual([h.saver.conflicted("home"), h.statuses.at(-1)], [false, ["home", "saved"]]);
  void h.saver.retry();
  assert.deepEqual(h.sent[1], { name: "home", document: doc("merged"), baseHash: "h9" });
  assert.equal(h.saver.baseText("無い画面"), null);
});

test("送れなかった中身は送り直さず、ほかの画面は続けて送る。変えたらまた送る", async () => {
  const h = harness();
  h.saver.remember("a", doc("1"), "ha");
  h.saver.remember("b", doc("1"), "hb");
  void h.saver.update(new Map([["a", doc("2")], ["b", doc("2")]]));
  await h.answer({ ok: false, status: 500, message: "boom" });
  assert.deepEqual(h.statuses.find(([, kind]) => kind === "failed"), ["a", "failed"]);
  assert.equal(h.sent[1]?.name, "b");
  await h.answer({ ok: true, draftHash: "hb2" });
  assert.equal(h.sent.length, 2);
  void h.saver.update(new Map([["a", doc("2")], ["b", doc("2")]]));
  assert.equal(h.sent.length, 2);
  void h.saver.update(new Map([["a", doc("3")], ["b", doc("2")]]));
  assert.deepEqual(h.sent[2], { name: "a", document: doc("3"), baseHash: "ha" });
});

test("ログイン切れも、間をあけて送り直す。理由は、待てば直るもの以外だけを 1 つずつ出す", async () => {
  const waiting: Array<() => void> = [];
  const statuses = new Map<string, SaveStatus>();
  let status = 401;
  const saver = new DraftSaver({
    send: async () => (status === 200 ? { ok: true, draftHash: "new" } : { ok: false, status, message: `理由 ${status}` }),
    problems: () => 0,
    onStatus: (name, now) => void statuses.set(name, now),
    retryLater: (run) => void waiting.push(run),
  });
  saver.remember("a", doc("1"), "ha");
  saver.remember("b", doc("1"), "hb");
  await saver.update(new Map([["a", doc("2")], ["b", doc("2")]]));
  assert.deepEqual([waiting.length, stoppedReason(statuses)], [1, "理由 401"]);
  status = 503;
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([waiting.length, stoppedReason(statuses)], [1, null]);
  status = 200;
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([saver.hasUnsaved, stoppedReason(statuses), stoppedReason(new Map())], [false, null, null]);
});

test("通信が切れた・サーバの一時的な失敗は、少し待って送り直す。頼むのは 1 つだけ。中身や権限の失敗では頼まない", async () => {
  const waiting: Array<() => void> = [];
  const waits: number[] = [];
  const sent: string[] = [];
  let status: number | null = 0;
  const saver = new DraftSaver({
    send: async (name) => {
      sent.push(name);
      return status === null ? { ok: true, draftHash: "new" } : { ok: false, status, message: "x" };
    },
    problems: () => 0,
    onStatus: () => {},
    retryLater: (run, ms) => {
      waiting.push(run);
      waits.push(ms);
    },
  });
  saver.remember("a", doc("1"), "ha");
  saver.remember("b", doc("1"), "hb");
  await saver.update(new Map([["a", doc("2")], ["b", doc("2")]]));
  assert.deepEqual([sent, waiting.length], [["a", "b"], 1]);
  // 続けて失敗したら、待つ時間を延ばす。
  sent.length = 0;
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([sent, waiting.length, waits], [["a", "b"], 1, [5000, 10_000]]);
  status = null;
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, ["a", "b", "a", "b"]);
  assert.equal(saver.hasUnsaved, false);
  status = 400;
  await saver.update(new Map([["a", doc("3")], ["b", doc("2")]]));
  assert.equal(waiting.length, 0);
  // 待って送り直すのは、一時的に失敗したものだけ（a の 400 はそのまま）。
  status = 503;
  sent.length = 0;
  await saver.update(new Map([["a", doc("3")], ["b", doc("3")]]));
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, ["b", "b"]);
  // 人がやり直したときは、同じ中身でも送る。
  sent.length = 0;
  await saver.retry();
  assert.deepEqual(sent, ["a", "b"]);
  // 読み込み直したら、前の送り直しは何も送らない（捨てた変更を保存しない）。
  sent.length = 0;
  saver.reset([]);
  waiting.pop()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, []);
  assert.deepEqual([0, 408, 429, 500, 503, 400, 401, 403, 413, 499].map(isTemporaryFailure), [true, true, true, true, true, false, false, false, false, false]);
});

test("送る関数が投げても止まらず、失敗として知らせる", async () => {
  const saver = new DraftSaver({
    send: async () => {
      throw new Error("network");
    },
    problems: () => 0,
    onStatus: (name, status) => statuses.push([name, status]),
  });
  const statuses: Array<[string, SaveStatus]> = [];
  saver.remember("home", doc("a"), "h1");
  await saver.update(new Map([["home", doc("b")]]));
  assert.deepEqual(statuses.at(-1), ["home", { kind: "failed", message: "network", retrying: true }]);
  // 送れなかった変更は残っている（閉じる前に止める）。
  assert.equal(saver.hasUnsaved, true);
});

test("スキーマに合わない画面は送らず、直したら送る", async () => {
  const h = harness((document) => (JSON.stringify(document).includes("bad") ? 2 : 0));
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("bad")]]));
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.statuses.at(-1), ["home", "invalid"]);
  void h.saver.update(new Map([["home", doc("good")]]));
  assert.equal(h.sent.length, 1);
});

test("新しい画面は If-Match を付けずに送る。覚えていない画面・下書きの無い画面は送らない", async () => {
  const h = harness();
  h.saver.rememberNew("fresh");
  void h.saver.update(new Map<string, Json | null>([["fresh", doc("a")], ["unknown", doc("b")], ["empty", null]]));
  assert.deepEqual(h.sent, [{ name: "fresh", document: doc("a"), baseHash: null }]);
  await h.answer({ ok: true, draftHash: "h1" });
  assert.equal(h.sent.length, 1);
});

test("adopt: 親が足した画面は新しい画面として送る。覚えている画面・下書きの無い画面は覚え直さない（#1715）", async () => {
  const h = harness();
  h.saver.remember("home", doc("a"), "h1");
  const docs = new Map<string, Json | null>([["home", doc("a")], ["added", doc("b")], ["empty", null]]);
  assert.deepEqual(h.saver.adopt(docs), ["added"]);
  assert.deepEqual(h.saver.adopt(docs), []);
  void h.saver.update(docs);
  assert.deepEqual(h.sent, [{ name: "added", document: doc("b"), baseHash: null }]);
  await h.answer({ ok: true, draftHash: "h2" });
  // 保存できたら、消すときはサーバから消す（「保存中」で待たない）。
  assert.deepEqual(h.saver.deletion("added", doc("b")), { kind: "server", hash: "h2" });
  assert.deepEqual(h.saver.deletion("home", doc("a")), { kind: "server", hash: "h1" });
});

const screen = (...texts: string[]): Json => ({ version: 1, body: { type: "column", children: texts.map((text) => ({ type: "text", props: { text } })) } });

test("dropPart: 部品の一覧から新しい部品を置く", () => {
  const docs: Docs = new Map([["home", screen("a")]]);
  const result = dropPart(docs, { kind: "new", type: "button" }, "home", { parent: [], slot: "children", index: 1 });
  assert.deepEqual(result?.path, [{ slot: "children", index: 1 }, { slot: "children", index: 0 }]);
  assert.deepEqual((result?.docs.get("home") as { body: { children: Json[] } }).body.children[1], { type: "column", props: { width: "fill", padding: { horizontal: 16, vertical: 8 } }, children: [{ type: "button", props: { title: "ボタン" } }] });
  assert.deepEqual(docs.get("home"), screen("a"));
});

test("dropPart: 同じ画面の中で動かす", () => {
  const docs: Docs = new Map([["home", screen("a", "b", "c")]]);
  const result = dropPart(docs, { kind: "move", screen: "home", path: [{ slot: "children", index: 0 }] }, "home", { parent: [], slot: "children", index: 3 });
  assert.deepEqual(result?.docs.get("home"), screen("b", "c", "a"));
  assert.deepEqual(result?.path, [{ slot: "children", index: 2 }]);
});

test("dropPart: 別の画面へ移すと、元の画面から外れて行き先に入る", () => {
  const docs: Docs = new Map([["home", screen("a", "b")], ["detail", screen("x")]]);
  const result = dropPart(docs, { kind: "move", screen: "home", path: [{ slot: "children", index: 1 }] }, "detail", { parent: [], slot: "children", index: 0 });
  assert.deepEqual(result?.docs.get("home"), screen("a"));
  assert.deepEqual(result?.docs.get("detail"), screen("b", "x"));
  assert.deepEqual(result?.path, [{ slot: "children", index: 0 }]);
});

test("dropPart: 置けない所・根・読めない画面・無い画面は null", () => {
  const docs: Docs = new Map<string, Json | null>([["home", screen("a")], ["broken", { body: 1 }], ["empty", null]]);
  const into = { parent: [], slot: "children", index: 0 };
  assert.equal(dropPart(docs, { kind: "new", type: "text" }, "home", null), null);
  assert.equal(dropPart(docs, { kind: "new", type: "text" }, "broken", into), null);
  assert.equal(dropPart(docs, { kind: "new", type: "text" }, "empty", into), null);
  assert.equal(dropPart(docs, { kind: "new", type: "text" }, "nowhere", into), null);
  assert.equal(dropPart(docs, { kind: "move", screen: "home", path: [] }, "home", into), null);
  assert.equal(dropPart(docs, { kind: "move", screen: "home", path: [] }, "broken", into), null);
  // 自分の中へは動かせない。
  const nested: Docs = new Map([["home", { version: 1, body: { type: "column", children: [{ type: "row", children: [] }] } } as Json]]);
  assert.equal(dropPart(nested, { kind: "move", screen: "home", path: [{ slot: "children", index: 0 }] }, "home", { parent: [{ slot: "children", index: 0 }], slot: "children", index: 0 }), null);
});

test("保存済みの中身に戻ったら（取り消しなど）、保存できない・保存中の印を「保存済み」に戻す", async () => {
  const h = harness((document) => (JSON.stringify(document).includes("bad") ? 1 : 0));
  h.saver.remember("home", doc("a"), "h1");
  void h.saver.update(new Map([["home", doc("bad")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "invalid"]);
  assert.equal(h.saver.hasUnsaved, true);
  void h.saver.update(new Map([["home", doc("a")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "saved"]);
  assert.equal(h.saver.hasUnsaved, false);
  // 送れなかったあとに戻したときも。
  void h.saver.update(new Map([["home", doc("b")]]));
  await h.answer({ ok: false, status: 400, message: "boom" });
  assert.deepEqual(h.statuses.at(-1), ["home", "failed"]);
  void h.saver.update(new Map([["home", doc("a")]]));
  assert.deepEqual(h.statuses.at(-1), ["home", "saved"]);
  // 戻したあとにもう一度 b にすると、また送る（送れなかった印は消えている）。
  void h.saver.update(new Map([["home", doc("b")]]));
  assert.equal(h.sent.length, 2);
});

test("読み込み直すと、送っている最中の応答は捨て、取れなかった画面は送らない", async () => {
  const h = harness();
  h.saver.reset([{ name: "home", document: doc("a"), hash: "h1" }]);
  void h.saver.update(new Map([["home", doc("b")]]));
  assert.equal(h.sent.length, 1);
  h.saver.reset([
    { name: "home", document: doc("server"), hash: "h9" },
    { name: "lost", document: null, hash: null, blocked: true },
  ]);
  // 読めなかった画面は、ほかの人と重なったのとは分けて知らせる。
  assert.deepEqual(h.statuses.at(-1), ["lost", "unread"]);
  assert.deepEqual(unreadScreens(new Map<string, SaveStatus>([["home", { kind: "saved" }], ["lost", { kind: "unread" }], ["both", { kind: "conflict" }]])), ["lost"]);
  await h.answer({ ok: true, draftHash: "h2" });
  // 古い応答で、読み込み直した中身を「保存済み」と書き換えない。
  assert.equal(h.saver.savedHash("home", doc("server")), "h9");
  assert.deepEqual(h.saver.dirty(), []);
  // 取れなかった画面に中身を入れても、If-Match なしで上書きしない。
  void h.saver.update(new Map([["home", doc("server")], ["lost", doc("imported")]]));
  assert.equal(h.sent.length, 1);
  assert.equal(h.saver.hasUnsaved, true);
});

test("dropPart: 同じ位置へ戻すだけの移動と、ノード 1 つの置き場所から別の画面への移動は null", () => {
  const docs: Docs = new Map([["home", screen("a", "b")], ["list", { version: 1, body: { type: "list", props: { items: "${items}" }, template: { type: "text" } } } as Json]]);
  assert.equal(dropPart(docs, { kind: "move", screen: "home", path: [{ slot: "children", index: 0 }] }, "home", { parent: [], slot: "children", index: 0 }), null);
  assert.equal(dropPart(docs, { kind: "move", screen: "home", path: [{ slot: "children", index: 0 }] }, "home", { parent: [], slot: "children", index: 1 }), null);
  assert.equal(dropPart(docs, { kind: "move", screen: "list", path: [{ slot: "template" }] }, "home", { parent: [], slot: "children", index: 0 }), null);
});

test("dropPart: ノードだけの画面と画面ドキュメントをまたいで移しても、どちらの形も、移した部品のキーの順も変えない", () => {
  const part: Json = { type: "button", id: "go", props: { title: "次へ" }, onTap: [{ type: "navigate", route: "x" }] };
  const docs: Docs = new Map([["doc", { version: 1, body: { type: "column", children: [part] } } as Json], ["bare", { type: "row", children: [] } as Json]]);
  const result = dropPart(docs, { kind: "move", screen: "doc", path: [{ slot: "children", index: 0 }] }, "bare", { parent: [], slot: "children", index: 0 });
  assert.deepEqual(result?.docs.get("doc"), { version: 1, body: { type: "column", children: [] } });
  const moved = (result?.docs.get("bare") as { children: Json[] }).children[0];
  assert.deepEqual(Object.keys(moved as object), ["type", "id", "props", "onTap"]);
  assert.deepEqual(moved, part);
});

test("blankScreen はスキーマに合う（日本語の名前でも）", async () => {
  const { readFileSync } = await import("node:fs");
  const { createValidator } = await import("../src/validate.ts");
  const schema = JSON.parse(readFileSync(new URL("../../../schema/sdui.schema.json", import.meta.url), "utf8")) as Json;
  const validate = createValidator(schema);
  assert.deepEqual(validate(blankScreen("screen2")), []);
  assert.deepEqual(validate(blankScreen("ホーム")), []);
});

test("Shift を押しながら押すと、同じ画面の部品を足す・外す。ほかの画面・Shift なしは選び直す", () => {
  const a = [{ slot: "children", index: 0 }];
  const b = [{ slot: "children", index: 1 }];
  const c = [{ slot: "children", index: 2 }];
  const one: Selection = { kind: "part", screen: "home", path: a };
  const two = nextSelection(one, { kind: "part", screen: "home", path: b }, true);
  assert.deepEqual(two, { kind: "part", screen: "home", path: b, others: [a] });
  const three = nextSelection(two, { kind: "part", screen: "home", path: c }, true);
  assert.deepEqual(selectedPaths(three), [a, b, c]);
  // 選んでいる部品をもう一度押すと外れ、残りの最後が path になる。
  assert.deepEqual(nextSelection(three, { kind: "part", screen: "home", path: c }, true), { kind: "part", screen: "home", path: b, others: [a] });
  assert.deepEqual(nextSelection(one, { kind: "part", screen: "home", path: a }, true), { kind: "screen", screen: "home" });
  // ほかの画面・Shift なし・画面を選んでいるときは、押した部品だけになる。
  assert.deepEqual(nextSelection(two, { kind: "part", screen: "detail", path: a }, true), { kind: "part", screen: "detail", path: a });
  assert.deepEqual(nextSelection(two, { kind: "part", screen: "home", path: c }, false), { kind: "part", screen: "home", path: c });
  assert.deepEqual(nextSelection({ kind: "screen", screen: "home" }, { kind: "part", screen: "home", path: a }, true), { kind: "part", screen: "home", path: a });
  assert.deepEqual(nextSelection(two, null, true), null);
  assert.deepEqual(selectedPaths(null), []);
});

test("木が変わったら、もう無い部品を選びから外す", () => {
  const p = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
  const root: Json = { type: "column", children: [{ type: "text" }, { type: "text" }] };
  const both: Selection = { kind: "part", screen: "home", path: p(1), others: [p(0)] };
  assert.equal(pruneSelection(both, root), both);
  assert.deepEqual(pruneSelection({ kind: "part", screen: "home", path: p(5), others: [p(0), p(1)] }, root), { kind: "part", screen: "home", path: p(1), others: [p(0)] });
  assert.deepEqual(pruneSelection({ kind: "part", screen: "home", path: p(5), others: [p(1)] }, root), { kind: "part", screen: "home", path: p(1) });
  assert.deepEqual(pruneSelection({ kind: "part", screen: "home", path: p(5) }, root), { kind: "screen", screen: "home" });
  assert.deepEqual(pruneSelection(both, null), { kind: "screen", screen: "home" });
  assert.equal(pruneSelection(null, root), null);
});

test("withoutDoc は元の表を変えず、無い名前なら同じ表を返す", () => {
  const docs: Docs = new Map([["home", doc("a")], ["menu", doc("b")]]);
  const next = withoutDoc(docs, "home");
  assert.deepEqual([...next.keys()], ["menu"]);
  assert.deepEqual([...docs.keys()], ["home", "menu"]);
  assert.equal(withoutDoc(docs, "gone"), docs);
});

test("画面を消すときは、最後に保存できたハッシュで消し、送っている最中だけ待つ", async () => {
  const { saver, answer } = harness();
  saver.reset([
    { name: "home", document: doc("a"), hash: "h1" },
    { name: "broken", document: null, hash: "h2", blocked: true },
  ]);
  assert.deepEqual(saver.deletion("home", doc("a")), { kind: "server", hash: "h1" });
  // 読めなかった画面は、読んだときのハッシュで消す。
  assert.deepEqual(saver.deletion("broken", null), { kind: "server", hash: "h2" });
  // 知らない画面・表に無い画面は待つ（消さない）。
  assert.deepEqual(saver.deletion("gone", doc("a")), { kind: "wait" });
  assert.deepEqual(saver.deletion("home", undefined), { kind: "wait" });
  // 送る前の変更があっても、送っていなければ最後に保存できたハッシュで消す（保存できない中身・衝突・送れなかった変更で詰まらない）。
  assert.deepEqual(saver.deletion("home", doc("b")), { kind: "server", hash: "h1" });
  // 送っている最中は、ほかの画面でも待つ。
  const sending = saver.update(new Map([["home", doc("b")], ["broken", null]]));
  assert.deepEqual(saver.deletion("broken", null), { kind: "wait" });
  await answer({ ok: true, draftHash: "h3" });
  await sending;
  assert.deepEqual(saver.deletion("home", doc("b")), { kind: "server", hash: "h3" });
});

test("一度も保存できていない画面は手元だけ消し、忘れた画面はもう送らない", async () => {
  const { saver, sent, statuses } = harness((document) => (JSON.stringify(document).includes("bad") ? 1 : 0));
  saver.reset([{ name: "home", document: doc("a"), hash: "h1" }]);
  saver.rememberNew("draft");
  // 保存できない中身のまま（送っていない）。
  await saver.update(new Map([["home", doc("a")], ["draft", doc("bad")]]));
  assert.equal(sent.length, 0);
  assert.deepEqual(saver.deletion("draft", doc("bad")), { kind: "local" });
  saver.forget("draft");
  assert.deepEqual(saver.deletion("draft", doc("bad")), { kind: "wait" });
  assert.equal(saver.hasUnsaved, false);
  // 忘れたあとに表に残っていても、送らない・知らせない。
  const before = statuses.length;
  await saver.update(new Map([["home", doc("a")], ["draft", doc("ok")]]));
  assert.equal(sent.length, 0);
  assert.equal(statuses.length, before);
});

test("送っている間に忘れた画面の応答は捨て、覚え直さない・知らせない", async () => {
  const { saver, statuses, answer } = harness();
  saver.reset([{ name: "home", document: doc("a"), hash: "h1" }]);
  const sending = saver.update(new Map([["home", doc("b")]]));
  saver.forget("home");
  const before = statuses.length;
  await answer({ ok: false, status: 412, message: "changed" });
  await sending;
  assert.equal(statuses.length, before);
  assert.deepEqual(saver.deletion("home", doc("b")), { kind: "wait" });
  assert.equal(saver.hasUnsaved, false);
});

test("新しい画面: 日本語の名前は見出しにして、英数字の名前は自動で付ける", () => {
  assert.deepEqual(newScreenNames("冬のセール", ["screen"]), { name: "screen2", title: "冬のセール" });
  assert.deepEqual(newScreenNames("  winter-sale ", []), { name: "winter-sale", title: "winter-sale" });
  assert.deepEqual(newScreenNames("", []), { name: "screen", title: "新しい画面" });
  assert.deepEqual(newScreenNames("セール❤️", [], "sale"), { name: "sale", title: "セール❤️" });
  // 英数字でも決まりに合わない（- で始まる・65 文字）なら見出しにする。
  assert.equal(newScreenNames("-a", []).name, "screen");
  assert.equal(newScreenNames("a".repeat(64), []).name, "a".repeat(64));
  assert.equal(newScreenNames("a".repeat(65), []).name, "screen");
});

test("自動で付けた名前をほかの人が使っていたら、次の番号にする（打った名前は変えない）", async () => {
  const others = new Set(["screen2", "screen3", "sale"]);
  const seen = new Set(["screen"]);
  const used = async (name: string) => others.has(name) && Boolean(seen.add(name));
  assert.deepEqual(await freeScreenNames("冬のセール", () => seen, "screen", used), { name: "screen4", title: "冬のセール" });
  assert.deepEqual(await freeScreenNames(" sale ", () => seen, "screen", used), { name: "sale", title: "sale" });
  // いつまでも空かないなら、止まる。
  let count = 0;
  await freeScreenNames("題", () => [], "screen", async () => (count += 1) > 0);
  assert.equal(count, 20);
});
