import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import {
  alignItemsOf,
  backgroundOf,
  blurOf,
  cornersOf,
  offsetOf,
  borderOf,
  collectionCellStyle,
  color,
  fontWeightOf,
  isPlatform,
  materialOf,
  MAX_SPANS,
  paddingOf,
  PLATFORMS,
  px,
  sampleText,
  shadowOf,
  spansOf,
  markdownPreview,
  MAX_MARKDOWN_LENGTH,
  markdownHeadingSize,
  sharesColumnRemainder,
  stackAlignOf,
  STANDARD_BUTTON,
  styleOf,
  textDetailsOf,
  clipHeightOf,
  textStyleOf,
  standardButtonDefaults,
  withButtonDefaults,
  stackTracks,
} from "../src/preview-style.ts";

test("長さは 0 以上 10000 以下の数だけ", () => {
  assert.equal(px(0), 0);
  assert.equal(px(9999), 9999);
  assert.equal(px(10000), 10000);
  assert.equal(px(10001), undefined);
  assert.equal(px(-1), undefined);
  assert.equal(px("8"), undefined);
  assert.equal(px("@space/m"), undefined);
});

test("色は # と 16 進の形だけ（名前・url(…)・トークンは通さない）", () => {
  for (const ok of ["#fff", "#FFFA", "#007AFF", "#007aff80"]) assert.equal(color(ok), ok);
  for (const bad of ["red", "007AFF", "#12345", "url(https://example.com)", "@color/primary", "#ＦＦＦ", null]) assert.equal(color(bad), undefined);
});

test("padding は長さなら四辺、オブジェクトなら辺の指定が horizontal / vertical に勝ち、無い辺は 0", () => {
  assert.deepEqual(paddingOf(8), { paddingTop: 8, paddingBottom: 8, paddingInlineStart: 8, paddingInlineEnd: 8 });
  assert.deepEqual(paddingOf({ horizontal: 16, vertical: 10 }), { paddingTop: 10, paddingBottom: 10, paddingInlineStart: 16, paddingInlineEnd: 16 });
  assert.deepEqual(paddingOf({ horizontal: 16, start: 4, top: 2 }), { paddingTop: 2, paddingBottom: 0, paddingInlineStart: 4, paddingInlineEnd: 16 });
  // 読めない辺は書かなかったものとする（オブジェクトなら四辺 0 の指定）。
  assert.deepEqual(paddingOf({ top: "x" }), { paddingTop: 0, paddingBottom: 0, paddingInlineStart: 0, paddingInlineEnd: 0 });
  assert.deepEqual(paddingOf({}), { paddingTop: 0, paddingBottom: 0, paddingInlineStart: 0, paddingInlineEnd: 0 });
  assert.deepEqual(paddingOf(null), {});
  assert.deepEqual(paddingOf("@space/m"), {});
});

test("fontWeight は名前（大文字小文字を区別）か 100〜900 の 100 刻み", () => {
  assert.equal(fontWeightOf("semibold"), 600);
  assert.equal(fontWeightOf("ultraLight"), 100);
  assert.equal(fontWeightOf("black"), 900);
  assert.equal(fontWeightOf("Bold"), undefined);
  assert.equal(fontWeightOf("toString"), undefined);
  assert.equal(fontWeightOf(500), 500);
  for (const bad of [0, 50, 150, 1000, 99.5]) assert.equal(fontWeightOf(bad), undefined);
});

test("border は色が読めなければ無し、幅は省略時・読めないとき 1", () => {
  assert.equal(borderOf({ color: "#000" }), "1px solid #000");
  assert.equal(borderOf({ width: 2, color: "#000" }), "2px solid #000");
  assert.equal(borderOf({ width: "x", color: "#000" }), "1px solid #000");
  assert.equal(borderOf({ width: 2 }), undefined);
  assert.equal(borderOf({ width: 2, color: "red" }), undefined);
});

