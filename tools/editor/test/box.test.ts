import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { boxOf, droppedWords, newBox, withContent, withLook, withTap } from "../src/box.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { withTapSteps } from "../src/steps.ts";
import { isNode } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const ok = (node: JsonObject): void => assert.deepEqual(validate({ version: 1, body: node }), [], JSON.stringify(node));
/** キーの順まで同じか。 */
const same = (a: Json, b: Json): void => assert.equal(JSON.stringify(a), JSON.stringify(b));

const navigate = { type: "navigate", route: "detail" };

test("箱で組んだものは、手で書いたものと同じ JSON になる", () => {
  // 箱を置く → 中身を文字に → 文字を打つ → タップを付ける → 画面へ移る手順を足す。
  const empty = newBox();
  ok(empty);
  assert.deepEqual(boxOf(empty as JsonObject & { type: string }), { content: "empty", tap: false, look: null });
  const text = withContent(empty as JsonObject & { type: string }, "text");
  assert.ok(text !== null);
  same(text.node, { type: "text", props: { text: "テキスト" } });
  const typed = { type: "text", props: { text: "詳しく見る", fontSize: 15 } };
  const tapped = withTap(typed, true);
  assert.ok(tapped !== null);
  same(tapped.node, { type: "button", props: { title: "詳しく見る", fontSize: 15 } });
  const stepped = withTapSteps(tapped.node, [navigate]);
  same(stepped, { type: "button", props: { title: "詳しく見る", fontSize: 15 }, onTap: [navigate] });
  ok(stepped as JsonObject);

  // 画像の箱にタップ → 手順を足すと、手書きの image + onTap と同じ。
  const image = withContent(newBox() as JsonObject & { type: string }, "image");
  assert.ok(image !== null);
  const tappedImage = withTap(image.node as JsonObject & { type: string }, true);
  assert.ok(tappedImage !== null);
  same(withTapSteps(tappedImage.node, [navigate]), { type: "image", props: { url: "https://example.com/image.png" }, onTap: [navigate] });
});

test("手書きの形を箱として読む（読むだけでは変えない）", () => {
  const cases: Array<[JsonObject & { type: string }, ReturnType<typeof boxOf>]> = [
    [{ type: "text", props: { text: "a" } }, { content: "text", tap: false, look: null }],
    [{ type: "text", props: { text: "a" }, onTap: navigate }, { content: "text", tap: true, look: "text" }],
    [{ type: "button", props: { title: "a" } }, { content: "text", tap: true, look: "button" }],
    [{ type: "image", props: { url: "u" } }, { content: "image", tap: false, look: null }],
    [{ type: "icon", props: { name: "star" }, onTap: [] }, { content: "icon", tap: true, look: null }],
    [{ type: "icon", props: { name: "star" }, onTap: null }, { content: "icon", tap: false, look: null }],
    [{ type: "stack" }, { content: "empty", tap: false, look: null }],
    [{ type: "stack", children: [] }, { content: "empty", tap: false, look: null }],
    [{ type: "column", children: [] }, { content: "group", tap: false, look: null }],
    [{ type: "row", children: [{ type: "text" }], onTap: navigate }, { content: "group", tap: true, look: null }],
    [{ type: "textField", props: { bind: "a" } }, null],
    [{ type: "list", props: { items: "${x}" }, template: { type: "text" } }, null],
    [{ type: "myCard" }, null],
  ];
  for (const [node, expected] of cases) {
    const before = JSON.stringify(node);
    assert.deepEqual(boxOf(node), expected, before);
    assert.equal(JSON.stringify(node), before);
  }
});

test("文字は日本語・絵文字・結合文字のまま text と title を行き来する", () => {
  for (const text of ["ご注文", "ｶﾞｷﾞ", "🍵❤️", "が", "👨‍👩‍👧", 42, "${item.title}"]) {
    const node = { type: "text", props: { text } };
    const button = withTap(node, true);
    assert.ok(button !== null);
    same(button.node, { type: "button", props: { title: text } });
    const back = withTap(button.node as JsonObject & { type: string }, false);
    assert.ok(back !== null);
    same(back.node, node);
    assert.deepEqual(back.dropped, []);
  }
});

