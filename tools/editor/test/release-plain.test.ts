import assert from "node:assert/strict";
import { test } from "node:test";
import { plainIssue } from "../src/release-plain.ts";

test("運営の人が直せる知らせは開発の言葉を使わない文にする", () => {
  assert.equal(plainIssue({ kind: "route", message: "行き先の画面 winter-sale が公開する画面の中に無い" }), "タップすると移る画面「winter-sale」がありません。行き先を変えるか、その画面を作ってください");
  assert.equal(plainIssue({ kind: "route", message: "タブの画面 cart が公開する画面の中に無い" }), "下のタブで開く画面「cart」がありません");
  assert.equal(plainIssue({ kind: "route", message: "リンクの画面 冬の特集 が公開する画面の中に無い" }), "リンクで開く画面「冬の特集」がありません");
  assert.equal(
    plainIssue({ kind: "theme", message: "色 #ffffff が後ろの地とほとんど同じで見えない（暗いテーマ）（明るさの比 1.02・色の差も小さい）。文字・アイコンの色か地の色を変える" }),
    "文字・アイコンの色が後ろの色とほとんど同じで、見えません（暗い見た目のとき）。どちらかの色を変えてください",
  );
  assert.match(plainIssue({ kind: "empty", message: "list の items が data.products を読むが、empty が無い（0 件のとき画面が空になる）" }) ?? "", /0 件/);
  assert.match(plainIssue({ kind: "a11y", message: "押せる button に読み上げの名前が無い" }) ?? "", /読み上げ/);
});

test("開発の知らせは null（開発する人に見てもらう所にまとめる）", () => {
  assert.equal(plainIssue({ kind: "state", message: "state.x を読んでいるが…" }), null);
  assert.equal(plainIssue({ kind: "route", message: "env.route.handle を読むが、この画面を開く所（2 か所）のどれも params に handle を渡さない（いつも null）" }), null);
  assert.equal(plainIssue({ kind: "theme", message: "@color/brand はテーマに無い" }), null);
});

test("文に開発の言葉を出さない", () => {
  const samples: Array<Pick<Parameters<typeof plainIssue>[0], "kind" | "message">> = [
    { kind: "route", message: "行き先の画面 a が公開する画面の中に無い" },
    { kind: "theme", message: "色 #000 が後ろの地とほとんど同じで見えない" },
    { kind: "empty", message: "x" },
    { kind: "a11y", message: "x" },
  ];
  for (const s of samples) assert.doesNotMatch(plainIssue(s) ?? "", /JSON|state|props|empty|accessibilityLabel|alt|navigate|items/);
});
