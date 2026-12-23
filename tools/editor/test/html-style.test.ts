import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorOf, corners, parseGradient, px, radius, splitTopLevel } from "../src/html-style.ts";

/** 読めたグラデーション（読めなければ落とす）。 */
function gradientOf(...args: Parameters<typeof parseGradient>) {
  const r = parseGradient(...args);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value;
}
import type { SnapshotBox } from "../src/html-import.ts";

test("parseGradient: 線形の向き（既定・to・角度）と色の位置", () => {
  assert.deepEqual(gradientOf("linear-gradient(rgb(238, 243, 255), rgb(255, 255, 255))"), { background: { linear: { colors: ["#EEF3FF", "#FFFFFF"] } }, notes: [] });
  assert.deepEqual(gradientOf("linear-gradient(to right, rgb(255, 0, 0), rgb(0, 0, 255))"), { background: { linear: { colors: ["#FF0000", "#0000FF"], from: "start", to: "end" } }, notes: [] });
  assert.deepEqual(gradientOf("linear-gradient(to top left, rgb(255, 0, 0), rgb(0, 0, 255))"), { background: { linear: { colors: ["#FF0000", "#0000FF"], from: "bottomEnd", to: "topStart" } }, notes: [] });
  assert.deepEqual(gradientOf("linear-gradient(45deg, rgb(255, 0, 0) 10%, rgba(0, 0, 255, 0.5) 90%)"), { background: { linear: { colors: ["#FF0000", "#0000FF80"], stops: [0.1, 0.9], from: "bottomStart", to: "topEnd" } }, notes: [] });
  // 180 度（上から下）は既定なので書かない。0.5turn も同じ。
  assert.deepEqual(gradientOf("linear-gradient(0.5turn, rgb(0, 0, 0), rgb(255, 255, 255))"), { background: { linear: { colors: ["#000000", "#FFFFFF"] } }, notes: [] });
  // 45 度ごとでない向きは近い向きに丸めて知らせる（境目: 22 度は 0 度、23 度は 45 度）。
  const r22 = gradientOf("linear-gradient(22deg, rgb(0, 0, 0), rgb(255, 255, 255))");
  assert.ok((r22.background.linear as Record<string, unknown>).to === "top" && r22.notes.length === 1);
  const r23 = gradientOf("linear-gradient(23deg, rgb(0, 0, 0), rgb(255, 255, 255))");
  assert.ok((r23.background.linear as Record<string, unknown>).to === "topEnd");
});

test("parseGradient: 斜めの角度は、正方形でない枠なら角から角に結んだと知らせる", () => {
  const square = gradientOf("linear-gradient(45deg, rgb(0, 0, 0), rgb(255, 255, 255))", 1);
  assert.ok(square.notes.length === 0);
  const wide = gradientOf("linear-gradient(45deg, rgb(0, 0, 0), rgb(255, 255, 255))", 3.9);
  assert.ok(wide.notes.length === 1);
  // to の角は角を結ぶ指定なので知らせない。
  const corner = gradientOf("linear-gradient(to top right, rgb(0, 0, 0), rgb(255, 255, 255))", 3.9);
  assert.ok(corner.notes.length === 0);
});

test("parseGradient: 一部だけの位置は間を等分し、前より小さい位置は前に合わせ、2 つの位置は色を 2 つにする", () => {
  const r = gradientOf("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1) 50%, rgb(2, 2, 2), rgb(3, 3, 3) 40%, rgb(4, 4, 4) 60% 80%)");
  const linear = r.background.linear as { colors: string[]; stops: number[] };
  assert.equal(linear.colors.length, 6);
  assert.deepEqual(linear.stops, [0, 0.5, 0.5, 0.5, 0.6, 0.8]);
});

