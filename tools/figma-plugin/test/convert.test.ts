// 変換（convert.ts）のテスト。期待値は JsonUI の仕様（docs/spec/schema-v1.md）から手で書く。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { convert as convertBare, hex, literal } from "../src/convert.ts";
import type { ConvertOptions } from "../src/convert.ts";
import type { FigmaNode, FigmaPaint } from "../src/figma-tree.ts";

// テストで書き出したドキュメントを集め、JSONUI_FIGMA_DUMP があればそのファイルに 1 行 1 つで足す（scripts/check_expected.py がスキーマにかける）。
// node --test はテストのファイルごとに別のプロセスで回すので、上書きせずに足す。
const documents: unknown[] = [];
function convert(node: FigmaNode, options?: ConvertOptions) {
  const result = convertBare(node, options);
  documents.push(result.document);
  return result;
}
after(() => {
  const dump = process.env.JSONUI_FIGMA_DUMP;
  if (dump) appendFileSync(dump, documents.map((d) => JSON.stringify(d) + "\n").join(""));
});

const solid = (r: number, g: number, b: number, extra: Partial<Extract<FigmaPaint, { type: "SOLID" }>> = {}): FigmaPaint => ({
  type: "SOLID",
  color: { r, g, b },
  ...extra,
});

const frame = (name: string, extra: Partial<FigmaNode> = {}): FigmaNode => ({
  type: "FRAME",
  name,
  width: 100,
  height: 100,
  ...extra,
});

const text = (characters: string, extra: Partial<FigmaNode> = {}): FigmaNode => ({
  type: "TEXT",
  name: characters,
  width: 50,
  height: 20,
  characters,
  fontSize: 17,
  fontWeight: 400,
  layoutSizingHorizontal: "HUG",
  layoutSizingVertical: "HUG",
  ...extra,
});

/** 書き出したノードを、型を問わずに読む。 */
const loose = (node: unknown) => node as { props?: unknown; children?: unknown[] };

/** 子を 1 つ持つ column の中で変換し、その子を返す（一番外の画面の扱いを避ける）。 */
function inColumn(child: FigmaNode) {
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [child] }));
  const body = result.document.body as { children?: unknown[] };
  return { node: body.children?.[0], warnings: result.warnings };
}

test("縦の Auto Layout は column になり、余白・間隔・背景・角丸を書く", () => {
  const result = convert(
    frame("カード", {
      layoutMode: "VERTICAL",
      paddingTop: 16,
      paddingBottom: 16,
      paddingLeft: 16,
      paddingRight: 16,
      itemSpacing: 8,
      fills: [solid(1, 1, 1)],
      cornerRadius: 12,
      children: [text("こんにちは ❤️", { fontSize: 20, fontWeight: 700 }), text("がぎ")],
    }),
  );
  assert.deepEqual(result.document, {
    version: 1,
    body: {
      type: "column",
      props: { padding: 16, spacing: 8, width: "fill", height: "fill", background: "#FFFFFF", cornerRadius: 12 },
      children: [
        { type: "text", props: { text: "こんにちは ❤️", fontSize: 20, fontWeight: 700 } },
        { type: "text", props: { text: "がぎ", fontSize: 17 } },
      ],
    },
  });
  assert.deepEqual(result.warnings, []);
});