test("shadow は Figma の既定を補い、範囲外のキーは既定に戻す（仕様 12 節）", () => {
  assert.equal(shadowOf({}), "0px 4px 4px #00000040");
  assert.equal(shadowOf({ color: "#ff000080", blur: 12, x: -3, y: 6 }), "-3px 6px 12px #ff000080");
  assert.equal(shadowOf({ blur: 100, x: -1000, y: 999 }), "-1000px 999px 100px #00000040");
  assert.equal(shadowOf({ blur: 100.5, x: 1001, y: -1000.25, color: "黒" }), "0px 4px 4px #00000040");
  assert.equal(shadowOf({ blur: null, x: "4" }), "0px 4px 4px #00000040");
  assert.equal(shadowOf("0 4 4 #000"), undefined);
  assert.equal(shadowOf(null), undefined);
  assert.equal(styleOf({ shadow: { blur: 8 } }).boxShadow, "0px 4px 8px #00000040");
});

test("グラデーションの片方の点だけ書くと、もう片方は反対の点（仕様 12 節）", () => {
  const only = (linear: JsonObject) => backgroundOf({ linear: { colors: ["#000", "#fff"], ...linear } });
  assert.equal(only({ from: "bottom" }), only({ from: "bottom", to: "top" }));
  assert.equal(only({ to: "end" }), only({ from: "start", to: "end" }));
  assert.equal(only({ from: "center" }), only({}));
});

test("blur は標準偏差 blur ÷ 2 の filter にし、枠で切る（仕様 12 節）", () => {
  assert.equal(blurOf(0), undefined);
  assert.equal(blurOf(99), "blur(49.5px)");
  assert.equal(blurOf(100), "blur(50px)");
  assert.equal(blurOf(100.5), undefined);
  assert.equal(blurOf(-1), undefined);
  assert.equal(blurOf("10"), undefined);
  assert.equal(blurOf(null), undefined);
  const style = styleOf({ blur: 8 });
  assert.equal(style.filter, "blur(4px)");
  assert.equal(style.clipPath, "inset(0 round 0px)");
  assert.equal(styleOf({ blur: 8, cornerRadius: 12 }).clipPath, "inset(0 round 12px)");
  // blur: 0 はぼかさないが、枠で切る（端末と同じ）。
  assert.equal(styleOf({ blur: 0 }).filter, undefined);
  assert.equal(styleOf({ blur: 0 }).clipPath, "inset(0 round 0px)");
  assert.equal(styleOf({ blur: 101 }).clipPath, undefined);
});

test("material は半透明の塗りと後ろのぼかしにし、background を上に重ねる（仕様 12 節）", () => {
  assert.equal(materialOf("ultraThin"), "rgba(255, 255, 255, 0.35)");
  assert.equal(materialOf("thick"), "rgba(255, 255, 255, 0.85)");
  assert.equal(materialOf("Regular"), undefined);
  assert.equal(materialOf("toString"), undefined);
  assert.equal(materialOf(1), undefined);
  const glass = styleOf({ material: "thin" });
  assert.equal(glass.background, "rgba(255, 255, 255, 0.55)");
  assert.equal(glass.backdropFilter, "blur(20px) saturate(180%)");
  assert.equal(styleOf({ material: "thin", background: "#FFFFFF40" }).background, "linear-gradient(#FFFFFF40, #FFFFFF40), rgba(255, 255, 255, 0.55)");
  assert.equal(styleOf({ material: "nope", background: "#fff" }).background, "#fff");
  assert.equal(styleOf({ material: "nope" }).backdropFilter, undefined);
});

