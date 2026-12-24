import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  buildGraph,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  GAP_X,
  GAP_Y,
  layoutScreens,
  LOAD_CONCURRENCY,
  loadBoard,
  parsePositions,
  PositionQueue,
  positionsBody,
  positionsToSave,
  MAX_SCAN_DEPTH,
  PER_ROW,
  scanNavigations,
  screensLinkingTo,
  type BoardScreen,
  type BoardSource,
  type Point,
} from "../src/board.ts";
import type { Json } from "../src/json.ts";

const button = (onTap: Json): Json => ({ type: "button", props: { title: "次へ" }, onTap });
const doc = (...children: Json[]): Json => ({ version: 1, body: { type: "column", children } });

test("onTap・入れ子のアクション・actions の定義に書かれた navigate を、JSON の中の順に拾う", () => {
  const document: Json = {
    version: 1,
    actions: { goHelp: [{ type: "navigate", route: "help", presentation: "modal" }] },
    body: {
      type: "column",
      children: [
        button([{ type: "navigate", route: "detail" }]),
        button([{ type: "if", condition: "${ok}", then: [{ type: "navigate", route: "done", presentation: "push" }] }]),
      ],
    },
  };
  const scan = scanNavigations(document);
  assert.deepEqual(scan.navigations, [
    { route: "help", presentation: "modal", path: "/actions/goHelp/0" },
    { route: "detail", presentation: "push", path: "/body/children/0/onTap/0" },
    { route: "done", presentation: "push", path: "/body/children/1/onTap/0/then/0" },
  ]);
  assert.deepEqual(scan.dynamic, []);
});

test("route が式・文字列でない・空のときは矢印にせず、場所を返す", () => {
  const scan = scanNavigations(
    doc(
      button([{ type: "navigate", route: "${state.next}" }]),
      button([{ type: "navigate", route: "a${x}b" }]),
      button([{ type: "navigate", route: 1 }]),
      button([{ type: "navigate", route: "" }]),
      button([{ type: "navigate" }]),
    ),
  );
  assert.deepEqual(scan.navigations, []);
  assert.equal(scan.dynamic.length, 5);
  assert.equal(scan.dynamic[0], "/body/children/0/onTap/0");
});

test("presentation は modal・sheet・root をそのまま読み、それ以外（無い・null・知らない値）は push", () => {
  const scan = scanNavigations(
    doc(
      button([{ type: "navigate", route: "a", presentation: null }]),
      button([{ type: "navigate", route: "a", presentation: "drawer" }]),
      button([{ type: "navigate", route: "a", presentation: "Sheet" }]),
      button([{ type: "navigate", route: "a", presentation: "modal" }]),
      button([{ type: "navigate", route: "a", presentation: "sheet", detents: ["medium"] }]),
      button([{ type: "navigate", route: "a", presentation: "root" }]),
    ),
  );
  assert.deepEqual(
    scan.navigations.map((n) => n.presentation),
    ["push", "push", "push", "modal", "sheet", "root"],
  );
});

test("アクションの列の位置だけを拾う（state・data・params などの中の値は拾わない）", () => {
  const navigate = { type: "navigate", route: "x" };
  const scan = scanNavigations({
    version: 1,
    state: { saved: navigate },
    data: { list: [navigate] },
    actions: { go: navigate, flow: { do: [navigate], finally: navigate } },
    body: {
      type: "column",
      data: { onTap: "x" },
      children: [
        button([{ type: "setState", path: "x", value: navigate }, { type: "track", name: "t", params: navigate }]),
        button({ do: navigate, concurrency: "drop" }),
        button([{ type: "request", request: {}, onSuccess: [navigate], onFailure: navigate }]),
        button([{ type: "alert", title: "t", buttons: [{ title: "OK", onTap: [navigate] }] }]),
        button([{ type: "if", condition: "${x}", then: navigate, else: [navigate] }]),
        { type: "list", props: { items: [navigate] }, template: { type: "text", onAppear: navigate } },
      ],
    },
  });
  assert.deepEqual(scan.navigations.map((n) => n.path), [
    "/actions/go",
    "/actions/flow/do/0",
    "/actions/flow/finally",
    "/body/children/1/onTap/do",
    "/body/children/2/onTap/0/onSuccess/0",
    "/body/children/2/onTap/0/onFailure",
    "/body/children/3/onTap/0/buttons/0/onTap/0",
    "/body/children/4/onTap/0/then",
    "/body/children/4/onTap/0/else/0",
    "/body/children/5/template/onAppear",
  ]);
  assert.deepEqual(scan.all.map((n) => n.path), scan.navigations.map((n) => n.path));
});

