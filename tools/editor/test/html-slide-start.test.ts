// 横に送るスライドを、ブラウザで見えていた札から始める前処理（html-slide-start.ts）。実在のページを一括で取り込んで、
// 札の帯を transform で左へずらす（輪のように回すので最後の札を頭へ移した）カルーセルが、窓の左の外の札から並び、見えていた札が右へずれていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { startAtVisibleSlide, translateX } from "../src/html-slide-start.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const card = (t: string, x: number): SnapshotBox =>
  box({ name: "div.slide", x, width: 290, height: 200, style: { display: "block", position: "relative" }, children: [box({ kind: "text", tag: "h3", name: "h3", text: t, x: x + 10, y: 10, width: 200, height: 20, style: { display: "block", "font-size": "16px" } })] });
const carousel = (shift: number, xs: number[], names = ["春", "夏", "秋", "冬", "雪"], overflow = "hidden"): SnapshotBox => {
  const track = box({ name: "div.wrapper", x: shift, width: 390, height: 200, style: { display: "flex", position: "relative", transform: `matrix(1, 0, 0, 1, ${shift}, 0)` }, children: xs.map((x, i) => card(names[i]!, x)) });
  return box({ name: "div.slider", height: 200, style: { display: "block", position: "relative", "overflow-x": overflow }, children: [track] });
};
const texts = (root: SnapshotBox): string[] => {
  const out: string[] = [];
  const walk = (b: SnapshotBox): void => { if (b.text !== undefined) out.push(`${b.text}@${b.x}`); b.children.forEach(walk); };
  walk(root);
  return out;
};

test("transform の横の移動を読む", () => {
  assert.equal(translateX("matrix(1, 0, 0, 1, -890, 0)"), -890);
  assert.equal(translateX("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -300, 0, 0, 1)"), -300);
  for (const t of [undefined, "none", "matrix(1, 0, 0)", "rotate(10deg)"]) assert.equal(translateX(t), 0);
});

test("窓の左の外の札を、後ろの札の続きへ回す", () => {
  const out = startAtVisibleSlide(body([carousel(-600, [-590, -290, 10, 310, 610])]));
  assert.deepEqual(texts(out), ["秋@20", "冬@320", "雪@620", "春@920", "夏@1220"]);
});

test("取り込んだ横の scroll は、見えていた札から並ぶ", () => {
  const json = JSON.stringify(htmlToDocument(body([carousel(-600, [-590, -290, 10, 310, 610])])).document);
  const at = (t: string): number => json.indexOf(`"${t}"`);
  assert.ok(at("秋") >= 0 && at("秋") < at("冬") && at("冬") < at("雪") && at("雪") < at("春") && at("春") < at("夏"), json);
});

test("回さないもの：ずらしていない帯・切り取らない枠・札が 3 枚未満・どれも左の外", () => {
  const cases = [
    carousel(0, [10, 310, 610]),
    carousel(-600, [-590, -290, 10, 310, 610], undefined, "visible"),
    carousel(-300, [-290, 10], ["春", "夏"]),
    carousel(-2000, [-1990, -1690, -1390]),
  ];
  for (const c of cases) {
    const root = body([c]);
    assert.equal(startAtVisibleSlide(root), root);
  }
});

test("入力の木は変えない", () => {
  const root = body([carousel(-600, [-590, -290, 10, 310, 610])]);
  const before = JSON.stringify(root);
  startAtVisibleSlide(root);
  assert.equal(JSON.stringify(root), before);
});

test("右へずらした帯は、ずらした分を左の余白にして窓の左の端に戻す（隣にページ送りの点があってもよい）", () => {
  const track = box({ name: "div.wrapper", x: 34, width: 390, height: 200, style: { display: "flex", position: "relative", transform: "matrix(1, 0, 0, 1, 34, 0)" }, children: [card("春", 34), card("夏", 372), card("秋", 710)] });
  const dots = box({ name: "div.pagination", y: 210, height: 9, style: { display: "block", position: "relative" } });
  const slider = box({ name: "div.slider", height: 220, style: { display: "block", position: "relative", "overflow-x": "clip" }, children: [track, dots] });
  const out = startAtVisibleSlide(body([slider]));
  const moved = out.children[0]!.children[0]!;
  assert.equal(moved.x, 0);
  assert.equal(moved.width, 424);
  assert.equal(moved.style["padding-left"], "34px");
  assert.equal(moved.style.transform, "none");
  assert.deepEqual(texts(out), ["春@44", "夏@382", "秋@720"]);
  // 取り込むと、最初の札の前に 34px の空きが残る。
  const json = JSON.stringify(htmlToDocument(body([slider])).document);
  assert.ok(/"start":34\b/.test(json), json);
});

test("窓の半分以上ずらした帯・窓の左の端から始まっていない帯は戻さない", () => {
  for (const [shift, x] of [[200, 200], [34, 60]] as const) {
    const track = box({ name: "div.wrapper", x, width: 390, height: 200, style: { display: "flex", position: "relative", transform: `matrix(1, 0, 0, 1, ${shift}, 0)` }, children: [card("春", x), card("夏", x + 338), card("秋", x + 676)] });
    const root = body([box({ name: "div.slider", height: 200, style: { display: "block", "overflow-x": "hidden" }, children: [track] })]);
    assert.equal(startAtVisibleSlide(root), root);
  }
});

