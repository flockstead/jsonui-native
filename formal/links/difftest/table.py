"""模型の入力と出力を、共有のテスト表 schema/samples/app/links-model-random.json の形にする（links.json と同じ形）。

使い方: python3 difftest/table.py in.json out.txt > 表
"""
import json
import sys

DESCRIPTION = (
    "Lean の模型（formal/links）が決めた URL の対応表の表（links.json と同じ形）。"
    "対応のパターンに値を入れた URL に、スキーム（https・大文字・独自のスキーム・パスだけ）、続く / と末尾の /、"
    "パーセントエンコード（%2F・壊れた %・UTF-8 として読めない並び）、クエリ（同じ名前・+・名前の無い組）、# からの部分、"
    "大文字小文字の違いを混ぜ、最初に当たる対応・canOpen が断ったときに次を見ないこと・取った値と params の置き換えを比べる。"
)

inp = json.load(open(sys.argv[1]))["cases"]
outs = [json.loads(line) for line in open(sys.argv[2], encoding="utf-8")]
assert len(inp) == len(outs)
rows = []
for i, (c, o) in enumerate(zip(inp, outs)):
    matches = []
    for u, e in zip(c["urls"], o):
        m = {"url": u, "expect": e}
        if "canOpen" in c:
            m["canOpen"] = c["canOpen"]
        matches.append(m)
    rows.append({"name": f"model random {i}", "links": c["links"], "issues": [], "matches": matches})
body = ",\n".join("  " + json.dumps(r, ensure_ascii=False, separators=(", ", ": ")) for r in rows)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + body + "\n ]\n}")
