#!/usr/bin/env python3
"""模型の出力（1 行に 1 件）を schema/samples/theme/ の表の形にする。
iOS と Android の期待値が同じ行は expect 1 つにまとめる。"""
import json, sys

cases = []
for line in open(sys.argv[1], encoding="utf-8"):
    c = json.loads(line)
    if c["expectIOS"] == c["expectAndroid"]:
        c["expect"] = c.pop("expectIOS")
        del c["expectAndroid"]
    cases.append(c)
json.dump({
    "description": "名前付きのスタイルと組み込みの既定を重ねる規則（仕様 15.1・15.2 節）の、Lean の模型（formal/styles）が期待値を決めた表。"
                   "作り直しは formal/styles/difftest/run.sh。手で直さない。",
    "cases": cases,
}, sys.stdout, ensure_ascii=False, indent=1)
print()