test("parseGradient: 放射状（既定・中心・形）", () => {
  assert.deepEqual(gradientOf("radial-gradient(rgb(255, 255, 255), rgb(0, 0, 0))"), { background: { radial: { colors: ["#FFFFFF", "#000000"], radius: 0.71 } }, notes: [] });
  const r = gradientOf("radial-gradient(circle at left top, rgb(255, 255, 255), rgb(0, 0, 0))");
  // 角を中心にした farthest-corner は、反対の角まで届く（side の 1 倍 × √2）。
  assert.deepEqual(r.background, { radial: { colors: ["#FFFFFF", "#000000"], radius: 1.41, center: { x: 0, y: 0 } } });
  assert.equal(r.notes.length, 1);
  const closest = gradientOf("radial-gradient(closest-side at 25% 75%, rgb(255, 255, 255), rgb(0, 0, 0))");
  assert.deepEqual(closest.background, { radial: { colors: ["#FFFFFF", "#000000"], radius: 0.25, center: { x: 0.25, y: 0.75 } } });
  assert.deepEqual(closest.notes, []);
  // 横と縦の比が違えば大きい方にして知らせる。中心が辺の上の closest-side は大きさ 0 で書けない。
  const uneven = gradientOf("radial-gradient(closest-side at 10% 50%, rgb(255, 255, 255), rgb(0, 0, 0))");
  assert.ok((uneven.background.radial as Record<string, unknown>).radius === 0.5 && uneven.notes.length === 1);
  assert.equal(parseGradient("radial-gradient(closest-side at 0% 50%, rgb(255, 255, 255), rgb(0, 0, 0))").ok, false);
  // 真ん中の farthest-side は辺に接する（0.5）。知らせは出さない。
  assert.deepEqual(gradientOf("radial-gradient(farthest-side, rgb(255, 255, 255), rgb(0, 0, 0))"), { background: { radial: { colors: ["#FFFFFF", "#000000"], radius: 0.5 } }, notes: [] });
});

test("parseGradient: px の位置は線の長さの割合にする（0px はいつでも 0%）", () => {
  // 札の地「linear-gradient(rgb(251, 176, 105) 0px, rgb(219, 60, 61) 100%)」。前は 0px で飛ばし、白い文字だけが白い地に残っていた。
  assert.deepEqual(gradientOf("linear-gradient(rgb(255, 0, 0) 0px, rgb(0, 0, 255) 100%)"), { background: { linear: { colors: ["#FF0000", "#0000FF"], stops: [0, 1] } }, notes: [] });
  const size = { width: 200, height: 50 };
  const stops = (value: string): unknown => { const r = parseGradient(value, 4, size); return r.ok ? (r.value.background.linear as { stops?: number[] }).stops : r.error; };
  assert.deepEqual(stops("linear-gradient(rgb(0, 0, 0) 10px, rgb(1, 1, 1) 40px)"), [0.2, 0.8]);
  assert.deepEqual(stops("linear-gradient(to right, rgb(0, 0, 0) 50px, rgb(1, 1, 1))"), [0.25, 1]);
  assert.deepEqual(stops("linear-gradient(90deg, rgb(0, 0, 0) 100px, rgb(1, 1, 1))"), [0.5, 1]);
  assert.deepEqual(stops("linear-gradient(180deg, rgb(0, 0, 0), rgb(1, 1, 1) 25px)"), [0, 0.5]);
  // 放射状は線の長さが決まらないので、0 でない px は読まない。
  assert.equal(parseGradient("radial-gradient(rgb(0, 0, 0) 10px, rgb(1, 1, 1))", 4, size).ok, false);
});

