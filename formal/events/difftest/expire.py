"""模型の締め切りのイベントの出力を、共有のテスト表 schema/samples/events/expire-model-random.json の形にする（decide だけ。1 行 1 件）。"""
import json
import sys

# 読めない expiresAt（模型の番号 → JSON の値）。どれも日時として読めない。
BAD = {0: "x", 1: "tomorrow", 2: True, 3: [1]}

DESCRIPTION = (
    "Lean の模型（formal/events の Expiry.lean）が決めた締め切りのイベントの判定の表。読み方は expire.json の decide と同じ。"
    "締め切りと env.now を 1700000000000 の前後の少ない値から選び、同じ値が続く・env.now が止まる・戻る・null、"
    "読めない expiresAt（\"x\"・\"tomorrow\"・true・[1]）を混ぜる。"
)


def value(v):
    if isinstance(v, dict) and "bad" in v:
        return BAD[v["bad"]]
    return v


cases = json.load(sys.stdin)["decide"]
for c in cases:
    for s in c["steps"]:
        s["expiresAt"] = value(s["expiresAt"])
rows = ",\n".join("  " + json.dumps(c, ensure_ascii=False, separators=(", ", ": ")) for c in cases)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "decide": [\n' + rows + "\n ]\n}")
