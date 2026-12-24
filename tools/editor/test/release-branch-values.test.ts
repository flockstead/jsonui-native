// 式の分かれ道に書いた、その場所に書けない文字の検査（src/release-branch-values.ts）。
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { branchLiterals, checkBranchValues } from "../src/release-branch-values.ts";
import { screensIn } from "../src/release-check-files.ts";
import { checkForRelease } from "../src/release-gate.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validators = createReleaseValidators(JSON.parse(readFileSync(join(repo, "schema", "sdui.schema.json"), "utf8")) as Json);
const text = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ type: "text", props: { text: "x", ...props }, ...extra });
const screen = (...children: unknown[]) => [{ name: "a", document: { version: 1, state: { wide: true }, body: { type: "column", children } } as Json }];
const found = (...children: unknown[]) => checkBranchValues(validators, screen(...children), [], []).map((i) => `${i.path} ${i.message}`);

test("分かれ道が返す文字だけを拾う。比べる相手・関数の引数・つなぐ文字・文の中の式は拾わない", () => {
  assert.deepEqual(branchLiterals("${state.wide ? 'top' : 'center'}"), ["top", "center"]);
  assert.deepEqual(branchLiterals("${state.a ? 'x' : (state.b ? 'y' : args.z ?? 'w')}"), ["x", "y", "w"]);
  assert.deepEqual(branchLiterals("${state.a ? 'x' : 'x'}"), ["x"]);
  assert.deepEqual(branchLiterals("${item.kind == 'top' ? 'start' : item.align}"), ["start"]);
  assert.deepEqual(branchLiterals("${(state.a ? 'top' : 'middle') == 'top' ? 'start' : 'end'}"), ["start", "end"]);
  assert.deepEqual(branchLiterals("${t(state.a ? 'top' : 'middle')}"), []);
  assert.deepEqual(branchLiterals("${state.a ? 'to' + 'p' : 'end'}"), ["end"]);
  assert.deepEqual(branchLiterals("to${state.a ? 'p' : 'q'}"), []);
  assert.deepEqual(branchLiterals("$${state.a ? 'x' : 'y'}"), []);
  for (const source of ["", "${}", "${state.a ?", "${args.align}", "${state.a ? 1 : null}"]) assert.deepEqual(branchLiterals(source), [], source);
  assert.deepEqual(branchLiterals("${state.a ? '左' : '❤️}'}"), ["左", "❤️}"]);
});

test("Issue の再現：選択肢に無い値を、使える値と一緒にその場所で知らせる", () => {
  assert.deepEqual(
    found(
      { type: "row", props: { alignment: "${state.wide ? 'top' : 'center'}" }, children: [] },
      { type: "image", props: { url: "https://example.com/a.png", alt: "", contentMode: "${state.wide ? 'cover' : 'fit'}", width: 100, height: 100 } },
      text({ textAlign: "${state.wide ? 'middle' : 'start'}" }),
    ),
    [
      "/body/children/0/props/alignment 式の分かれ道の 'top' は、選べる値でない（使える値: start・center・end）",
      "/body/children/1/props/contentMode 式の分かれ道の 'cover' は、選べる値でない（使える値: fit・fill）",
      "/body/children/2/props/textAlign 式の分かれ道の 'middle' は、選べる値でない（使える値: start・center・end）",
    ],
  );
});

test("同じ名前の props でも部品ごとの選択肢で見て、合う値・決められない値・自由な文字は知らせない", () => {
  assert.deepEqual(
    found(
      { type: "stack", props: { alignment: "${state.wide ? 'top' : 'bottomEnd'}" }, children: [] },
      { type: "row", props: { alignment: "${state.kind == 'top' ? 'start' : state.align}" }, children: [] },
      text({ text: "${state.wide ? 'top' : 'middle'}", width: "${state.wide ? 'fill' : 100}", color: "${state.wide ? '@color/a' : '#fff'}" }),
      { type: "badge", props: { alignment: "${state.wide ? 'top' : 'x'}" } },
      { type: "@component/card", props: { alignment: "${state.wide ? 'top' : 'x'}" } },
    ),
    [],
  );
});

test("props の奥（spans・グラデーション）の値も見る。どちらの分かれ道も、書いた順に知らせる", () => {
  const out = found(
    { type: "text", props: { spans: [{ text: "a", fontWeight: "${state.wide ? 'heavyy' : 'bolder'}" }], background: { linear: { from: "${state.wide ? 'topLeft' : 'top'}", to: "bottom", colors: ["#fff", "#000"] } } } },
  );
  assert.deepEqual(out.map((line) => line.split(" は、")[0]), [
    "/body/children/0/props/spans/0/fontWeight 式の分かれ道の 'heavyy'",
    "/body/children/0/props/spans/0/fontWeight 式の分かれ道の 'bolder'",
    "/body/children/0/props/background/linear/from 式の分かれ道の 'topLeft'",
  ]);
});

test("選ぶ値でない所は、スキーマの誤りをそのまま知らせる", () => {
  const out = found(text({ color: "${state.wide ? 'red' : '#fff'}" }));
  assert.equal(out.length, 1);
  assert.match(out[0] ?? "", /^\/body\/children\/0\/props\/color 式の分かれ道の 'red' は、スキーマに合わない: /);
});

test("公開の前の検査に schema の段で出て、テストと状態をたどる検査は止めない", async () => {
  const report = await checkForRelease({ screens: screen({ type: "row", props: { alignment: "${state.wide ? 'top' : 'end'}" }, children: [] }) }, { validators });
  assert.deepEqual(report.issues.filter((i) => i.stage === "schema").map((i) => i.path), ["/body/children/0/props/alignment"]);
  assert.deepEqual(report.skipped, []);
});

test("元からスキーマに合わない画面は、スキーマの誤りだけを出す", () => {
  assert.deepEqual(found(text({ textAlign: "${state.wide ? 'middle' : 'start'}", maxLines: "x" })), []);
});

test("部品の束と骨格も見て、見本の画面では何も知らせない", () => {
  const body = { type: "row", props: { alignment: "${args.wide ? 'top' : 'end'}" }, children: [] };
  assert.deepEqual(checkBranchValues(validators, [], [], [{ document: { components: { card: { body } } } as Json }]).map((i) => i.screen), ["(束)"]);
  const samples = join(repo, "tools", "editor", "samples");
  let screens = 0;
  for (const entry of readdirSync(samples, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const list = screensIn(join(samples, entry.name));
    screens += list.length;
    assert.deepEqual(checkBranchValues(validators, list, [], []), [], entry.name);
  }
  assert.ok(screens > 50, `見本の画面が少ない: ${screens}`);
});