test("background のグラデーションを CSS にする（仕様 12 節）", () => {
  assert.equal(backgroundOf("#fff"), "#fff");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#0000"] } }), "linear-gradient(180deg, #000 0%, #0000 100%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"], from: "start", to: "end" } }), "linear-gradient(90deg, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"], from: "top", to: "center" } }), "linear-gradient(180deg, #000 0%, #fff 50%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"], stops: [0.2, 0.4] } }), "linear-gradient(180deg, #000 20%, #fff 40%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"], stops: [0.8, 0.2] } }), "linear-gradient(180deg, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"], from: "center", to: "center" } }), "linear-gradient(180deg, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ linear: { colors: ["#000", "@color/x"] } }), undefined);
  assert.equal(backgroundOf({ linear: { colors: ["#000"] } }), undefined);
  // 放射状（枠と同じ縦横比の楕円。半径は幅・高さ × radius）。両方あれば線形。
  assert.equal(backgroundOf({ radial: { colors: ["#FFD700", "#000"] } }), "radial-gradient(50% 50% at 50% 50%, #FFD700 0%, #000 100%)");
  assert.equal(backgroundOf({ radial: { colors: ["#FFD700", "#B8860B", "#000"], stops: [0, 0.3, 1], center: "top", radius: 1.2 } }), "radial-gradient(120% 120% at 50% 0%, #FFD700 0%, #B8860B 30%, #000 100%)");
  assert.equal(backgroundOf({ radial: { colors: ["#000", "#fff"], center: { x: 0.25 }, radius: 10 } }), "radial-gradient(1000% 1000% at 25% 50%, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ radial: { colors: ["#000", "#fff"], center: "上 ⬆️", radius: 0 } }), "radial-gradient(50% 50% at 50% 50%, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ radial: { colors: ["#000", "金色"] } }), undefined);
  assert.equal(backgroundOf({ linear: { colors: ["#000", "#fff"] }, radial: { colors: ["#fff", "#000"] } }), "linear-gradient(180deg, #000 0%, #fff 100%)");
  assert.equal(backgroundOf({ linear: { colors: Array(17).fill("#000") } }), undefined);
  assert.equal(backgroundOf({}), undefined);
});

test("書体・斜体・行の高さ・字間・線を CSS にする（仕様 12 節）", () => {
  assert.deepEqual(textDetailsOf({ fontFamily: "monospace", italic: true, lineHeight: 24, letterSpacing: -0.5, textDecoration: "underline" }), {
    fontFamily: 'ui-monospace, "SF Mono", "Droid Sans Mono", Menlo, monospace',
    fontStyle: "italic",
    lineHeight: "max(24px, 1.25em)",
    letterSpacing: "-0.5px",
    textDecoration: "underline",
  });
  // アプリが登録する書体は、同じ名前の書体を先頭に、標準の書体を代わりにする（エディタが読み込んでいなければ標準の書体）。
  assert.deepEqual(textDetailsOf({ fontFamily: "@font/明朝体", italic: "true", lineHeight: 0, letterSpacing: 101, textDecoration: "Underline" }), { fontFamily: '"明朝体", system-ui, sans-serif' });
  assert.deepEqual(textDetailsOf({ fontFamily: "system", textDecoration: "strikethrough" }), { textDecoration: "line-through" });
  assert.equal(textStyleOf({ lineHeight: 30 }).lineHeight, "max(30px, 1.25em)");
  // 本来の行の高さより小さい値（1.5 を倍率のつもりで書いたものなど）で行が重ならない。
  assert.equal(textStyleOf({ lineHeight: 1.5 }).lineHeight, "max(1.5px, 1.25em)");
  assert.equal(textStyleOf({}).lineHeight, 1.25);
});

test("styleOf は指定の無いキーを出さない（後から重ねたときに前の指定を消さない）", () => {
  assert.deepEqual(styleOf({}), { boxSizing: "border-box" });
  const style = styleOf({ cornerRadius: 10, background: "#007AFF", width: "fill", opacity: 1.5 });
  assert.equal(style.borderRadius, 10);
  assert.equal(style.overflow, "hidden");
  assert.equal(style.width, "100%");
  assert.equal("opacity" in style, false);
  // opacity は 0 以上 1 以下。
  assert.equal(styleOf({ opacity: 0 }).opacity, 0);
  assert.equal(styleOf({ opacity: 1 }).opacity, 1);
  assert.equal("opacity" in styleOf({ opacity: -0.01 }), false);
  // aspectRatio は 0 より大きく 1000 以下。
  assert.equal("aspectRatio" in styleOf({ aspectRatio: 0 }), false);
  assert.equal(styleOf({ aspectRatio: 1000 }).aspectRatio, 1000);
  assert.equal("aspectRatio" in styleOf({ aspectRatio: 1001 }), false);
});

test("maxLines は 1 以上 1000 以下の整数", () => {
  for (const ok of [1, 999, 1000]) assert.equal(textStyleOf({ maxLines: ok }).WebkitLineClamp, ok);
  for (const bad of [0, 1001, 1.5, "2"]) assert.equal(textStyleOf({ maxLines: bad }).WebkitLineClamp, undefined);
});

test("1 行に限る文字は折り返さずに字の途中で「…」にする（端末の lineLimit(1)・maxLines = 1 と同じ切り方）", () => {
  for (const line of ["ACME DEV ブログ", "夜ふけの日記帳", "👨‍👩‍👧 ❤️ か\u3099", ""]) {
    const style = textStyleOf({ maxLines: 1 }, line);
    assert.equal(style.whiteSpace, "pre");
    assert.equal(style.textOverflow, "ellipsis");
    assert.equal(style.overflow, "hidden");
    assert.equal(style.WebkitLineClamp, undefined);
    // 幅を決めていなければ親の幅で抑える（column・stack の中で中身の幅まで広がって「…」が出ないのを防ぐ）。
    assert.equal(style.maxWidth, "100%");
    assert.equal(style.minWidth, 0);
  }
  // 決めた幅（数・テーマの名前）は端末でもその幅なので抑えない。fill は抑える。
  assert.equal(textStyleOf({ maxLines: 1, width: 120 }, "見出し").maxWidth, undefined);
  assert.equal(textStyleOf({ maxLines: 1, width: "@space/l" }, "見出し").maxWidth, undefined);
  assert.equal(textStyleOf({ maxLines: 1, width: "fill" }, "見出し").maxWidth, "100%");
  // 0・2 行以上・行の区切りを含む文字・描く文字が分からない部品は line-clamp のまま（0 は行の数の指定なし）。
  const cases: [JsonObject, string | undefined][] = [
    [{ maxLines: 2 }, "見出し"],
    [{ maxLines: 1 }, "1 行目\n2 行目"],
    [{ maxLines: 1 }, "1 行目\r2 行目"],
    [{ maxLines: 1 }, "1 行目\u20282 行目"],
    [{ maxLines: 1 }, undefined],
  ];
  for (const [props, line] of cases) {
    const style = textStyleOf(props, line);
    assert.equal(style.WebkitLineClamp, props.maxLines);
    assert.equal(style.whiteSpace, "pre-wrap");
  }
  assert.equal(textStyleOf({ maxLines: 0 }, "見出し").whiteSpace, "pre-wrap");
});

test("textOverflow: clip は「…」を付けず、折り返したまま行の数の高さで切る", () => {
  assert.equal(clipHeightOf({ maxLines: 1, textOverflow: "clip" }), "1lh");
  assert.equal(clipHeightOf({ maxLines: 1000, textOverflow: "clip", minimumScaleFactor: 1 }), "1000lh");
  const kept: JsonObject[] = [{ maxLines: 1 }, { maxLines: 1, textOverflow: "ellipsis" }, { textOverflow: "clip" }, { maxLines: 0, textOverflow: "clip" }, { maxLines: 1001, textOverflow: "clip" }, { maxLines: 1, textOverflow: "clip", minimumScaleFactor: 0.5 }];
  for (const props of kept) {
    assert.equal(clipHeightOf(props), undefined);
  }
  assert.equal(clipHeightOf({ height: 33, textOverflow: "clip" }), "max(1lh, round(down, 100%, 1lh))");
  assert.equal(clipHeightOf({ height: 33, maxLines: 3, textOverflow: "clip" }), "min(3lh, max(1lh, round(down, 100%, 1lh)))");
  const style = textStyleOf({ maxLines: 1, textOverflow: "clip" }, "見出し");
  assert.equal(style.whiteSpace, "pre-wrap");
  assert.equal(style.textOverflow, undefined);
  assert.equal(style.WebkitLineClamp, undefined);
  assert.equal(style.maxWidth, "100%");
});

test("文字の既定は 17・黒・regular・先頭揃え", () => {
  const style = textStyleOf({});
  assert.equal(style.fontSize, 17);
  assert.equal(style.color, "var(--sdui-fg, #000000)");
  assert.equal(style.fontWeight, 400);
  assert.equal(style.textAlign, "start");
  const custom = textStyleOf({ fontSize: 24, fontWeight: "bold", color: "#FF0000", textAlign: "center", maxLines: 2 });
  assert.equal(custom.fontSize, 24);
  assert.equal(custom.fontWeight, 700);
  assert.equal(custom.WebkitLineClamp, 2);
  // 0・1000 を超える大きさは指定なし。
  assert.equal(textStyleOf({ fontSize: 0 }).fontSize, 17);
  assert.equal(textStyleOf({ fontSize: 999 }).fontSize, 999);
  assert.equal(textStyleOf({ fontSize: 1000 }).fontSize, 1000);
  assert.equal(textStyleOf({ fontSize: 1001 }).fontSize, 17);
});

test("column の揃えの既定は start、row は center", () => {
  assert.equal(alignItemsOf("column", undefined), "flex-start");
  assert.equal(alignItemsOf("row", undefined), "center");
  assert.equal(alignItemsOf("column", "center"), "center");
  assert.equal(alignItemsOf("row", "end"), "flex-end");
  assert.equal(alignItemsOf("row", "bogus"), "center");
});

test("stack の揃えの既定は topStart で、start / end は縦が中央", () => {
  assert.deepEqual(stackAlignOf(undefined), { alignItems: "start", justifyItems: "start" });
  assert.deepEqual(stackAlignOf("bottomEnd"), { alignItems: "end", justifyItems: "end" });
  assert.deepEqual(stackAlignOf("start"), { alignItems: "center", justifyItems: "start" });
  assert.deepEqual(stackAlignOf("constructor"), { alignItems: "start", justifyItems: "start" });
});

test("プラットフォームの名前", () => {
  assert.deepEqual(PLATFORMS, ["ios", "android"]);
  assert.equal(isPlatform("ios"), true);
  assert.equal(isPlatform("Android"), false);
  assert.equal(isPlatform(null), false);
});

test("ボタンの既定は iOS と Android で値が違い、props がキーごとに勝つ", () => {
  assert.deepEqual(withButtonDefaults({ title: "カートに追加 🛒" }, "ios"), { ...STANDARD_BUTTON.ios, title: "カートに追加 🛒" });
  assert.equal(withButtonDefaults({}, "android").background, "#6750A4");
  assert.equal(withButtonDefaults({}, "android").fontSize, 14);
  assert.equal(withButtonDefaults({}, "ios").fontSize, undefined);
  const mixed = withButtonDefaults({ background: "#000000", padding: 4, color: null }, "ios");
  assert.equal(mixed.background, "#000000");
  assert.equal(mixed.padding, 4);
  assert.equal(mixed.color, "#FFFFFF");
  // typography があれば、組み込みの大きさ・太さは重ねない（null は無いのと同じ）。
  const typed = withButtonDefaults({ typography: "@typography/headline" }, "android");
  assert.equal("fontSize" in typed, false);
  assert.equal("fontWeight" in typed, false);
  assert.equal(withButtonDefaults({ typography: null }, "android").fontWeight, "medium");
  // 面の見た目（background・border・material）を書いたボタンも、文字は両 OS で同じ（右のパネルの薄い字も同じ）。
  const looks: JsonObject[] = [{ background: "#00000000" }, { border: { color: "#000" } }, { material: "thin" }];
  for (const look of looks) {
    assert.equal("fontSize" in standardButtonDefaults(look, "android"), false);
    assert.equal("fontWeight" in standardButtonDefaults(look, "ios"), false);
  }
  assert.equal(standardButtonDefaults({ background: null, color: "#000" }, "android").fontSize, 14);
});

/** 値が null のキーを除く（エディタは null を「書いていない」として描く）。 */
function withoutNulls(value: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null));
}

