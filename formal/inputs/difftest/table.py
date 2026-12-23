#!/usr/bin/env python3
"""模型の出力（1 行に 1 件）を共有のテスト表にする。
argv: <出力> <表>"""
import json, sys

cases = []
for line in open(sys.argv[1], encoding="utf-8"):
    c = json.loads(line)
    if c.get("issues") == []:
        del c["issues"]
    cases.append(c)

with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump({"description": "textField の edit・accept・syncsDisplay と datePicker の date・pickDate・opening（仕様 13.1 節。形は values.json と同じ）の、"
               "Lean の模型（formal/inputs）が期待値を決めた表。作り直しは formal/inputs/difftest/run.sh。手で直さない。", "cases": cases},
              f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"wrote {len(cases)} rows")