test("入れ替えでは、どの部品にも書ける props と props の外のキーを、順のまま残す", () => {
  const node = {
    id: "cta",
    type: "text",
    props: { padding: 8, text: "a", background: "#FFFFFF", accessibilityLabel: "読み上げ" },
    visible: "${state.on}",
  };
  const button = withTap(node, true);
  assert.ok(button !== null);
  same(button.node, { id: "cta", type: "button", props: { padding: 8, title: "a", background: "#FFFFFF", accessibilityLabel: "読み上げ" }, visible: "${state.on}" });
  ok(button.node);
  const image = withContent(node, "image");
  assert.ok(image !== null);
  same(image.node, { id: "cta", type: "image", props: { url: "https://example.com/image.png", padding: 8, background: "#FFFFFF", accessibilityLabel: "読み上げ" }, visible: "${state.on}" });
});

test("残せない props は dropped で知らせる", () => {
  const button = { type: "button", props: { title: "送る", disabled: "${state.busy}", accessibilityHint: "送信する" }, onTap: [navigate] };
  const text = withTap(button, false);
  assert.ok(text !== null);
  same(text.node, { type: "text", props: { text: "送る" } });
  assert.deepEqual(text.dropped, ["disabled", "accessibilityHint", "onTap"]);
  const look = withLook(button, "text");
  assert.ok(look !== null);
  same(look.node, { type: "text", props: { text: "送る" }, onTap: [navigate] });
  assert.deepEqual(look.dropped, ["disabled", "accessibilityHint"]);
  const spans = withTap({ type: "text", props: { spans: [{ text: "a" }], format: "markdown" } }, true);
  assert.ok(spans !== null);
  assert.deepEqual(spans.dropped, ["spans", "format"]);
  ok(spans.node);
  // props の中身を先に、props の外のキー（onLink）を後に知らせる。
  const linked = withTap({ type: "text", onLink: [navigate], props: { text: "リンク❤️", format: "markdown" } }, true);
  assert.ok(linked !== null);
  assert.deepEqual(linked.dropped, ["format", "onLink"]);
});

test("押せる文字の見た目を変えても押せるまま（button から文字にすると空の onTap を書く）", () => {
  const button = { type: "button", props: { title: "a" } };
  const text = withLook(button, "text");
  assert.ok(text !== null);
  same(text.node, { type: "text", props: { text: "a" }, onTap: [] });
  ok(text.node);
  const again = withLook(text.node as JsonObject & { type: string }, "button");
  assert.ok(again !== null);
  same(again.node, { type: "button", props: { title: "a" }, onTap: [] });
  assert.equal(withLook({ type: "text", props: { text: "a" } }, "button"), null, "押せない文字には見た目が無い");
  // タップを付けるときに、文字のまま押せるを選ぶ。
  const plain = withTap({ type: "text", props: { text: "a" } }, true, "text");
  assert.ok(plain !== null);
  same(plain.node, { type: "text", props: { text: "a" }, onTap: [] });
});

test("押せるボタンを画像・アイコンにしても押せるまま。空にすると子の置き場所が戻る", () => {
  const button = { type: "button", props: { title: "a", width: 44 } };
  const icon = withContent(button, "icon");
  assert.ok(icon !== null);
  same(icon.node, { type: "icon", props: { name: "star", width: 44 }, onTap: [] });
  ok(icon.node);
  const empty = withContent(icon.node as JsonObject & { type: string }, "empty");
  assert.ok(empty !== null);
  same(empty.node, { type: "stack", props: { width: 44 }, onTap: [], children: [] });
  ok(empty.node);
  const off = withTap(empty.node as JsonObject & { type: string }, false);
  assert.ok(off !== null);
  same(off.node, { type: "stack", props: { width: 44 }, children: [] });
});

