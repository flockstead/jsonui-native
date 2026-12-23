"""模型（jsonui-layout-model sizing）の出力を schema/samples/layout/sizing.json の形に整える。

使い方: .lake/build/bin/jsonui-layout-model sizing | python3 difftest/sizing.py > ../../schema/samples/layout/sizing.json
"""
import json
import sys


def main() -> None:
    cases = json.load(sys.stdin)["cases"]
    w = sys.stdout
    desc = ("column / row の中で子の大きさをどう決めるかの判定（仕様 13 節。コアの JsonUIMainAxisSizing）。"
            "Lean の模型（formal/layout の Sizing.lean）が、部品の種類・width・height・aspectRatio・並べる向き（axis）・"
            "親の主軸に上限が無いか（mainUnbounded）・空の並びの empty の主軸が fill か（emptyFills）の全部の組み合わせで期待値を決めた。"
            "stretches は残りを分け合うか、hugsCrossAxis は交わる向きの scroll が中身の大きさを取るか、followsCrossAxis は交わる向きをほかの子に合わせるか")
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    w.write('  "cases": [\n')
    for i, c in enumerate(cases):
        w.write(f"    {json.dumps(c, ensure_ascii=False)}{',' if i + 1 < len(cases) else ''}\n")
    w.write("  ]\n}\n")


if __name__ == "__main__":
    main()
