"""模型の出力を、共有のテスト表 schema/samples/components/list-keys-model-random.json の形（collections.json と同じ）にする。"""
import json
import sys

# 名前 → 項目（key のパスは id）。absent は id の無い項目、not-object はオブジェクトでない項目。
VALUES = {
    "s:a": {"id": "a"}, "s:b": {"id": "b"}, "s:ga-nfc": {"id": "が"}, "s:ga-nfd": {"id": "が"},
    "s:1": {"id": "1"}, "s:0": {"id": "0"}, "s:i:0": {"id": "i:0"}, "s:empty": {"id": ""},
    "s:heart": {"id": "❤️"}, "s:combining": {"id": "゙a"},
    "n:1": {"id": 1}, "n:0": {"id": 0}, "n:-0": {"id": -0.0}, "n:1.5": {"id": 1.5}, "n:10": {"id": 10},
    "x:absent": {"name": "a"}, "x:null": {"id": None}, "x:true": {"id": True}, "x:array": {"id": [1]},
    "x:object": {"id": {"x": 1}}, "x:not-object": "a",
}

DESCRIPTION = (
    "Lean の模型（formal/lists）が決めた list の項目のキーの表（collections.json と同じ読み方）。"
    "key のパスで引く値を、文字列（NFC と NFD・結合文字で始まるもの・\"1\"・\"i:0\"・空）・数値（1・0・-0・1.5・10）・"
    "引けない値（id の無い項目・null・bool・配列・オブジェクト・オブジェクトでない項目）から選ぶ。"
)

rows = []
for c in json.load(open(sys.argv[1])):
    props = {"items": [VALUES[n] for n in c["items"]]}
    if c["hasPath"]:
        props["key"] = "id"
    expect = {
        "component": "list", "axis": "vertical", "anchor": "top", "spacing": 0,
        "entries": [{"index": i, "key": k} for i, k in enumerate(c["keys"])],
    }
    rows.append({"name": c["name"], "type": "list", "props": props, "expect": expect, "issues": c["issues"]})

body = ",\n".join("  " + json.dumps(r, ensure_ascii=False, separators=(", ", ": ")) for r in rows)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + body + "\n ]\n}")