test("包んだまとまり・箱でない部品の中身は変えない。同じ指定は同じ値を返す", () => {
  const group = { type: "row", children: [{ type: "text", props: { text: "a" } }] };
  assert.equal(withContent(group, "text"), null);
  assert.equal(withContent({ type: "textField", props: { bind: "a" } }, "text"), null);
  assert.equal(withTap({ type: "slider", props: { bind: "a" } }, true), null);
  const tappedGroup = withTap(group, true);
  assert.ok(tappedGroup !== null);
  same(tappedGroup.node, { type: "row", children: [{ type: "text", props: { text: "a" } }], onTap: [] });
  const text = { type: "text", props: { text: "a" } };
  assert.equal(withContent(text, "text")?.node, text);
  assert.equal(withTap(text, false)?.node, text);
});

test("見本・カタログのどの箱も、タップを付けて外すと元に戻る（中身の props が文字だけのとき）", () => {
  const samples = join(import.meta.dirname, "..", "samples");
  let checked = 0;
  for (const app of readdirSync(samples, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    for (const name of readdirSync(join(samples, app.name)).filter((n) => n.endsWith(".json"))) {
      const document = JSON.parse(readFileSync(join(samples, app.name, name), "utf8")) as Json;
      for (const node of nodes(document)) {
        const box = boxOf(node);
        if (box === null || box.tap) continue;
        const on = withTap(node, true);
        assert.ok(on !== null, name);
        ok(on.node);
        const off = withTap(on.node as JsonObject & { type: string }, false);
        assert.ok(off !== null, name);
        if (on.dropped.length === 0) {
          same(off.node, node);
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 100, `${checked}`);
});

test("手順のある onTap を外すときと、運べない値は dropped で知らせる", () => {
  const off = withTap({ type: "text", props: { text: "a" }, onTap: { do: [{ type: "dismiss" }], finally: [] } }, false);
  assert.ok(off !== null);
  same(off.node, { type: "text", props: { text: "a" } });
  assert.deepEqual(off.dropped, ["onTap"]);
  assert.deepEqual(withTap({ type: "image", props: { url: "u" }, onTap: [navigate] }, false)?.dropped, ["onTap"]);
  assert.deepEqual(withTap({ type: "image", props: { url: "u" }, onTap: [] }, false)?.dropped, []);
  // 文字を画像にすると文字は消える。画像を文字にすると URL が消える。
  assert.deepEqual(withContent({ type: "text", props: { text: "a" } }, "image")?.dropped, ["text"]);
  assert.deepEqual(withContent({ type: "image", props: { url: "u", contentMode: "fill" } }, "text")?.dropped, ["url", "contentMode"]);
  // onLink は text だけのもの。
  const link = withTap({ type: "text", props: { text: "a" }, onLink: [navigate] }, true);
  assert.ok(link !== null);
  same(link.node, { type: "button", props: { title: "a" } });
  assert.deepEqual(link.dropped, ["onLink"]);
  // 読めない形の props は書き直す。
  assert.deepEqual(withContent({ type: "text", props: "x" } as unknown as JsonObject & { type: string }, "image")?.dropped, ["props"]);
});

test("props が null・子が null の箱、onTap が null の部品も読み替えられる", () => {
  const nullProps = withContent({ type: "text", props: null }, "image");
  assert.ok(nullProps !== null);
  same(nullProps.node, { type: "image", props: { url: "https://example.com/image.png" } });
  const nullChildren = withContent({ type: "stack", children: null }, "text");
  assert.ok(nullChildren !== null);
  same(nullChildren.node, { type: "text", props: { text: "テキスト" } });
  const nullTap = withTap({ type: "icon", props: { name: "star" }, onTap: null }, true);
  assert.ok(nullTap !== null);
  same(nullTap.node, { type: "icon", props: { name: "star" }, onTap: [] });
});

test("箱でタップを付けた部品は、プロトタイプで手順を全部外しても押せるまま（button は外す）", () => {
  for (const type of ["text", "image", "icon", "column", "row", "stack"]) {
    const node = { type, onTap: [navigate] };
    same(withTapSteps(node, []), { type, onTap: [] });
    same(withTapSteps({ type, onTap: { do: [navigate] } }, []), { type, onTap: [] });
  }
  assert.equal("onTap" in (withTapSteps({ type: "button", onTap: [navigate] }, []) as JsonObject), false);
  assert.equal("onTap" in (withTapSteps({ type: "myCard", onTap: [navigate] }, []) as JsonObject), false);
});

function* nodes(value: Json): Generator<JsonObject & { type: string }> {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodes(item);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (isNode(value)) yield value;
  for (const [key, child] of Object.entries(value)) if (key !== "props" && !key.startsWith("on")) yield* nodes(child);
}

test("menu を持つ button・icon は、中身・タップ・見た目を変えても、スキーマに通る（menu は button・icon だけに書ける）", () => {
  const menu = [{ label: "新しい順", icon: "clock", onTap: { type: "setState", path: "sort", value: "新しい順" } }];
  const button: JsonObject & { type: string } = { type: "button", props: { title: "並べ替え" }, menu };
  const icon: JsonObject & { type: string } = { type: "icon", props: { name: "more", alt: "その他" }, menu };
  // 手で書いた形は通る（tools/editor/samples/catalog/catalog-button.json にも同じ形がある）。
  ok(button);
  ok(icon);
  const changes: Array<[string, ReturnType<typeof withContent>]> = [
    ["button → 空の箱", withContent(button, "empty")],
    ["button → 画像", withContent(button, "image")],
    ["button のタップを外す（文字にする）", withTap(button, false)],
    ["button を文字の見た目にする", withLook(button, "text")],
    ["icon → 空の箱", withContent(icon, "empty")],
    ["icon → 文字", withContent(icon, "text")],
    ["icon → 画像", withContent(icon, "image")],
  ];
  const invalid: string[] = [];
  for (const [name, change] of changes) {
    // できないとして null を返す直し方も許す。変えるなら、スキーマに通る形でだけ。
    if (change === null) continue;
    const problems = validate({ version: 1, body: change.node });
    if (problems.length > 0) invalid.push(`${name}: ${problems.map((p) => `${p.path} ${p.message}`).join(" / ")}`);
  }
  assert.deepEqual(invalid, []);
});

test("menu を持つ button・icon に「タップしたとき」の手順を足しても、スキーマに通る（項目のあるメニューの onTap は空に限る）", () => {
  const menu = [{ label: "新しい順", onTap: { type: "setState", path: "sort", value: "新しい順" } }];
  const targets: Array<JsonObject & { type: string }> = [
    { type: "button", props: { title: "並べ替え" }, menu },
    { type: "icon", props: { name: "more" }, menu },
  ];
  const invalid: string[] = [];
  for (const node of targets) {
    ok(node);
    const stepped = withTapSteps(node, [navigate]);
    // 手順を足せないとして null を返す直し方も許す。書くなら、スキーマに通る形でだけ。
    if (stepped === null) continue;
    const problems = validate({ version: 1, body: stepped });
    if (problems.length > 0) invalid.push(`${node.type}: ${problems.map((p) => `${p.path} ${p.message}`).join(" / ")}`);
  }
  assert.deepEqual(invalid, []);
});

test("消える値の知らせは運営の人の言葉で言う", () => {
  assert.equal(droppedWords(["onTap"]), "タップしたときの動き");
  assert.equal(droppedWords(["disabled", "title", "知らないキー"]), "押せなくする設定・見出し・知らないキー");
  assert.equal(droppedWords([]), "");
});