test("ボタンの既定が共有の表（テーマ無し・style 無しの standard の行）と一致する", (t) => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/samples/theme/styles.json", import.meta.url), "utf8")) as { cases: Json[] };
  const rows = table.cases.filter(
    (row): row is JsonObject =>
      isObject(row) && typeof row.name === "string" && row.name.startsWith("standard:") && row.theme === null && row.type === "button" && isObject(row.props) && row.props.style === undefined,
  );
  if (rows.length === 0) {
    t.skip("共有の表に組み込みのボタンの行がまだ無い");
    return;
  }
  for (const row of rows) {
    const props = row.props as JsonObject;
    assert.deepEqual(withoutNulls(withButtonDefaults(props, "ios")), withoutNulls(row.expectIOS as JsonObject), `${String(row.name)}（iOS）`);
    assert.deepEqual(withoutNulls(withButtonDefaults(props, "android")), withoutNulls(row.expectAndroid as JsonObject), `${String(row.name)}（Android）`);
  }
});

test("式は見本の値で描く（state を指すだけなら初めの値、ほかは ‹名前›）", () => {
  const state = { quantity: 2, user: { name: "さくら ❤️" }, flag: true, list: [1], nothing: null };
  assert.equal(sampleText("数量: ${state.quantity}", { state }), "数量: 2");
  assert.equal(sampleText("${ state.user.name }さん", { state }), "さくら ❤️さん");
  assert.equal(sampleText("${state.flag}", { state }), "true");
  assert.equal(sampleText("${state.list}", { state }), "‹list›");
  assert.equal(sampleText("${state.nothing}", { state }), "‹nothing›");
  assert.equal(sampleText("${state.missing}", { state }), "‹missing›");
  assert.equal(sampleText("${item.name}・${data.cart.total}円", { state }), "‹name›・‹cart.total›円");
  assert.equal(sampleText("${len(state.list) + 1}", { state }), "‹…›");
  assert.equal(sampleText("${state.constructor}", { state }), "‹constructor›");
  assert.equal(sampleText("が", { state }), "が");
  assert.equal(sampleText(3, { state }), "3");
  assert.equal(sampleText("${state.quantity}", {}), "‹quantity›");
});

