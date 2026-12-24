import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../src/json.ts";
import { exploreRelease } from "../src/release-explore.ts";

// 公開の窓が裏でたどった結果を、運営の人に分かる言葉にする（release-explore.ts）。

const report = (screens: Record<string, Json>, names = Object.keys(screens)) => exploreRelease(names, new Map(Object.entries(screens)), {});
const run = async (screens: Record<string, Json>, names = Object.keys(screens)) => (await report(screens, names)).notices;

test("押した後に表示が空になる所を、押した部品の見える文字と一緒に平易な文で知らせる", async () => {
  const notices = await run({
    home: {
      state: { user: null },
      body: {
        type: "column",
        children: [
          { type: "button", id: "login", props: { title: "ログイン" }, onTap: [{ type: "setState", path: "user", value: {} }] },
          { type: "text", props: { text: "ようこそ ${state.user.name} さん" } },
        ],
      },
    },
  });
  assert.equal(notices.length, 1);
  assert.equal(notices[0]?.screen, "home");
  assert.equal(notices[0]?.text, "「ログイン」をタップしたとき、「ようこそ … さん」に出す値が見つからず、空のまま出ます。");
  assert.match(notices[0]?.detail ?? "", /undefinedRead state\.user\.name/);
});

test("押すと先へ進めなくなる・失敗したときの返事も、手順を言葉にして知らせる", async () => {
  const notices = await run({
    pay: {
      state: { done: false },
      body: {
        type: "column",
        children: [
          {
            type: "button",
            props: { title: "支払う" },
            visible: "${!state.done}",
            onTap: [{ type: "custom", name: "pay", onFailure: [{ type: "setState", path: "done", value: true }] }],
          },
        ],
      },
    },
  });
  assert.deepEqual(
    notices.map((n) => n.text),
    ["「支払う」をタップした（うまくいかなかった）とき、押せるものが無くなり、先へ進めなくなります。"],
  );
});

test("見つからなければ空。選んでいない画面・下書きの無い画面はたどらない", async () => {
  const broken = { body: { type: "text", props: { text: "${state.a.b}" } }, state: { a: {} } };
  assert.equal((await run({ ok: { body: { type: "text", props: { text: "こんにちは" } } } })).length, 0);
  assert.equal((await run({ broken }, [])).length, 0);
  assert.equal((await exploreRelease(["gone"], new Map([["gone", null]]), {})).notices.length, 0);
  assert.equal((await run({ broken })).length, 1);
});

test("データを読む画面では、データが届いた後にだけ出る入口をたどれないので「ずっと押せない」を出さない", async () => {
  const panel = (data: boolean): Json => ({
    ...(data ? { data: { items: { request: { url: "/items" } } } } : {}),
    state: { open: false },
    body: { type: "column", children: [{ type: "panel", props: { bind: "open" }, children: [{ type: "button", props: { title: "閉じる" }, onTap: [{ type: "setState", path: "open", value: false }] }] }] },
  });
  assert.deepEqual((await run({ s: panel(false) })).map((n) => n.text), ["「閉じる」が、どんなときも押せません（出てこないか、押せないままです）。"]);
  assert.deepEqual(await run({ s: panel(true) }), []);
});

test("止める合図で止まる", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(exploreRelease(["a"], new Map([["a", { body: { type: "button", onTap: [] } }]]), {}, controller.signal));
});

test("一緒に出るはずの無いものが同時に出るときは、出たものの名前を言う", async () => {
  const notices = await run({
    s: {
      state: { tab: "a" },
      body: {
        type: "column",
        children: [
          { type: "button", props: { title: "B" }, onTap: [{ type: "setState", path: "tab", value: "b" }] },
          { type: "button", props: { title: "C" }, onTap: [{ type: "setState", path: "tab", value: "c" }] },
          { type: "text", visible: "${state.tab == 'a'}", props: { text: "受け取ります" } },
          { type: "text", visible: "${state.tab == 'b'}", props: { text: "あとで" } },
          { type: "text", visible: "${state.tab != 'c'}", props: { text: "受け取りません" } },
        ],
      },
    },
  });
  assert.ok(notices.some((n) => n.text.includes("「受け取ります」と「受け取りません」が同時に出ます")), JSON.stringify(notices));
});