test("JSON Pointer はキーの ~ と / を逃がす", () => {
  const scan = scanNavigations({ actions: { "a/b~c": [{ type: "navigate", route: "x" }] } });
  assert.equal(scan.navigations[0]?.path, "/actions/a~1b~0c/0");
});

test("下書きが無い・ノードでない JSON でも落ちずに空を返す", () => {
  for (const value of [null, 1, "navigate", [], {}, { type: "navigate" }] as Json[]) {
    assert.doesNotThrow(() => scanNavigations(value));
  }
  assert.deepEqual(scanNavigations(null), { navigations: [], dynamic: [], all: [] });
});

function nested(depth: number): Json {
  // 深さ depth の所に navigate を置く（一番外を 0 と数える。onTap の値の配列の入れ子）。
  let value: Json = { type: "navigate", route: "deep" };
  for (let i = 0; i < depth - 1; i++) value = [value];
  return { onTap: value };
}

test("入れ子の深さの上限: 上限ちょうどまでは拾い、上限を越えた所は見ない", () => {
  assert.equal(scanNavigations(nested(MAX_SCAN_DEPTH - 1)).navigations.length, 1);
  assert.equal(scanNavigations(nested(MAX_SCAN_DEPTH)).navigations.length, 1);
  assert.equal(scanNavigations(nested(MAX_SCAN_DEPTH + 1)).navigations.length, 0);
  // 非常に深くても落ちない（スタックを使い切らない）。
  assert.doesNotThrow(() => scanNavigations(nested(100_000)));
});

test("矢印: 同じ画面の組・同じ出し方はまとめて数え、出し方が違えば別にする", () => {
  const screens: BoardScreen[] = [
    {
      name: "home",
      document: doc(
        button([{ type: "navigate", route: "detail" }]),
        button([{ type: "navigate", route: "detail" }]),
        button([{ type: "navigate", route: "detail", presentation: "modal" }]),
        button([{ type: "navigate", route: "home" }]),
      ),
    },
    { name: "detail", document: doc(button([{ type: "back" }])) },
  ];
  const graph = buildGraph(screens);
  assert.deepEqual(graph.edges, [
    { id: "home detail push", source: "home", target: "detail", presentation: "push", count: 2 },
    { id: "home detail modal", source: "home", target: "detail", presentation: "modal", count: 1 },
    { id: "home home push", source: "home", target: "home", presentation: "push", count: 1 },
  ]);
  assert.deepEqual(graph.issues, []);
});

test("矢印: キャンバスに無い画面への遷移・決まらない遷移は知らせる（日本語・絵文字・結合文字の route も壊さずに出す）", () => {
  const routes = ["設定", "ＨＯＭＥ", "❤️", "が"];
  const screens: BoardScreen[] = [
    { name: "home", document: doc(...routes.map((route) => button([{ type: "navigate", route }])), button([{ type: "navigate", route: "${r}" }])) },
    { name: "empty", document: null },
  ];
  const graph = buildGraph(screens);
  assert.deepEqual(graph.edges, []);
  assert.equal(graph.issues.length, 5);
  routes.forEach((route, i) => {
    assert.equal(graph.issues[i]?.screen, "home");
    assert.ok(graph.issues[i]?.message.includes(`「${route}」`), graph.issues[i]?.message);
  });
  assert.ok(graph.issues[4]?.message.includes("その時の様子で変わる"));
});

test("矢印: 行き先が空・書いていないだけの遷移は、まだ選んでいないと知らせる（コンポーネントの引数でも）", () => {
  const library = { banner: { args: { route: "" }, body: { type: "row", onTap: [{ type: "navigate", route: "${args.route}" }] } } } as never;
  const use = (args: Record<string, string>) => ({ type: "@component/banner", args });
  const messages = (node: unknown) => buildGraph([{ name: "home", document: doc(node as never) }], library).issues.map((issue) => issue.message);
  for (const node of [button([{ type: "navigate", route: "" }]), button([{ type: "navigate" }]), use({}), use({ route: "" })]) {
    const found = messages(node);
    assert.equal(found.length, 1);
    assert.ok(found[0]?.includes("まだ選んでいません"), found[0]);
  }
  assert.ok(messages(use({ route: "${state.next}" }))[0]?.includes("その時の様子で変わる"));
});

