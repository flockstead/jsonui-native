import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { addTarget, commonButtonLook, openedBox, placeNew, touchesEdge, withOuterMargin } from "../src/placing.ts";
import { duplicateUnit, isMarginBox, removeUnit } from "../src/margin-box.ts";
import { nodeAt } from "../src/tree.ts";
import { dropPart } from "../src/workspace.ts";

const EDGE = { horizontal: 16, vertical: 8 };
const drop = (index = 0, parent: { slot: string; index?: number }[] = []) => ({ parent, slot: "children", index });
const button = (props: JsonObject): JsonObject => ({ type: "button", props: { title: "押す", ...props } });
const screen = (...children: Json[]): Json => ({ body: { type: "column", children } });

test("余白の無い画面に置いた文字は、端から離す", () => {
  const placed = placeNew({ type: "column", children: [] }, drop(), "text", []);
  assert.deepEqual(placed?.root.children, [{ type: "text", props: { text: "テキスト", padding: EDGE } }]);
  assert.deepEqual(placed?.path, [{ slot: "children", index: 0 }]);
});

test("ボタンは外側に余白の箱を置き、中のボタンを選ぶ。親の寄せ方は守る", () => {
  const placed = placeNew({ type: "column", props: { alignment: "center" }, children: [] }, drop(), "button", []);
  assert.deepEqual(placed?.root.children, [{ type: "column", props: { width: "fill", alignment: "center", padding: EDGE }, children: [{ type: "button", props: { title: "ボタン" } }] }]);
  assert.deepEqual(placed?.path, [
    { slot: "children", index: 0 },
    { slot: "children", index: 0 },
  ]);
});

test("余白のある枠・横に並べる枠の中・端まで使う部品には付けない", () => {
  const padded = { type: "scroll", children: [{ type: "column", props: { padding: 16 }, children: [] }] };
  const inner = placeNew(padded, drop(0, [{ slot: "children", index: 0 }]), "button", []);
  assert.equal(inner?.path.length, 2);
  assert.equal(touchesEdge(padded, []), true);
  assert.equal(touchesEdge(padded, [{ slot: "children", index: 0 }]), false);
  assert.equal(touchesEdge({ type: "row", children: [] }, []), false);
  assert.equal(touchesEdge({ type: "scroll", props: { axis: "horizontal" }, children: [] }, []), false);
  assert.equal(touchesEdge({ type: "column", props: { padding: 0 }, children: [] }, []), true);
  const image = placeNew({ type: "column", children: [] }, drop(), "image", []);
  assert.equal((image?.root.children as JsonObject[])[0]?.type, "image");
});

test("ボタンの見た目は、ほかの画面でいちばん多いテーマの色のものにそろえる", () => {
  const main = { background: "@color/ink", color: "@color/onInk", cornerRadius: 10 };
  const cancel = button({ background: "@color/bg", border: { width: 1 } });
  const docs = [
    screen(button({ ...main, width: "fill", disabled: "${state.busy}" }), cancel, cancel, cancel),
    screen(button(main), button({ background: "#ff0000" }), button({ background: "#ff0000" }), button({ background: "#ff0000" })),
  ];
  assert.deepEqual(commonButtonLook(docs), main);
  const placed = placeNew({ type: "row", children: [] }, drop(), "button", docs);
  assert.deepEqual(placed?.root.children, [{ type: "button", props: { title: "ボタン", ...main } }]);
});

test("1 つしか無い・画面に写ったコンポーネントの定義にしか無い見た目は使わない", () => {
  const look = { background: "@color/ink" };
  assert.equal(commonButtonLook([screen(button(look)), null, "壊れた画面"]), null);
  const copied: Json = { components: { card: button(look) }, body: { type: "column" } };
  assert.equal(commonButtonLook([copied, copied, copied]), null);
  assert.equal(commonButtonLook([]), null);
});