test("parseGradient: 書けないものは error（重ねた背景・繰り返し・画像・px の位置・色の数）", () => {
  const error = (value: string): string => {
    const r = parseGradient(value);
    assert.ok(!r.ok, value);
    return r.error;
  };
  // 重ねた背景は、不透明な層が無いか、上に画像の層があると読めない（下の層は parseGradient の別のテスト）。
  assert.match(error("linear-gradient(rgba(0, 0, 0, 0.5), rgb(1, 1, 1)), url(\"a.png\")"), /重ねた/);
  assert.match(error("url(\"a.png\"), linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1))"), /重ねた/);
  assert.match(error("repeating-linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1) 10%)"), /繰り返す/);
  assert.match(error("url(\"https://example.com/a.png\")"), /画像/);
  // 枠の大きさが無いと 0 でない px の位置は読めない。
  assert.match(error("linear-gradient(rgb(0, 0, 0) 10px, rgb(1, 1, 1))"), /位置/);
  assert.match(error("linear-gradient(rgb(0, 0, 0))"), /1 個/);
  assert.ok(error("linear-gradient(rgb(0, 0, 0), color(rec2020 0.5 0.1 0.2))").includes("rec2020"));
  // 色は 16 個まで（cap・cap+1）。
  const colors = (n: number): string => Array.from({ length: n }, (_, i) => `rgb(${i}, 0, 0)`).join(", ");
  assert.ok(parseGradient(`linear-gradient(${colors(16)})`).ok);
  assert.match(error(`linear-gradient(${colors(17)})`), /17 個/);
});

test("parseGradient: 重ねた背景は、枠を覆ういちばん上の不透明な層を描き、その上の透ける層を飛ばして知らせる（#790）", () => {
  // ヒーローの地：透ける放射 2 枚＋不透明な斜めのグラデーション（大きさは層ごとに auto）。
  const hero =
    "radial-gradient(120% 60% at 50% 0%, rgba(255, 255, 255, 0.1), rgba(0, 0, 0, 0) 62%), radial-gradient(80% 55% at 100% 100%, color(srgb 0.83 0.16 0.12 / 0.55), rgba(0, 0, 0, 0) 72%), linear-gradient(135deg, rgb(60, 5, 8) 0%, rgb(89, 11, 15) 45%, rgb(180, 22, 30) 100%)";
  const r = gradientOf(hero, 1, { width: 390, height: 390 }, "auto, auto, auto");
  assert.deepEqual(r.background, { linear: { colors: ["#3C0508", "#590B0F", "#B4161E"], stops: [0, 0.45, 1], from: "topStart", to: "bottomEnd" } });
  assert.ok(r.notes.some((n) => n.includes("グラデーション 2 枚")), r.notes.join("\n"));
  // 不透明な層が上にあれば、その下の層（画像も）は見えないので、知らせずにその層だけ。
  const top = gradientOf("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1)), linear-gradient(rgba(0, 0, 0, 0.5), rgb(2, 2, 2)), url(\"a.png\")");
  assert.ok(top.notes.length === 0, JSON.stringify(top));
  assert.deepEqual(top.background, { linear: { colors: ["#000000", "#010101"] } });
  // 枠を覆わない大きさの不透明な層は飛ばし、その下の覆う層を選ぶ（大きさの並びは足りなければ繰り返す。CSS と同じ）。
  const sized = gradientOf("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1)), linear-gradient(rgb(2, 2, 2), rgb(3, 3, 3))", 1, undefined, "50% 50%, cover");
  assert.ok(JSON.stringify(sized.background).includes("#020202"), JSON.stringify(sized));
  const none = parseGradient("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1)), linear-gradient(rgb(2, 2, 2), rgb(3, 3, 3))", 1, undefined, "10px 10px");
  assert.equal(none.ok, false);
  // 1 層でも、層ごとの大きさの並びの最初が枠を覆わなければ繰り返す背景（error）。100% auto・contain は覆う。
  const repeated = parseGradient("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1))", 1, undefined, "10px 10px, auto");
  assert.ok(!repeated.ok);
  assert.match(repeated.error, /繰り返す/);
  assert.ok(parseGradient("linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1)), linear-gradient(rgb(2, 2, 2), rgb(3, 3, 3))", 1, undefined, "100% auto, contain").ok);
  // 透ける色（transparent・a < 1）を 1 つでも含む層は不透明でない。
  assert.equal(parseGradient("linear-gradient(transparent, rgb(1, 1, 1)), linear-gradient(rgba(0, 0, 0, 0.99), rgb(1, 1, 1))").ok, false);
});

