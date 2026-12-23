"""模型（jsonui-data-model scope）の出力を schema/samples/datascope/scope-model-random.json の形に整える。

使い方: .lake/build/bin/jsonui-data-model scope <件数> <乱数の種> | python3 difftest/scope.py > ../../schema/samples/datascope/scope-model-random.json
形は scope.json と同じ（両実装のテストが scope.json と一緒に読む）。名前の番号と綴りは Main.lean の scopeNf と同じ順。
"""
import json
import sys

NAMES = ["K", "K", "é", "é", "が", "が", "ｋ", "k", "❤", "❤️", "cart", "Cart"]
OWNERS = ["root.children.0", "a.template/6b-3a-31", "商品❤️", "内"]


def read(owner: int, name: int) -> bool:
    # まだ読んでいない名前も混ぜる（値は null のまま、外側の同じ名前を隠す）。
    return (owner + name) % 4 != 0


def source(value: str) -> dict:
    return {"status": "success", "value": value, "error": None}


def main() -> None:
    cases = []
    for i, c in enumerate(json.load(sys.stdin)["cases"]):
        screen = {NAMES[n]: source(f"画面:{NAMES[n]}") for n in c["screen"]}
        layers = []
        for layer in c["layers"]:
            o = layer["owner"]
            values = {NAMES[n]: source(f"{OWNERS[o]}:{NAMES[n]}") for n in layer["names"] if read(o, n)}
            layers.append({"owner": OWNERS[o], "names": [NAMES[n] for n in layer["names"]], "values": values})
        expressions = []
        lookups = []
        for entry in c["names"]:
            n = entry["name"]
            name = NAMES[n]
            code = entry["value"]
            if code is None:
                expected = None
            elif code >= 9900:
                expected = f"画面:{name}"
            else:
                o = code // 100
                expected = f"{OWNERS[o]}:{name}" if read(o, n) else None
            expressions.append({"expr": f"${{data['{name}'].value}}", "expected": expected})
            t = entry["target"]
            if t == "screen":
                lookups.append({"name": name, "owner": None, "path": ["data", name]})
            elif t == "hidden":
                lookups.append({"name": name, "hidden": True})
            else:
                lookups.append({"name": name, "owner": OWNERS[t], "path": ["nodeData", OWNERS[t], name]})
        cases.append({"name": f"model {i}: {len(layers)} layers", "screen": screen, "layers": layers,
                      "expressions": expressions, "lookups": lookups, "dataKeys": [NAMES[n] for n in c["dataKeys"]]})
    desc = ("ノードに書いた data の見える範囲の表（仕様 11.1 節）。形と読み方は scope.json と同じ。Lean の模型（formal/datasource の Scope.lean）が"
            "期待値を決めた。名前は K・KELVIN SIGN・é（NFC・NFD）・が（NFC・NFD）・全角ｋ・k・❤・❤️・cart・Cart から選び（1 つの段・画面の中では"
            "互いに正規等価でない）、段を 0〜3 つ重ね、まだ読んでいない名前も混ぜる。expressions は 12 の名前すべてを data['名前'].value で引き、"
            "lookups は 12 の名前すべての持ち主を引く")
    w = sys.stdout
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    w.write('  "cases": [\n')
    for i, c in enumerate(cases):
        w.write(f"    {json.dumps(c, ensure_ascii=False)}{',' if i + 1 < len(cases) else ''}\n")
    w.write("  ]\n}\n")


if __name__ == "__main__":
    main()
