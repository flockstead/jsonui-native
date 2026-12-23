// 箱の木から画面ドキュメントへのまとめ（convert.ts）。写し方はエディタの取り込みと同じで、検査と数を添えるだけ。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../../editor/src/html-import.ts";
import { MAX_SNAPSHOT_DEPTH } from "../../editor/src/html-snapshot-message.ts";
import type { Json } from "../../editor/src/json.ts";
import { checkScreens, countNodes, importSnapshot, parseSnapshotJson } from "../src/convert.ts";

const samples = join(import.meta.dirname, "..", "..", "editor", "test", "html");
const snapshots = readdirSync(samples).filter((f) => f.endsWith(".snapshot.json")).sort();

test("エディタの見本の箱の木は、エディタの取り込みと同じ画面になり、スキーマに合う", () => {
  assert.ok(snapshots.length >= 5);
  for (const file of snapshots) {
    const json = readFileSync(join(samples, file), "utf8");
    const parsed = parseSnapshotJson(json);
    assert.ok(parsed.ok, file);
    const outcome = importSnapshot(parsed.value);
    const editor = htmlToDocument(JSON.parse(json) as SnapshotBox);
    assert.deepEqual(outcome.document, editor.document, file);
    assert.deepEqual(outcome.warnings, editor.warnings, file);
    assert.deepEqual(outcome.schemaProblems, [], file);
    assert.deepEqual(outcome.checkIssues, [], file);
    assert.ok(outcome.stats.boxes > 1, file);
    assert.ok((outcome.stats.nodes.scroll ?? 0) >= 1, file);
  }
});

