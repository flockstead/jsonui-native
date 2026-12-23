import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { customAction, customNames, eventSteps, moveStep, tapSteps, withEventSteps, withTapSteps } from "../src/steps.ts";

const button = (onTap?: Json): JsonObject => (onTap === undefined ? { type: "button", props: { title: "ログアウト" } } : { type: "button", props: { title: "ログアウト" }, onTap });
const go = (route: string): JsonObject => ({ type: "navigate", route, presentation: "root" });

test("onTap を手順として読む（無い・1 つ・配列・{ do }）", () => {
  assert.deepEqual(tapSteps(button()), []);
  assert.deepEqual(tapSteps(button(null)), []);
  assert.deepEqual(tapSteps(button(go("home")))?.map((s) => s.kind), ["navigate"]);
  assert.deepEqual(tapSteps(button([customAction("logout"), go("home"), { type: "back" }, { type: "toast", message: "さよなら 👋" }, 3]))?.map((s) => s.kind), ["custom", "navigate", "back", "other", "other"]);
  assert.deepEqual(tapSteps(button({ do: [customAction("logout")], concurrency: "drop" }))?.map((s) => s.kind), ["custom"]);
  assert.deepEqual(tapSteps(button({ finally: { type: "back" } })), []);
  assert.equal(tapSteps(button("${x}")), null);
  assert.equal(tapSteps(button({ foo: 1, type: 3 })), null);
});

test("手順を書き戻す（{ do } はほかのキーを残す、空なら消す）", () => {
  assert.deepEqual(withTapSteps(button(), [customAction("logout"), go("home")])?.onTap, [{ type: "custom", name: "logout" }, go("home")]);
  assert.equal("onTap" in (withTapSteps(button([go("home")]), []) as JsonObject), false);
  assert.deepEqual(withTapSteps(button({ do: go("a"), finally: { type: "back" }, concurrency: "replace" }), [go("b")])?.onTap, { do: go("b"), finally: { type: "back" }, concurrency: "replace" });
  assert.deepEqual(withTapSteps(button({ do: go("a"), finally: { type: "back" } }), [])?.onTap, { finally: { type: "back" } });
  assert.equal(withTapSteps(button("${x}"), []), null);
  // do も finally も無い形はスキーマに合わないので、onTap ごと消す。
  assert.equal("onTap" in (withTapSteps(button({ do: go("a"), concurrency: "replace" }), []) as JsonObject), false);
  assert.equal("onTap" in (withTapSteps(button({ do: go("a"), finally: null }), []) as JsonObject), false);
  // 1 つのアクションは 1 つのまま、列は列のまま書く。
  assert.deepEqual(withTapSteps(button(go("a")), [go("b")])?.onTap, go("b"));
  assert.deepEqual(withTapSteps(button([go("a")]), [go("b")])?.onTap, [go("b")]);
  assert.deepEqual(withTapSteps(button({ do: [go("a")] }), [go("b")])?.onTap, { do: [go("b")] });
  assert.deepEqual(withTapSteps(button(go("a")), [go("a"), go("b")])?.onTap, [go("a"), go("b")]);
  // ここで変えない手順（未知のアクション・オブジェクトでない値・式の route）は、そのままの値・順で戻る。
  const others: Json[] = [{ type: "toast", message: "さよなら 👋" }, 3, { type: "if", condition: "${a}", then: go("x") }, { type: "navigate", route: "${state.next}" }];
  const steps = tapSteps(button(others))?.map((s) => s.action) as Json[];
  assert.deepEqual(withTapSteps(button(others), steps)?.onTap, others);
  assert.deepEqual(withTapSteps(button(others), moveStep(steps, 1, 1) as Json[])?.onTap, [others[0], others[2], others[1], others[3]]);
  // キーの順は変えない。
  const node: JsonObject = { type: "button", onTap: go("a"), props: {} };
  assert.deepEqual(Object.keys(withTapSteps(node, [go("b")]) as JsonObject), ["type", "onTap", "props"]);
});

test("手順を前後へ動かす（端なら null）", () => {
  const list: Json[] = [customAction("logout"), go("home")];
  assert.deepEqual(moveStep(list, 1, -1), [go("home"), customAction("logout")]);
  assert.equal(moveStep(list, 0, -1), null);
  assert.equal(moveStep(list, 1, 1), null);
  assert.equal(moveStep([], 0, 1), null);
  const three: Json[] = [go("a"), go("b"), go("c")];
  assert.deepEqual(moveStep(three, 1, 1), [go("a"), go("c"), go("b")]);
  assert.deepEqual(moveStep(three, 0, 1), [go("b"), go("a"), go("c")]);
  assert.deepEqual(three, [go("a"), go("b"), go("c")]);
});

test("custom の名前を全部の画面から集める（重ならず、出てきた順）", () => {
  const a: Json = { version: 1, body: button([customAction("logout"), customAction("カートに追加")]) };
  const b: Json = { version: 1, body: { type: "column", children: [button({ do: customAction("logout") }), button({ type: "custom", name: "" })] } };
  assert.deepEqual(customNames([a, null, b]), ["logout", "カートに追加"]);
  assert.deepEqual(customNames([]), []);
});

test("onTap 以外のイベント（onExpire）も同じ形で読み書きし、空になったらキーを消す（箱の部品でも空の列を残さない）", () => {
  const text = (onExpire?: Json): JsonObject => (onExpire === undefined ? { type: "text", props: { text: "セール 🎉" }, onTap: [] } : { type: "text", props: { text: "セール 🎉" }, onTap: [], onExpire });
  assert.deepEqual(eventSteps(text(), "onExpire"), []);
  assert.deepEqual(eventSteps(text({ do: [customAction("refresh")], debounceMs: 100 }), "onExpire")?.map((s) => s.kind), ["custom"]);
  assert.equal(eventSteps(text("${x}"), "onExpire"), null);
  const added = withEventSteps(text(), "onExpire", [customAction("refresh")]);
  assert.deepEqual(added, { type: "text", props: { text: "セール 🎉" }, onTap: [], onExpire: [{ type: "custom", name: "refresh" }] });
  const removed = withEventSteps(text([customAction("refresh")]), "onExpire", []) as JsonObject;
  assert.equal("onExpire" in removed, false);
  assert.deepEqual(removed.onTap, [], "onTap はそのまま");
  assert.deepEqual(withEventSteps(text({ do: go("a"), finally: { type: "back" } }), "onExpire", [])?.onExpire, { finally: { type: "back" } });
  assert.equal(withEventSteps(text("${x}"), "onExpire", []), null);
});