test("外側の余白の箱は、幅いっぱい・出す条件を引き継ぐ", () => {
  assert.deepEqual(withOuterMargin({ type: "button", props: { width: "fill" }, visible: "${state.on}" }), {
    type: "column",
    props: { width: "fill", padding: EDGE },
    visible: "${state.on}",
    children: [{ type: "button", props: { width: "fill" } }],
  });
});

test("続けて足した部品は、前の部品の余白の箱に入れず、その後ろに置く", () => {
  const first = placeNew({ type: "column", children: [] }, drop(), "button", []);
  assert.ok(first);
  assert.deepEqual(addTarget(first.root, first.path), drop(1));
  // ふつうの枠の中の部品は、その後ろのまま。
  const row: Json = { type: "column", children: [{ type: "column", props: { padding: 16, spacing: 8 }, children: [{ type: "text" }] }] };
  const inner = [{ slot: "children", index: 0 }];
  assert.deepEqual(addTarget(row, [...inner, { slot: "children", index: 0 }]), drop(1, inner));
});

test("左右に余白の無い枠は端に付くとみなし、スタイルのある枠は触らない", () => {
  const at = (props: JsonObject) => touchesEdge({ type: "column", props, children: [] }, []);
  assert.equal(at({ padding: { vertical: 16 } }), true);
  assert.equal(at({ padding: { top: 8, start: 0 } }), true);
  assert.equal(at({ padding: { end: 8 } }), false);
  assert.equal(at({ padding: "${state.p}" }), false);
  assert.equal(at({ style: "@style/page" }), false);
});

test("包んでも、貼り付き・払うボタンなど親が読むものは外側に残す", () => {
  const wrapped = withOuterMargin({ type: "text", props: { text: "見出し" }, sticky: true, swipeActions: [], onTap: [] });
  assert.equal(wrapped.sticky, true);
  assert.deepEqual(wrapped.swipeActions, []);
  assert.deepEqual(wrapped.children, [{ type: "text", props: { text: "見出し" }, onTap: [] }]);
});