test("書体の名前と baseUrl はエディタの取り込みへそのまま渡す", () => {
  const box: SnapshotBox = {
    tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 390, height: 200, viewportWidth: 390, viewportHeight: 800, style: {},
    children: [
      { tag: "p", name: "p", kind: "text", text: "セール開催中", x: 0, y: 0, width: 390, height: 20, style: { "font-size": "16px", "font-family": "\"Brand Sans\", sans-serif" }, children: [] },
      { tag: "img", name: "img", kind: "element", src: "/hero.png", x: 0, y: 40, width: 390, height: 100, style: {}, children: [] },
    ],
  };
  const text = JSON.stringify(importSnapshot(box, { baseUrl: "https://shop.example/lp/", fonts: ["Brand Sans"] }).document);
  assert.match(text, /@font\/Brand Sans/);
  assert.match(text, /https:\/\/shop\.example\/hero\.png/);
  assert.doesNotMatch(JSON.stringify(importSnapshot(box).document), /@font\//);
});

test("読み込みの途中のメモは結果に残す", () => {
  const box: SnapshotBox = { tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [] };
  assert.deepEqual(importSnapshot(box, { notes: ["画像の読み込みを 5 秒で打ち切った"] }).notes, ["画像の読み込みを 5 秒で打ち切った"]);
});

test("使えない箱の木は理由つきで断る", () => {
  const cases: [string, RegExp][] = [
    ["", /JSON/],
    ["{", /JSON/],
    ["null", /body/],
    ["[]", /./],
    ["{\"tag\":\"body\"}", /./],
    ["x".repeat(10), /JSON/],
  ];
  for (const [json, reason] of cases) {
    const parsed = parseSnapshotJson(json);
    assert.ok(!parsed.ok, json.slice(0, 20));
    assert.match(parsed.error, reason);
  }
});

test("入れ子の深さは上限ちょうどまで受け、上限を超えたら断る", () => {
  const nest = (depth: number): SnapshotBox => {
    let box: SnapshotBox = { tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 10, height: 10, style: {}, children: [] };
    for (let i = 1; i < depth; i++) box = { tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 10, height: 10, style: {}, children: [box] };
    return { ...box, tag: "body", name: "body" };
  };
  assert.ok(parseSnapshotJson(JSON.stringify(nest(MAX_SNAPSHOT_DEPTH - 1))).ok);
  assert.ok(parseSnapshotJson(JSON.stringify(nest(MAX_SNAPSHOT_DEPTH))).ok);
  assert.equal(parseSnapshotJson(JSON.stringify(nest(MAX_SNAPSHOT_DEPTH + 1))).ok, false);
});

test("部品の数は body と children の下だけを数え、アクションの type は数えない", () => {
  const document: Json = {
    version: 1,
    body: {
      type: "scroll",
      children: [
        { type: "text", props: { text: "日本語のみ😀" }, onTap: [{ type: "open", url: "https://example.com" }] },
        { type: "column", children: [{ type: "image" }, { type: "text", props: { text: "が" } }] },
        { type: "textField", props: { keyboard: { type: "email" } } },
      ],
    },
  };
  assert.deepEqual(countNodes(document), { column: 1, image: 1, scroll: 1, text: 2, textField: 1 });
  assert.deepEqual(countNodes({ version: 1, body: null }), {});
});

test("checkScreens: 画面ごとのスキーマの問題と、組で見る公開の前の検査を返す", () => {
  const home: Json = { version: 1, body: { type: "column", children: [{ type: "text", props: { text: "クーポン: ${state.coupon}" } }, { type: "button", props: { title: "詳しく見る😀" }, onTap: { type: "navigate", route: "detail" } }] } };
  const broken: Json = { version: 1, body: { type: "column", children: "x" } };
  const both = checkScreens({ home, broken }, null, { checkRoutes: true });
  assert.deepEqual(Object.keys(both.schemaProblems), ["broken"]);
  assert.deepEqual(both.checkIssues.map((i) => [i.screen, i.kind]).sort(), [["home", "route"], ["home", "state"]]);
  // 一部の画面だけなら、組に無い画面への遷移は見ない。
  assert.deepEqual(checkScreens({ home }, null, { checkRoutes: false }).checkIssues.map((i) => i.kind), ["state"]);
  // 行き先の画面があれば遷移は報告しない。
  const detail: Json = { version: 1, body: { type: "text", props: { text: "か\u3099" } } };
  assert.deepEqual(checkScreens({ home, detail }, null, { checkRoutes: true }).checkIssues.map((i) => i.kind), ["state"]);
});

test("checkScreens: アプリの関数・部品・アクション・版を渡すと、知らせるものが変わる", () => {
  const home = { version: 1, body: { type: "column", children: [{ type: "promoCard", props: { title: "${price(3)}" } }, { type: "button", props: { title: "カート" }, onTap: { type: "openCart" } }] } } as unknown as Json;
  const kinds = (options: Parameters<typeof checkScreens>[2]): string[] => checkScreens({ home }, null, options).checkIssues.map((i) => i.kind).sort();
  const unknownAll = kinds({ checkRoutes: false });
  assert.ok(unknownAll.length >= 3, unknownAll.join(","));
  assert.deepEqual(kinds({ checkRoutes: false, functions: ["price"], components: ["promoCard"], actions: ["openCart"] }), []);
  const r = checkScreens({ home }, null, { checkRoutes: false, functions: ["price"], components: ["promoCard"], actions: ["openCart"] });
  assert.deepEqual(r.optionErrors, []);
  assert.equal(r.libraries.home?.version, "0.1.0");
  assert.deepEqual(Object.keys(r.libraries.home ?? {}), ["version", "decidedBy"], "decidedBy は版を決めた能力（#1389）");
});

test("checkScreens: 読めない版・能力宣言・データの契約は optionErrors に出し、検査は続ける", () => {
  const home = { version: 1, body: { type: "text", props: { text: "x" } } } as unknown as Json;
  const r = checkScreens({ home }, null, { checkRoutes: false, library: "next", capabilities: { library: 3 } as unknown as Json, data: [] as unknown as Json });
  assert.deepEqual([...new Set(r.optionErrors.map((e) => e.option))].sort(), ["capabilities", "data", "library"]);
  assert.ok(!r.checkIssues.some((i) => i.kind === "library"));
});

test("checkScreens: 見本の部品カタログをデータの契約と一緒に回すと何も出ない（check-screens と同じ）", () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  const read = (...p: string[]): Json => JSON.parse(readFileSync(join(root, ...p), "utf8")) as Json;
  const dir = join(root, "tools", "editor", "samples", "catalog");
  const screens = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f.slice(0, -5), read("tools", "editor", "samples", "catalog", f)]));
  const r = checkScreens(screens, read("tools", "editor", "samples", "catalog.app.json"), { checkRoutes: true, data: read("examples", "shared", "data-contract.json") });
  assert.deepEqual(r.schemaProblems, {});
  assert.deepEqual(r.optionErrors, []);
  assert.deepEqual(r.checkIssues, []);
});

