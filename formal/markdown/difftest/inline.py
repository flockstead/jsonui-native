#!/usr/bin/env python3
"""模型の文の中の出力（1 行に 1 件）を共有のテスト表（components/text-format.json と同じ形）にする。
argv: <出力> <表>"""
import json, sys

cases = [json.loads(line) for line in open(sys.argv[1], encoding="utf-8")]
with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump({"description": "text の format: markdown（文の中の記法と、${} で埋め込んだ値の印。仕様 13.6 節・13.7 節の「文の中」）の、"
               "Lean の模型（formal/markdown の Inline.lean）が期待値を決めた表。形は text-format.json と同じ（state の値を入れて描く props にしてから読む）。"
               "作り直しは formal/markdown/difftest/run.sh。手で直さない。", "cases": cases},
              f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"wrote {len(cases)} rows")