test("縦に並べる中の list・grid・pager・scroll は、高さが固定の数ならその高さを取り、無ければ残りを分け合う", () => {
  // 高さを書いた横の list・pager が、縦のスクロールの中で 0 に潰れていた（flex-basis 0 が height に勝つ）。
  assert.deepEqual(sharesColumnRemainder({ height: 150 }), { flexShrink: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: 0 }), { flexShrink: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: 9999 }), { flexShrink: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: 10000 }), { flexShrink: 0 });
  // 書けない長さ・fill・書いていないときは、今までどおり残りを分け合う。
  assert.deepEqual(sharesColumnRemainder({ height: 10001 }), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: "fill" }), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: "${state.h}" }), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({}), { flex: "1 1 0", minHeight: 0 });
  // height の無い pager の aspectRatio は、幅から高さを決める（14.3 節）。list・height: fill・読めない比では決まらない。
  assert.deepEqual(sharesColumnRemainder({ aspectRatio: 2 }, "pager"), { flexShrink: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: null, aspectRatio: 1000 }, "pager"), { flexShrink: 0 });
  assert.deepEqual(sharesColumnRemainder({ aspectRatio: 1001 }, "pager"), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({ aspectRatio: 0 }, "pager"), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({ height: "fill", aspectRatio: 2 }, "pager"), { flex: "1 1 0", minHeight: 0 });
  assert.deepEqual(sharesColumnRemainder({ aspectRatio: 2 }, "list"), { flex: "1 1 0", minHeight: 0 });
});