/** float で札を左から並べた block の帯（slick 型）。窓の枠は真ん中に寄せて見せるための左右の余白を持つ。 */
const floated = (xs: number[], ys = xs.map(() => 0)): SnapshotBox => {
  const tab = (t: string, x: number, y: number): SnapshotBox =>
    box({ name: "div.tab", x, y, width: 60, height: 38, style: { display: "block", position: "relative", "margin-left": "35px", "margin-right": "35px" }, children: [box({ kind: "text", tag: "p", name: "p", text: t, x, y: y + 10, width: 60, height: 18, style: { display: "block", "font-size": "12px" } })] });
  const names = ["一", "二", "三", "四", "五", "六"];
  const track = box({ name: "div.slick-track", x: -440, width: 35000, height: 38, style: { display: "block", position: "relative", transform: "matrix(1, 0, 0, 1, -490, 0)" }, children: xs.map((x, i) => tab(names[i]!, x, ys[i]!)) });
  return box({ name: "div.slick-list", height: 38, style: { display: "block", position: "relative", "overflow-x": "hidden", "padding-left": "50px", "padding-right": "50px" }, children: [track] });
};

test("float で並べた block の帯も、窓の左の外の札を後ろへ回し、見えていた札の前の空きを帯の左の余白にする", () => {
  const out = startAtVisibleSlide(body([floated([-270, -140, 70, 200, 330, 460])]));
  assert.deepEqual(texts(out), ["三@70", "四@200", "五@330", "六@460", "一@670", "二@800"]);
  const track = out.children[0]!.children[0]!;
  // 窓の中身の左の端（余白 50px の内側）に帯を置き、札までの 20px を余白にする。
  assert.deepEqual([track.x, track.style["padding-left"], track.style.transform], [50, "20px", "none"]);
});

test("札が 1 行に並ばない block（縦に積んだ札）は帯とみなさない", () => {
  const root = body([floated([-270, -140, 70, 200], [0, 0, 40, 40])]);
  assert.equal(startAtVisibleSlide(root), root);
});

test("窓と同じ幅の flex の帯（札が帯の外まで並ぶ）は、回した後の幅を札の右の端まで取り、取り込んだ横の scroll の幅を保つ", () => {
  const out = startAtVisibleSlide(body([carousel(-600, [-590, -290, 10, 310, 610])]));
  const track = out.children[0]!.children[0]!;
  // 札は 10〜1500（回した春・夏を含む）。帯は中身の端 0 から札の右の端まで。
  assert.deepEqual([track.x, track.width, track.style["padding-left"]], [0, 1500, "10px"]);
  const json = JSON.stringify(htmlToDocument(body([carousel(-600, [-590, -290, 10, 310, 610])])).document);
  assert.ok(!/"width":0\b/.test(json) && !/"width":-/.test(json), json);
});

test("帯にもともと左の余白があっても、見えていた札の前の空きを二重に足さない", () => {
  const c = carousel(-600, [-590, -290, 20, 320, 620]);
  const track = { ...c.children[0]!, style: { ...c.children[0]!.style, "padding-left": "10px" } };
  const out = startAtVisibleSlide(body([{ ...c, children: [track] }]));
  assert.equal(out.children[0]!.children[0]!.style["padding-left"], "20px");
});

/** scrollLeft で途中の札を見せる grid の帯（窓の枠そのものが帯）。overflow-x は既定の auto なので読み取りに無く、overflow-y だけがある。 */
const scrolled = (overflowY: string, xs = [-780, -390, 0, 390]): SnapshotBox =>
  box({
    name: "div.scroller",
    height: 56,
    style: { display: "grid", "overflow-y": overflowY, "grid-template-columns": "390px 390px 390px 390px" },
    children: xs.map((x, i) => box({ name: "div.slide", x, width: 390, height: 56, style: { display: "flex" }, children: [box({ kind: "text", tag: "p", name: "p", text: ["春", "夏", "秋", "冬"][i]!, x: x + 16, y: 8, width: 358, height: 40, style: { display: "block", "font-size": "14px" } })] })),
  });

test("スクロールした grid の帯（窓の枠そのもの）も、窓の左の外の札を後ろへ回す（overflow-y があれば overflow-x は auto とみなす）", () => {
  const out = startAtVisibleSlide(body([scrolled("hidden")]));
  assert.deepEqual(texts(out).slice(0, 2), ["秋@16", "冬@406"]);
});

test("overflow-y が clip・visible なら横は見せたままなので、帯とみなさない", () => {
  for (const y of ["clip", "visible"]) {
    const root = body([scrolled(y)]);
    assert.equal(startAtVisibleSlide(root), root, y);
  }
});

test("札が上下にずれて 1 行に並ばない grid は帯とみなさない", () => {
  const grid = scrolled("hidden");
  const stacked = { ...grid, children: grid.children.map((c, i) => ({ ...c, y: i * 60 })) };
  const root = body([stacked]);
  assert.equal(startAtVisibleSlide(root), root);
});

test("窓の左の端より左に半分以上出ている札（前の札が少しだけのぞく形）も後ろへ回し、見えていた札の前の空きを余白にする", () => {
  // 札 290px が -600・-250（40px だけのぞく）・50・350・650 に並ぶ。
  const out = startAtVisibleSlide(body([carousel(-600, [-600, -250, 50, 350, 650])]));
  assert.deepEqual(texts(out).slice(0, 3), ["秋@60", "冬@360", "雪@660"]);
  assert.equal(out.children[0]!.children[0]!.style["padding-left"], "50px");
});

test("半分より多く見えている左の札は回さない", () => {
  const out = startAtVisibleSlide(body([carousel(-500, [-430, -100, 200, 500, 800])]));
  assert.deepEqual(texts(out).slice(0, 2), ["夏@-90", "秋@210"]);
});