test("余白は四辺・縦横・辺ごとの順に短く書く", () => {
  const pad = (t: number, b: number, l: number, r: number) =>
    inColumn(frame("p", { layoutMode: "VERTICAL", paddingTop: t, paddingBottom: b, paddingLeft: l, paddingRight: r, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" })).node;
  assert.deepEqual(pad(0, 0, 0, 0), { type: "column" });
  assert.deepEqual(pad(4, 4, 4, 4), { type: "column", props: { padding: 4 } });
  assert.deepEqual(pad(4, 4, 8, 8), { type: "column", props: { padding: { vertical: 4, horizontal: 8 } } });
  assert.deepEqual(pad(0, 0, 8, 8), { type: "column", props: { padding: { horizontal: 8 } } });
  assert.deepEqual(pad(1, 2, 3, 4), { type: "column", props: { padding: { top: 1, bottom: 2, start: 3, end: 4 } } });
  assert.deepEqual(pad(1, 0, 0, 0), { type: "column", props: { padding: { top: 1 } } });
});

test("交差軸の揃えは既定（column は start、row は center）と違うときだけ書く", () => {
  const align = (layoutMode: "VERTICAL" | "HORIZONTAL", counterAxisAlignItems: FigmaNode["counterAxisAlignItems"]) =>
    convert(frame("f", { layoutMode, counterAxisAlignItems }));
  // 画面の一番外は幅・高さとも fill（#535）。
  const screen = { width: "fill", height: "fill" };
  assert.deepEqual(loose(align("VERTICAL", "MIN").document.body).props, screen);
  assert.deepEqual(loose(align("VERTICAL", "CENTER").document.body).props, { alignment: "center", ...screen });
  assert.deepEqual(loose(align("VERTICAL", "MAX").document.body).props, { alignment: "end", ...screen });
  assert.deepEqual(loose(align("HORIZONTAL", "MIN").document.body).props, { alignment: "start", ...screen });
  assert.deepEqual(loose(align("HORIZONTAL", "CENTER").document.body).props, screen);
  const baseline = align("HORIZONTAL", "BASELINE");
  assert.deepEqual(loose(baseline.document.body).props, screen);
  assert.equal(baseline.warnings.length, 1);
});

test("主軸の揃えは spacer で表す（中身に合わせた大きさ・fill の子があれば足さない）", () => {
  const a = text("a");
  const b = text("b");
  const body = (extra: Partial<FigmaNode>, children = [a, b]) =>
    loose(convert(frame("f", { layoutMode: "HORIZONTAL", itemSpacing: 8, ...extra, children }), { screen: false }).document.body);
  const ta = { type: "text", props: { text: "a", fontSize: 17 } };
  const tb = { type: "text", props: { text: "b", fontSize: 17 } };
  const fixed = { layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" } as const;
  // 間隔は spacer との間にも入るので、子をまとめた row に移す。
  const group = { type: "row", props: { spacing: 8, alignment: "start", height: "fill" }, children: [ta, tb] };
  const center = body({ ...fixed, primaryAxisAlignItems: "CENTER" });
  assert.deepEqual(center.children, [{ type: "spacer" }, group, { type: "spacer" }]);
  assert.deepEqual(center.props, { alignment: "start", width: 100, height: 100 });
  assert.deepEqual(body({ ...fixed, primaryAxisAlignItems: "MAX" }).children, [{ type: "spacer" }, group]);
  assert.deepEqual(body({ ...fixed, primaryAxisAlignItems: "MAX", itemSpacing: 0 }).children, [{ type: "spacer" }, ta, tb]);
  // 子が 1 つなら間隔は spacer との間だけなので、まとめずに落とす。
  const single = body({ ...fixed, primaryAxisAlignItems: "CENTER" }, [a]);
  assert.deepEqual(single.children, [{ type: "spacer" }, ta, { type: "spacer" }]);
  assert.deepEqual(single.props, { alignment: "start", width: 100, height: 100 });
  // 交差軸が中身に合わせた大きさなら、まとめた枠に fill を書かない。
  assert.deepEqual(body({ layoutSizingHorizontal: "FIXED", layoutSizingVertical: "HUG", primaryAxisAlignItems: "MAX" }).children, [
    { type: "spacer" },
    { type: "row", props: { spacing: 8, alignment: "start" }, children: [ta, tb] },
  ]);
  const between = body({ ...fixed, primaryAxisAlignItems: "SPACE_BETWEEN" });
  assert.deepEqual(between.children, [ta, { type: "spacer" }, tb]);
  // 両端揃えでは Figma も間隔を使わない。
  assert.deepEqual(between.props, { alignment: "start", width: 100, height: 100 });
  assert.deepEqual(body({ ...fixed, primaryAxisAlignItems: "SPACE_BETWEEN" }, [a]).children, [ta]);
  assert.deepEqual(body({ layoutSizingHorizontal: "HUG", primaryAxisAlignItems: "CENTER" }).children, [ta, tb]);
  const fill = text("c", { layoutSizingHorizontal: "FILL" });
  assert.deepEqual(body({ ...fixed, primaryAxisAlignItems: "CENTER" }, [a, fill]).children, [
    ta,
    { type: "text", props: { text: "c", fontSize: 17, width: "fill" } },
  ]);
  // 画面として書き出す一番外の枠は、Figma の大きさの決め方にかかわらず画面いっぱいなので揃えを効かせる。
  const screen = convert(frame("f", { layoutMode: "VERTICAL", layoutSizingVertical: "HUG", primaryAxisAlignItems: "MAX", children: [a] }));
  assert.deepEqual(loose(screen.document.body).children, [{ type: "spacer" }, ta]);
});

test("文字の ${ は式にしない（$${ にする）", () => {
  assert.equal(literal("${state.x}"), "$${state.x}");
  assert.equal(literal("$${x}"), "$$${x}");
  assert.equal(literal("価格 ${price} 円 ${"), "価格 $${price} 円 $${");
  assert.equal(literal("$ { }"), "$ { }");
  assert.equal(literal(""), "");
  assert.equal(literal("❤️ が"), "❤️ が");
  const { node } = inColumn(text("${state.name} さん"));
  assert.deepEqual(node, { type: "text", props: { text: "$${state.name} さん", fontSize: 17 } });
});

test("行の区切り（U+2028）・段落の区切り（U+2029）・NEL（U+0085）を含む文字も、そのまま text に書く", () => {
  const { node, warnings } = inColumn(text("1 行目\u2028 2 行目\u2029 3\u0085 4"));
  assert.deepEqual(node, { type: "text", props: { text: "1 行目\u2028 2 行目\u2029 3\u0085 4", fontSize: 17 } });
  assert.deepEqual(warnings, []);
});

test("Variable とスタイルはトークンにする", () => {
  const result = convert(
    frame("f", {
      layoutMode: "VERTICAL",
      paddingTop: 16,
      paddingBottom: 16,
      paddingLeft: 16,
      paddingRight: 16,
      itemSpacing: 4,
      cornerRadius: 8,
      fills: [solid(0, 0, 0, { variable: "surface/main" })],
      bound: { paddingTop: "md", paddingBottom: "md", paddingLeft: "md", paddingRight: "md", itemSpacing: "xs", cornerRadius: "card" },
      children: [
        text("見出し", { textStyle: "Heading/L", fontSize: 24, fontWeight: 700, fills: [solid(0, 0, 0, { style: "Text/主" })] }),
      ],
    }),
  );
  assert.deepEqual(result.document.body, {
    type: "column",
    props: { padding: "@space/md", spacing: "@space/xs", width: "fill", height: "fill", background: "@color/surface/main", cornerRadius: "@radius/card" },
    children: [{ type: "text", props: { text: "見出し", typography: "@typography/Heading/L", color: "@color/Text/主" } }],
  });
  assert.deepEqual(result.warnings, []);
});

test("色は #RRGGBB、透けていれば #RRGGBBAA", () => {
  assert.equal(hex(1, 0, 0, 1), "#FF0000");
  assert.equal(hex(0.5, 0.5, 0.5, 1), "#808080");
  assert.equal(hex(0, 0, 0, 0.5), "#00000080");
  assert.equal(hex(0, 0, 0, 0), "#00000000");
  assert.equal(hex(2, -1, 0, 1), "#FF0000");
  const { node } = inColumn(text("a", { fills: [solid(0, 0, 1, { opacity: 0.25 })] }));
  assert.deepEqual(node, { type: "text", props: { text: "a", fontSize: 17, color: "#0000FF40" } });
});

test("単色でない・複数枚・混ざった塗りは警告する", () => {
  const many = inColumn(frame("f", { fills: [solid(1, 0, 0), solid(0, 1, 0)], layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }));
  assert.deepEqual(many.node, { type: "stack", props: { background: "#00FF00" } });
  assert.equal(many.warnings.length, 1);
  const hidden = inColumn(frame("f", { fills: [solid(1, 0, 0), solid(0, 1, 0, { visible: false })], layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }));
  assert.deepEqual(hidden.node, { type: "stack", props: { background: "#FF0000" } });
  assert.deepEqual(hidden.warnings, []);
  const gradient = inColumn(frame("f", { fills: [{ type: "GRADIENT_LINEAR" }], layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }));
  assert.deepEqual(gradient.node, { type: "stack" });
  assert.match(gradient.warnings[0]?.message ?? "", /GRADIENT_LINEAR/);
  const mixed = inColumn(text("a", { fills: null }));
  assert.deepEqual(mixed.node, { type: "text", props: { text: "a", fontSize: 17 } });
  assert.equal(mixed.warnings.length, 1);
});

test("対応表にあるコンポーネントは type とプロパティにする", () => {
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "Primary",
    width: 120,
    height: 44,
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    component: { name: "Button", properties: { "title#12:3": "購入する ${x}", "disabled#4:0": false, Size: "Large" } },
    children: [text("購入する")],
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Button: "button" } });
  assert.deepEqual(loose(result.document.body).children, [
    { type: "button", props: { title: "購入する $${x}", disabled: false, Size: "Large", width: "fill" } },
  ]);
  assert.deepEqual(result.warnings, []);
});

const builtinInstance = (name: string, properties: Record<string, string | boolean> = {}): FigmaNode => ({
  type: "INSTANCE",
  name,
  width: 10,
  height: 10,
  layoutSizingHorizontal: "HUG",
  layoutSizingVertical: "HUG",
  component: { name, properties },
});

test("組み込みの部品と同じ名前のコンポーネントは、プロパティが合えば対応表なしでその type にする", () => {
  const cases: [string, Record<string, string | boolean>, string, Record<string, unknown>][] = [
    ["Button", { "title#1:0": "送る ${x}", "disabled#1:1": true }, "button", { title: "送る $${x}", disabled: true }],
    ["button", { title: "が❤️" }, "button", { title: "が❤️" }],
    [
      "TextField",
      { "bind#1:0": "form.名前😀", placeholder: "お名前", keyboard: "email", contentType: "email", secure: false },
      "textField",
      { bind: "form.名前😀", placeholder: "お名前", keyboard: "email", contentType: "email", secure: false },
    ],
    ["textField", { bind: "a" }, "textField", { bind: "a" }],
    ["Toggle", { bind: "s.push", label: "通知", disabled: false }, "toggle", { bind: "s.push", label: "通知", disabled: false }],
    ["Picker", { bind: "p", placeholder: "選ぶ" }, "picker", { bind: "p", placeholder: "選ぶ" }],
    ["DatePicker", { bind: "d", min: "2000-01-01", max: "2099-12-31" }, "datePicker", { bind: "d", min: "2000-01-01", max: "2099-12-31" }],
    ["datePicker", { bind: "d" }, "datePicker", { bind: "d" }],
  ];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: cases.map(([name, props]) => builtinInstance(name, props)) }));
  assert.deepEqual(
    loose(result.document.body).children,
    cases.map(([, , type, props]) => ({ type, props })),
  );
  assert.deepEqual(result.warnings, []);
});

