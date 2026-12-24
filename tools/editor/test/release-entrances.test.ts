import assert from "node:assert/strict";
import { test } from "node:test";
import { newNode } from "../src/tree.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { entranceGaps, idleButtons, unchosenMedia, unchosenTargets, withoutUnchosen } from "../src/release-entrances.ts";
import { UNSET_ROUTE } from "../src/release-check.ts";

const tap = (route: Json | undefined): JsonObject => ({ type: "button", props: { title: "見る" }, onTap: { type: "navigate", ...(route === undefined ? {} : { route }) } });
const screen = (...children: JsonObject[]): JsonObject => ({ version: 1, body: { type: "column", children } });
const library: JsonObject = { promoBanner: { args: { title: "", route: "" }, body: { type: "column", onTap: { type: "navigate", route: "${args.route}" } } } };
const banner = (args: JsonObject): JsonObject => ({ type: "@component/promoBanner", args });

test("行き先が空・書いていない入口だけを知らせる（式で決まるもの・選んだものは知らせない）", () => {
  const draft = screen(banner({ title: "春のフェア 🌸" }), banner({ title: "選んだ", route: "sale" }), tap("${item.route}"), tap(""), tap("sale"));
  const found = unchosenTargets([{ name: "spring", draft }, { name: "none", draft: null }], library);
  assert.equal(found.length, 2);
  assert.match(found[0]?.origin ?? "", /春のフェア 🌸/);
  assert.match(found[1]?.origin ?? "", /見る/);
  assert.deepEqual(unchosenTargets([{ name: "a", draft: screen(banner({ route: "sale" })) }], library), []);
});

test("同じ文字のボタンも 1 つずつ知らせ、検査の同じ知らせは 1 度だけにする", () => {
  const found = unchosenTargets([{ name: "a", draft: screen(tap(""), tap("")) }]);
  assert.deepEqual(found.map(({ at }) => at), ["/body/children/0/onTap", "/body/children/1/onTap"]);
  const issue = (screen: string | null, message: string) => ({ screen, message });
  const issues = [issue("a", UNSET_ROUTE), issue("a", "ほか"), issue("b", UNSET_ROUTE), issue(null, UNSET_ROUTE)];
  assert.deepEqual(withoutUnchosen(issues, found), issues.slice(1));
});

const all = (...names: string[]) => new Set(names);

test("初めて出す画面に、入口がどこにも無い・入口のある画面をまだ出していない", () => {
  const screens = new Map<string, Json | null>([
    ["home", screen(banner({ route: "spring" }))],
    ["spring", screen(tap("spring"))],
    ["lonely", screen(tap("home"))],
  ]);
  const gaps = (live: Set<string>, apps: Json[] = [], named = all()) => entranceGaps(["spring", "lonely"], screens, live, apps, named, library);
  assert.deepEqual(gaps(all("spring", "lonely")), [{ screen: "spring", kind: "waiting", sources: ["home"] }, { screen: "lonely", kind: "none" }]);
  assert.deepEqual(gaps(all("home", "spring", "lonely")), [{ screen: "lonely", kind: "none" }]);
  // 下のタブ・URL の対応表・アプリが名前で開く画面は、入口が無くてよい。
  assert.deepEqual(gaps(all("home"), [{ tabs: [{ id: "a", label: "a", route: "lonely" }] }]), []);
  assert.deepEqual(gaps(all("home"), [{ tabs: [], links: [{ pattern: "/l", route: "lonely" }] }, null]), []);
  assert.deepEqual(gaps(all("home"), [], all("lonely")), []);
});

test("行き先が式で決まる遷移があれば、入口かもしれないので何も言わない", () => {
  const screens = new Map<string, Json | null>([["home", screen(tap("${item.route}"))], ["spring", screen()]]);
  assert.deepEqual(entranceGaps(["spring"], screens, all("home", "spring"), [], all(), library), []);
});

test("置いたときの見本のまま・URL が空の写真と動画を数える（式・選んだものは数えない）", () => {
  const image = (url?: string): JsonObject => ({ type: "image", props: url === undefined ? {} : { url } });
  const draft = screen(newNode("image"), newNode("video"), image(""), image(), image("https://cdn.example.test/a.jpg"), image("${item.image}"), image("https://example.com.test/a.jpg"));
  assert.deepEqual(unchosenMedia([{ name: "spring", draft }, { name: "none", draft: null }, { name: "ok", draft: screen() }]), [{ screen: "spring", count: 4, at: "/body/children/0" }]);
});

test("タップしても何も起きないボタンを数える（わざと押せないもの・データで決まるものは数えない）", () => {
  const button = (extra: JsonObject = {}, props: JsonObject = {}): JsonObject => ({ type: "button", ...extra, props: { title: "見る 🎍", ...props } });
  const go: JsonObject = { type: "navigate", route: "home" };
  const idle = [button(), button({ onTap: [] }), button({}, { disabled: false })];
  const busy = [button({ onTap: go }), button({ onTap: [go] }), button({ menu: [{ label: "a" }] }), button({ visible: "${state.a}" }), button({}, { disabled: true }), button({}, { title: "${state.a}" }), { type: "row", onTap: go, children: [button()] }];
  assert.equal(idleButtons([{ name: "a", draft: screen(...idle, ...busy) }, { name: "b", draft: null }]).length, idle.length);
  const bar = [{ id: "a", label: "検索" }, { id: "b", label: "店", onTap: [{ type: "back" }] }, { id: "c", label: "他", visible: "${state.x}" }, { id: "d", label: "${data.a}" }];
  assert.deepEqual(idleButtons([{ name: "a", draft: { ...(screen() as object), navigation: { actions: bar } } as unknown as Json }]), [{ screen: "a", origin: "画面の上の帯のボタン「検索」", at: "/navigation/actions/0" }]);
  assert.deepEqual(idleButtons([{ name: "a", draft: { ...(screen() as object), navigation: { leadingActions: bar } } as unknown as Json }]).map((b) => b.at), ["/navigation/leadingActions/0"]);
  assert.deepEqual(idleButtons([{ name: "a", draft: screen(button()) }]), [{ screen: "a", origin: "ボタン「見る 🎍」", at: "/body/children/0" }]);
});

test("コンポーネントに渡す写真の選び忘れも数える（写真なしでも使える作りのものは数えない）", () => {
  const image = (extra: JsonObject = {}): JsonObject => ({ type: "image", ...extra, props: { url: "${args.photo}" } });
  const define = (body: Json, photo: Json = ""): JsonObject => ({ args: { photo, title: "" }, body });
  const definitions: JsonObject = {
    always: define({ type: "column", children: [image(), image()] }),
    optional: define({ type: "column", children: [image({ visible: "${args.photo != ''}" })] }),
    wrapped: define({ type: "row", visible: "${args.photo != ''}", children: [image()] }),
    ready: define(image(), "https://cdn.example.test/a.jpg"),
  };
  const use = (name: string, args?: JsonObject): JsonObject => ({ type: `@component/${name}`, ...(args === undefined ? {} : { args }) });
  const draft = screen(use("ready"), use("always", { photo: "https://cdn.example.test/b.jpg" }), use("always", { photo: "${data.a.value}" }), use("optional"), use("wrapped"), use("missing"), use("always"), use("ready", { photo: " " }));
  assert.deepEqual(unchosenMedia([{ name: "s", draft }], (_, name) => definitions[name]), [{ screen: "s", count: 2, at: "/body/children/6" }]);
  assert.deepEqual(unchosenMedia([{ name: "s", draft }]), []);
});
