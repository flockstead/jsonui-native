"""模型（jsonui-layout-model linear）の出力を schema/samples/layout/linear-model-random.json の形に整える。

使い方: .lake/build/bin/jsonui-layout-model linear <件数> <乱数の種> | python3 difftest/linear.py > ../../schema/samples/layout/linear-model-random.json
形は frames.json と同じ（両方のレイアウトのテストが frames.json と一緒に読む）。
"""
import json
import sys


def main() -> None:
    cases = json.load(sys.stdin)["cases"]
    desc = ("残りを分け合う並びの表（仕様 13 節）。形と比べ方は frames.json と同じ（320×480 の枠、id の付いたノードの外枠を root の左上から）。"
            "Lean の模型（formal/layout の Linear.lean）が期待値を決めた。固定の高さ（column）・幅（row）の並び c に、固定の長さの stack・"
            "主軸が fill の stack・spacer をでたらめに並べ、padding・spacing・alignment を変える。分け合う長さが整数になる場面だけを選ぶ"
            "（割り切れないときの 1 未満の丸めは決めない。Android は px の整数に丸め、差を前の子から 1 ずつ合わせる）。"
            "交わる向きの center のずれも整数になるようにしてある")
    w = sys.stdout
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    w.write('  "width": 320,\n  "height": 480,\n')
    w.write('  "cases": [\n')
    for i, c in enumerate(cases):
        w.write(f"    {json.dumps(c, ensure_ascii=False)}{',' if i + 1 < len(cases) else ''}\n")
    w.write("  ]\n}\n")


if __name__ == "__main__":
    main()