test("画面を選んで足すときは、縦の scroll の中の column に入れる。余白・地のある column は画面の一部なので入れない", () => {
  const screen = (props: JsonObject, axis?: string): Json => ({ type: "scroll", props: axis === undefined ? {} : { axis }, children: [{ type: "column", props, children: [{ type: "text", props: { text: "見出し" } }] }] });
  assert.deepEqual(addTarget(screen({ spacing: 12, padding: { bottom: 24 } }), []), { parent: [{ slot: "children", index: 0 }], slot: "children", index: 1 });
  const parts: JsonObject[] = [{ padding: 16 }, { background: "#FFFFFF" }, { height: 200 }];
  for (const props of parts) assert.deepEqual(addTarget(screen(props), []), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(addTarget(screen({}, "horizontal"), []), { parent: [], slot: "children", index: 1 });
});

test("下に動かない帯のある画面では、画面を選んで足すとスクロールの中の最後に入る", () => {
  const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
  const scroll = (props: JsonObject): JsonObject => ({ type: "scroll", props, children: [{ type: "column", children: [text("a"), text("b")] }] });
  const root = (...scrolls: JsonObject[]): JsonObject => ({ type: "column", children: [...scrolls, { type: "row", children: [text("帯")] }] });
  const bottom = (count: number) => ({ parent: [], slot: "children", index: count });
  assert.deepEqual(addTarget(root(scroll({ height: "fill" })), []), { parent: [{ slot: "children", index: 0 }, { slot: "children", index: 0 }], slot: "children", index: 2 });
  assert.deepEqual(addTarget(root(scroll({})), []), bottom(2));
  assert.deepEqual(addTarget(root(scroll({ height: "fill", axis: "horizontal" })), []), bottom(2));
  assert.deepEqual(addTarget(root(scroll({ height: "fill" }), scroll({ height: "fill" })), []), bottom(3));
  assert.deepEqual(addTarget(root({ ...scroll({ height: "fill" }), visible: "${state.q == ''}" }), []), bottom(2));
  assert.deepEqual(addTarget(root(), []), bottom(1));
});

test("読み込み（async）が根の画面でも、画面を選んで足せる。スクロールの中か、list のいちばん下に入る", () => {
  const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
  const screen = (content: JsonObject): JsonObject => ({ type: "async", source: "s", content, loading: { type: "progress" } });
  const scroll: JsonObject = { type: "scroll", props: { height: "fill" }, children: [{ type: "column", children: [text("a")] }] };
  const inner = [{ slot: "content" }, { slot: "children", index: 0 }];
  assert.deepEqual(addTarget(screen(scroll), []), { parent: inner, slot: "children", index: 1 });
  // 読み込みの下に動かない帯のある枠を挟んでも、スクロールの中。スクロールが無ければ枠の最後。
  assert.deepEqual(addTarget({ type: "column", children: [screen({ type: "column", children: [scroll, text("帯")] })] }, []), { parent: [{ slot: "children", index: 0 }, ...inner, { slot: "children", index: 0 }], slot: "children", index: 1 });
  assert.deepEqual(addTarget({ type: "column", children: [screen({ type: "column", children: [text("a")] })] }, []), { parent: [], slot: "children", index: 1 });

  const list = screen({ type: "list", props: { items: "${data.s.value}" }, template: text("行") });
  const drop = addTarget(list, []);
  assert.deepEqual(drop, { parent: [{ slot: "content" }], slot: "footer", index: 0 });
  // 1 つ足すと縦の枠ができ、2 つ目からはその中の最後。どちらも画面の端から離す。
  const first = placeNew(list, drop as NonNullable<typeof drop>, "text", []);
  const next = addTarget(first?.root as Json, []);
  assert.deepEqual(next, { parent: [{ slot: "content" }, { slot: "footer" }], slot: "children", index: 1 });
  const second = placeNew(first?.root as Json, next as NonNullable<typeof next>, "text", []);
  const footer = ((second?.root.content as JsonObject).footer as JsonObject).children as JsonObject[];
  assert.deepEqual(footer.map((node) => [node.type, (node.props as JsonObject).padding]), [["text", { horizontal: 16, vertical: 8 }], ["text", { horizontal: 16, vertical: 8 }]]);
  // 行の形・list そのものを選んでいても、置けないと断らない。
  for (const path of [[{ slot: "content" }], [{ slot: "content" }, { slot: "template" }]]) assert.deepEqual(addTarget(list, path), drop);
});

test("空の箱に入れると、重ならずに縦に並ぶ枠になる", () => {
  const box: JsonObject = { type: "stack", children: [] };
  const root: Json = { type: "column", children: [box] };
  const first = placeNew(root, addTarget(root, [{ slot: "children", index: 0 }]) as NonNullable<ReturnType<typeof addTarget>>, "text", []);
  const second = placeNew(first?.root as Json, addTarget(first?.root as Json, first?.path ?? []) as NonNullable<ReturnType<typeof addTarget>>, "button", []);
  const card = (second?.root.children as JsonObject[])[0] as JsonObject;
  assert.deepEqual([card.type, card.props], ["column", { width: "fill", padding: 16, spacing: 8 }]);
  assert.deepEqual((card.children as JsonObject[]).map((node) => node.type), ["text", "button"]);
  // 決めてある大きさ・色・動きは残す。揃えを決めた箱・中身のある重ねる枠・名前付きのスタイルの余白は変えない。
  const at = [{ slot: "children", index: 0 }];
  const open = (node: JsonObject) => (openedBox({ type: "column", children: [node] }, at) as { children: Json[] }).children[0];
  assert.deepEqual(open({ ...box, props: { width: 120, background: "#fff" }, onTap: [] }), { type: "column", children: [], props: { width: 120, background: "#fff", padding: 16, spacing: 8 }, onTap: [] });
  for (const kept of [{ ...box, props: { alignment: "bottomEnd" } }, { type: "stack", children: [{ type: "text" }] }] as JsonObject[]) assert.deepEqual(open(kept), kept);
  assert.deepEqual((open({ ...box, props: { style: "card" } }) as JsonObject).props, { style: "card", spacing: 8 });
});

test("空の箱へ動かした部品も、箱の中で縦に並ぶ", () => {
  const text: JsonObject = { type: "text", props: { text: "春 🌸" } };
  const body: JsonObject = { type: "column", children: [text, { type: "stack", children: [] }] };
  const docs = new Map<string, Json | null>([["a", { version: 1, body }], ["b", { version: 1, body: { type: "column", children: [{ type: "stack", children: [] }] } }]]);
  const same = dropPart(docs, { kind: "move", screen: "a", path: [{ slot: "children", index: 0 }] }, "a", { parent: [{ slot: "children", index: 1 }], slot: "children", index: 0 });
  const card = { type: "column", props: { width: "fill", padding: 16, spacing: 8 }, children: [text] };
  const shape = (value: Json | null | undefined) => ((value as JsonObject).body as JsonObject).children;
  assert.deepEqual(shape(same?.docs.get("a")), [card]);
  const other = dropPart(docs, { kind: "move", screen: "a", path: [{ slot: "children", index: 0 }] }, "b", { parent: [{ slot: "children", index: 0 }], slot: "children", index: 0 });
  assert.deepEqual(shape(other?.docs.get("b")), [card]);
});

test("小さい箱には余白を付けず、横並び・重ねる枠の中の箱は幅いっぱいにしない", () => {
  const at = [{ slot: "children", index: 0 }];
  const open = (props: JsonObject, parent = "column") => ((openedBox({ type: parent, children: [{ type: "stack", props, children: [] }] }, at) as { children: JsonObject[] }).children[0] as JsonObject).props;
  assert.deepEqual(open({ width: 48, height: 48 }), { width: 48, height: 48, spacing: 8 });
  assert.deepEqual(open({ height: 95 }), { height: 95, width: "fill", spacing: 8 });
  assert.deepEqual(open({ height: 96 }), { height: 96, width: "fill", padding: 16, spacing: 8 });
  assert.deepEqual(open({ height: 120, aspectRatio: 1 }), { height: 120, aspectRatio: 1, padding: 16, spacing: 8 });
  for (const parent of ["row", "stack"]) assert.deepEqual(open({}, parent), { padding: 16, spacing: 8 });
});

test("一覧の下に条件付きの物があれば、残して後ろに足す（条件の中に入れない）", () => {
  for (const footer of [{ type: "progress", visible: "${data.s.loadingMore}" }, { type: "column", visible: "${data.s.loadingMore}", children: [{ type: "progress" }] }, { type: "row", children: [] }] as JsonObject[]) {
    const root: Json = { type: "async", source: "s", content: { type: "list", props: { items: "${data.s.value}" }, template: { type: "text" }, footer } };
    const placed = placeNew(root, addTarget(root, []) as NonNullable<ReturnType<typeof addTarget>>, "text", []);
    const wrapped = (placed?.root.content as JsonObject).footer as JsonObject;
    assert.equal(wrapped.visible, undefined);
    assert.deepEqual((wrapped.children as JsonObject[])[0], footer);
    assert.deepEqual(placed?.path, [{ slot: "content" }, { slot: "footer" }, { slot: "children", index: 1 }]);
    // 続けて足すと、同じ枠の最後。
    assert.equal(addTarget(placed?.root as Json, [])?.index, 2);
  }
});

test("一覧の下へ動かした部品も縦の枠に入り、続けて足せる", () => {
  const body: JsonObject = { type: "column", children: [{ type: "text" }, { type: "list", props: { items: [] }, template: { type: "text" } }] };
  const moved = dropPart(new Map<string, Json | null>([["a", { version: 1, body }]]), { kind: "move", screen: "a", path: [{ slot: "children", index: 0 }] }, "a", { parent: [{ slot: "children", index: 1 }], slot: "footer", index: 0 });
  const list = (((moved?.docs.get("a") as JsonObject).body as JsonObject).children as JsonObject[])[0] as JsonObject;
  assert.deepEqual(list.footer, { type: "column", props: { width: "fill" }, children: [{ type: "text" }] });
});

test("テンプレのカードは端から離し、選んで足すと中に入る。消すと余白の箱ごと消える", () => {
  const root: Json = { type: "column", children: [] };
  const placed = placeNew(root, drop(), "template:card", []);
  const card = [{ slot: "children", index: 0 }, { slot: "children", index: 0 }];
  assert.deepEqual(placed?.path, card);
  assert.deepEqual(((placed?.root.children as JsonObject[])[0] as JsonObject).props, { width: "fill", padding: EDGE });
  assert.deepEqual(addTarget(placed?.root as Json, card)?.parent, card);
  assert.deepEqual(removeUnit(placed?.root as Json, card)?.root, root);
});

test("テンプレのボタンも店の見た目にする（塗りを決めてあるタブのボタンは変えない）", () => {
  const look = { background: "@color/ink", color: "@color/onInk" };
  const shop = [screen(button(look), button(look))];
  const inner = (type: string) => JSON.stringify(placeNew({ type: "column", children: [] }, drop(), type, shop)?.root);
  assert.match(inner("template:bottomButton"), /@color\/ink/);
  assert.doesNotMatch(inner("template:segmentTabs"), /@color\/ink/);
});

test("画面の中のタブは 2 つ置いても別々に切り替わり、中身は続けて同じタブに足せる", () => {
  const first = placeNew({ type: "column", children: [] }, drop(), "template:segmentTabs", []);
  const second = placeNew(first?.root as Json, drop(1), "template:segmentTabs", []);
  const third = placeNew(second?.root as Json, drop(2), "template:segmentTabs", []);
  const keys = (third?.root.children as Json[]).map((node) => [...new Set(JSON.stringify(node).match(/state\.tab\d*|"path":"tab\d*"/g))]);
  assert.deepEqual(keys, [["state.tab", '"path":"tab"'], ["state.tab2", '"path":"tab2"'], ["state.tab3", '"path":"tab3"']]);
  const text = [{ slot: "children", index: 0 }, { slot: "children", index: 2 }, { slot: "children", index: 0 }];
  assert.deepEqual(addTarget(first?.root as Json, text), { parent: text.slice(0, 2), slot: "children", index: 1 });
});

test("タブの組をまるごと複製すると別々に切り替わり、タブのボタンだけなら同じ組のまま", () => {
  const root = placeNew({ type: "column", children: [] }, drop(), "template:segmentTabs", [])?.root as Json;
  const whole = duplicateUnit(root, [{ slot: "children", index: 0 }])?.root.children as Json[];
  assert.deepEqual(whole.map((node) => /state\.tab2/.test(JSON.stringify(node))), [false, true]);
  const one = duplicateUnit(root, [{ slot: "children", index: 0 }, { slot: "children", index: 0 }, { slot: "children", index: 1 }])?.root;
  assert.doesNotMatch(JSON.stringify(one), /tab2/);
});

test("一覧の 1 件の形・読み込みの中身にある箱は、中の部品を消しても残る", () => {
  const box: JsonObject = { type: "column", props: { width: "fill", padding: EDGE }, children: [{ type: "@component/card" }] };
  for (const root of [{ type: "list", props: { items: [] }, template: box }, { type: "async", source: "s", content: box }] as JsonObject[]) {
    const slot = root.type === "list" ? "template" : "content";
    const path = [{ slot }, { slot: "children", index: 0 }];
    assert.deepEqual((removeUnit(root, path)?.root[slot] as JsonObject).children, []);
    assert.equal(((duplicateUnit(root, path)?.root[slot] as JsonObject).children as Json[]).length, 2);
  }
});

test("人が作った枠は、コンポーネントが 1 つだけでも余白の箱とみなさない", () => {
  assert.equal(isMarginBox({ type: "column", props: { padding: { vertical: 16 } }, children: [{ type: "@component/shelf" }] }), false);
  assert.equal(isMarginBox({ type: "column", props: { width: "fill", padding: EDGE }, children: [{ type: "@component/shelf" }] }), true);
});

test("画面で作ったコンポーネントも、画面の端に付くものは余白の箱で包む", () => {
  const at = drop();
  const empty: Json = { type: "column", children: [] };
  const table: JsonObject = {
    夏のカード: { body: { type: "column", props: { width: "fill", cornerRadius: 12, border: { width: 1 } }, children: [] } },
    ボタン: { body: button({}) },
    文: { body: { type: "text", props: { text: "${args.text}" } } },
    余白のある文: { body: { type: "text", props: { text: "あ", padding: 16 } } },
    棚: { body: { type: "column", props: { width: "fill" }, children: [] } },
  };
  const boxed = (name: string) => isMarginBox((placeNew(empty, at, `@component/${name}`, [], table)?.root.children as Json[])[0]!);
  assert.deepEqual(["夏のカード", "ボタン", "文", "余白のある文", "棚", "無い"].map(boxed), [true, true, true, false, false, false]);
});

test("カウントダウンは、置いた日から 1 週間後の終わり（店の時間）まで数える", () => {
  const now = Date.parse("2026-12-24T15:30:00Z"); // 日本では 12/25 0:30
  const written = (node: Json | undefined) => [...new Set([...JSON.stringify(node).matchAll(/timestamp\('([^']+)'\)/g)].map((match) => match[1]))];
  const root: Json = { type: "column", children: [] };
  assert.deepEqual(written(placeNew(root, drop(), "template:countdown", [], {}, { now, timeZone: "Asia/Tokyo" })?.root), ["2027-01-01T23:59:59+09:00"]);
  const dropped = dropPart(new Map([["a", { version: 1, body: root }]]), { kind: "new", type: "template:countdown" }, "a", drop(), {}, { now, timeZone: "America/New_York" });
  assert.deepEqual(written(dropped?.docs.get("a") ?? null), ["2026-12-31T23:59:59-05:00"]);
  // 夏時間の終わりをまたいでも 7 日後（11/1 に 1 時間戻る）。
  assert.deepEqual(written(placeNew(root, drop(), "template:countdown", [], {}, { now: Date.parse("2026-10-26T04:30:00Z"), timeZone: "America/New_York" })?.root), ["2026-11-02T23:59:59-05:00"]);
});

test("横に並べる枠は、間を空けて置く。画面の端に付く所なら左右の余白も付ける", () => {
  const props = (root: Json, parent: { slot: string; index?: number }[] = []) => {
    const placed = placeNew(root, drop(0, parent), "row", []);
    return placed === null ? null : (nodeAt(placed.root, placed.path)?.props as JsonObject);
  };
  const edge = props({ type: "column", children: [] });
  assert.deepEqual([edge?.spacing, edge?.padding], [8, EDGE]);
  const inner = props({ type: "column", props: { padding: 16 }, children: [] });
  assert.deepEqual([inner?.spacing, inner?.padding], [8, undefined]);
  assert.equal(props({ type: "row", children: [] })?.padding, undefined);
});

test("「下の大きなボタン」を置いたら、余白の箱でなく中のボタンを選ぶ", () => {
  const placed = placeNew({ type: "column", children: [] }, { parent: [], slot: "children", index: 0 }, "template:bottomButton", []);
  assert.equal(nodeAt(placed?.root ?? null, placed?.path ?? [])?.type, "button");
});
