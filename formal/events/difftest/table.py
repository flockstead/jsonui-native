"""模型（jsonui-events-model）の出力を schema/samples/events/gate-model-random.json の形に整える。

使い方: .lake/build/bin/jsonui-events-model <件数> <乱数の種> | python3 difftest/table.py > ../../schema/samples/events/gate-model-random.json
形は gate.json と同じ（両実装のテストが gate.json と一緒に読む）。
"""
import json
import sys


def main() -> None:
    cases = json.load(sys.stdin)["cases"]
    desc = ("イベントの連打の扱いの表（仕様 10 節）。形と読み方は gate.json と同じ。Lean の模型（formal/events の Gate.lean）が期待値を決めた。"
            "concurrency（drop・replace）と debounceMs（無し・正・負）を変え、イベントが来た・予約した時刻になった（期限ちょうど・1 前・1 後）・"
            "実行が終わった（今の番号・古い番号・まだ無い番号・0）をでたらめに並べた")
    keys = ["name", "concurrency", "debounceMs", "events", "expect", "busy", "dropped"]
    w = sys.stdout
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    w.write('  "cases": [\n')
    for i, c in enumerate(cases):
        ordered = {k: c[k] for k in keys if k in c}
        w.write(f"    {json.dumps(ordered, ensure_ascii=False)}{',' if i + 1 < len(cases) else ''}\n")
    w.write("  ]\n}\n")


if __name__ == "__main__":
    main()
