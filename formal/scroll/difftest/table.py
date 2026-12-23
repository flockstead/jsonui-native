"""模型（jsonui-scroll-model）の出力を、共有のテスト表の形に整える。

使い方:
  .lake/build/bin/jsonui-scroll-model spy <件数> <乱数の種> | python3 difftest/table.py spy > ../../schema/samples/layout/scroll-spy-model-random.json
  .lake/build/bin/jsonui-scroll-model end <件数> <乱数の種> | python3 difftest/table.py end > ../../schema/samples/lists/end-reached-model-random.json
形は scroll-spy.json・end-reached.json と同じ（両実装のテストが手の表と一緒に読む）。
"""
import json
import sys

SPY = ("縦の scroll の scrollState の section（仕様 13.8 節）。形と読み方は scroll-spy.json と同じ。Lean の模型（formal/scroll の Spy.lean）が"
       "期待値を決めた。子の数・id の有無と重なり・貼り付く子・遅延の並びで置かれている範囲・末尾・stickyInset を変え、どれかの子の上端が"
       "線の前後（線 + 0.5 の 1/4 pt 手前・ちょうど・先）に来るように送った。holds は行き先の hold・resolve で、時刻を上限（1.5 秒）の前後に置いた")
END = ("list・grid の onEndReached・onStartReached（仕様 14.1 節）。形と読み方は end-reached.json と同じ（thresholds は無い）。Lean の模型"
       "（formal/scroll の EndReached.lean）が期待値を決めた。閾値・端・項目の数を変え、描かれた（端・範囲の境目・範囲の外・数の外）・"
       "消えた（数を渡す・渡さない）・捨てられた・列が終わった、をでたらめに並べた")


def dump(desc: str, groups: list[tuple[str, list, list[str]]]) -> None:
    w = sys.stdout
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    for gi, (name, rows, keys) in enumerate(groups):
        w.write(f'  "{name}": [\n')
        for i, c in enumerate(rows):
            ordered = {k: c[k] for k in keys if k in c}
            w.write(f"    {json.dumps(ordered, ensure_ascii=False)}{',' if i + 1 < len(rows) else ''}\n")
        w.write("  ]" + ("," if gi + 1 < len(groups) else "") + "\n")
    w.write("}\n")


def main() -> None:
    kind = sys.argv[1]
    data = json.load(sys.stdin)
    if kind == "spy":
        dump(SPY, [
            ("cases", data["cases"], ["name", "ids", "sticky", "frames", "lazy", "atEnd", "inset", "expect"]),
            ("holds", data["holds"], ["name", "key", "ids", "sticky", "from", "now", "held", "steps"]),
        ])
    else:
        dump(END, [("cases", data["cases"], ["name", "edge", "threshold", "steps"])])


if __name__ == "__main__":
    main()