test("矢印: 共有の見本の画面ドキュメントを全部読んでも落ちない（signup-form の welcome への遷移を拾う）", () => {
  const dir = new URL("../../../schema/samples/documents/", import.meta.url);
  const screens: BoardScreen[] = readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ name: file.replace(/\.json$/, ""), document: JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Json }));
  assert.ok(screens.length > 0);
  const graph = buildGraph([...screens, { name: "welcome", document: null }]);
  assert.ok(graph.edges.some((edge) => edge.source === "signup-form" && edge.target === "welcome"));
});

test("並べ方: 位置の無い画面は名前の順に、1 行 PER_ROW 個ずつ左上から並べる", () => {
  const names = ["e", "b", "a", "d", "c"];
  const layout = layoutScreens(names);
  assert.equal(layout.size, 5);
  const sorted = [...names].sort();
  sorted.forEach((name, i) => {
    assert.deepEqual(layout.get(name), {
      x: (i % PER_ROW) * (FRAME_WIDTH + GAP_X),
      y: Math.floor(i / PER_ROW) * (FRAME_HEIGHT + GAP_Y),
    });
  });
  // 境界: PER_ROW - 1・PER_ROW 番目（0 始まり）で行が変わる。
  assert.equal(layout.get(sorted[PER_ROW - 1] as string)?.y, 0);
  assert.equal(layout.get(sorted[PER_ROW] as string)?.y, FRAME_HEIGHT + GAP_Y);
  assert.equal(layoutScreens([]).size, 0);
});

test("並べ方: 遷移でつながった画面は流れに沿って、行き先を下の段へ・枝分かれを右へ。つながらない画面はその下に", () => {
  const col = (n: number) => n * (FRAME_WIDTH + GAP_X);
  const row = (n: number) => n * (FRAME_HEIGHT + GAP_Y);
  const links = [
    { source: "home", target: "list" },
    { source: "home", target: "search" },
    { source: "list", target: "product" },
    { source: "search", target: "product" },
    { source: "product", target: "cart" },
    { source: "cart", target: "home" },
    { source: "product", target: "product" },
    { source: "home", target: "list" },
    { source: "account", target: "orders" },
  ];
  // cart → home の輪があっても、入ってくる矢印の無い画面が無いかたまりは、出ていく矢印の一番多い画面を根にする。
  const layout = layoutScreens(["about", "cart", "home", "list", "product", "search", "account", "orders", "zz"], new Map(), links);
  assert.deepEqual(Object.fromEntries(layout), {
    account: { x: col(0), y: row(0) },
    orders: { x: col(0), y: row(1) },
    home: { x: col(1), y: row(0) },
    list: { x: col(1), y: row(1) },
    product: { x: col(1), y: row(2) },
    cart: { x: col(1), y: row(3) },
    search: { x: col(2), y: row(1) },
    about: { x: col(0), y: row(4) },
    zz: { x: col(1), y: row(4) },
  });
  // 位置の決まった画面への矢印は見ない。新しい画面は一番下より下から。
  const kept = layoutScreens(["home", "list", "product"], new Map([["home", { x: 0, y: 0 }]]), links);
  assert.deepEqual(kept.get("list"), { x: col(0), y: row(1) });
  assert.deepEqual(kept.get("product"), { x: col(0), y: row(2) });
  // 根は、たどれる画面の多い順、同じなら遷移の多い順（名前の順より先）。
  const roots = layoutScreens(["a", "b", "c", "d", "e"], new Map(), [
    { source: "a", target: "c" },
    { source: "b", target: "d" },
    { source: "d", target: "e" },
  ]);
  assert.equal(roots.get("b")?.x, col(0));
  assert.equal(roots.get("a")?.x, col(1));
  const heavy = layoutScreens(["a", "b", "c", "d"], new Map(), [
    { source: "a", target: "c" },
    { source: "b", target: "d", count: 5 },
  ]);
  assert.equal(heavy.get("b")?.x, col(0));
});

