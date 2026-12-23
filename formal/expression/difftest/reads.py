"""描き直す範囲（仕様 2.2 節）の、式が読む state・data のすぐ下のキーの表を作る。

使い方:
  python3 difftest/reads.py gen <件数> <乱数の種> > in.json        # 埋め込みの文字列を作る（gen.py の式の作り方を使う）
  python3 difftest/reads.py table in.json out.txt > 表.json        # 模型（jsonui-model reads）の出力から表にする

表は schema/samples/screen/reads-model-random.json。形は state-reads.json の nodes・dataNodes と同じ
（text のノードを column に並べた画面と、場所 → 読むキーの並び（UTF-16 の順で重なりなし）か "all"）。
"""
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
from gen import ODD, Gen  # noqa: E402

PER_DOC = 6
DESCRIPTION = (
    "Lean の模型（formal/expression の Reads.lean）が決めた、式が読む state・data のすぐ下のキーの表"
    "（仕様 2.2 節「描き直す範囲」。読み方は state-reads.json の nodes・dataNodes と同じ）。"
    "text の props.text に、式の差分テスト（model-random.json）と同じ作り方の埋め込みを入れる。"
    "構文エラー・長すぎる・深すぎる式は読まない。"
)

EXTRA = ["a${", "${'}'", "x${state.n", "$${${state.n}", "${state.n}${", "${}", "${state}", "${data}",
         "${state[state.k]}", "${data['feed']}", "${state['a' + 'b']}", "${state[0]}"]


def gen(count, seed):
    g = Gen(random.Random(seed))
    r = g.r
    templates = ["${" + o + "}" for o in ODD] + EXTRA
    seen = set(templates)
    while len(templates) < count:
        k = r.random()
        if k < 0.65:
            t = "${" + g.expr(4) + "}"
        else:
            t = "".join(r.choice(["", "x", "合計 ", "$${", "}"]) + "${" + g.expr(3) + "}" for _ in range(r.randint(1, 3)))
        if t in seen:
            continue
        seen.add(t)
        templates.append(t)
    json.dump({"templates": templates}, sys.stdout, ensure_ascii=False)


def utf16_key(s):
    return s.encode("utf-16-be")


def table(inp, out):
    templates = json.load(open(inp))["templates"]
    results = [json.loads(line) for line in open(out)]
    assert len(templates) == len(results)
    nodes, data_nodes = [], []
    for start in range(0, len(templates), PER_DOC):
        chunk = list(zip(templates[start:start + PER_DOC], results[start:start + PER_DOC]))
        children = [{"type": "text", "props": {"text": t}} for t, _ in chunk]
        doc = {"version": 1, "body": {"type": "column", "children": children}}
        for root, rows in (("state", nodes), ("data", data_nodes)):
            expect = {}
            for i, (_, res) in enumerate(chunk):
                v = res[root]
                if v == "all":
                    expect[f"body.children.{i}"] = "all"
                elif v:
                    expect[f"body.children.{i}"] = sorted(set(v), key=utf16_key)
            rows.append({"name": f"model reads {start // PER_DOC}", "document": doc, "expect": expect})
    print(json.dumps({"description": DESCRIPTION, "nodes": nodes, "dataNodes": data_nodes}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    if sys.argv[1] == "gen":
        gen(int(sys.argv[2]), int(sys.argv[3]))
    else:
        table(sys.argv[2], sys.argv[3])
