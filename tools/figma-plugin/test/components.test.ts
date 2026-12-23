// コンポーネント（インスタンス）を部品にする変換（convert.ts の instance・builtinMismatch）のテスト。
// 期待値は JsonUI の仕様（docs/spec/schema-v1.md）とスキーマ（schema/jsonui.schema.json）から手で書く。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { builtinPropRules, convert as convertBare, styleKeys } from "../src/convert.ts";
import type { ConvertOptions } from "../src/convert.ts";
import type { FigmaNode } from "../src/figma-tree.ts";

// 書き出したドキュメントを scripts/check_expected.py のスキーマの検査に渡す（convert.test.ts と同じ）。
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

const frame = (name: string, extra: Partial<FigmaNode> = {}): FigmaNode => ({ type: "FRAME", name, width: 100, height: 100, ...extra });

const builtinInstance = (name: string, properties: Record<string, string | boolean> = {}): FigmaNode => ({
  type: "INSTANCE",
  name,
  width: 10,
  height: 10,
  layoutSizingHorizontal: "HUG",
  layoutSizingVertical: "HUG",
  component: { name, properties },
});

/** 書き出したノードを、型を問わずに読む。 */
const loose = (node: unknown) => node as { props?: unknown; children?: unknown[] };

function inColumn(child: FigmaNode) {
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [child] }));
  const body = result.document.body as { children?: unknown[] };
  return { node: body.children?.[0], warnings: result.warnings };
}

/** スキーマの $defs（組み込みの部品の props の決まりを読む）。 */
const schemaDefs = (JSON.parse(readFileSync(new URL("../../../schema/jsonui.schema.json", import.meta.url), "utf8")) as { $defs: Record<string, unknown> })
  .$defs;

/** スキーマの 1 つの決まり（$ref・anyOf・enum・type・pattern・minLength だけを読む）に値が合うか。 */
function fitsSchema(rule: unknown, value: unknown): boolean {
  const r = rule as { $ref?: string; anyOf?: unknown[]; enum?: unknown[]; type?: string | string[]; pattern?: string; minLength?: number };
  if (r.$ref !== undefined) return fitsSchema(schemaDefs[r.$ref.replace("#/$defs/", "")], value);
  if (r.anyOf !== undefined && !r.anyOf.some((sub) => fitsSchema(sub, value))) return false;
  if (r.enum !== undefined && !r.enum.includes(value)) return false;
  if (r.type !== undefined && ![r.type].flat().includes(value === null ? "null" : typeof value)) return false;
  if (typeof value === "string" && r.pattern !== undefined && !new RegExp(r.pattern, "u").test(value)) return false;
  if (typeof value === "string" && r.minLength !== undefined && [...value].length < r.minLength) return false;
  return true;
}

test("組み込みの部品にするとき、列挙・形の決まった props（keyboard・contentType・min・max・bind）もスキーマに合う値だけを書く", () => {
  const cases: [string, Record<string, string | boolean>][] = [
    ["TextField", { "bind#1:0": "フォーム.メール😀", "keyboard#1:1": "Email" }],
    ["TextField", { bind: "form.email", contentType: "e-mail" }],
    ["DatePicker", { bind: "form.誕生日", min: "2000/01/01" }],
    ["DatePicker", { bind: "form.誕生日", max: "今日 ❤️" }],
    ["Toggle", { bind: "", label: "通知" }],
    ["Picker", { bind: "form..が" }],
    // 区切りは 256 まで（仕様 13.1 節）。256 は書ける、257 は書けない。
    ["Toggle", { bind: Array.from({ length: 256 }, (_, i) => `k${i}`).join(".") }],
    ["Toggle", { bind: Array.from({ length: 257 }, (_, i) => `k${i}`).join(".") }],
  ];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: cases.map(([name, props]) => builtinInstance(name, props)) }));
  const children = (loose(result.document.body).children ?? []) as { type: string; props?: Record<string, unknown> }[];
  const unfit: string[] = [];
  for (const node of children) {
    const rules = schemaDefs[`${node.type}Props`] as { properties?: Record<string, unknown>; required?: string[] } | undefined;
    const props = node.props ?? {};
    for (const [key, value] of Object.entries(props)) {
      const rule = rules?.properties?.[key];
      if (rule !== undefined && !fitsSchema(rule, value)) unfit.push(`${node.type}.${key}: ${JSON.stringify(value)}`);
    }
    for (const key of rules?.required ?? []) if (!Object.hasOwn(props, key)) unfit.push(`${node.type}.${key}: 無い`);
  }
  assert.deepEqual(unfit, []);
  // 区切り 256 のパスだけが toggle になり、ほかは中身を展開する。
  assert.deepEqual(
    children.map((c) => c.type),
    ["stack", "stack", "stack", "stack", "stack", "stack", "toggle", "stack"],
  );
});