test("anchorOf: 近い辺に寄せ、辺からの距離を余白にする。中央は 2px のゆらぎを許す", () => {
  const area = { x: 0, y: 0, width: 200, height: 100 };
  assert.deepEqual(anchorOf({ x: 150, y: 8, width: 40, height: 20 }, area), { alignment: "topEnd", padding: { end: 10, top: 8 }, overflow: false });
  assert.deepEqual(anchorOf({ x: 0, y: 80, width: 40, height: 20 }, area), { alignment: "bottomStart", padding: {}, overflow: false });
  assert.deepEqual(anchorOf({ x: 80.9, y: 40, width: 40, height: 20 }, area), { alignment: "center", padding: { start: 79, end: 79 }, overflow: false });
  assert.deepEqual(anchorOf({ x: 79, y: 40, width: 40, height: 20 }, area).alignment, "start");
  assert.deepEqual(anchorOf({ x: -10, y: 0, width: 40, height: 20 }, area), { alignment: "topStart", padding: {}, overflow: true });
});

test("anchorOf: 片方の辺に触れていれば、2px 未満の差でも中央でなくその辺に寄せる（星の評価の塗りの層）", () => {
  const area = { x: 0, y: 0, width: 60.8, height: 11 };
  // 左に触れて右が 1.96px 空く → start。上下はどちらも 0 → 中央。
  assert.equal(anchorOf({ x: 0, y: 0, width: 58.84, height: 11 }, area).alignment, "start");
  // 右に触れて左が 1.5px 空く → end。
  assert.equal(anchorOf({ x: 1.5, y: 0, width: 59.3, height: 11 }, area).alignment, "end");
  // 両方とも 1px 以上空けば、2px 未満の差は中央。
  assert.equal(anchorOf({ x: 1, y: 0, width: 57.8, height: 11 }, area).alignment, "center");
});

test("anchorOf: 枠の外へはみ出す子は、隔たりの大きさで近い辺に寄せる（高さ 0 の枠の下に置いた帯）", () => {
  // 高さ 0 の枠の 20px 下に置いた高さ 40 の帯：上から 20、下は -60 → 上に寄せて 20 の余白。
  assert.deepEqual(anchorOf({ x: 20, y: 66, width: 350, height: 40 }, { x: 0, y: 46, width: 390, height: 0 }), { alignment: "top", padding: { start: 20, end: 20, top: 20 }, overflow: true });
  // 下へ少しだけはみ出す子は、今までどおり下に寄せる。
  assert.equal(anchorOf({ x: 0, y: 70, width: 40, height: 40 }, { x: 0, y: 0, width: 200, height: 100 }).alignment, "bottomStart");
});

test("splitTopLevel: 括弧の中では切らない", () => {
  assert.deepEqual(splitTopLevel("to right, rgb(0, 0, 0) 10%, rgba(1, 2, 3, 0.5)", ","), ["to right", "rgb(0, 0, 0) 10%", "rgba(1, 2, 3, 0.5)"]);
  assert.deepEqual(splitTopLevel("", ","), [""]);
});

// 以下は変換コードのミューテーションで生き残った変異を落とす境目。
const linearOf = (value: string, aspect = 1) => {
  const r = parseGradient(value, aspect);
  assert.ok(r.ok, value);
  return { linear: r.value.background.linear as Record<string, unknown>, notes: r.value.notes };
};
const radialOf = (value: string) => {
  const r = parseGradient(value);
  assert.ok(r.ok, value);
  return { radial: r.value.background.radial as Record<string, unknown>, notes: r.value.notes };
};
const BW = "rgb(0, 0, 0), rgb(255, 255, 255)";