test("並べ方: 位置が決まっている画面はそのまま、新しい画面はその一番下より下に置く。数でない位置は決まっていない扱い", () => {
  const known = new Map([
    ["a", { x: 500, y: 300 }],
    ["b", { x: -100, y: 2000 }],
    ["c", { x: Number.NaN, y: 0 }],
    ["gone", { x: 0, y: 99999 }],
  ]);
  const layout = layoutScreens(["a", "b", "c", "d"], known);
  assert.deepEqual(layout.get("a"), { x: 500, y: 300 });
  assert.deepEqual(layout.get("b"), { x: -100, y: 2000 });
  const top = 2000 + FRAME_HEIGHT + GAP_Y;
  assert.deepEqual(layout.get("c"), { x: 0, y: top });
  assert.deepEqual(layout.get("d"), { x: FRAME_WIDTH + GAP_X, y: top });
  assert.equal(layout.has("gone"), false);
});

// ---- 読み込み（loadBoard）----

type Reply = Awaited<ReturnType<BoardSource["get"]>>;
const ok = (value: unknown): Reply => ({ ok: true, value });
const ng = (message: string): Reply => ({ ok: false, message });

function source(
  names: unknown,
  get: (name: string) => Promise<Reply> | Reply,
  me: Reply = ok({ email: "a@example.com" }),
  board: Reply = ok({ positions: {} }),
): BoardSource {
  return {
    me: async () => me,
    board: async () => board,
    list: async () => (names instanceof Error ? ng(names.message) : ok(names)),
    get: async (name) => get(name),
  };
}

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("読み込み: Worker に届かない（me が失敗）なら offline", { timeout: 5000 }, async () => {
  const result = await loadBoard(source({ screens: [] }, () => ok({}), ng("401")));
  assert.deepEqual(result, { kind: "offline" });
});

test("読み込み: 一覧が取れない・形が違うときは error（投げない）", { timeout: 5000 }, async () => {
  assert.equal((await loadBoard(source(new Error("HTTP 500"), () => ok({})))).kind, "error");
  for (const bad of [null, "html", {}, { screens: "x" }]) {
    const result = await loadBoard(source(bad, () => ok({})));
    assert.equal(result.kind, "error", JSON.stringify(bad));
  }
  const throwing: BoardSource = { me: async () => ok({}), board: async () => ok({}), list: async () => { throw new Error("boom"); }, get: async () => ok({}) };
  assert.deepEqual(await loadBoard(throwing), { kind: "error", message: "画面を読み込めない: boom" });
});

test("読み込み: 0 件は空の ready", { timeout: 5000 }, async () => {
  assert.deepEqual(await loadBoard(source({ screens: [] }, () => ok({}))), { kind: "ready", screens: [], positions: new Map(), failures: [], updated: new Map() });
  const dated = await loadBoard(source({ screens: [{ name: "a", updatedAt: "2026-12-23T00:00:00Z" }, { name: "b", updatedAt: 3 }] }, () => ok({ draft: {} })));
  assert.deepEqual(dated.kind === "ready" && [...dated.updated], [["a", "2026-12-23T00:00:00Z"], ["b", ""]]);
});

test("読み込み: 一覧の順を保ち、取れない・投げる・形が違う画面は中を null にして知らせる。名前の読めない行は飛ばす", { timeout: 5000 }, async () => {
  const draft = (name: string): Json => ({ body: { type: "text", props: { text: name } } });
  const result = await loadBoard(
    source({ screens: [{ name: "a" }, { name: "b" }, { name: 1 }, { name: "c" }, { name: "d" }, { name: "e" }] }, async (name) => {
      await later(name === "a" ? 20 : 1); // 先頭が一番遅く返っても順は変わらない
      if (name === "b") return ng("HTTP 500");
      if (name === "c") throw new Error("つながらない");
      if (name === "d") return ok("not an object");
      if (name === "e") return ok({ draft: null });
      return ok({ draft: draft(name), draftHash: name === "a" ? "h-a" : 1 });
    }),
  );
  assert.equal(result.kind, "ready");
  if (result.kind !== "ready") return;
  assert.deepEqual(
    result.screens.map((s) => [s.name, s.document]),
    [
      ["a", draft("a")],
      ["b", null],
      ["c", null],
      ["d", null],
      ["e", null],
    ],
  );
  // 下書きのハッシュは文字列のときだけ持つ（キャンバスから書き直すときの If-Match）。
  assert.deepEqual(
    result.screens.map((s) => s.draftHash ?? null),
    ["h-a", null, null, null, null],
  );
  assert.deepEqual([...result.failures].sort(), ["画面「b」を読めませんでした：HTTP 500", "画面「c」を読めませんでした：つながらない", "画面「d」を読めませんでした：サーバの答えの形が違います", "画面の一覧のうち 1 件は、名前を読めないので出していません"].sort());
  // 取れなかった画面には印を付ける（下書きの無い画面 e と分ける。印のある画面は自動保存で上書きしない）。
  assert.deepEqual(
    result.screens.map((s) => s.failed === true),
    [false, true, true, true, false],
  );
});