test("組み込みの部品と同じ名前でも、プロパティが合わなければ中身を展開して、わけを警告する", () => {
  const cases: [string, Record<string, string | boolean>, string][] = [
    ["Button", {}, "プロパティ「title」が無い"],
    ["Button", { "Label#1:0": "送る", State: "Default" }, "プロパティ「Label」が button に無い"],
    ["Button", { title: "送る", disabled: "true" }, "プロパティ「disabled」が真偽値でない"],
    ["Button", { title: "送る", width: "fill" }, "プロパティ「width」が button に無い"],
    ["Toggle", { label: "通知", Value: "On" }, "プロパティ「Value」が toggle に無い"],
    ["Toggle", { label: "通知" }, "プロパティ「bind」が無い"],
    ["TextField", { bind: true }, "プロパティ「bind」が文字列でない"],
    ["Picker", { bind: "p", options: "a,b" }, "プロパティ「options」は数・配列の props で、Figma のプロパティからは書けない"],
  ];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: cases.map(([name, props]) => builtinInstance(name, props)) }));
  assert.deepEqual(loose(result.document.body).children, cases.map(() => ({ type: "stack" })));
  assert.deepEqual(
    result.warnings.map((w) => w.message),
    cases.map(([name, , why]) => {
      const type = name.charAt(0).toLowerCase() + name.slice(1);
      return `コンポーネント「${name}」は組み込みの ${type} と同じ名前だが、${why}ので、中身を展開した（${type} にするなら対応表に書く）`;
    }),
  );
});

test("組み込みの部品の名前は完全一致（先頭の大文字だけ許す）で、組み込みでない type は対応表が要る", () => {
  const others = ["BUTTON", "Textfield", "Text Field", "Button ", "Ｂｕｔｔｏｎ", "Forms/Button", "List", "Text", ""];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: others.map((n) => builtinInstance(n, { title: "t", bind: "b" })) }));
  assert.deepEqual(loose(result.document.body).children, others.map(() => ({ type: "stack" })));
  assert.deepEqual(
    result.warnings.map((w) => w.message),
    others.map((n) => `コンポーネント「${n}」は対応表に無いので、中身を展開した`),
  );
});

test("対応表に書いた対応は、組み込みの部品の名前より先に効く", () => {
  const instance = (name: string): FigmaNode => ({
    type: "INSTANCE",
    name,
    width: 10,
    height: 10,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    component: { name, properties: { "bind#1:0": "form.x" } },
  });
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance("Button"), instance("Toggle"), instance("Picker")] }), {
    components: { Button: "primaryButton", Toggle: "" },
  });
  assert.deepEqual(loose(result.document.body).children, [
    { type: "primaryButton", props: { bind: "form.x" } },
    { type: "stack" },
    { type: "picker", props: { bind: "form.x" } },
  ]);
  assert.deepEqual(result.warnings, [{ path: "root / Toggle", message: "コンポーネント「Toggle」の対応表の type が空なので、中身を展開した" }]);
});

test("対応表に無いコンポーネントは中身を展開して警告する", () => {
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "Chip",
    width: 60,
    height: 24,
    layoutMode: "HORIZONTAL",
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    component: { name: "constructor", properties: {} },
    children: [text("タグ")],
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }));
  assert.deepEqual(loose(result.document.body).children, [
    { type: "row", props: { alignment: "start" }, children: [{ type: "text", props: { text: "タグ", fontSize: 17 } }] },
  ]);
  assert.deepEqual(result.warnings, [{ path: "root / Chip", message: "コンポーネント「constructor」は対応表に無いので、中身を展開した" }]);
});

test("Auto Layout の無い枠は stack に重ね、位置を落とすことを警告する", () => {
  const result = convert(frame("自由", { children: [frame("a"), frame("b", { visible: false })] }));
  assert.deepEqual(result.document.body, {
    type: "stack",
    props: { width: "fill", height: "fill" },
    children: [{ type: "stack", props: { width: 100, height: 100 } }],
  });
  assert.equal(result.warnings.length, 1);
  assert.equal(convert(frame("空")).warnings.length, 0);
});

