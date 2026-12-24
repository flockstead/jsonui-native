import { test } from "node:test";
import assert from "node:assert/strict";

import { hasScripts, MAX_CHOICES, MAX_RUNS, scriptPlan, MAX_SNAPSHOT_BOXES, MAX_SNAPSHOT_CHARS, MAX_SNAPSHOT_DEPTH, parseSnapshotMessage, SNAPSHOT_MESSAGE_TYPE, snapshotScript } from "../src/html-snapshot-message.ts";

const NONCE = "n-1";
const box = (children: unknown[] = [], extra: Record<string, unknown> = {}) => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 10, height: 10, style: {}, children, ...extra });
const message = (value: unknown, extra: Record<string, unknown> = {}) => ({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: JSON.stringify(value), ...extra });

test("scriptPlan: 既定は JS あり。初めては確かめ、選んだらそのとおり、スクリプトが無ければ JS 無し", () => {
  const page = "<p>あ</p><script>1</script>";
  assert.equal(scriptPlan(page, undefined, false), "ask");
  assert.equal(scriptPlan(page, undefined, true), "scripts");
  assert.equal(scriptPlan(page, true, false), "scripts");
  assert.equal(scriptPlan(page, false, true), "static");
  assert.equal(scriptPlan(page, false, false), "static");
  for (const choice of [undefined, true, false]) {
    for (const acknowledged of [true, false]) assert.equal(scriptPlan("<p>あ</p><noscript>い</noscript>", choice, acknowledged), "static");
  }
  assert.equal(scriptPlan("", undefined, false), "static");
});

test("hasScripts: script 要素があるか（大文字小文字は問わない・似た名前は数えない）", () => {
  assert.equal(hasScripts("<p>あ</p>"), false);
  assert.equal(hasScripts(""), false);
  assert.equal(hasScripts("<SCRIPT src=a.js></SCRIPT>"), true);
  assert.equal(hasScripts('<script type="module">1</script>'), true);
  assert.equal(hasScripts("<scripts>"), false);
  assert.equal(hasScripts("<noscript>あ</noscript>"), false);
});

test("parseSnapshotMessage: 印・合言葉が違う message は null（無視する）", () => {
  assert.equal(parseSnapshotMessage(null, NONCE), null);
  assert.equal(parseSnapshotMessage("x", NONCE), null);
  assert.equal(parseSnapshotMessage([message(box())], NONCE), null);
  assert.equal(parseSnapshotMessage({ ...message(box()), type: "other" }, NONCE), null);
  assert.equal(parseSnapshotMessage({ ...message(box()), nonce: "n-2" }, NONCE), null);
});

test("parseSnapshotMessage: 中で読めなかった・届かなかった・JSON でないは理由つきで捨てる", () => {
  assert.deepEqual(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, error: "TypeError: x" }, NONCE), { kind: "rejected", reason: "ページの中で読めなかった: TypeError: x" });
  assert.equal(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE }, NONCE)?.kind, "rejected");
  assert.equal(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: { tag: "div" } }, NONCE)?.kind, "rejected");
  assert.equal(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: "{" }, NONCE)?.kind, "rejected");
  assert.deepEqual(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: "null" }, NONCE), { kind: "rejected", reason: "ページに body が無い" });
});

test("parseSnapshotMessage: 文字数の上限は cap まで受け、cap+1 で捨てる", () => {
  const base = JSON.stringify(box([], { text: "" }));
  const pad = (n: number) => base.replace('"text":""', `"text":"${"あ".repeat(n)}"`);
  const atCap = pad(MAX_SNAPSHOT_CHARS - base.length);
  assert.equal(atCap.length, MAX_SNAPSHOT_CHARS);
  assert.equal(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: atCap }, NONCE)?.kind, "box");
  assert.equal(parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: NONCE, json: `${atCap} ` }, NONCE)?.kind, "rejected");
});

test("parseSnapshotMessage: 深さの上限は cap まで受け、cap+1 で捨てる", () => {
  const nest = (depth: number) => {
    let node = box();
    for (let i = 1; i < depth; i++) node = box([node]);
    return node;
  };
  assert.equal(parseSnapshotMessage(message(nest(MAX_SNAPSHOT_DEPTH - 1)), NONCE)?.kind, "box");
  assert.equal(parseSnapshotMessage(message(nest(MAX_SNAPSHOT_DEPTH)), NONCE)?.kind, "box");
  assert.deepEqual(parseSnapshotMessage(message(nest(MAX_SNAPSHOT_DEPTH + 1)), NONCE), { kind: "rejected", reason: `入れ子が深すぎる（${MAX_SNAPSHOT_DEPTH} 段まで）` });
});

test("parseSnapshotMessage: 箱の数の上限は cap まで受け、cap+1 で捨てる（根を含めて数える）", () => {
  const wide = (count: number) => box(Array.from({ length: count - 1 }, () => box()));
  assert.equal(parseSnapshotMessage(message(wide(MAX_SNAPSHOT_BOXES)), NONCE)?.kind, "box");
  assert.equal(parseSnapshotMessage(message(wide(MAX_SNAPSHOT_BOXES + 1)), NONCE)?.kind, "rejected");
});

