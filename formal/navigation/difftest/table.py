"""模型の出力（行の配列）を、共有のテスト表 schema/samples/navigation-stack/model-random.json の形にする（1 行 1 件）。"""
import json
import sys

DESCRIPTION = (
    "Lean の模型（formal/navigation）が決めた画面の履歴の表（stack.json・results.json と同じ形）。"
    "push・modal・sheet・root・知らない presentation の navigate、back（結果つきも）、close、dismiss、popTo、"
    "onResult 付きの open（from も）、結果の受け取り、保存からの読み戻しをでたらめに当て、並び・左上のボタン・シートごとの並び・"
    "受け取っていない結果・結果を待つ画面・読み戻しで失った画面を比べる。上限の 100 枚まで積む行もある（count と top だけ比べる）。"
)

cases = json.load(open(sys.argv[1]))
rows = ",\n".join("  " + json.dumps(c, ensure_ascii=False, separators=(", ", ": ")) for c in cases)
print('{\n "description": ' + json.dumps(DESCRIPTION, ensure_ascii=False) + ',\n "cases": [\n' + rows + "\n ]\n}")
