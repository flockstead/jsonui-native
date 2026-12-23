"""toNumber(x) の共有の表を作る（schema/samples/expressions/numbers.json）。

期待値は仕様（5.4 節）から決める。「最も近い数値」の丸めは Python の float()（IEEE 754 の最近接・偶数丸め）を物差しにする。

    python3 schema/tools/gen_numbers.py > schema/samples/expressions/numbers.json
"""
import json
import sys
from decimal import Decimal, getcontext

getcontext().prec = 2000

# 境目の数（文字列は state に置く。式の長さの上限に当たらないように）
MAX_HALF = 2**1024 - 2**970  # 有限の最大値と 2^1024 の真ん中。偶数丸めで無限大になる
TINY_HALF = Decimal(2) ** -1075  # 最小の非正規化数の半分。偶数丸めで 0 になる
big = {
    "max": str(2**1024 - 2**971),  # 有限の最大値そのもの
    "belowHalf": str(MAX_HALF - 1),  # 真ん中の 1 つ下 → 有限の最大値
    "half": str(MAX_HALF),  # 真ん中 → 無限大 → null
    "under": "0." + "0" * 400 + "1",  # 0 に丸まる
    "negUnder": "-0." + "0" * 400 + "1",  # -0 に丸まる
    "tinyHalf": format(TINY_HALF, "f"),  # 2^-1075 ちょうど → 0
    "aboveTinyHalf": format(TINY_HALF, "f") + "1",  # 少し上 → 5e-324
    "long": "1" + "0" * 400,  # 10^400 → null
    "e300": "1" + "0" * 300,
}
assert float(big["max"]) == sys.float_info.max
assert float(big["belowHalf"]) == sys.float_info.max
assert float(big["half"]) == float("inf")
assert float(big["tinyHalf"]) == 0.0 and float(big["aboveTinyHalf"]) == 5e-324

literal_rows = [
    ("'42'", 42), ("'-3'", -3), ("'0'", 0), ("'007'", 7), ("'1.5'", 1.5), ("'-0.25'", -0.25),
    ("'  12 '", 12), ("'　12　'", 12), ("'\\n3\\t'", 3), ("'\u0085' + '4' + ' '", 4),
    ("''", None), ("'  '", None), ("'-'", None), ("'+1'", None), ("'1.'", None), ("'.5'", None),
    ("'1e3'", None), ("'1,000'", None), ("'１２'", None), ("'12a'", None), ("'1 2'", None),
    ("'0x10'", None), ("'Infinity'", None), ("'NaN'", None), ("'--1'", None), ("'1.2.3'", None),
    ("'-.5'", None), ("'​1'", None), ("'٣'", None), ("'三'", None),
    # 数字の後ろの結合文字・異体字セレクタ・絵文字・NFD
    ("'1́'", None), ("'1️'", None), ("'1️⃣'", None), ("'❤️'", None),
    ("'😀'", None), ("'が'", None),
    ("'9007199254740993'", 9007199254740992), ("'0.1'", 0.1), ("'0.30000000000000004441'", 0.30000000000000004),
    ("12", 12), ("-1.5", -1.5), ("null", None), ("true", None), ("state.list", None), ("state.obj", None),
    ("", None), ("'1', '2'", None),
    ("state.price", 1980), ("state.priceText", 1980),
]
cases = [{"template": "${toNumber(%s)}" % a, "expect": e} for a, e in literal_rows]
for key, expect in [
    ("max", sys.float_info.max), ("belowHalf", sys.float_info.max), ("half", None), ("under", 0),
    ("tinyHalf", 0), ("aboveTinyHalf", 5e-324), ("long", None), ("e300", 1e300),
]:
    cases.append({"template": "${toNumber(state.big.%s)}" % key, "expect": expect})
cases += [
    # -0 は 0 と等しく、埋め込むと 0（4 節）
    {"template": "${toNumber('-0') == 0}", "expect": True},
    {"template": "x${toNumber('-0')}", "expect": "x0"},
    {"template": "x${toNumber(state.big.negUnder)}", "expect": "x0"},
    # フォームでの使い方
    {"template": "${toNumber(state.qty) >= 1 && toNumber(state.qty) <= 99}", "expect": True},
    {"template": "${toNumber(state.bad) >= 1}", "expect": False},
    {"template": "${toNumber(state.bad) ?? 0}", "expect": 0},
    {"template": "合計 ${toNumber(state.qty) * 100} 円", "expect": "合計 300 円"},
]
json.dump(
    {
        "description": "toNumber(x)（5.4 節）。前後の空白を除いた ASCII の 10 進（-?[0-9]+(\\.[0-9]+)?）だけを最も近い数にする。"
        "全角数字・桁区切り・指数・+ は null、有限でない結果も null",
        "scope": {"state": {"list": [1], "obj": {"a": 1}, "price": 1980, "priceText": " 1980 ", "qty": "3", "bad": "三", "big": big}},
        "cases": cases,
    },
    sys.stdout,
    ensure_ascii=False,
    indent=1,
)
print()
