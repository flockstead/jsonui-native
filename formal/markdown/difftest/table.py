#!/usr/bin/env python3
"""模型の出力（1 行に 1 件）を schema/samples/components/ の表の形にする。
文の中の記法（強調・リンク・コード・エスケープ）に使う記号を含む行は模型の外なので入れない。"""
import json, sys

INLINE = set("*_~`<[\\")
cases, skipped = [], 0
for line in open(sys.argv[1], encoding="utf-8"):
    c = json.loads(line)
    if any(ch in INLINE for t in c["inline"] for ch in t):
        skipped += 1
        continue
    cases.append({
        "name": f"markdown model: random {len(cases)}",
        "type": "markdown",
        "props": {"text": c["text"]},
        "expect": {"component": "markdown", "blocks": c["blocks"], "spacing": 12, "codeBackground": "#7676801F", "linkColor": "#007AFFFF"},
        "issues": [],
    })
json.dump({
    "description": "markdown の行をかたまりに分ける規則（仕様 13.7 節）の、Lean の模型（formal/markdown）が期待値を決めた表。形は markdown.json と同じ。"
                   "作り直しは formal/markdown/difftest/run.sh。手で直さない。",
    "cases": cases,
}, sys.stdout, ensure_ascii=False, indent=1)
print()
print(f"{len(cases)} rows ({skipped} skipped: inline marks)", file=sys.stderr)