test("parseSnapshotMessage: 形の違う箱は捨てる", () => {
  const bad: Array<[string, unknown]> = [
    ["tag が数", box([], { tag: 1 })],
    ["kind が知らない値", box([], { kind: "comment" })],
    ["幅が文字", box([], { width: "10" })],
    ["幅が無限（JSON では null）", box([], { width: null })],
    ["style が配列", box([], { style: [] })],
    ["children が無い", { ...box(), children: undefined }],
    ["子が文字", box(["x"])],
    ["runs の text が無い", box([], { runs: [{ color: "red" }] })],
  ];
  for (const [label, value] of bad) assert.equal(parseSnapshotMessage(message(value), NONCE)?.kind, "rejected", label);
});

test("parseSnapshotMessage: 知っている項目だけを写し、知らない style・項目・型の違う任意の項目は落とす", () => {
  const value = box(
    [
      {
        tag: "p",
        name: "p",
        kind: "text",
        x: 1,
        y: 2,
        width: 3,
        height: 4,
        style: { color: "red", "font-size": "12px", behavior: "url(x)", display: 1 },
        children: [],
        text: "が❤️",
        runs: [{ text: "が", color: "blue", onclick: "x" }],
        mixed: true,
        inlineLinks: 1,
        href: "https://example.com/",
        extra: "x",
        details: "half",
        field: { type: "text", n: 1 },
      },
    ],
    { viewportWidth: 390, viewportHeight: 800, src: 5 },
  );
  const parsed = parseSnapshotMessage(message(value), NONCE);
  assert.equal(parsed?.kind, "box");
  if (parsed?.kind !== "box") return;
  assert.equal(parsed.box.viewportWidth, 390);
  assert.equal("src" in parsed.box, false);
  assert.deepEqual(parsed.box.children[0], {
    tag: "p",
    name: "p",
    kind: "text",
    x: 1,
    y: 2,
    width: 3,
    height: 4,
    style: { color: "red", "font-size": "12px" },
    children: [],
    text: "が❤️",
    href: "https://example.com/",
    mixed: true,
    inlineLinks: 1,
    field: { type: "text" },
    runs: [{ text: "が", color: "blue" }],
  });
});

test("snapshotScript: 印・合言葉・待つ時間を埋め込み、関数の中の </script を枠の外へ出さない", () => {
  function snapshotLike(): string {
    return "</script><p>";
  }
  const source = snapshotScript(snapshotLike, () => () => [], "合言葉", 3000.4, -5);
  assert.ok(source.includes(JSON.stringify(SNAPSHOT_MESSAGE_TYPE)));
  assert.ok(source.includes('"合言葉"'));
  assert.ok(source.includes("wait(3000)"));
  assert.ok(source.includes("wait(0)"));
  assert.equal(/<\/script/i.test(source), false);
  // 埋め込んだ関数は JS として同じ意味（"<\/script>" は "</script>"）。
  assert.ok(source.includes('"<\\/script><p>"'));
});

test("parseSnapshotMessage: 文字の部分（runs）の数は cap まで受け、cap+1 で捨てる", () => {
  const runs = (n: number) => Array.from({ length: n }, () => ({ text: "あ" }));
  assert.equal(parseSnapshotMessage(message(box([], { runs: runs(MAX_RUNS) })), NONCE)?.kind, "box");
  assert.equal(parseSnapshotMessage(message(box([], { runs: runs(MAX_RUNS + 1) })), NONCE)?.kind, "rejected");
});

test("parseSnapshotMessage: タブ・板の番号は 0〜999 の整数と真偽だけ受け、ほかは落とす（#786）", () => {
  const read = (extra: Record<string, unknown>) => {
    const got = parseSnapshotMessage(message(box([box([], extra)])), NONCE);
    assert.equal(got?.kind, "box");
    return got?.kind === "box" ? got.box.children[0] : undefined;
  };
  assert.deepEqual(read({ tab: { group: 0, index: 999, selected: true } })?.tab, { group: 0, index: 999, selected: true });
  assert.deepEqual(read({ panel: { group: 999, index: 0 } })?.panel, { group: 999, index: 0 });
  for (const bad of [{ group: 1000, index: 0, selected: true }, { group: -1, index: 0, selected: true }, { group: 0.5, index: 0, selected: true }, { group: 0, index: "1", selected: true }, { group: 0, index: 1, selected: "true" }, { group: 0, index: 1 }, "tab", null]) {
    assert.equal(read({ tab: bad })?.tab, undefined, JSON.stringify(bad));
  }
  for (const bad of [{ group: 0, index: 1000 }, { group: Number.NaN, index: 0 }, { group: 0 }, [0, 1]]) assert.equal(read({ panel: bad })?.panel, undefined, JSON.stringify(bad));
});

