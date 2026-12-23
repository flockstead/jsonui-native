"""模型の入力と出力を、共有のテスト表 schema/samples/actions/setstate-model-random.json の形にする（run.json と同じ形）。

使い方: python3 difftest/table.py in.json out.txt > 表
"""
import json
import sys

DESCRIPTION = (
    "Lean の模型（formal/state）が決めた setState の書き込みの表（run.json と同じ形）。"
    "正規等価なキー（NFC と NFD の「が」、K と KELVIN SIGN）にはその綴りのまま書き、読み出しは完全一致、"
    "null の下にはオブジェクトを作り、配列は範囲内の添字だけ置き換え、スカラーの下には書けないこと、"
    "区切りの上限 256、書いた後の深さの上限 512 段と、失敗で列が止まることを比べる。"
)

inp = json.load(open(sys.argv[1]))["cases"]
outs = [json.loads(line) for line in open(sys.argv[2], encoding="utf-8")]
assert len(inp) == len(outs)
rows = []
for i, (c, o) in enumerate(zip(inp, outs)):
    expect = {"outcome": "completed" if o["failedAt"] is None else "failed", "state": o["state"]}
    if o["failedAt"] is not None:
        expect["issues"] = [f"actionFailed@run.{o['failedAt']}"]
    rows.append({
        "name": f"model random {i}",
        "state": c["state"],
        "run": [{"type": "setState", "path": s["path"], "value": s["value"]} for s in c["run"]],
        "expect": expect,
    })
body = ",\n".join("  " + json.dumps(r, ensure_ascii=False, separators=(", ", ": ")) for r in rows)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + body + "\n ]\n}")
