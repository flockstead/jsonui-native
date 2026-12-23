"""模型（jsonui-layout-model）の出力を、schema/samples/layout/flow.json と同じ形の表にする。

使い方: python3 difftest/table.py <模型の出力> > <表>
模型の長さは 1/4 pt を 1 とする整数なので、4 で割って pt にする（0.25 の倍数は浮動小数でも誤差が出ない）。
"""
import json
import sys


def pt(q: int):
    x = q / 4
    return int(x) if x.is_integer() else x


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = []
    for i, c in enumerate(cases):
        e = c["expect"]
        out.append({
            "name": f"model {i}",
            "sizes": [[pt(w), pt(h)] for w, h in c["sizes"]],
            "width": None if c["width"] is None else pt(c["width"]),
            "spacing": pt(c["spacing"]),
            "lineSpacing": pt(c["lineSpacing"]),
            "alignment": c["alignment"],
            "expect": {
                "positions": [[pt(x), pt(y)] for x, y in e["positions"]],
                "lines": e["lines"],
                "size": [pt(e["size"][0]), pt(e["size"][1])],
            },
        })
    w = sys.stdout
    w.write("{\n")
    desc = ("Lean の模型（formal/layout）が決めた折り返しの並びの置き方。形は flow.json と同じ。"
            "子の大きさ・行の幅・間隔は模型の実行ファイルがでたらめに作った（0.25 pt の倍数）")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    w.write('  "tolerance": 0.5,\n  "cases": [\n')
    for i, c in enumerate(out):
        w.write(f"    {json.dumps(c, ensure_ascii=False)}{',' if i + 1 < len(out) else ''}\n")
    w.write("  ]\n}\n")


if __name__ == "__main__":
    main()
