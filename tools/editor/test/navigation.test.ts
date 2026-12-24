import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, presentationOf } from "../src/board.ts";
import type { Json, JsonObject } from "../src/json.ts";
import {
  addNavigation,
  addNavigationToNode,
  navigationsOfNode,
  nodePointer,
  parsePointer,
  removeNavigations,
  setPresentation,
  setRoute,
  tapTargets,
  updateAtPointer,
  valueAtPointer,
} from "../src/navigation.ts";

const nav = (route: string, presentation?: string): JsonObject => (presentation === undefined ? { type: "navigate", route } : { type: "navigate", route, presentation });
const doc = (): Json => ({
  version: 1,
  body: {
    type: "column",
    children: [
      { type: "button", props: { title: "詳細へ" }, onTap: [{ type: "track", name: "tap" }, nav("detail"), nav("detail", "modal")] },
      { type: "button", props: { title: "設定" }, onTap: nav("settings", "modal"), id: "s" },
      { type: "text", props: { text: "見出し" } },
    ],
  },
  state: {},
});

test("JSON Pointer: ~0・~1 を戻し、無い所は undefined", () => {
  assert.deepEqual(parsePointer(""), []);
  assert.deepEqual(parsePointer("/a~1b/~0c/0"), ["a/b", "~c", "0"]);
  assert.equal(parsePointer("a"), null);
  assert.deepEqual(valueAtPointer(doc(), "/body/children/1/onTap"), nav("settings", "modal"));
  assert.equal(valueAtPointer(doc(), "/body/children/9"), undefined);
  assert.equal(valueAtPointer(doc(), "/body/children/01"), undefined, "先頭の 0 は位置として読まない");
  assert.equal(valueAtPointer(doc(), "/body/children/-1"), undefined);
  assert.equal(updateAtPointer(doc(), "/nope/x", () => 1), null);
  assert.equal(updateAtPointer(doc(), "", () => undefined), null, "全体は外せない");
});

test("出し方を変える: その位置で値だけ変え、ほかのキーの順は保つ", () => {
  const next = setPresentation(doc(), ["/body/children/1/onTap"], "push") as JsonObject;
  assert.deepEqual(valueAtPointer(next, "/body/children/1/onTap"), nav("settings", "push"));
  assert.deepEqual(Object.keys(valueAtPointer(next, "/body/children/1") as JsonObject), ["type", "props", "onTap", "id"]);
  // presentation が無ければ後ろに足す。
  const added = setPresentation(doc(), ["/body/children/0/onTap/1"], "modal");
  assert.deepEqual(valueAtPointer(added as Json, "/body/children/0/onTap/1"), nav("detail", "modal"));
  assert.equal(setPresentation(doc(), ["/body/children/0/onTap/0"], "modal"), null, "navigate でない所は変えない");
  assert.deepEqual(valueAtPointer(setRoute(doc(), "/body/children/1/onTap", "home") as Json, "/body/children/1/onTap"), nav("home", "modal"));
});

