import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkDrafts, checkRelease } from "../src/release-check.ts";
import { checkContrast, contrastRatio, distinguishable } from "../src/release-contrast.ts";

const theme = {
  appearance: "system",
  colors: {
    background: { light: "#FAF7F2", dark: "#1C1814" },
    separator: { light: "#EDE6DC", dark: "#3A332C" },
    text: { light: "#3A3A3A", dark: "#EDE6DC" },
    brand: { light: "#6B4A2F", dark: "#D9B08C" },
    // 暗いテーマでだけ地に溶ける色。
    nightOnly: { light: "#3A3A3A", dark: "#201C18" },
  },
} as Json;

const screen = (body: unknown) => ({ version: 1, body }) as Json;
const column = (children: unknown[], background = "@color/background") => ({ type: "column", props: { background }, children });
const icon = (color: string) => ({ type: "icon", props: { name: "checkCircle", color } });
const text = (color: string, extra: Record<string, unknown> = {}) => ({ type: "text", props: { text: "あ😀", color, ...extra } });

test("明るさの比と色の差はスクショのテストと同じ決まりで見る（#1603）", () => {
  const rgb = (r: number, g: number, b: number) => ({ r: r / 255, g: g / 255, b: b / 255, a: 1 });
  assert.equal(contrastRatio(rgb(0, 0, 0), rgb(255, 255, 255)).toFixed(0), "21");
  // 比が 1.5 未満でも、どれかの色の差が 48 を超えれば見分けられる（同じ明るさの赤と緑など）。
  assert.equal(distinguishable(rgb(220, 220, 220), rgb(255, 255, 255)), false);
  assert.equal(distinguishable(rgb(206, 255, 255), rgb(255, 255, 255)), true);
  assert.equal(distinguishable(rgb(207, 255, 255), rgb(255, 255, 255)), false);
});

test("地とほとんど同じ色の文字・アイコンを、テーマの明るい・暗い色ごとに知らせる", () => {
  const issues = checkContrast(screen(column([icon("@color/separator"), icon("@color/text"), text("@color/nightOnly"), text("#FAF7F2")])), theme);
  assert.deepEqual(
    issues.map((i) => i.path),
    ["/body/children/0/props/color", "/body/children/2/props/color", "/body/children/3/props/color"],
  );
  assert.match(issues[0]?.message ?? "", /@color\/separator が後ろの地とほとんど同じで見えない（明るさの比/, "両方で見えない色は、どちらの見た目かを言わない");
  assert.match(issues[1]?.message ?? "", /暗いテーマ/);
  // appearance が light なら暗い色では比べない。
  assert.deepEqual(checkContrast(screen(column([text("@color/nightOnly")])), { ...(theme as object), appearance: "light" } as Json), []);
});

test("式の色は分かれ道の文字の定数を 1 つずつ比べる。自分の地・いちばん近い祖先の地で比べる", () => {
  const issues = checkContrast(
    screen(
      column([
        icon("${state.on ? '@color/brand' : '@color/separator'}"),
        // 自分の地（チップ）の上なら、祖先の地とは比べない。
        text("@color/background", { background: "@color/brand" }),
        column([text("@color/brand")], "@color/brand"),
      ]),
    ),
    theme,
  );
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/color", "/body/children/2/children/0/props/color"]);
});

test("地が決まらない所は見ない：地の無い画面・式やグラデーションの地・stack の 2 つ目からの子・知らない色", () => {
  const faint = icon("@color/separator");
  assert.deepEqual(checkContrast(screen({ type: "column", children: [faint] }), theme), []);
  assert.deepEqual(checkContrast(screen(column([faint], "${state.bg}")), theme), []);
  const gradient = { type: "column", props: { background: { linear: { colors: ["#FFFFFF", "#000000"] } } }, children: [faint] };
  assert.deepEqual(checkContrast(screen(gradient), theme), []);
  const stack = { type: "stack", props: { background: "@color/background" }, children: [{ type: "image", props: { url: "x" } }, faint] };
  assert.deepEqual(checkContrast(screen(stack), theme), []);
  assert.deepEqual(checkContrast(screen(column([icon("@color/missing"), icon("red"), icon("${state.c}")])), theme), []);
  // stack の最初の子は stack の地の上。
  assert.equal(checkContrast(screen({ ...stack, children: [faint] }), theme).length, 1);
});

test("一覧の行・async の差し込み口・部品の束の中も見る", () => {
  const list = { type: "list", props: { items: [] }, template: faint() };
  const asyncNode = { type: "async", source: "d", content: faint(), loading: faint() };
  assert.equal(checkContrast(screen(column([list, asyncNode])), theme).length, 3);
  const library = { components: { badge: { body: column([faint()]) } } } as Json;
  assert.deepEqual(checkContrast(library, theme).map((i) => i.path), ["/components/badge/body/children/0/props/color"]);
  function faint() {
    return icon("@color/separator");
  }
});

test("公開前の検査に kind theme で出る。公開の窓はテーマが 1 つのときだけ比べる", () => {
  const doc = screen(column([icon("@color/separator")]));
  const found = checkRelease([{ name: "s", document: doc }], null, { checkRoutes: false, theme }).filter((i) => i.message.includes("ほとんど同じ"));
  assert.deepEqual(found.map((i) => [i.kind, i.path]), [["theme", "/body/children/0/props/color"]]);
  assert.deepEqual(checkRelease([{ name: "s", document: doc }], null, { checkRoutes: false }).filter((i) => i.message.includes("ほとんど同じ")), []);
  const drafts = (themes: Array<{ name: string; draft: Json | null }>) =>
    checkDrafts([{ name: "s", draft: doc }], [], themes).filter((i) => i.message.includes("ほとんど同じ")).length;
  assert.equal(drafts([{ name: "t", draft: theme }]), 1);
  assert.equal(drafts([{ name: "t", draft: theme }, { name: "u", draft: theme }]), 0);
});

test("透けた地は後ろの地に重ねてから比べる", () => {
  const paths = (body: unknown) => checkContrast(screen(body), theme).map((i) => i.path);
  // 同じ赤を薄く敷いた札の赤い文字は見える。ほとんど透けない地なら溶ける。
  assert.deepEqual(paths(column([text("#D64545", { background: "#D6454526" })])), []);
  assert.deepEqual(paths(column([text("#D64545", { background: "#D64545F0" })])), ["/body/children/0/props/color"]);
  // 透けた地に祖先の地の色で書けば溶ける。完全に透けた地は祖先の地そのもの。
  assert.deepEqual(paths(column([text("#FAF7F2", { background: "#D6454500" })])), ["/body/children/0/props/color"]);
  assert.deepEqual(paths({ type: "column", props: { background: "#D6454526" }, children: [text("#D64545"), text("#D64545", { background: "#D64545" })] }), ["/body/children/1/props/color"]);
  // 後ろの地が分からなければ、後ろが黒でも白でも溶けるときだけ知らせる。
  const alone = (color: string, background: string) => paths({ type: "column", children: [text(color, { background })] }).length;
  assert.equal(alone("#FFFFFF", "#FFFFFFFE"), 1);
  assert.equal(alone("#FFFFFF", "#FFFFFFF0"), 1);
  assert.equal(alone("#FFFFFF", "#FFFFFF80"), 0);
  assert.equal(alone("#FFFFFF", "#FFFFFF00"), 0);
  assert.equal(alone("#D64545", "#D6454526"), 0);
});
