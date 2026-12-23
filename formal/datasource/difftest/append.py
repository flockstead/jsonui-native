"""模型（jsonui-data-model append）の出力を、schema/samples/stream/append.json と同じ形の表に整える。

使い方: python3 difftest/append.py <模型の出力> > <表>
1 行に 1 件で書き、見えない文字は \\u で書く（table.py と同じ）。
"""
import json
import sys

from table import dumps


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = sys.stdout
    out.write("{\n")
    desc = ("Lean の模型（formal/datasource の streamAppend）が決めた mode が append の足し方の期待値（形は append.json と同じ）。"
            "今の値・届いた値・limit は模型の実行ファイルがでたらめに作った。文字列には結合文字・異体字セレクタ・ZWJ・肌の色と、"
            "それぞれの範囲のすぐ外のコードポイントを多めに混ぜる")
    out.write(f"  \"description\": {json.dumps(desc, ensure_ascii=False)},\n")
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        out.write(f"    {dumps({k: case[k] for k in ['name', 'current', 'incoming', 'limit', 'expected', 'problem']})}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