test("parseGradient: 45 度ごとからの差が 0.5 度までは知らせず、それを超えたら知らせる", () => {
  assert.deepEqual(linearOf(`linear-gradient(45.5deg, ${BW})`).notes, []);
  assert.equal(linearOf(`linear-gradient(45.6deg, ${BW})`).notes.length, 1);
  assert.deepEqual(linearOf(`linear-gradient(-90deg, ${BW})`).linear.to, "start");
  assert.deepEqual(linearOf(`linear-gradient(100grad, ${BW})`).linear.to, "end");
  assert.deepEqual(linearOf(`linear-gradient(${Math.PI}rad, ${BW})`).linear.to, undefined, "上から下は既定なので書かない");
  // 斜めでない向き（90 度）は、正方形でない枠でも知らせない。
  assert.deepEqual(linearOf(`linear-gradient(90deg, ${BW})`, 3).notes, []);
  assert.deepEqual(linearOf(`linear-gradient(45deg, ${BW})`, 1.04).notes, []);
  assert.equal(linearOf(`linear-gradient(45deg, ${BW})`, 1.06).notes.length, 1);
  assert.equal(parseGradient(`linear-gradient(sideways, ${BW})`).ok, false);
});

test("parseGradient: 放射状の中心の書き方（縦を先に・片方だけ・真ん中は書かない・読めないものは error）", () => {
  assert.deepEqual(radialOf(`radial-gradient(at top, ${BW})`).radial.center, { x: 0.5, y: 0 });
  assert.deepEqual(radialOf(`radial-gradient(at bottom right, ${BW})`).radial.center, { x: 1, y: 1 });
  assert.deepEqual(radialOf(`radial-gradient(at center top, ${BW})`).radial.center, { x: 0.5, y: 0 });
  assert.deepEqual(radialOf(`radial-gradient(at left 30%, ${BW})`).radial.center, { x: 0, y: 0.3 });
  assert.deepEqual(radialOf(`radial-gradient(at 50% 20%, ${BW})`).radial.center, { x: 0.5, y: 0.2 });
  assert.deepEqual(radialOf(`radial-gradient(at 20% 50%, ${BW})`).radial.center, { x: 0.2, y: 0.5 });
  assert.equal(radialOf(`radial-gradient(at center, ${BW})`).radial.center, undefined);
  assert.deepEqual(radialOf(`radial-gradient(at 150% -10%, ${BW})`).radial.center, { x: 1, y: 0 }, "0〜100% の外は端に寄せる");
  assert.equal(parseGradient(`radial-gradient(at top 30%, ${BW})`).ok, false);
  assert.equal(parseGradient(`radial-gradient(at left top center, ${BW})`).ok, false);
  assert.equal(parseGradient(`radial-gradient(at 10px 20px, ${BW})`).ok, false);
  assert.equal(parseGradient(`radial-gradient(circle 20px, ${BW})`).ok, false);
  assert.equal(parseGradient(`conic-gradient(${BW})`).ok, false);
  // closest-corner は side の √2 倍。
  assert.equal(radialOf(`radial-gradient(closest-corner at 25% 25%, ${BW})`).radial.radius, 0.35);
  assert.deepEqual(radialOf(`radial-gradient(ellipse, ${BW})`).notes, [], "楕円は知らせない");
});

test("parseGradient: 色の位置の埋め方（最後が無ければ 100%、間は等分、範囲の外は寄せて知らせる）", () => {
  assert.deepEqual(linearOf("linear-gradient(rgb(0, 0, 0) 20%, rgb(1, 1, 1))").linear.stops, [0.2, 1]);
  assert.deepEqual(linearOf("linear-gradient(rgb(0, 0, 0) 0%, rgb(1, 1, 1), rgb(2, 2, 2), rgb(3, 3, 3) 90%)").linear.stops, [0, 0.3, 0.6, 0.9]);
  const out = linearOf("linear-gradient(rgb(0, 0, 0) -10%, rgb(1, 1, 1) 110%)");
  assert.deepEqual(out.linear.stops, [0, 1]);
  assert.equal(out.notes.length, 1);
  assert.deepEqual(linearOf("linear-gradient(rgb(0, 0, 0) 0%, rgb(1, 1, 1) 100%)").notes, []);
  assert.deepEqual(linearOf("linear-gradient(transparent, rgb(1, 1, 1) .5%)").linear.stops, [0, 0.005]);
});

