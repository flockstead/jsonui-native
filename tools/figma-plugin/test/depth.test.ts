// 深い木の変換（convert.ts の入れ子の上限。#532）のテスト。深いドキュメントは scripts/check_expected.py の Python の検査が
// 再帰で止まるので、書き出したドキュメントを集めない（convert.test.ts の convert を使わない）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { convert } from "../src/convert.ts";
import type { FigmaNode } from "../src/figma-tree.ts";

const frame = (name: string, extra: Partial<FigmaNode> = {}): FigmaNode => ({ type: "FRAME", name, width: 100, height: 100, ...extra });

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

/** 枠を depth 段入れ子にした木（いちばん内側は leaf）。再帰しない。 */
function nested(depth: number, leaf: FigmaNode = text("底")): FigmaNode {
  let node = leaf;
  for (let i = 0; i < depth; i++) {
    node = frame("f", { layoutMode: "VERTICAL", layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", children: [node] });
  }
  return node;
}

/** JSON の入れ子の深さ（オブジェクト・配列を 1 段と数える。コアの JSON の読み方と同じ）。再帰しない。 */
function jsonDepth(value: unknown): number {
  let max = 0;
  const stack: [unknown, number][] = [[value, 1]];
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    const [item, depth] = entry;
    if (typeof item !== "object" || item === null) continue;
    max = Math.max(max, depth);
    for (const child of Object.values(item)) stack.push([child, depth + 1]);
  }
  return max;
}

test("ライブラリが読めない深さ（JSON の入れ子 512 段を超える。仕様 5.5 節）のドキュメントを、黙って書き出さない", () => {
  // 枠 n 段 + 文字: ドキュメント → body（枠）→（children → 枠）× (n - 1) → children → 文字 → props で 2n + 3 段。
  // 枠 n 段 + props の無い stack: 2n + 2 段。511 段・512 段（上限ちょうど）は読めるので、そのまま書く。
  const empty = frame("底", { layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" });
  for (const [tree, depth] of [[nested(254), 511], [nested(255, empty), 512]] as const) {
    const fits = convert(tree, { screen: false });
    assert.equal(jsonDepth(fits.document), depth);
    assert.deepEqual(fits.warnings, []);
  }
  // 枠 255 段 + 文字は 513 段になり、ライブラリは JSON ごと読めない（パースの失敗）。読める深さに収めて 1 回だけ警告する。
  // 文字は props が上限を超えるので落ち、いちばん内側の枠は子の無い column（props も無い）になる: 2 × 255 段。
  const over = convert(nested(255), { screen: false });
  assert.equal(jsonDepth(over.document), 510);
  assert.equal(over.warnings.length, 1);
  assert.match(over.warnings[0]?.message ?? "", /512/);
});

test("とても深い木でも落ちず（再帰でスタックを使い切らない）、読める深さに収めて 1 回だけ警告する", () => {
  for (const depth of [300, 100000]) {
    const result = convert(nested(depth));
    assert.ok(jsonDepth(result.document) <= 512, `${depth} 段: JSON の深さ ${jsonDepth(result.document)}`);
    assert.equal(result.warnings.length, 1, `${depth} 段`);
  }
});
