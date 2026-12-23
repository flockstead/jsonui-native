#!/usr/bin/env python3
"""模型の出力（1 行に 1 件）を 2 つの共有のテスト表にする。
argv: <出力> <inputs の表> <swipe の表>"""
import json, sys

inputs, swipe = [], {"top": [], "current": [], "decide": []}
for line in open(sys.argv[1], encoding="utf-8"):
    c = json.loads(line)
    table = c.pop("table")
    if table == "inputs":
        if c.get("issues") == []:
            del c["issues"]
        inputs.append(c)
    else:
        swipe[table].append(c)

note = "Lean の模型（formal/pages）が期待値を決めた表。作り直しは formal/pages/difftest/run.sh。手で直さない。"
with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump({"description": "pager の page・settle（仕様 14.3 節。形は values.json と同じ）の、" + note, "cases": inputs},
              f, ensure_ascii=False, indent=1)
    f.write("\n")
with open(sys.argv[3], "w", encoding="utf-8") as f:
    json.dump({"description": "swipeCards の top・current・decide（仕様 14.4 節。形は deck.json と同じ）の、" + note, **swipe},
              f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"wrote {len(inputs)} pager rows and {sum(len(v) for v in swipe.values())} swipe rows")