test("組み込みの部品と同じ名前でも、プロパティの値がスキーマに合わなければ中身を展開して警告する", () => {
  // bind は state のパス（空の段・先頭や末尾の . は誤り）、keyboard・contentType は決まった名前、min・max は YYYY-MM-DD（仕様の 13.1 節・スキーマの textFieldProps ほか）。
  const cases: [string, Record<string, string | boolean>][] = [
    ["TextField", { bind: "" }],
    ["TextField", { "bind#1:0": "form..name" }],
    ["TextField", { bind: "a", keyboard: "Email" }],
    ["TextField", { bind: "a", contentType: "mail" }],
    ["TextField", { bind: "a", submitLabel: "Done" }],
    ["Toggle", { bind: ".push" }],
    ["Toggle", { bind: "a", tint: "緑" }],
    ["Picker", { bind: "size." }],
    ["DatePicker", { bind: "d", min: "2000-1-1" }],
    ["DatePicker", { bind: "d", max: "未定" }],
    ["DatePicker", { bind: "d", format: "YYYY/MM/DD" }],
    ["DatePicker", { bind: "d", locale: "fr" }],
  ];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: cases.map(([name, props]) => builtinInstance(name, props)) }));
  assert.deepEqual(loose(result.document.body).children, cases.map(() => ({ type: "stack" })));
  assert.equal(result.warnings.length, cases.length);
  assert.match(result.warnings[2]?.message ?? "", /keyboard」の値「Email」/);
  // 1 つだけでも、警告は 1 件。
  const one = inColumn(builtinInstance("DatePicker", { bind: "d", max: "いつか" }));
  assert.deepEqual(one.node, { type: "stack" });
  assert.equal(one.warnings.length, 1);
});

test("組み込みの部品の props は仕様 13.1 節のとおり（textField の disabled・submitLabel、toggle の tint、datePicker の format・locale）", () => {
  const cases: [string, Record<string, string | boolean>, string][] = [
    ["TextField", { bind: "form.name", disabled: true }, "textField"],
    ["TextField", { bind: "form.q", submitLabel: "search" }, "textField"],
    ["Toggle", { bind: "s.push", tint: "#34C759" }, "toggle"],
    ["Toggle", { bind: "s.push", tint: "@color/accent" }, "toggle"],
    ["DatePicker", { bind: "d", format: "M月d日(E)", locale: "ja" }, "datePicker"],
    ["DatePicker", { bind: "d", format: "yyyy-MM-dd 'at' E", locale: "en_US" }, "datePicker"],
  ];
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: cases.map(([name, props]) => builtinInstance(name, props)) }));
  assert.deepEqual(
    loose(result.document.body).children,
    cases.map(([, props, type]) => ({ type, props })),
  );
  assert.deepEqual(result.warnings, []);
});

const text = (characters: string): FigmaNode => ({
  type: "TEXT",
  name: characters,
  width: 50,
  height: 20,
  characters,
  fontSize: 17,
  fontWeight: 400,
  layoutSizingHorizontal: "HUG",
  layoutSizingVertical: "HUG",
});

test("対応表の type が画面の部品（@component/…）なら、プロパティは args に書き、大きさは包む枠に書く（仕様 1.6 節）", () => {
  const instance = (extra: Partial<FigmaNode> = {}): FigmaNode => ({
    type: "INSTANCE",
    name: "行",
    width: 200,
    height: 44,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    // 引数の名前はスタイルと同じでもよい（args はスタイルとして読まれない）。
    component: { name: "MenuRow", properties: { "title#1:2": "コーヒー ${x} ❤️", "soldOut#1:3": false, "color#1:4": "赤" } },
    ...extra,
  });
  const options = { components: { MenuRow: "@component/menuRow" } };
  const use = { type: "@component/menuRow", args: { title: "コーヒー $${x} ❤️", soldOut: false, color: "赤" } };
  const hug = convert(frame("root", { layoutMode: "VERTICAL", children: [instance()] }), options);
  assert.deepEqual(loose(hug.document.body).children, [use]);
  assert.deepEqual(hug.warnings, []);
  // 大きさ・不透明度は使うノードに書けないので、包む stack に書く。
  const sized = convert(frame("root", { layoutMode: "VERTICAL", children: [instance({ layoutSizingHorizontal: "FILL", opacity: 0.5 })] }), options);
  assert.deepEqual(loose(sized.document.body).children, [{ type: "stack", props: { width: "fill", opacity: 0.5 }, children: [use] }]);
  assert.deepEqual(sized.warnings, []);
});