test("流れから外した子は飛ばし、見えない子は黙って飛ばす", () => {
  const result = convert(
    frame("f", {
      layoutMode: "VERTICAL",
      children: [text("浮き", { layoutPositioning: "ABSOLUTE" }), text("隠し", { visible: false }), text("残る")],
    }),
  );
  assert.deepEqual(loose(result.document.body).children, [{ type: "text", props: { text: "残る", fontSize: 17 } }]);
  assert.deepEqual(result.warnings.map((w) => w.path), ["f / 浮き"]);
});

test("画像の塗りは image にし、URL はレイヤー名から取る", () => {
  const image = (name: string) =>
    inColumn({ type: "RECTANGLE", name, width: 64, height: 64, fills: [{ type: "IMAGE" }], cornerRadius: 32, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" });
  const named = image("https://example.com/a.png");
  assert.deepEqual(named.node, { type: "image", props: { url: "https://example.com/a.png", contentMode: "fill", width: 64, height: 64, cornerRadius: 32 } });
  assert.deepEqual(named.warnings, []);
  const unnamed = image("アイコン");
  assert.deepEqual(unnamed.node, { type: "image", props: { url: null, contentMode: "fill", width: 64, height: 64, cornerRadius: 32 } });
  assert.equal(unnamed.warnings.length, 1);
});

test("スクロールの設定がある枠は scroll で包む", () => {
  const result = convert(
    frame("一覧", {
      layoutMode: "VERTICAL",
      overflowDirection: "VERTICAL",
      itemSpacing: 12,
      layoutSizingHorizontal: "FIXED",
      layoutSizingVertical: "FIXED",
      width: 320,
      height: 480,
      children: [text("1")],
    }),
    { screen: false },
  );
  assert.deepEqual(result.document.body, {
    type: "scroll",
    props: { width: 320, height: 480 },
    children: [{ type: "column", props: { spacing: 12, width: "fill" }, children: [{ type: "text", props: { text: "1", fontSize: 17 } }] }],
  });
  const horizontal = convert(frame("横", { layoutMode: "HORIZONTAL", overflowDirection: "HORIZONTAL" }));
  assert.deepEqual(horizontal.document.body, {
    type: "scroll",
    props: { axis: "horizontal", width: "fill", height: "fill" },
    children: [{ type: "row", props: { alignment: "start", height: "fill" } }],
  });
});

test("長さは 0〜10000 に収め、小数 2 桁に丸める", () => {
  const width = (w: number) => inColumn(frame("f", { width: w, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "HUG" }));
  assert.deepEqual(width(9999.99).node, { type: "stack", props: { width: 9999.99 } });
  assert.deepEqual(width(10000).node, { type: "stack", props: { width: 10000 } });
  assert.deepEqual(width(10000).warnings, []);
  const over = width(10000.01);
  assert.deepEqual(over.node, { type: "stack", props: { width: 10000 } });
  assert.equal(over.warnings.length, 1);
  assert.deepEqual(width(0).node, { type: "stack", props: { width: 0 } });
  assert.deepEqual(width(33.333).node, { type: "stack", props: { width: 33.33 } });
  const negative = convert(frame("f", { layoutMode: "VERTICAL", itemSpacing: -8 }));
  assert.deepEqual(loose(negative.document.body).props, { width: "fill", height: "fill" });
  assert.equal(negative.warnings.length, 1);
});

test("文字の太さは 100 刻みにし、400 は書かない", () => {
  const weight = (w: number | null) => inColumn(text("a", { fontWeight: w }));
  assert.deepEqual(weight(400).node, { type: "text", props: { text: "a", fontSize: 17 } });
  assert.deepEqual(weight(100).node, { type: "text", props: { text: "a", fontSize: 17, fontWeight: 100 } });
  assert.deepEqual(weight(900).warnings, []);
  const odd = weight(450);
  assert.deepEqual(odd.node, { type: "text", props: { text: "a", fontSize: 17, fontWeight: 500 } });
  assert.equal(odd.warnings.length, 1);
  assert.deepEqual(weight(950).node, { type: "text", props: { text: "a", fontSize: 17, fontWeight: 900 } });
  assert.deepEqual(weight(50).node, { type: "text", props: { text: "a", fontSize: 17, fontWeight: 100 } });
  assert.equal(weight(null).warnings.length, 1);
});

test("文字の揃え・行数", () => {
  const props = (extra: Partial<FigmaNode>) => (inColumn(text("a", extra)).node as { props: unknown }).props;
  assert.deepEqual(props({ textAlignHorizontal: "LEFT" }), { text: "a", fontSize: 17 });
  assert.deepEqual(props({ textAlignHorizontal: "CENTER" }), { text: "a", fontSize: 17, textAlign: "center" });
  assert.deepEqual(props({ textAlignHorizontal: "RIGHT" }), { text: "a", fontSize: 17, textAlign: "end" });
  assert.equal(inColumn(text("a", { textAlignHorizontal: "JUSTIFIED" })).warnings.length, 1);
  assert.deepEqual(props({ maxLines: 2 }), { text: "a", fontSize: 17, maxLines: 2 });
  assert.deepEqual(props({ maxLines: 0 }), { text: "a", fontSize: 17 });
  assert.deepEqual(props({ layoutSizingHorizontal: "FIXED", width: 120 }), { text: "a", fontSize: 17, width: 120 });
});

test("線は divider にし、row の中では横に伸びることを警告する", () => {
  const line: FigmaNode = { type: "LINE", name: "線", width: 100, height: 0, strokeWeight: 2, strokes: [solid(0.8, 0.8, 0.8)], layoutSizingHorizontal: "FILL", layoutSizingVertical: "FIXED" };
  const column = convert(frame("c", { layoutMode: "VERTICAL", children: [line] }));
  assert.deepEqual(loose(column.document.body).children, [{ type: "divider", props: { thickness: 2, color: "#CCCCCC", width: "fill" } }]);
  assert.deepEqual(column.warnings, []);
  const row = convert(frame("r", { layoutMode: "HORIZONTAL", children: [line] }));
  assert.equal(row.warnings.length, 1);
});

test("円は角丸にし、楕円は警告する", () => {
  const ellipse = (w: number, h: number) =>
    inColumn({ type: "ELLIPSE", name: "丸", width: w, height: h, fills: [solid(1, 0, 0)], layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" });
  const circle = ellipse(40, 40);
  assert.deepEqual(circle.node, { type: "stack", props: { width: 40, height: 40, background: "#FF0000", cornerRadius: 20 } });
  assert.deepEqual(circle.warnings, []);
  assert.equal(ellipse(40, 20).warnings.length, 1);
});

test("枠線・不透明度・角ごとの角丸", () => {
  const { node, warnings } = inColumn(
    frame("f", { strokes: [solid(0, 0, 0)], strokeWeight: 2, opacity: 0.5, cornerRadius: null, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }),
  );
  assert.deepEqual(node, { type: "stack", props: { border: { width: 2, color: "#000000" }, opacity: 0.5 } });
  assert.equal(warnings.length, 1);
  const thin = inColumn(frame("f", { strokes: [solid(0, 0, 0)], strokeWeight: 1, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }));
  assert.deepEqual(thin.node, { type: "stack", props: { border: { color: "#000000" } } });
});

test("画面でなければ一番外の大きさも書く", () => {
  const result = convert(frame("部品", { layoutMode: "VERTICAL", layoutSizingHorizontal: "FIXED", layoutSizingVertical: "HUG", width: 200 }), { screen: false });
  assert.deepEqual(result.document.body, { type: "column", props: { width: 200 } });
});

test("書き出せないものは飛ばして警告し、何も無ければ空の column にする", () => {
  const skipped = convert(frame("f", { layoutMode: "VERTICAL", children: [{ type: "STICKY", name: "メモ", width: 1, height: 1 }] }));
  assert.deepEqual(skipped.document.body, { type: "column", props: { width: "fill", height: "fill" } });
  assert.deepEqual(skipped.warnings.map((w) => w.path), ["f / メモ"]);
  const hidden = convert(frame("f", { visible: false }));
  assert.deepEqual(hidden.document, { version: 1, body: { type: "column" } });
  assert.equal(hidden.warnings.length, 1);
  const vector = inColumn({ type: "VECTOR", name: "icon", width: 24, height: 24, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" });
  assert.deepEqual(vector.node, { type: "image", props: { url: null, width: 24, height: 24 } });
  assert.equal(vector.warnings.length, 1);
});

test("コンポーネントのプロパティがスタイルの名前・Object の持ち物の名前でも壊れない", () => {
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "部品",
    width: 10,
    height: 10,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    component: {
      name: "Card",
      properties: { "padding#1:0": "Large", "width#1:1": "x", "constructor#1:2": "c", "__proto__#1:3": "p", "名前#1:4": "が ❤️" },
    },
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Card: "card" } });
  const node = loose(result.document.body).children?.[0] as { props: Record<string, unknown> };
  assert.deepEqual(Object.entries(node.props), [
    ["constructor", "c"],
    ["__proto__", "p"],
    ["名前", "が ❤️"],
  ]);
  assert.deepEqual(
    result.warnings.map((w) => w.message.match(/^プロパティ「(.*?)」はスタイル/)?.[1]),
    ["padding", "width"],
  );
  // JSON にしても __proto__ が自分のキーとして残る。
  assert.match(JSON.stringify(node), /"__proto__":"p"/);
});

test("対応表の type が空なら展開し、もとのコンポーネントが読めなくても展開する", () => {
  const instance = (component: FigmaNode["component"]): FigmaNode => ({
    type: "INSTANCE",
    name: "i",
    width: 10,
    height: 10,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    component,
  });
  const empty = convert(frame("root", { layoutMode: "VERTICAL", children: [instance({ name: "Empty", properties: {} })] }), { components: { Empty: "" } });
  assert.deepEqual(loose(empty.document.body).children, [{ type: "stack" }]);
  assert.equal(empty.warnings.length, 1);
  const unreadable = convert(frame("root", { layoutMode: "VERTICAL", children: [instance(null)] }));
  assert.deepEqual(loose(unreadable.document.body).children, [{ type: "stack" }]);
  assert.equal(unreadable.warnings.length, 1);
});

test("丸い画像は角丸と枠線を持つ", () => {
  const { node, warnings } = inColumn({
    type: "ELLIPSE",
    name: "https://example.com/me.png",
    width: 48,
    height: 48,
    fills: [{ type: "IMAGE" }],
    strokes: [solid(1, 1, 1)],
    strokeWeight: 2,
    layoutSizingHorizontal: "FIXED",
    layoutSizingVertical: "FIXED",
  });
  assert.deepEqual(node, {
    type: "image",
    props: { url: "https://example.com/me.png", contentMode: "fill", width: 48, height: 48, border: { width: 2, color: "#FFFFFF" }, cornerRadius: 24 },
  });
  assert.deepEqual(warnings, []);
});

test("scroll が大きさと箱の見た目を持ち、スクロールの向きの揃えは書き出さない", () => {
  const result = convert(
    frame("f", {
      layoutMode: "VERTICAL",
      overflowDirection: "VERTICAL",
      layoutSizingHorizontal: "FIXED",
      layoutSizingVertical: "FIXED",
      width: 100,
      height: 300,
      fills: [solid(1, 1, 1)],
      cornerRadius: 8,
      opacity: 0.9,
      paddingTop: 4,
      paddingBottom: 4,
      paddingLeft: 4,
      paddingRight: 4,
      primaryAxisAlignItems: "CENTER",
      children: [text("短い")],
    }),
    { screen: false },
  );
  assert.deepEqual(result.document.body, {
    type: "scroll",
    props: { width: 100, height: 300, background: "#FFFFFF", cornerRadius: 8, opacity: 0.9 },
    children: [{ type: "column", props: { padding: 4, width: "fill" }, children: [{ type: "text", props: { text: "短い", fontSize: 17 } }] }],
  });
  assert.deepEqual(result.warnings.map((w) => w.path), ["f"]);
});

test("中身に合わせて伸びる枠は scroll で包まない", () => {
  const result = convert(
    frame("f", { layoutMode: "VERTICAL", overflowDirection: "VERTICAL", layoutSizingHorizontal: "FIXED", layoutSizingVertical: "HUG" }),
    { screen: false },
  );
  assert.deepEqual(result.document.body, { type: "column", props: { width: 100 } });
  assert.equal(result.warnings.length, 1);
});

test("辺ごとに違う太さの線は枠線にしない", () => {
  const { node, warnings } = inColumn(
    frame("行", { strokes: [solid(0, 0, 0)], strokeWeight: null, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }),
  );
  assert.deepEqual(node, { type: "stack" });
  assert.equal(warnings.length, 1);
  const bound = inColumn(
    frame("行", { strokes: [solid(0, 0, 0)], strokeWeight: null, bound: { strokeWeight: "hairline" }, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" }),
  );
  assert.deepEqual(bound.node, { type: "stack", props: { border: { width: "@space/hairline", color: "#000000" } } });
});

test("幅のある文字の中央・末尾揃えは column で置く", () => {
  const center = inColumn(text("見出し", { textAlignHorizontal: "CENTER", layoutSizingHorizontal: "FILL" }));
  assert.deepEqual(center.node, {
    type: "column",
    props: { alignment: "center", width: "fill" },
    children: [{ type: "text", props: { text: "見出し", fontSize: 17, textAlign: "center" } }],
  });
  const end = inColumn(text("右", { textAlignHorizontal: "RIGHT", layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED", width: 80, height: 30 }));
  assert.deepEqual(end.node, {
    type: "column",
    props: { alignment: "end", width: 80, height: 30 },
    children: [{ type: "text", props: { text: "右", fontSize: 17, textAlign: "end" } }],
  });
  // 中身に合わせた幅なら、置き場所は変わらないので包まない。
  assert.deepEqual(inColumn(text("a", { textAlignHorizontal: "CENTER" })).node, { type: "text", props: { text: "a", fontSize: 17, textAlign: "center" } });
});

test("固定の長さの線は幅を書く", () => {
  const { node } = inColumn({ type: "LINE", name: "短い線", width: 40, height: 0, strokes: [solid(0, 0, 0)], strokeWeight: 1, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" });
  assert.deepEqual(node, { type: "divider", props: { color: "#000000", width: 40 } });
});

test("トークンの色の不透明度は落として警告し、使えない名前はトークンにしない", () => {
  const faded = inColumn(text("a", { fills: [solid(0, 0, 0, { variable: "brand", opacity: 0.5 })] }));
  assert.deepEqual(faded.node, { type: "text", props: { text: "a", fontSize: 17, color: "@color/brand" } });
  assert.equal(faded.warnings.length, 1);
  const expression = inColumn(text("a", { fills: [solid(1, 0, 0, { style: "brand/${state.x}" })] }));
  assert.deepEqual(expression.node, { type: "text", props: { text: "a", fontSize: 17, color: "#FF0000" } });
  assert.equal(expression.warnings.length, 1);
  const empty = inColumn(text("a", { fills: [solid(1, 0, 0, { variable: "" })] }));
  assert.deepEqual(empty.node, { type: "text", props: { text: "a", fontSize: 17, color: "#FF0000" } });
  const typography = inColumn(text("a", { textStyle: "${x}", fontSize: 12 }));
  assert.deepEqual(typography.node, { type: "text", props: { text: "a", fontSize: 12 } });
  assert.equal(typography.warnings.length, 1);
  const mixedStyle = inColumn(text("a", { textStyle: null, fontSize: 12 }));
  assert.deepEqual(mixedStyle.node, { type: "text", props: { text: "a", fontSize: 12 } });
  assert.equal(mixedStyle.warnings.length, 1);
});

test("文字の大きさ・行数の上限", () => {
  const size = (fontSize: number) => inColumn(text("a", { fontSize }));
  assert.deepEqual(size(999.99).node, { type: "text", props: { text: "a", fontSize: 999.99 } });
  assert.deepEqual(size(1000).warnings, []);
  const big = size(1000.01);
  assert.deepEqual(big.node, { type: "text", props: { text: "a", fontSize: 1000 } });
  assert.equal(big.warnings.length, 1);
  assert.equal(size(0).warnings.length, 1);
  const lines = (maxLines: number | null) => inColumn(text("a", { maxLines }));
  assert.deepEqual(lines(1).node, { type: "text", props: { text: "a", fontSize: 17, maxLines: 1 } });
  assert.deepEqual(lines(999).node, { type: "text", props: { text: "a", fontSize: 17, maxLines: 999 } });
  assert.deepEqual(lines(1000).warnings, []);
  const many = lines(1001);
  assert.deepEqual(many.node, { type: "text", props: { text: "a", fontSize: 17, maxLines: 1000 } });
  assert.equal(many.warnings.length, 1);
  const byHeight = lines(null);
  assert.deepEqual(byHeight.node, { type: "text", props: { text: "a", fontSize: 17 } });
  assert.equal(byHeight.warnings.length, 1);
});

test("回転・エフェクト・文字の変換・混ざった線は警告する", () => {
  assert.equal(inColumn(frame("f", { rotation: 90, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" })).warnings.length, 1);
  assert.equal(inColumn(frame("f", { rotation: 0, effects: 0, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" })).warnings.length, 0);
  assert.equal(inColumn(frame("f", { effects: 2, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" })).warnings.length, 1);
  assert.equal(inColumn(text("a", { textCase: "ORIGINAL", textDecoration: "NONE" })).warnings.length, 0);
  assert.equal(inColumn(text("a", { textCase: "UPPER", textDecoration: "UNDERLINE" })).warnings.length, 1);
  assert.equal(inColumn(text("a", { textDecoration: "WAVY" })).warnings.length, 1);
  assert.equal(inColumn(text("a", { textCase: null, textDecoration: null })).warnings.length, 2);
});

test("警告の場所はレイヤー名をそのまま使う（日本語・絵文字・結合文字）", () => {
  const result = convert(frame("画面 ❤️", { layoutMode: "VERTICAL", children: [{ type: "STICKY", name: "がめ", width: 1, height: 1 }] }));
  assert.deepEqual(result.warnings.map((w) => w.path), ["画面 ❤️ / がめ"]);
});

// 見本（test/samples/<名前>.input.json → <名前>.expected.json）。期待値のドキュメントも scripts/check_expected.py がスキーマにかける。
for (const file of readdirSync(new URL("./samples/", import.meta.url)).filter((f) => f.endsWith(".input.json"))) {
  test(`見本 ${file}`, () => {
    const read = (name: string) => JSON.parse(readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8"));
    const input = read(file);
    const expected = read(file.replace(".input.json", ".expected.json"));
    assert.deepEqual(convert(input.node, input.options), expected);
  });
}

test("プロパティ名の末尾の ID（#数:数）だけを落とし、バリアントの名前の # は残す", () => {
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "タブ",
    width: 10,
    height: 10,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    // ID が付くのは文字・真偽値のプロパティだけで、バリアントの名前はそのまま届く。
    component: { name: "Tabs", properties: { "# of tabs": "3", "色 #": "赤", "No#1": "x", "No#2": "y", "title#12:3": "見出し" } },
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Tabs: "tabs" } });
  assert.deepEqual(loose(result.document.body).children, [
    { type: "tabs", props: { "# of tabs": "3", "色 #": "赤", "No#1": "x", "No#2": "y", title: "見出し" } },
  ]);
  assert.deepEqual(result.warnings, []);
});

/** 固定の大きさの縦の Auto Layout（間隔 8・子 2 つ）を、主軸の揃えを変えて変換し、子の type・props と警告を返す。 */
function distributed(primaryAxisAlignItems: string, kids: FigmaNode[] = [text("a"), text("b")]) {
  const result = convert(
    frame("f", {
      layoutMode: "VERTICAL",
      itemSpacing: 8,
      layoutSizingHorizontal: "FIXED",
      layoutSizingVertical: "FIXED",
      primaryAxisAlignItems: primaryAxisAlignItems as FigmaNode["primaryAxisAlignItems"],
      children: kids,
    }),
    { screen: false },
  );
  const body = loose(result.document.body);
  const children = (body.children ?? []) as { type: string }[];
  return { types: children.map((c) => c.type), props: body.props as Record<string, unknown> | undefined, warnings: result.warnings };
}

test("主軸の揃えが SPACE_EVENLY なら、先頭・子の間・末尾に spacer を置き、間隔は書かない", () => {
  // Figma の API の primaryAxisAlignItems は SPACE_EVENLY も返す（@figma/plugin-typings の AutoLayoutMixin）。先頭の前・子の間・末尾の後の空きが等しい。
  const evenly = distributed("SPACE_EVENLY");
  assert.deepEqual(evenly.types, ["spacer", "text", "spacer", "text", "spacer"]);
  assert.equal(evenly.props?.spacing, undefined);
  assert.deepEqual(evenly.warnings, []);
});

test("主軸の揃えが SPACE_AROUND なら、SPACE_EVENLY として書いて警告する", () => {
  // SPACE_AROUND の両端の空きは子の間の半分で、等分の spacer では正確に書けない。
  const around = distributed("SPACE_AROUND");
  assert.deepEqual(around.types, ["spacer", "text", "spacer", "text", "spacer"]);
  assert.equal(around.props?.spacing, undefined);
  assert.equal(around.warnings.length, 1);
  assert.match(around.warnings[0]?.message ?? "", /Space around/);
  // 子が 1 つなら Figma でも中央に置かれ、見た目は同じなので警告しない。
  const single = distributed("SPACE_AROUND", [text("が ❤️")]);
  assert.deepEqual(single.types, ["spacer", "text", "spacer"]);
  assert.deepEqual(single.warnings, []);
});

test("知らない主軸の揃えは、末尾に寄せずに先頭に寄せて警告する", () => {
  const unknown = distributed("SPACE_SOMETHING");
  assert.deepEqual(unknown.types, ["text", "text"]);
  assert.equal(unknown.props?.spacing, 8);
  assert.equal(unknown.warnings.length, 1);
  assert.match(unknown.warnings[0]?.message ?? "", /SPACE_SOMETHING/);
});

test("画面として書き出す一番外の枠は、幅・高さとも fill にする（書かなければ中身の大きさ。仕様 12 節）", () => {
  const screen = frame("画面", {
    layoutMode: "VERTICAL",
    layoutSizingHorizontal: "FIXED",
    layoutSizingVertical: "FIXED",
    width: 390,
    height: 844,
    counterAxisAlignItems: "CENTER",
    fills: [solid(1, 1, 1)],
    children: [text("見出し")],
  });
  // 端末の大きさ（390×844）は書かず、画面いっぱいにする。width・height を省くと中身の大きさになり（仕様 12 節）、
  // 背景は文字の後ろだけ、中央揃えは文字の幅の中だけになる。
  assert.deepEqual(convert(screen).document.body, {
    type: "column",
    props: { alignment: "center", width: "fill", height: "fill", background: "#FFFFFF" },
    children: [{ type: "text", props: { text: "見出し", fontSize: 17 } }],
  });
  // Auto Layout の無い画面（stack）も、一番外は画面いっぱい。
  const free = convert(frame("自由", { fills: [solid(0, 0, 0)] }));
  assert.deepEqual(loose(free.document.body).props, { width: "fill", height: "fill", background: "#000000" });
  // 部品として書き出すとき（screen: false）は、今までどおり Figma の大きさを書く。
  assert.deepEqual(loose(convert(screen, { screen: false }).document.body).props, { alignment: "center", width: 390, height: 844, background: "#FFFFFF" });
});

test("コンポーネントのスロット（SLOT）は枠と同じに中身を展開する", () => {
  // SlotNode は DefaultFrameMixin を持つ枠で、SceneNode に入っている（@figma/plugin-typings）。
  const slot: FigmaNode = {
    type: "SLOT",
    name: "Slot",
    width: 100,
    height: 40,
    layoutMode: "VERTICAL",
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    children: [text("スロットの中身 ❤️")],
  };
  const card: FigmaNode = {
    type: "INSTANCE",
    name: "Card",
    width: 100,
    height: 80,
    layoutMode: "VERTICAL",
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    component: { name: "Card", properties: {} },
    children: [text("題"), slot],
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [card] }));
  assert.match(JSON.stringify(result.document), /スロットの中身 ❤️/);
  assert.deepEqual(
    result.warnings.map((w) => w.message),
    ["コンポーネント「Card」は対応表に無いので、中身を展開した"],
  );
});

test("対応表・組み込みの名前で部品にしたインスタンスも、レイヤーの不透明度を opacity に書く", () => {
  const faded = (name: string): FigmaNode => ({ ...builtinInstance(name, { "title#1:0": "送る ❤️" }), opacity: 0.4 });
  for (const [label, options] of [["組み込みの名前", {}], ["対応表", { components: { Button: "button" } }]] as const) {
    const result = convert(frame("root", { layoutMode: "VERTICAL", children: [faded("Button")] }), options);
    const child = loose(result.document.body).children?.[0] as { type: string; props?: Record<string, unknown> };
    assert.equal(child.props?.opacity, 0.4, label);
    assert.deepEqual(result.warnings, [], label);
  }
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "Primary",
    width: 120,
    height: 44,
    opacity: 0.4,
    layoutSizingHorizontal: "FIXED",
    layoutSizingVertical: "FIXED",
    component: { name: "Button", properties: { "title#12:3": "購入する" } },
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Button: "button" } });
  assert.deepEqual(loose(result.document.body).children, [{ type: "button", props: { title: "購入する", width: 120, height: 44, opacity: 0.4 } }]);
});

test("下線・取り消し線は textDecoration にする（仕様 12 節）", () => {
  const underline = inColumn(text("お知らせ ❤️", { textDecoration: "UNDERLINE" }));
  assert.deepEqual(underline.node, { type: "text", props: { text: "お知らせ ❤️", fontSize: 17, textDecoration: "underline" } });
  assert.deepEqual(underline.warnings, []);
  const strike = inColumn(text("が", { textDecoration: "STRIKETHROUGH" }));
  assert.deepEqual(strike.node, { type: "text", props: { text: "が", fontSize: 17, textDecoration: "strikethrough" } });
  assert.deepEqual(inColumn(text("a", { textDecoration: "NONE" })).node, { type: "text", props: { text: "a", fontSize: 17 } });
  // 波線・色などは書けないので、実線にして警告する。
  const wavy = inColumn(text("お知らせ", { textDecoration: "UNDERLINE", textDecorationCustom: true }));
  assert.deepEqual(wavy.node, { type: "text", props: { text: "お知らせ", fontSize: 17, textDecoration: "underline" } });
  assert.equal(wavy.warnings.length, 1);
  assert.equal(inColumn(text("お知らせ", { textDecoration: "UNDERLINE", textDecorationCustom: false })).warnings.length, 0);
});

test("Figma で塗りの無い（見えない）線・文字は、透明の色で書く（既定の色で見えるようにしない）", () => {
  const line = (strokes: FigmaPaint[]): FigmaNode => ({ type: "LINE", name: "線", width: 100, height: 0, strokeWeight: 1, strokes, layoutSizingHorizontal: "FILL", layoutSizingVertical: "FIXED" });
  assert.deepEqual(inColumn(line([])).node, { type: "divider", props: { color: "#00000000", width: "fill" } });
  assert.deepEqual(inColumn(line([solid(0, 0, 0, { visible: false })])).node, { type: "divider", props: { color: "#00000000", width: "fill" } });
  const empty = inColumn(text("塗りの無い文字 ❤️", { fills: [] }));
  assert.deepEqual(empty.node, { type: "text", props: { text: "塗りの無い文字 ❤️", fontSize: 17, color: "#00000000" } });
  assert.deepEqual(empty.warnings, []);
  const hiddenFill = inColumn(text("隠した塗りのが", { fills: [solid(0, 0, 0, { visible: false })] }));
  assert.equal((hiddenFill.node as { props: Record<string, unknown> }).props.color, "#00000000");
  // 塗りの並びが無い（読めていない）ときは、今までどおり色を書かない。
  assert.deepEqual(inColumn(text("a")).node, { type: "text", props: { text: "a", fontSize: 17 } });
});

test("文字の線（縁取り）は書き出せないので警告する", () => {
  const outlined = inColumn(text("縁取り ❤️ が", { strokes: [solid(1, 0, 0)], strokeWeight: 2 }));
  assert.deepEqual(outlined.node, { type: "text", props: { text: "縁取り ❤️ が", fontSize: 17 } });
  assert.equal(outlined.warnings.length, 1);
  assert.deepEqual(inColumn(text("a", { strokes: [solid(1, 0, 0, { visible: false })] })).warnings, []);
});

test("decorate: 書き出した各ノードに、もとの Figma のノードと一緒に呼ばれる", () => {
  const label: FigmaNode = { type: "TEXT", name: "見出し", width: 40, height: 20, characters: "が❤️", fontSize: 16, fontWeight: 400, fills: [] };
  const root: FigmaNode = { type: "FRAME", name: "画面", width: 390, height: 800, layoutMode: "VERTICAL", children: [label] };
  const seen: string[] = [];
  const { document } = convert(root, {
    decorate: (node, out) => {
      seen.push(`${node.name}:${String(out.type)}`);
      if (node === label) out.onTap = { type: "openURL", url: "https://example.com" };
    },
  });
  assert.deepEqual(seen, ["見出し:text", "画面:column"]);
  const body = document.body as unknown as { children: Array<Record<string, unknown>> };
  assert.deepEqual(body.children[0]?.onTap, { type: "openURL", url: "https://example.com" });
});

test("折り返す横並び（Wrap）は row の wrap と lineSpacing にし、主軸の揃えは書き始めに寄せる", () => {
  const ta = { type: "text", props: { text: "a", fontSize: 17 } };
  const tb = { type: "text", props: { text: "b", fontSize: 17 } };
  const fixed = { layoutSizingHorizontal: "FIXED", layoutSizingVertical: "HUG" } as const;
  const props = (node: unknown) => (loose(node).props ?? {}) as Record<string, unknown>;
  const run = (extra: Partial<FigmaNode>) =>
    convert(frame("f", { layoutMode: "HORIZONTAL", layoutWrap: "WRAP", itemSpacing: 8, ...fixed, ...extra, children: [text("a"), text("b")] }), { screen: false });
  const plain = run({ counterAxisSpacing: 12 });
  assert.deepEqual(loose(plain.document.body), { type: "row", props: { spacing: 8, wrap: true, lineSpacing: 12, alignment: "start", width: 100 }, children: [ta, tb] });
  assert.deepEqual(plain.warnings, []);
  // 行の間が 0 なら書かない。トークンに結び付いていればトークンで書く。
  assert.equal(props(run({ counterAxisSpacing: 0 }).document.body).lineSpacing, undefined);
  assert.equal(props(run({ counterAxisSpacing: 4, bound: { counterAxisSpacing: "xs" } }).document.body).lineSpacing, "@space/xs");
  // 主軸の揃えは spacer で書けない（折り返す並びは spacer を描かない）ので、先頭に寄せて知らせる。
  const centered = run({ primaryAxisAlignItems: "CENTER" });
  assert.deepEqual(loose(centered.document.body).children, [ta, tb]);
  assert.equal(centered.warnings.length, 1);
  assert.match(centered.warnings[0]!.message, /折り返す並び/);
  // 縦並びの Wrap は無いので 1 列に並べて知らせる。
  const column = convert(frame("f", { layoutMode: "VERTICAL", layoutWrap: "WRAP", ...fixed, children: [text("a")] }), { screen: false });
  assert.equal(props(column.document.body).wrap, undefined);
  assert.match(column.warnings[0]!.message, /縦並びの折り返し/);
  // Fill の子は端末では 1 行を占めるので、描いた幅に決めて知らせる。
  const filled = convert(frame("f", { layoutMode: "HORIZONTAL", layoutWrap: "WRAP", ...fixed, children: [text("a", { width: 40, layoutSizingHorizontal: "FILL" }), text("b")] }), { screen: false });
  assert.deepEqual(((loose(filled.document.body).children ?? []) as unknown[]).map((c) => props(c).width), [40, undefined]);
  assert.match(filled.warnings[0]!.message, /Fill の子/);
});