test("pager のページは pager の高さいっぱいを取り、横の list の項目は縮めない", () => {
  // ページの中の height: fill が中身の高さになり、下揃えの文字が pager の枠の外で切れていた。
  assert.equal(collectionCellStyle("pager", false).height, "100%");
  assert.equal(collectionCellStyle("list", false).height, undefined);
  assert.equal(collectionCellStyle("grid", false).height, undefined);
  assert.equal(collectionCellStyle("list", true).flexShrink, 0);
  assert.equal(collectionCellStyle("list", false).flexShrink, undefined);
});

test("spansOf: spans の部分ごとの見た目と、リンクの色をそろえる（13.6 節）", () => {
  assert.equal(spansOf({ text: "a" }), null);
  assert.equal(spansOf({ spans: "太字" }), null);
  assert.deepEqual(spansOf({ spans: [] }), []);
  const spans = spansOf({
    spans: [
      { text: "が❤️", fontWeight: "bold", italic: true },
      "読み飛ばす",
      null,
      { text: "利用規約", link: "terms", color: "#00f", textDecoration: "underline" },
      { text: "@hana", link: { user: "u1" }, color: "#f00", backgroundColor: "#eee" },
    ],
  });
  assert.deepEqual(spans?.map((s) => s.text), ["が❤️", "利用規約", "@hana"]);
  assert.equal(spans?.[0]?.style.fontWeight, 700);
  assert.equal(spans?.[0]?.style.fontStyle, "italic");
  assert.equal(spans?.[1]?.style.textDecoration, "underline");
  // 2 つ目のリンクの色は使わず、最初のリンクの色にそろえる。
  assert.equal(spans?.[1]?.style.color, color("#00f"));
  assert.equal(spans?.[2]?.style.color, color("#00f"));
  assert.equal(spans?.[0]?.style.textDecoration, "none");
  // 最初のリンクに色が無ければ、どのリンクもノードの色を受け継ぐ。
  const inherit = spansOf({ spans: [{ text: "a", link: 1 }, { text: "b", link: 2, color: "#0f0" }] });
  assert.deepEqual(inherit?.map((s) => s.style.color), [undefined, undefined]);
  // 部分の textDecoration はノードの線を上書きし、none で消せる。
  const lines = spansOf({ textDecoration: "underline", spans: [{ text: "a" }, { text: "b", textDecoration: "none" }, { text: "c", textDecoration: "strikethrough" }] });
  assert.deepEqual(lines?.map((s) => s.style.textDecoration), ["underline", "none", "line-through"]);
  // 読めない値は指定なし（ノードの線のまま）。
  assert.equal(spansOf({ textDecoration: "underline", spans: [{ text: "a", textDecoration: "overline" }] })?.[0]?.style.textDecoration, "underline");
  assert.notEqual(spans?.[2]?.style.backgroundColor, undefined);
});

