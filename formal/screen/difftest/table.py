#!/usr/bin/env python3
"""模型の実行ファイルが出した cases を、screen/load.json と同じ形の表にする（標準入力 → 標準出力）。"""
import json
import sys

cases = json.loads(sys.stdin.read())
table = {
    "description": (
        "画面のドキュメントの取得の状態の移り変わり（JsonUIScreenLoadState）を、Lean の模型（formal/screen）が"
        "でたらめな出来事の列で決めた表。形は load.json と同じ。遅れて終わった古い取得の succeeded・failed"
        "（今の取得でない番号）を多めに混ぜる。cache は writeCache を出た順に当てたあとのキャッシュの中身"
        "（模型の証明では、最後に書くのはいつも一番新しく始めた取得の結果）。作り直しは formal/screen/difftest/run.sh。"
    ),
    "cases": cases,
}
# 1 件 1 行（表が大きくなりすぎないように）
sys.stdout.write("{\n \"description\": " + json.dumps(table["description"], ensure_ascii=False) + ",\n \"cases\": [\n")
sys.stdout.write(",\n".join("  " + json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cases))
sys.stdout.write("\n ]\n}\n")