test("読み込み: 同時に取りに行く数は LOAD_CONCURRENCY まで（cap-1・cap・cap+1 件と多数）。進み具合は 1 件ずつ数える", { timeout: 5000 }, async () => {
  for (const count of [LOAD_CONCURRENCY - 1, LOAD_CONCURRENCY, LOAD_CONCURRENCY + 1, 40]) {
    let inFlight = 0;
    let peak = 0;
    const progress: number[] = [];
    const names = Array.from({ length: count }, (_, i) => ({ name: `s${i}` }));
    const result = await loadBoard(
      source({ screens: names }, async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await later(2);
        inFlight -= 1;
        return ok({ draft: {} });
      }),
      (done, total) => {
        assert.equal(total, count);
        progress.push(done);
      },
    );
    assert.equal(result.kind, "ready");
    assert.equal(peak, Math.min(count, LOAD_CONCURRENCY), `count=${count}`);
    assert.deepEqual(progress, Array.from({ length: count }, (_, i) => i + 1));
  }
});

test("読み込み: 保存済みの位置を一緒に返す。位置が取れなくても画面は出し、知らせる", { timeout: 5000 }, async () => {
  const withPositions = await loadBoard(source({ screens: [{ name: "a" }] }, () => ok({ draft: {} }), undefined, ok({ positions: { a: { x: 5, y: 6 } } })));
  assert.equal(withPositions.kind, "ready");
  if (withPositions.kind === "ready") assert.deepEqual([...withPositions.positions], [["a", { x: 5, y: 6 }]]);
  const without = await loadBoard(source({ screens: [{ name: "a" }] }, () => ok({ draft: {} }), undefined, ng("HTTP 500")));
  assert.equal(without.kind, "ready");
  if (without.kind === "ready") {
    assert.equal(without.positions.size, 0);
    assert.equal(without.screens.length, 1);
    assert.deepEqual(without.failures, ["画面の枠の位置を読めませんでした：HTTP 500"]);
  }
});

test("保存済みの位置の読み取り: 読めない行だけ飛ばす", () => {
  assert.deepEqual([...parsePositions({ positions: { a: { x: 1, y: -2.5 }, b: { x: "1", y: 2 }, c: null, d: { x: 1 }, e: { x: 0, y: 0 } } })], [
    ["a", { x: 1, y: -2.5 }],
    ["e", { x: 0, y: 0 }],
  ]);
  for (const bad of [null, "x", [], {}, { positions: [] }, { positions: "x" }]) assert.equal(parsePositions(bad).size, 0);
});

test("動かした枠を送る形: 数でない位置は送らず、__proto__ などの名前もキーとして残す", () => {
  const body = positionsBody([
    { name: "a", point: { x: 1, y: 2 } },
    { name: "b", point: { x: Number.NaN, y: 0 } },
    { name: "c", point: { x: Infinity, y: 0 } },
    { name: "__proto__", point: { x: 3, y: 4 } },
  ]);
  assert.equal(JSON.stringify(body), '{"a":{"x":1,"y":2},"__proto__":{"x":3,"y":4}}');
  assert.deepEqual(positionsBody([]), {});
});

