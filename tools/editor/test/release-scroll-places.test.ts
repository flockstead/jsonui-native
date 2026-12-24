// スクロールの入れ子と組み合わせで効かないキー（src/release-scroll-places.ts）。スキーマは通るが、両 OS で何もしない所。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkScrollPlaces } from "../src/release-scroll-places.ts";

const found = (document: unknown) => checkScrollPlaces(document as Json).map((i) => `${i.path} ${i.message}`);
const text = (extra: Record<string, unknown> = {}) => ({ type: "text", props: { text: "x" }, ...extra });
const effect = { fade: { from: 0, to: 120 } };

test("sticky・scrollEffect は自分でスクロールする縦の scroll のすぐ中の子だけ", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        text({ sticky: true }),
        { type: "scroll", children: [text({ sticky: true }), text({ scrollEffect: effect }), text({ sticky: "${state.on}" }), text({ sticky: false }), { type: "column", children: [text({ sticky: true })] }] },
        { type: "scroll", props: { axis: "horizontal" }, children: [text({ sticky: true })] },
        { type: "scroll", props: { axis: "${state.axis}" }, children: [text({ sticky: true })] },
        { type: "list", props: { items: "${data.a}" }, template: text({ sticky: true }) },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/sticky sticky は自分でスクロールする縦の scroll のすぐ中の子だけに効く（column の中では何もしない）",
    "/body/children/1/children/4/children/0/sticky sticky は自分でスクロールする縦の scroll のすぐ中の子だけに効く（column の中では何もしない）",
    "/body/children/2/children/0/sticky sticky は自分でスクロールする縦の scroll のすぐ中の子だけに効く（横の scroll の中では何もしない）",
    "/body/children/4/template/sticky sticky は自分でスクロールする縦の scroll のすぐ中の子だけに効く（list の template の中では何もしない）",
  ]);
});

test("sticky を書いた子（値が偽でも）の scrollEffect は効かない", () => {
  const doc = {
    body: {
      type: "scroll",
      children: [text({ sticky: true, scrollEffect: effect }), text({ sticky: "${state.s}", scrollEffect: effect }), text({ sticky: false, scrollEffect: effect }), text({ sticky: null, scrollEffect: effect })],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/scrollEffect sticky を書いた子の scrollEffect は効かない（貼り付く子は動かさない）",
    "/body/children/1/scrollEffect sticky を書いた子の scrollEffect は効かない（貼り付く子は動かさない）",
    "/body/children/2/scrollEffect sticky を書いた子の scrollEffect は効かない（貼り付く子は動かさない）",
  ]);
});

test("template を繰り返す row・column の中は、children に書いたときと同じに見る", () => {
  const pager = { type: "pager", props: { items: [1] }, template: text() };
  const inner = { type: "list", props: { items: [1] }, onRefresh: [], template: text() };
  const screen = (column: unknown) => ({ body: { type: "scroll", children: [column] } });
  for (const node of [pager, inner]) {
    const written = found(screen({ type: "column", children: [node] }));
    assert.equal(written.length, 1);
    assert.deepEqual(found(screen({ type: "column", props: { items: [1] }, template: node })), written.map((s) => s.replace("/children/0/children/0", "/children/0/template")));
  }
});