test("corners: 角ごとの丸みを CSS と同じ割合で縮め、4 隅が同じなら undefined（#826）", () => {
  const card = (style: Record<string, string>, width = 200, height = 100): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width, height, style, children: [] });
  const each = (tl: string, tr: string, br: string, bl: string) => ({ "border-top-left-radius": tl, "border-top-right-radius": tr, "border-bottom-right-radius": br, "border-bottom-left-radius": bl });
  assert.equal(corners(card({})), undefined);
  assert.equal(corners(card(each("8px", "8px", "8px", "8px"))), undefined);
  assert.deepEqual(corners(card({ "border-bottom-right-radius": "8px", "border-bottom-left-radius": "8px" })), { topStart: 0, topEnd: 0, bottomEnd: 8, bottomStart: 8 });
  assert.deepEqual(corners(card(each("16px", "4px", "16px", "4px"))), { topStart: 16, topEnd: 4, bottomEnd: 16, bottomStart: 4 });
  // 隣り合う 2 つの和が辺を超えたら、全部を同じ割合で縮める（高さ 100 に 80+80 → 0.625 倍で 50）。境目：和がちょうど辺なら縮めない。
  assert.deepEqual(corners(card(each("80px", "0px", "0px", "80px"))), { topStart: 50, topEnd: 0, bottomEnd: 0, bottomStart: 50 });
  assert.deepEqual(corners(card(each("50px", "0px", "0px", "50px"))), { topStart: 50, topEnd: 0, bottomEnd: 0, bottomStart: 50 });
  assert.deepEqual(corners(card(each("51px", "0px", "0px", "50px"))), { topStart: 50.5, topEnd: 0, bottomEnd: 0, bottomStart: 49.5 });
  // % は短い辺に対して。指数で書いた大きな値（9999em）も読む。
  assert.deepEqual(corners(card(each("50%", "50%", "0px", "0px"))), { topStart: 50, topEnd: 50, bottomEnd: 0, bottomStart: 0 });
  assert.deepEqual(corners(card(each("3.35544e+07px", "3.35544e+07px", "0px", "0px"))), { topStart: 100, topEnd: 100, bottomEnd: 0, bottomStart: 0 });
});

test("px: 指数で書いた値を読む（9999em の角丸は 3.35544e+07px）。radius は短い辺の半分まで", () => {
  assert.equal(px("3.35544e+07px"), 33554400);
  assert.equal(px("1E-2px"), 0.01);
  assert.equal(px(".5px"), 0.5);
  assert.equal(px("1e5"), undefined);
  const pill: SnapshotBox = { tag: "a", name: "a", kind: "element", x: 0, y: 0, width: 122, height: 33, style: { "border-top-left-radius": "3.35544e+07px", "border-top-right-radius": "3.35544e+07px", "border-bottom-right-radius": "3.35544e+07px", "border-bottom-left-radius": "3.35544e+07px" }, children: [] };
  assert.equal(radius(pill), 16.5);
  assert.equal(corners(pill), undefined);
});

test("anchorOf: 左右に同じだけ空けて真ん中に置いた子は、空きを左右の余白にする（1px 未満の空きは余白にしない）", () => {
  const area = { x: 20, y: 0, width: 350, height: 121 };
  // left: 30px; right: 30px で幅いっぱいに描く左揃えの見出し。余白が無いと層の左の端から始まる。
  assert.deepEqual(anchorOf({ x: 50, y: 61, width: 290, height: 22 }, area).padding, { start: 30, end: 30, bottom: 38 });
  // 左右の差が 2px 未満なら小さい方を余白にする。
  assert.deepEqual(anchorOf({ x: 51, y: 0, width: 288.5, height: 121 }, area).padding, { start: 31, end: 31 });
  assert.deepEqual(anchorOf({ x: 20.5, y: 0, width: 349, height: 121 }, area).padding, {});
  assert.deepEqual(anchorOf({ x: 21, y: 0, width: 348, height: 121 }, area).padding, { start: 1, end: 1 });
});