test("parseSnapshotMessage: 締め切り・読んだ時刻は ±1e15 までの有限の数だけ受ける（#787）", () => {
  const read = (extra: Record<string, unknown>) => {
    const got = parseSnapshotMessage(message(box([], extra)), NONCE);
    return got?.kind === "box" ? got.box : undefined;
  };
  assert.equal(read({ deadline: 1e15, capturedAt: -1e15 })?.deadline, 1e15);
  assert.equal(read({ deadline: 1e15, capturedAt: -1e15 })?.capturedAt, -1e15);
  for (const bad of [1e15 + 1, -1e15 - 1, "1798729200000", null, true]) {
    assert.equal(read({ deadline: bad, capturedAt: bad })?.deadline, undefined, String(bad));
    assert.equal(read({ deadline: bad, capturedAt: bad })?.capturedAt, undefined, String(bad));
  }
});

// JS ありの取り込み（既定）は枠から届いた箱の木をこの検査で写すので、読み取りが残す項目を落とすと JS 無しの取り込みと形が変わる。
test("parseSnapshotMessage: 見本の読み取りの結果は、項目を 1 つも落とさずに写す", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(import.meta.dirname, "html");
  const files = readdirSync(dir).filter((f) => f.endsWith(".snapshot.json"));
  assert.ok(files.length >= 5);
  for (const file of files) {
    const raw = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const parsed = parseSnapshotMessage(message(raw), NONCE);
    assert.equal(parsed?.kind, "box", file);
    assert.deepEqual(parsed?.kind === "box" ? parsed.box : null, raw, file);
  }
});

test("parseSnapshotMessage: 文字の幅・アイコン・選択肢を写し、型の違う物は捨てる", () => {
  const icon = { src: "data:image/svg+xml,<svg/>", tint: "rgb(0, 0, 0)", width: 16, height: 12 };
  const choices = [{ value: "s", label: "Ｓ サイズ" }, { value: "❤️", label: "が" }];
  const parsed = parseSnapshotMessage(message(box([], { textWidth: 33.5, icon, choices })), NONCE);
  assert.deepEqual(parsed?.kind === "box" ? [parsed.box.textWidth, parsed.box.icon, parsed.box.choices] : null, [33.5, icon, choices]);
  const odd = parseSnapshotMessage(message(box([], { textWidth: "33", icon: { src: 1, tint: 2 } })), NONCE);
  assert.ok(odd?.kind === "box" && odd.box.textWidth === undefined && odd.box.icon === undefined);
  const partial = parseSnapshotMessage(message(box([], { textWidth: -1, icon: { src: "a.svg", width: "16", height: -1 } })), NONCE);
  assert.deepEqual(partial?.kind === "box" ? [partial.box.textWidth, partial.box.icon] : null, [undefined, { src: "a.svg" }]);
  assert.deepEqual(parseSnapshotMessage(message(box([], { choices: [{ value: 1, label: "a" }] })), NONCE)?.kind, "rejected");
  assert.deepEqual(parseSnapshotMessage(message(box([], { choices: [] })), NONCE), { kind: "box", box: box([], { choices: [] }) });
});

test("parseSnapshotMessage: 選択肢は上限ちょうどまで受け、超えたら断る", () => {
  const choices = (n: number) => Array.from({ length: n }, (_, i) => ({ value: String(i), label: `選択肢${i}` }));
  for (const n of [MAX_CHOICES - 1, MAX_CHOICES]) assert.equal(parseSnapshotMessage(message(box([], { choices: choices(n) })), NONCE)?.kind, "box", String(n));
  assert.equal(parseSnapshotMessage(message(box([], { choices: choices(MAX_CHOICES + 1) })), NONCE)?.kind, "rejected");
});

test("parseSnapshotMessage: CSS に書いた幅の決め方（written）は、知っている値だけを残す", () => {
  const read = (written: unknown) => {
    const got = parseSnapshotMessage(message(box([], { written })), NONCE);
    return got?.kind === "box" ? got.box.written : "捨てた";
  };
  assert.deepEqual(read({ width: "fixed", centerLimit: 600 }), { width: "fixed", centerLimit: 600 });
  assert.deepEqual(read({ width: "ratio" }), { width: "ratio" });
  assert.deepEqual(read({ width: "auto", centerLimit: 0 }), {});
  assert.deepEqual(read({ centerLimit: -1 }), {});
  assert.deepEqual(read({ centerLimit: "600" }), {});
  assert.deepEqual(read({ minColumn: 160, columnsAt: [{ width: 768, count: 3 }, { width: 900 }, { width: 1000, count: 0 }] }), { minColumn: 160, columnsAt: [{ width: 768, count: 3 }] });
  assert.deepEqual(read({ minColumn: 0.5, columnsAt: [{ count: 2 }] }), {});
  assert.equal(read("fixed"), undefined);
});
