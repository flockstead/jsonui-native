"""模型の出力（行の配列）を、共有のテスト表 schema/samples/app/tabs-model-random.json の形にする（1 行 1 件）。"""
import json
import sys

DESCRIPTION = (
    "Lean の模型（formal/navigation）が決めたタブごとの画面の履歴の表（tabs.json と同じ形）。"
    "タブを選ぶ（範囲の外・選んでいるタブも）、navigate（root でタブの最初の画面へ・NFD の route・params の {}）、"
    "back・dismiss、backToStart をでたらめに当て、選んでいるタブとタブごとの履歴を比べる。"
)

cases = json.load(sys.stdin)
rows = ",\n".join("  " + json.dumps(c, ensure_ascii=False, separators=(", ", ": ")) for c in cases)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + rows + "\n ]\n}")
