#!/usr/bin/env python3
"""模型の picker の出力（1 行に 1 件）を 2 つの共有のテスト表にする。
argv: <出力> <options の読み方の表（components/inputs.json の形）> <選択の表（inputs/values.json の形）>"""
import json, sys


def fix(v):
    """JSON の -0 は Lean の Json で書けないので、目印の文字列を -0.0 に戻す。"""
    if v == "__NEGZERO__":
        return -0.0
    if isinstance(v, list):
        return [fix(x) for x in v]
    if isinstance(v, dict):
        return {k: fix(x) for k, x in v.items()}
    return v


parse, choose = [], []
for line in open(sys.argv[1], encoding="utf-8"):
    c = fix(json.loads(line))
    if "fn" in c:
        if c.get("issues") == []:
            del c["issues"]
        choose.append(c)
    else:
        parse.append(c)

note = "Lean の模型（formal/inputs の Picker.lean）が期待値を決めた表。作り直しは formal/inputs/difftest/run.sh。手で直さない。"
for path, desc, cases in [
    (sys.argv[2], "picker の options の読み方（仕様 13.1 節。形は inputs.json と同じ）の、" + note, parse),
    (sys.argv[3], "picker の selected・select（仕様 13.1 節。形は values.json と同じ）の、" + note, choose),
]:
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"description": desc, "cases": cases}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"wrote {len(cases)} rows to {path}")
