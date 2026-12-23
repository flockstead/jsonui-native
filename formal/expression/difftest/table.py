"""模型の出力を共有のテスト表（schema/samples/expressions の形）にする。

使い方: python3 table.py <input.json> <模型の出力（1 行 1 件）> > table.json
"""

import json
import struct
import sys
import unicodedata


def dumps(value) -> str:
    """JSON にする。見えない字（結合文字・異体字セレクタ・書式文字・特別な空白）は \\u で書く（エディタが正規化しないように）。"""
    out = []
    for ch in json.dumps(value, ensure_ascii=False):
        if ch != " " and unicodedata.category(ch) in ("Mn", "Me", "Cf", "Zs", "Zl", "Zp", "Cc", "Co"):
            n = ord(ch)
            if n > 0xFFFF:
                n -= 0x10000
                out.append(f"\\u{0xD800 + (n >> 10):04x}\\u{0xDC00 + (n & 0x3FF):04x}")
            else:
                out.append(f"\\u{n:04x}")
        else:
            out.append(ch)
    return "".join(out)


def num(o):
    if set(o) == {"__negzero__"}:
        return -0.0
    if set(o) == {"__num__"}:
        x = struct.unpack("<d", struct.pack("<Q", int(o["__num__"])))[0]
        return int(x) if x.is_integer() and abs(x) < 2**53 and not (x == 0 and str(x).startswith("-")) else x
    return o


def main() -> None:
    inp = json.load(open(sys.argv[1], encoding="utf-8"), object_hook=num)
    cases = []
    for template, line in zip(inp["templates"], open(sys.argv[2], encoding="utf-8")):
        out = json.loads(line, object_hook=num)
        case = {"template": template, "expect": out["value"]}
        if out["issues"]:
            case["issues"] = out["issues"]
        cases.append(case)
    table = {
        "description": "Lean の模型（formal/expression）が決めた期待値。式は formal/expression/difftest/gen.py がでたらめに作った",
        "scope": inp["scope"],
        "cases": cases,
    }
    # 差分が読みやすいように、1 行に 1 件で書く
    out = sys.stdout
    out.write("{\n")
    out.write(f'  "description": {dumps(table["description"])},\n')
    out.write(f'  "scope": {dumps(table["scope"])},\n')
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        out.write(f"    {dumps(case)}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