test("大きすぎて途中でやめた画面は、確かめ切れなかった画面として返す（「見つからなかった」にしない）", async () => {
  const toggles = Array.from({ length: 10 }, (_, i) => ({ type: "toggle", props: { bind: `t${i}`, label: `t${i}` } }));
  const state = Object.fromEntries(toggles.map((_, i) => [`t${i}`, false]));
  const r = await report({ big: { state, body: { type: "column", children: toggles } }, small: { body: { type: "text", props: { text: "a" } } } });
  assert.deepEqual(r.unchecked, ["big"]);
});

test("コンポーネントの中（ノードの data）で取得するデータは、たどる検査が取得しないだけなので知らせない", async () => {
  const shelf = {
    body: {
      type: "column",
      data: { items: { request: { endpoint: "products" } } },
      children: [{ type: "async", source: "items", content: { type: "list", props: { items: "${data.items.value.items}" }, template: { type: "text", props: { text: "${item.name}" } } } }],
    },
  };
  const screen = { body: { type: "column", children: [{ type: "@component/shelf" }] } };
  const notices = (json: Json) => exploreRelease(["home"], new Map([["home", json]]), { shelf }).then((r) => r.notices);
  assert.deepEqual(await notices(screen), []);
  assert.deepEqual(await notices({ body: shelf.body }), []);
  // 使う側の祖先が取得するデータを、コンポーネントの中で読むのもよい（仕様 1.6 節）。
  const card = { body: { type: "column", children: [{ type: "text", props: { text: "${data.items.value}" } }] } };
  const inside = await exploreRelease(["home"], new Map([["home", { body: { ...shelf.body, children: [{ type: "@component/card" }] } }]]), { card });
  assert.deepEqual(inside.notices, []);
  // 見えない所（兄弟・宣言したノード自身）からの読みと、宣言の無い名前は、今までどおり知らせる。
  const text = (name: string) => ({ type: "text", props: { text: `\${data.${name}.value}` } });
  for (const other of [text("items"), text("item"), { ...text("items"), data: shelf.body.data }]) {
    const found = await notices({ body: { type: "column", children: [{ type: "@component/shelf" }, other] } });
    assert.equal(found.length, 1);
    assert.match(found[0]?.detail ?? "", /undefinedRead data\.items?（body\.children\.1\./);
  }
});

test("画面に無いデータの条件で隠れた部品は「押せません」と重ねて言わず、上限にも数えない。コンポーネントは置いた物の呼び名で言う", async () => {
  const never = (title: string): Json => ({ type: "button", props: { title }, visible: "${state.on}", onTap: [{ type: "navigate", route: "a" }] });
  const button = (title: string): Json => ({ type: "button", props: { title }, onTap: [{ type: "navigate", route: "a" }] });
  const notices = await run({
    s: { state: { on: false }, body: { type: "column", children: [{ type: "column", visible: "${data.sale.value.on == true}", children: ["1", "2", "3", "4", "5"].map(button) }, never("冬 🎄")] } },
  });
  assert.deepEqual(notices.map((n) => [n.text, n.at]), [["「冬 🎄」が、どんなときも押せません（出てこないか、押せないままです）。", "/body/children/1"]]);
  const library = { promoBanner: { args: { title: "" }, body: { type: "column", children: [button("見る")] } } };
  const placed = await exploreRelease(["s"], new Map([["s", { state: { on: false }, body: { type: "column", children: [{ type: "@component/promoBanner", args: { title: "春" }, visible: "${state.on}" }] } }]]), library);
  assert.match(placed.notices[0]?.text ?? "", /^◆ お知らせのバナー「春」が、どんなときも押せません/);
});
