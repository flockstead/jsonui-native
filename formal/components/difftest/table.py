"""模型（jsonui-components-model）の出力を、schema/samples/parse/component-library.json と同じ形の表に整える。

使い方: python3 difftest/table.py <模型の出力> > <表>
差分が読みやすいように 1 行に 1 件で書く。
"""
import json
import sys


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = sys.stdout
    out.write("{\n")
    desc = ("Lean の模型（formal/components）が決めた部品の展開（仕様 1.6 節）の期待値。部品の表・束・画面の body は模型の実行ファイルが"
            "でたらめに作った（使う数を掛け算で増やす・深い入れ子の部品を 8〜9 段つなぐ・循環を多めに混ぜる）。形は component-library.json と同じで、"
            "library があれば束を読み、それを使って input をパースする。outline が 120 行を超える件は outlineLines（行の数）だけを比べる")
    out.write(f"  \"description\": {json.dumps(desc, ensure_ascii=False)},\n")
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        out.write(f"    {json.dumps(case, ensure_ascii=False, separators=(',', ':'))}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