test("外す: 同じ配列の複数を後ろから外し、イベントの値そのものならキーを消す", () => {
  const removed = removeNavigations(doc(), ["/body/children/0/onTap/1", "/body/children/0/onTap/2"]) as JsonObject;
  assert.deepEqual(valueAtPointer(removed, "/body/children/0/onTap"), [{ type: "track", name: "tap" }]);
  const single = removeNavigations(doc(), ["/body/children/1/onTap"]) as JsonObject;
  assert.deepEqual(valueAtPointer(single, "/body/children/1"), { type: "button", props: { title: "設定" }, id: "s" });
  // 10 個目と 2 個目: 文字の順ではなく数の順で後ろから外す。
  const many: Json = { onTap: Array.from({ length: 12 }, (_, i) => nav(`s${i}`)) };
  const out = removeNavigations(many, ["/onTap/2", "/onTap/10"]) as JsonObject;
  assert.deepEqual((out.onTap as JsonObject[]).map((a) => a.route), ["s0", "s1", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s11"]);
  assert.equal(removeNavigations(doc(), ["/body/children/0/onTap/0"]), null);
  assert.equal(removeNavigations(doc(), []), null);
  // do・finally・then・actions の定義の値そのものは、キーを消さずに空の列にする（スキーマ・名前付きアクションを壊さない）。
  assert.deepEqual(removeNavigations({ onTap: { do: nav("a"), concurrency: "drop" } }, ["/onTap/do"]), { onTap: { do: [], concurrency: "drop" } });
  assert.deepEqual(removeNavigations({ actions: { go: nav("a") } }, ["/actions/go"]), { actions: { go: [] } });
  assert.deepEqual(
    removeNavigations({ onTap: [{ type: "if", condition: "${x}", then: nav("a") }] }, ["/onTap/0/then"]),
    { onTap: [{ type: "if", condition: "${x}", then: [] }] },
  );
  // データの中の「navigate に見える値」は遷移ではないので、外さない・変えない。
  const data = { state: { x: nav("a") }, onTap: [{ type: "setState", path: "x", value: nav("a") }] };
  assert.equal(removeNavigations(data, ["/state/x"]), null);
  assert.equal(removeNavigations(data, ["/onTap/0/value"]), null);
  assert.equal(setPresentation(data, ["/state/x"], "modal"), null);
  assert.equal(setRoute(data, "/onTap/0/value", "b"), null);
});

test("足す: onTap の形ごとに最後に足す。読めない形は断る", () => {
  assert.deepEqual(addNavigationToNode({ type: "button" }, "a", "push")?.onTap, [nav("a", "push")]);
  assert.deepEqual(addNavigationToNode({ type: "button", onTap: null }, "a", "push")?.onTap, [nav("a", "push")]);
  assert.deepEqual(addNavigationToNode({ type: "button", onTap: nav("x") }, "a", "modal")?.onTap, [nav("x"), nav("a", "modal")]);
  assert.deepEqual(addNavigationToNode({ type: "button", onTap: { do: nav("x"), finally: [] } }, "a", "push")?.onTap, { do: [nav("x"), nav("a", "push")], finally: [] });
  assert.deepEqual(addNavigationToNode({ type: "button", onTap: { concurrency: "drop" } }, "a", "push")?.onTap, { concurrency: "drop", do: [nav("a", "push")] });
  assert.equal(addNavigationToNode({ type: "button", onTap: "x" }, "a", "push"), null);
  assert.equal(addNavigationToNode({ type: "button", onTap: { do: 1 } }, "a", "push"), null);
  const next = addNavigation(doc(), [{ slot: "children", index: 2 }], "home", "push");
  assert.deepEqual(valueAtPointer(next as Json, "/body/children/2/onTap"), [nav("home", "push")]);
  assert.deepEqual(Object.keys(next as JsonObject), ["version", "body", "state"]);
  assert.equal(addNavigation(doc(), [{ slot: "children", index: 9 }], "home", "push"), null);
  // ノード単体の JSON にも足せる。
  assert.deepEqual(addNavigation({ type: "button" }, [], "a", "push"), { type: "button", onTap: [nav("a", "push")] });
});

test("足した遷移・外した遷移は、キャンバスの矢印に出る・消える", () => {
  const screens = (home: Json) => [
    { name: "home", document: home },
    { name: "detail", document: { version: 1, body: { type: "text" } } },
    { name: "settings", document: { version: 1, body: { type: "text" } } },
  ];
  const before = buildGraph(screens(doc())).edges.map((e) => e.id).sort();
  assert.deepEqual(before, ["home detail modal", "home detail push", "home settings modal"]);
  const added = addNavigation(doc(), [{ slot: "children", index: 2 }], "settings", "push") as Json;
  assert.ok(buildGraph(screens(added)).edges.some((e) => e.id === "home settings push"));
  const removed = removeNavigations(doc(), ["/body/children/1/onTap"]) as Json;
  assert.ok(!buildGraph(screens(removed)).edges.some((e) => e.target === "settings"));
});

test("ノードの遷移・ノードの場所・候補", () => {
  const node = valueAtPointer(doc(), "/body") as JsonObject & { type: string };
  assert.deepEqual(navigationsOfNode(node), [], "子の遷移は含めない");
  const button = valueAtPointer(doc(), "/body/children/0") as JsonObject & { type: string };
  assert.deepEqual(navigationsOfNode(button).map((n) => n.path), ["/onTap/1", "/onTap/2"]);
  // 行き先が空・式のものも、JSON の中の順に出す（欄で直せるように）。
  const odd = { type: "button", onTap: [nav("${x}"), nav("a"), { type: "navigate", route: "" }, { type: "navigate", route: 5 }], onAppear: nav("b") } as JsonObject & {
    type: string;
  };
  assert.deepEqual(
    navigationsOfNode(odd).map((n) => [n.path, n.route, n.dynamic, n.editable, n.event]),
    [
      ["/onTap/0", "${x}", true, true, "onTap"],
      ["/onTap/1", "a", false, true, "onTap"],
      ["/onTap/2", "", true, true, "onTap"],
      ["/onTap/3", "5", true, false, "onTap"],
      ["/onAppear", "b", false, true, "onAppear"],
    ],
  );
  // JSON の中の順（キーの文字の順ではない）。
  const order = { type: "button", onTap: nav("a"), onAppear: nav("b") } as JsonObject & { type: string };
  assert.deepEqual(navigationsOfNode(order).map((n) => n.path), ["/onTap", "/onAppear"]);
  assert.equal(nodePointer(doc(), [{ slot: "children", index: 1 }]), "/body/children/1");
  assert.equal(nodePointer({ type: "list", template: { type: "text" } }, [{ slot: "template" }]), "/template");
  assert.equal(nodePointer(doc(), [{ slot: "children", index: 5 }]), null);
  const targets = tapTargets(doc());
  // onTap を起こすのは button だけ。アプリのコンポーネントは候補に残す。
  assert.deepEqual(targets.map((t) => [t.type, t.label, t.navigations]), [
    ["button", "詳細へ", 2],
    ["button", "設定", 1],
  ]);
  const custom = tapTargets({ type: "column", children: [{ type: "productCard", onAppear: nav("a") }, { type: "text" }] });
  assert.deepEqual(custom.map((t) => [t.type, t.navigations]), [["productCard", 0]]);
  assert.deepEqual(tapTargets(1 as Json), []);
});

test("入れ替え（presentation: root）は push と別の矢印にし、出し方を変えても root を消さない", () => {
  const home: Json = { version: 1, body: { type: "button", props: { title: "ログアウト" }, onTap: [{ type: "custom", name: "logout" }, { type: "navigate", route: "login", presentation: "root" }] } };
  const graph = buildGraph([
    { name: "home", document: home },
    { name: "login", document: { version: 1, body: { type: "text", props: { text: "ログイン" } } } },
  ]);
  assert.deepEqual(graph.edges.map((e) => e.presentation), ["root"]);
  assert.equal(presentationOf("root"), "root");
  assert.equal(presentationOf("bogus"), "push");
  assert.equal(presentationOf(null), "push");
  const node = (home as JsonObject).body as JsonObject & { type: string };
  assert.deepEqual(navigationsOfNode(node).map((n) => n.presentation), ["root"]);
  const changed = setPresentation(home, ["/body/onTap/1"], "modal") as JsonObject;
  assert.equal(((changed.body as JsonObject).onTap as JsonObject[])[1]?.presentation, "modal");
  assert.equal(((setPresentation(changed, ["/body/onTap/1"], "root") as JsonObject).body as JsonObject).onTap instanceof Array, true);
});