test("対応表の type が template・content の要る組み込み（list・grid・pager・swipeCards・async）なら、警告して中身を展開する", () => {
  for (const type of ["list", "grid", "pager", "swipeCards", "async"]) {
    const instance: FigmaNode = {
      type: "INSTANCE",
      name: "一覧",
      width: 300,
      height: 400,
      layoutMode: "VERTICAL",
      layoutSizingHorizontal: "FILL",
      layoutSizingVertical: "FIXED",
      component: { name: "Feed", properties: {} },
      children: [text("行")],
    };
    const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Feed: type } });
    assert.deepEqual(
      loose(result.document.body).children,
      [{ type: "column", props: { width: "fill", height: 400 }, children: [{ type: "text", props: { text: "行", fontSize: 17 } }] }],
      type,
    );
    assert.equal(result.warnings.length, 1, type);
    assert.match(result.warnings[0]?.message ?? "", new RegExp(`「${type}」`));
  }
});

test("コンポーネントのプロパティが共通の props（読み上げ・安全領域）の名前でも、読めない値をそのまま書き出さない", () => {
  const instance: FigmaNode = {
    type: "INSTANCE",
    name: "部品",
    width: 10,
    height: 10,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    component: {
      name: "Card",
      properties: {
        // 空文字は invalidProp（仕様 12.1 節）。
        "accessibilityLabel#1:0": "",
        "accessibilityHint#1:1": "",
        // バリアントの値は文字列（bool ではない）。
        accessibilityHidden: "true",
        accessibilityHeading: "false",
        // top・bottom・all だけ（大文字小文字を区別する。仕様 12 節）。
        ignoresSafeArea: "Top",
        backgroundIgnoresSafeArea: "none",
        "名前#1:2": "が ❤️",
      },
    },
  };
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [instance] }), { components: { Card: "card" } });
  const node = loose(result.document.body).children?.[0] as { props: Record<string, unknown> };
  assert.deepEqual(node.props, { 名前: "が ❤️" });
  assert.equal(result.warnings.length, 6);
});

test("書き出さないスタイルの名前は、スキーマの共通の props（$defs/props）とそろっている", () => {
  const common = Object.keys((schemaDefs.props as { properties: Record<string, unknown> }).properties).sort();
  assert.deepEqual(styleKeys().sort(), common);
});

test("組み込みの部品の props の表は、スキーマの $defs/<type>Props とそろっている（名前・必須・書ける値。#530）", () => {
  const rules = builtinPropRules();
  // スキーマが持つ値の例。列挙の値・形の境目・ふつうの文字を入れる。
  const samples: (string | boolean)[] = [
    true, false, "", "x", "が ❤️", "a.b", ".a", "a..b", "Email", "e-mail", "2000-01-01", "2000/01/01", "0000-01-01", "2000-13-01",
    "#fff", "#ffff1", "#11223344", "@color/主", "red", "M月d日(E)", "yyyyy", "yyyy-MM-dd", "'", "ja", "ja-JP", "en_US", "EN", "fr", "jan",
  ];
  for (const type of new Set(rules.map((r) => r.type))) {
    const schema = schemaDefs[`${type}Props`] as { properties: Record<string, { anyOf?: { enum?: string[] }[] }>; required?: string[] };
    const mine = rules.filter((r) => r.type === type);
    assert.deepEqual(mine.map((r) => r.name).sort(), Object.keys(schema.properties).sort(), type);
    // スキーマの必須に加えて、無いと仕様どおりに描けない button の title も必須にする（README）。
    const required = [...(schema.required ?? []), ...(type === "button" ? ["title"] : [])].sort();
    assert.deepEqual(mine.filter((r) => r.required).map((r) => r.name).sort(), required, type);
    for (const rule of mine) {
      const prop = schema.properties[rule.name];
      const enums = (prop?.anyOf ?? []).flatMap((sub) => sub.enum ?? []);
      for (const value of [...samples, ...enums]) {
        const fits = fitsSchema(prop, value);
        // 書き出す値はスキーマに合う。文字列・真偽値の props は、スキーマに合う値を（式の \${ を除き）落とさない。
        if (rule.accepts === null) {
          assert.equal(fits && (typeof value === "string" || typeof value === "boolean") && !["integer", "array"].some((t) => JSON.stringify(prop).includes(`"${t}"`)), false, `${type}.${rule.name} ${String(value)}`);
        } else {
          // string・number・boolean を受ける props（title など）は、Figma の文字列だけを受ける（真偽値のプロパティは文字にしない）。
          const loose = JSON.stringify(prop).includes('["string","number","boolean"]');
          if (loose) assert.equal(rule.accepts(value), typeof value === "string", `${type}.${rule.name} ${String(value)}`);
          else assert.equal(rule.accepts(value), fits, `${type}.${rule.name} ${String(value)}`);
        }
      }
    }
  }
});

test("数・配列の props（textField の maxLength・picker の options）は、無い props でなく書けない props として警告する", () => {
  const result = convert(frame("root", { layoutMode: "VERTICAL", children: [builtinInstance("TextField", { bind: "form.name", maxLength: "10" })] }));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0]?.message ?? "", /maxLength」は数・配列の props/);
});