test("spansOf: 部分は上限まで（cap-1・cap・cap+1）", () => {
  for (const n of [MAX_SPANS - 1, MAX_SPANS, MAX_SPANS + 1]) {
    const spans = spansOf({ spans: Array.from({ length: n }, () => ({ text: "あ" })) });
    assert.equal(spans?.length, Math.min(n, MAX_SPANS));
  }
});

test("markdown の見本は、かたまりに分けて文の中の記法を読む（日本語・絵文字・結合文字はそのまま）", () => {
  assert.deepEqual(markdownPreview(""), []);
  assert.deepEqual(
    markdownPreview("# 見出し ❤️ #\n\n本文の **太字** と [リンク](https://example.com)\n2 行目のが\n\n3. 三\n4. 四\n- 点\n\n---\n```swift\nlet a = 1\n```"),
    [
      { kind: "heading", level: 1, spans: [{ text: "見出し ❤️" }] },
      { kind: "paragraph", spans: [{ text: "本文の " }, { text: "太字", bold: true }, { text: " と " }, { text: "リンク", link: "https://example.com" }, { text: "\n2 行目のが" }] },
      { kind: "list", markers: ["3.", "4."], items: [[{ text: "三" }], [{ text: "四" }]] },
      { kind: "list", markers: ["•"], items: [[{ text: "点" }]] },
      { kind: "divider" },
      { kind: "code", text: "let a = 1" },
    ],
  );
  assert.deepEqual(markdownPreview("snake_case と \\*そのまま\\*"), [{ kind: "paragraph", spans: [{ text: "snake_case と *そのまま*" }] }]);
  assert.deepEqual([1, 2, 3, 4, 6].map(markdownHeadingSize), [28, 22, 20, 17, 17]);
});

test("markdown の見本は、共有の表（schema/samples/components/markdown.json）と同じかたまりに分ける", () => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/samples/components/markdown.json", import.meta.url), "utf8")) as {
    cases: { name: string; props: { text?: Json }; textRepeat?: unknown; expect: { blocks?: { type: string; level?: number; items?: unknown[]; text?: string }[] } }[];
  };
  let checked = 0;
  for (const c of table.cases) {
    if (c.textRepeat !== undefined || typeof c.props.text !== "string" || c.expect.blocks === undefined) continue;
    // リンクの色は inlineSpanStyle が付けるので、ここでは外して比べる。
    const plain = (spans: unknown): unknown =>
      Array.isArray(spans) ? spans.map((span: { color?: string }) => Object.fromEntries(Object.entries(span).filter(([key]) => key !== "color"))) : undefined;
    const shape = (b: { type?: string; kind?: string; level?: number; items?: unknown[]; spans?: unknown; text?: string }) => [b.type ?? b.kind, b.level, plain(b.spans), b.items?.map(plain), (b.type ?? b.kind) === "code" ? b.text : undefined];
    assert.deepEqual(markdownPreview(c.props.text).map(shape), c.expect.blocks.map(shape), c.name);
    checked++;
  }
  assert.ok(checked > 40);
});