test("同じ向きの scroll の中の scroll・list・grid は自分でスクロールしない。高さを挟めば見ない", () => {
  const inner = { type: "scroll", props: { scrollState: "s", stickyInset: 44 }, onRefresh: [{ type: "back" }], children: [text({ sticky: true })] };
  const list = { type: "list", props: { items: "${data.a}", anchor: "bottom", scrollState: "l", reorder: { bind: "a" } }, template: text() };
  const doc = {
    body: {
      type: "scroll",
      children: [
        { type: "column", children: [inner, list] },
        { type: "column", props: { height: 240 }, children: [inner] },
        { type: "scroll", props: { axis: "horizontal" }, children: [list] },
        { ...list, props: { ...list.props, height: "fill" } },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/children/0/props/scrollState 同じ向きの scroll の中の scroll は自分でスクロールしないので scrollState は書かれない（外の scroll に書く）",
    "/body/children/0/children/0/onRefresh 同じ向きの scroll の中の scroll は自分でスクロールしないので onRefresh は走らない（引っ張れない。外の scroll に書く）",
    "/body/children/0/children/0/props/stickyInset 同じ向きの scroll の中の scroll は自分でスクロールしないので stickyInset は効かない（外の scroll に書く）",
    "/body/children/0/children/0/children/0/sticky sticky は同じ向きの scroll の中でスクロールしない scroll の子では効かない（外の scroll のすぐ中に置く）",
    "/body/children/0/children/1/props/scrollState 同じ向きの scroll の中の list は自分でスクロールしないので scrollState は書かれない（外の scroll に書く）",
    "/body/children/0/children/1/props/anchor 同じ向きの scroll の中の list は自分でスクロールしないので anchor は効かない（上から並べる）",
    "/body/children/0/children/1/props/reorder 同じ向きの scroll の中の list は自分でスクロールしないので reorder は効かない（行をつかめない。list に高さを書くか、画面の主の list にする）",
  ]);
});

test("部品の中身はどこに置かれるか分からないので入れ子を決めない。中で決まる所は見る", () => {
  const doc = {
    components: {
      a: { body: { type: "scroll", children: [text({ sticky: true }), { type: "scroll", props: { scrollState: "s" }, children: [] }] } },
      b: { body: { type: "column", children: [text({ sticky: true })] } },
    },
    body: { type: "scroll", children: [{ type: "@component/a", sticky: true }] },
  };
  assert.deepEqual(found(doc), [
    "/components/a/body/children/1/props/scrollState 同じ向きの scroll の中の scroll は自分でスクロールしないので scrollState は書かれない（外の scroll に書く）",
    "/components/b/body/children/0/sticky sticky は自分でスクロールする縦の scroll のすぐ中の子だけに効く（column の中では何もしない）",
  ]);
});

test("横の scroll の stickyInset、sheet でない navigate の detents、panel の appear、wrap でない row の lineSpacing", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "scroll", props: { axis: "horizontal", stickyInset: 44 }, children: [] },
        {
          type: "button",
          props: { title: "開く" },
          onTap: [
            { type: "navigate", route: "a", detents: ["medium"] },
            { type: "navigate", route: "a", presentation: "modal", detents: ["large"] },
            { type: "navigate", route: "a", presentation: "sheet", detents: ["medium"] },
            { type: "navigate", route: "a", presentation: "push", detents: [] },
          ],
        },
        { type: "panel", props: { bind: "open" }, appear: { type: "fade" }, transition: { type: "fade" }, children: [] },
        { type: "row", props: { lineSpacing: 8 }, children: [] },
        { type: "row", props: { lineSpacing: 8, wrap: true }, children: [] },
        { type: "row", props: { lineSpacing: 8, wrap: "${state.w}" }, children: [] },
        { type: "row", props: { minColumnWidth: 160, lineAlignment: "center" }, children: [] },
        { type: "row", props: { wrap: true, minColumnWidth: 160, lineAlignment: "center" }, children: [] },
        { type: "row", props: { wrap: true, minColumnWidth: 160, lineAlignment: null }, children: [] },
        { type: "row", props: { wrap: true, lineAlignment: "center" }, children: [] },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/props/stickyInset 横の scroll の stickyInset は効かない（縦の scroll だけ）",
    "/body/children/2/appear panel の appear は効かない（panel は置いた場所に描かない）",
    "/body/children/2/transition panel の transition は効かない（panel は置いた場所に描かない）",
    "/body/children/3/props/lineSpacing wrap が真でない row の lineSpacing は効かない（折り返さないので行の間が無い）",
    "/body/children/6/props/minColumnWidth wrap が真でない row の minColumnWidth は効かない（wrap: true と一緒に書く）",
    "/body/children/6/props/lineAlignment wrap が真でない row の lineAlignment は効かない（wrap: true と一緒に書く）",
    "/body/children/7/props/lineAlignment minColumnWidth のある row の lineAlignment は効かない（同じ幅の列が行を埋める）",
    "/body/children/1/onTap/0/detents sheet でない navigate（push）の detents は読まない（presentation を sheet にする）",
    "/body/children/1/onTap/1/detents sheet でない navigate（modal）の detents は読まない（presentation を sheet にする）",
  ]);
});

test("sheet・root の navigate の transition（1.3 節）", () => {
  const doc = {
    body: {
      type: "button",
      props: { title: "開く" },
      onTap: [
        { type: "navigate", route: "a", presentation: "sheet", transition: "fade" },
        { type: "navigate", route: "a", presentation: "root", transition: "none" },
        { type: "navigate", route: "a", presentation: "sheet", transition: "standard" },
        { type: "navigate", route: "a", presentation: "root", transition: null },
        { type: "navigate", route: "a", transition: "fade" },
        { type: "navigate", route: "a", presentation: "modal", transition: "none" },
        { type: "navigate", route: "a", presentation: "${state.how}", transition: "fade" },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/onTap/0/transition navigate（sheet）の transition は読まない（push か modal で使う）",
    "/body/onTap/1/transition navigate（root）の transition は読まない（push か modal で使う）",
  ]);
});

test("縦の scroll の中で height も aspectRatio も決めない pager（14.3 節）", () => {
  const pager = (props: Record<string, unknown>) => ({ type: "pager", props: { items: "${state.imgs}", key: "url", bind: "photo", ...props }, template: text() });
  const doc = {
    body: {
      type: "scroll",
      children: [
        {
          type: "column",
          props: { width: "fill" },
          children: [
            pager({ width: "fill" }),
            pager({ height: "fill" }),
            // height: fill は、縦の scroll の中では残りが無いので、比があっても決まらない。
            pager({ height: "fill", aspectRatio: 0.9 }),
            pager({ height: null, aspectRatio: null }),
            // 比だけなら、幅から高さが決まる。
            pager({ width: "fill", aspectRatio: 0.9 }),
            pager({ height: null, aspectRatio: "${state.ratio}" }),
            pager({ height: 300 }),
            pager({ height: "@space/hero" }),
            pager({ height: "${state.h}" }),
            { type: "column", props: { height: 320 }, children: [pager({ height: "fill" })] },
            { type: "scroll", props: { axis: "horizontal" }, children: [pager({})] },
            { type: "list", props: { items: "${data.a}" }, template: pager({}) },
          ],
        },
      ],
    },
  };
  const why = "縦の scroll の中の pager は height を数で決めるか aspectRatio で決める（決めないと大きさが決まらず、ページが出ないことがある。14.3 節）";
  assert.deepEqual(found(doc), [0, 1, 2, 3].map((i) => `/body/children/0/children/${i}/props/height ${why}`));
  // scroll の外（column の中）の pager は高さを決めなくてよい。
  assert.deepEqual(found({ body: { type: "column", children: [pager({ width: "fill" })] } }), []);
});