test("保存する位置: 動かした枠と、まだ保存されていない枠だけ（保存済みの枠は古い位置で上書きしない）", () => {
  const at = (name: string, x: number) => ({ name, point: { x, y: 0 } });
  const all = [at("a", 1), at("b", 2), at("c", 3), at("d", 4)];
  assert.deepEqual(positionsToSave(all, [at("b", 20)], new Set(["a", "b"])), [at("b", 20), at("c", 3), at("d", 4)]);
  assert.deepEqual(positionsToSave(all, [at("a", 10)], new Set(["a", "b", "c", "d"])), [at("a", 10)]);
  assert.deepEqual(positionsToSave([], [], new Set()), []);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

test("位置の保存の列: 送っている間に来た位置は終わってから送り、同じ画面は新しい位置だけを送る", { timeout: 5000 }, async () => {
  const sent: Array<Record<string, Point>> = [];
  const gates: Array<ReturnType<typeof deferred<{ ok: true } | { ok: false; message: string }>>> = [];
  const statuses: string[] = [];
  const queue = new PositionQueue(
    (body) => {
      sent.push(body);
      const gate = deferred<{ ok: true } | { ok: false; message: string }>();
      gates.push(gate);
      return gate.promise;
    },
    (status) => statuses.push(status.kind === "saved" ? `saved:${status.names.join(",")}` : status.kind),
  );
  const first = queue.push([{ name: "a", point: { x: 1, y: 1 } }]);
  const second = queue.push([{ name: "a", point: { x: 2, y: 2 } }, { name: "b", point: { x: 3, y: 3 } }]);
  const third = queue.push([{ name: "a", point: { x: 4, y: 4 } }]);
  await second;
  await third;
  assert.equal(sent.length, 1, "1 つ目が終わるまで 2 つ目は送らない");
  gates[0]?.resolve({ ok: true });
  await later(0);
  assert.deepEqual(sent, [{ a: { x: 1, y: 1 } }, { a: { x: 4, y: 4 }, b: { x: 3, y: 3 } }]);
  gates[1]?.resolve({ ok: true });
  await first;
  assert.deepEqual(statuses, ["saving", "saved:a", "saving", "saved:a,b"]);
});

test("位置の保存の列: 失敗した位置は、次に動かしたときに一緒に送る（その間に新しい位置が来ていれば新しい方）", { timeout: 5000 }, async () => {
  const sent: Array<Record<string, Point>> = [];
  let fail = true;
  const failures: string[] = [];
  const queue = new PositionQueue(
    async (body) => {
      sent.push(body);
      if (fail) throw new Error("つながらない");
      return { ok: true };
    },
    (status) => status.kind === "failed" && failures.push(status.message),
  );
  await queue.push([{ name: "a", point: { x: 1, y: 1 } }, { name: "b", point: { x: 2, y: 2 } }]);
  assert.deepEqual(failures, ["つながらない"]);
  fail = false;
  await queue.push([{ name: "b", point: { x: 5, y: 5 } }]);
  assert.deepEqual(sent[1], { a: { x: 1, y: 1 }, b: { x: 5, y: 5 } });
});

test("位置の保存の列: 一度に送るのは BATCH 個まで（cap・cap+1）", { timeout: 5000 }, async () => {
  for (const count of [PositionQueue.BATCH, PositionQueue.BATCH + 1]) {
    const sizes: number[] = [];
    const queue = new PositionQueue(
      async (body) => {
        sizes.push(Object.keys(body).length);
        return { ok: true };
      },
      () => {},
    );
    await queue.push(Array.from({ length: count }, (_, i) => ({ name: `s${i}`, point: { x: i, y: i } })));
    assert.deepEqual(sizes, count === PositionQueue.BATCH ? [count] : [PositionQueue.BATCH, 1]);
  }
});

test("画面へ遷移するほかの画面を、名前の順に 1 つずつ返す（自分自身への遷移は数えない）", () => {
  const graph = {
    edges: [
      { id: "b home push", source: "b", target: "home", presentation: "push" as const, count: 2 },
      { id: "a home sheet", source: "a", target: "home", presentation: "sheet" as const, count: 1 },
      { id: "b home modal", source: "b", target: "home", presentation: "modal" as const, count: 1 },
      { id: "home home push", source: "home", target: "home", presentation: "push" as const, count: 1 },
      { id: "home a push", source: "home", target: "a", presentation: "push" as const, count: 1 },
    ],
    issues: [],
  };
  assert.deepEqual(screensLinkingTo(graph, "home"), ["a", "b"]);
  assert.deepEqual(screensLinkingTo(graph, "a"), ["home"]);
  assert.deepEqual(screensLinkingTo(graph, "none"), []);
});