test("markdown の見本は、長い入力でも長さに比例する時間で終え、20000 文字までを読む", () => {
  const started = performance.now();
  markdownPreview("# a" + " \t".repeat(10_000) + "x");
  markdownPreview("**a ".repeat(5_000));
  markdownPreview("_a ".repeat(6_700));
  markdownPreview("[".repeat(20_000));
  markdownPreview("`".repeat(20_000));
  assert.ok(performance.now() - started < 1_000);
  const length = (text: string) => markdownPreview(text).reduce((n, b) => n + (b.kind === "paragraph" ? Array.from(b.spans.map((span) => span.text).join("")).length : 0), 0);
  assert.equal(length("あ".repeat(MAX_MARKDOWN_LENGTH - 1)), MAX_MARKDOWN_LENGTH - 1);
  assert.equal(length("🌏".repeat(MAX_MARKDOWN_LENGTH)), MAX_MARKDOWN_LENGTH);
  assert.equal(length("あ".repeat(MAX_MARKDOWN_LENGTH + 1)), MAX_MARKDOWN_LENGTH);
  assert.deepEqual(markdownPreview("`a_b_c` と snake_case_name と `**x**`"), [{ kind: "paragraph", spans: [{ text: "a_b_c", code: true }, { text: " と snake_case_name と " }, { text: "**x**", code: true }] }]);
});

test("cornerRadius のオブジェクトは角ごとの論理プロパティにし、書かない・読めない角は 0（仕様 12 節）", () => {
  const style = styleOf({ cornerRadius: { topStart: 16, topEnd: 16, bottomEnd: -1 } });
  assert.equal(style.borderRadius, undefined);
  assert.equal(style.borderStartStartRadius, 16);
  assert.equal(style.borderStartEndRadius, 16);
  assert.equal(style.borderEndStartRadius, 0);
  assert.equal(style.borderEndEndRadius, 0);
  assert.equal(style.overflow, "hidden");
  // clip-path の角は左上・右上・右下・左下の順。
  assert.equal(styleOf({ blur: 4, cornerRadius: { topStart: 1, topEnd: 2, bottomStart: 3, bottomEnd: 4 } }).clipPath, "inset(0 round 1px 2px 4px 3px)");
  assert.deepEqual(cornersOf({}), [0, 0, 0, 0]);
  assert.equal(cornersOf([8, 8]), undefined);
  // {} は 4 つとも 0 で、切り抜く（端末と同じ）。
  assert.equal(styleOf({ cornerRadius: {} }).overflow, "hidden");
});

test("offset は translate にし、並びの大きさは変えない（仕様 12 節）", () => {
  assert.equal(styleOf({ offset: { x: 4, y: -24 } }).translate, "4px -24px");
  assert.equal(offsetOf({ y: 8 }), "0px 8px");
  assert.equal(offsetOf({ x: 1001, y: "8" }), undefined);
  assert.equal(offsetOf({ x: -1000 }), "-1000px 0px");
  assert.equal(offsetOf([0, 8]), undefined);
  assert.equal(offsetOf({}), undefined);
});

test("stack の升目：並べる向きは中身の大きさを下限にし、fill・長さを書いた stack はその大きさで止める", () => {
  // 横に並べた中（row）の stack は、横を中身の大きさから始める（詰まっても重ならない）。縦は親の大きさで止める。
  assert.deepEqual(stackTracks("row", {}), { gridTemplateColumns: "auto", gridTemplateRows: "minmax(0, 1fr)" });
  // 残りを分け合う札（横のスクロールの商品の札）は、1 行の文字が長くても札の幅を超えて広がらない。
  assert.deepEqual(stackTracks("row", { width: "fill" }), { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" });
  assert.deepEqual(stackTracks("row", { width: 120 }), { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" });
  assert.deepEqual(stackTracks("column", {}), { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "auto" });
  assert.deepEqual(stackTracks("column", { height: "fill" }), { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" });
  assert.deepEqual(stackTracks(null, {}), { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" });
});

test("styleOf は幅・高さの下限と上限を CSS にする（読めない値は出さない。#1843）", () => {
  const style = styleOf({ minWidth: 88, maxWidth: 600, minHeight: 0, maxHeight: 10_001 });
  assert.equal(style.minWidth, 88);
  assert.equal(style.maxWidth, 600);
  assert.equal(style.minHeight, 0);
  assert.equal("maxHeight" in style, false);
});
