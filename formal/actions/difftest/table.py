"""模型の出力（行の配列）を、共有のテスト表 schema/samples/actions/run-model-random.json の形にする（1 行 1 件）。"""
import json
import sys

DESCRIPTION = (
    "Lean の模型（formal/actions）が決めたアクション列の実行の表（run.json と同じ形）。"
    "custom の名前が返事を決める（ok は handled、ng は failed、nh はハンドラに無い）。"
    "順に実行して失敗で止まること、finally、onSuccess・onFailure、call の入れ子の上限 32 段、"
    "アクションの数の上限 1000 個と、報告の場所を比べる。"
)

cases = json.load(open(sys.argv[1]))
rows = ",\n".join("  " + json.dumps(c, ensure_ascii=False, separators=(", ", ": ")) for c in cases)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + rows + "\n ]\n}")
