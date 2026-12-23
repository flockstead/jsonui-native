#!/usr/bin/env python3
"""schema/samples/expressions/format.json を作る（formatNumber・formatCurrency。仕様 5.4 節）。

期待値は、この中の小さな参照実装（Python の repr は最短の 10 進表記なので、コアと同じ桁から丸める）で出す。
両実装（Swift・Kotlin）とエディタのテストがこの表を読む。

    python3 schema/tools/gen_number_format.py           # 書き出す
    python3 schema/tools/gen_number_format.py --check   # 表と合うかを確かめる（CI）
"""

import json
import sys
from decimal import Decimal
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "samples" / "expressions" / "format.json"
CURRENCIES = {"JPY": ("¥", 0), "USD": ("$", 2), "EUR": ("€", 2), "GBP": ("£", 2), "KRW": ("₩", 0), "CNY": ("CN¥", 2)}
SCOPE = {
    "state": {
        "price": 1200,
        "qty": 3,
        "big": 1e21,
        "tiny": 1.5e-7,
        "tinyNeg": -1.5e-7,
        "nineTiny": 9.5e-7,
        "huge": 12345678901234567890,
        "max": 1.7976931348623157e308,
        "min": 5e-324,
        "text": "1200",
    }
}


def fmt(x: float, fraction):
    """(負か, 整形した文字)。"""
    d = Decimal(repr(float(x))).normalize()
    negative = d.is_signed()
    sign, digits, exp = abs(d).as_tuple()
    digits = list(digits)
    point = len(digits) + exp
    if point <= 0:
        whole, frac = [0], [0] * (-point) + digits
    elif point >= len(digits):
        whole, frac = digits + [0] * (point - len(digits)), []
    else:
        whole, frac = digits[:point], digits[point:]
    if fraction is not None:
        if len(frac) > fraction:
            up = frac[fraction] >= 5
            frac = frac[:fraction]
            if up:
                n = int("".join(map(str, whole + frac)) or "0") + 1
                s = str(n).rjust(len(whole) + len(frac), "0")
                whole, frac = [int(c) for c in s[: len(s) - len(frac)]], [int(c) for c in s[len(s) - len(frac):]]
        else:
            frac = frac + [0] * (fraction - len(frac))
    while len(whole) > 1 and whole[0] == 0:
        whole.pop(0)
    zero = all(c == 0 for c in whole + frac)
    w = "".join(map(str, whole))
    groups = []
    while len(w) > 3:
        groups.insert(0, w[-3:])
        w = w[:-3]
    groups.insert(0, w)
    out = ",".join(groups) + ("." + "".join(map(str, frac)) if frac else "")
    return negative and not zero, out


def number(x, fraction=None):
    negative, body = fmt(x, fraction)
    return ("-" if negative else "") + body


def currency(x, code):
    symbol, fraction = CURRENCIES.get(code, (code + " ", 2))
    negative, body = fmt(x, fraction)
    return ("-" if negative else "") + symbol + body


cases = []


def case(template, expect):
    cases.append({"template": template, "expect": expect})


# 桁区切りと最短の表記。
for literal, value in [("0", 0), ("7", 7), ("999", 999), ("1000", 1000), ("12345", 12345), ("100000", 100000),
                       ("1000000", 1000000), ("1234.5", 1234.5), ("-1234.5", -1234.5), ("1234567.891", 1234567.891),
                       ("0.5", 0.5), ("-0", 0)]:
    case(f"${{formatNumber({literal})}}", number(value))
case("${formatNumber(0.1 + 0.2)}", number(0.1 + 0.2))
for key in ["big", "tiny", "huge", "max", "min"]:
    case(f"${{formatNumber(state.{key})}}", number(SCOPE["state"][key]))
# 小数の桁数（四捨五入。書いた桁で丸める）。
for literal, value, f in [("1234.5", 1234.5, 0), ("12", 12, 2), ("1.005", 1.005, 2), ("2.5", 2.5, 0), ("-2.5", -2.5, 0),
                          ("0.5", 0.5, 0), ("1.4999", 1.4999, 0), ("1.25", 1.25, 1), ("9.99", 9.99, 1),
                          ("999.995", 999.995, 2), ("-999.995", -999.995, 2), ("-0.001", -0.001, 2), ("-0.4", -0.4, 0),
                          ("0.1 + 0.2", 0.1 + 0.2, 2), ("123.456", 123.456, 5), ("0.1", 0.1, 19), ("0.1", 0.1, 20)]:
    case(f"${{formatNumber({literal}, {f})}}", number(value, f))
case("${formatNumber(state.tiny, 2)}", number(SCOPE["state"]["tiny"], 2))
# 指数表記の値を丸めて 0 でない値になる・整数部の桁が増える繰り上がり。
for key, f in [("tiny", 7), ("tinyNeg", 7), ("nineTiny", 6), ("big", 0)]:
    case(f"${{formatNumber(state.{key}, {f})}}", number(SCOPE["state"][key], f))
case("${formatNumber(999999.5, 0)}", number(999999.5, 0))
# 桁数の -0 は 0（0〜20 の整数に入る）。
case("${formatNumber(1.5, -0)}", number(1.5, 0))
case("${formatNumber(state.min, 20)}", number(SCOPE["state"]["min"], 20))
case("${formatNumber(state.max, 2) == formatNumber(state.max) + '.00'}", True)
case("${formatNumber(state.price)}円", "1,200円")
case("${formatNumber(state.price * state.qty)}", number(3600))
# 読めない引数は null（報告しない）。
for args in ["0.1, 21", "1, -1", "1, 1.5", "state.text", "null", "", "1, 2, 3", "true", "1, '2'", "1, null", "state.missing"]:
    case(f"${{formatNumber({args})}}", None)
case("${formatNumber(state.text) ?? '-'}", "-")

# 金額。
for literal, value, code in [("1200", 1200, "JPY"), ("1200.5", 1200.5, "JPY"), ("-1200", -1200, "JPY"), ("0", 0, "JPY"),
                             ("12", 12, "USD"), ("1234.567", 1234.567, "USD"), ("0.005", 0.005, "USD"),
                             ("-0.004", -0.004, "USD"), ("-12.5", -12.5, "USD"), ("5", 5, "EUR"), ("5", 5, "GBP"),
                             ("50000", 50000, "KRW"), ("5", 5, "CNY"), ("5", 5, "CHF"), ("-1234.5", -1234.5, "XYZ")]:
    case(f"${{formatCurrency({literal}, '{code}')}}", currency(value, code))
case("${formatCurrency(state.price * state.qty, 'JPY')}", currency(3600, "JPY"))
case("${formatCurrency(state.huge, 'USD')}", currency(SCOPE["state"]["huge"], "USD"))
for args in ["5, 'jpy'", "5, 'JP'", "5, 'JPYY'", "5, ''", "5, 'ＪＰＹ'", "5, 'J1Y'", "5, 'JP\u0059\u0301'", "5, 'JP\u0301'", "5, '❤️A'", "5, '円'",
             "5, '日本円'", "'5', 'JPY'", "5", "5, 'JPY', 0",
             "null, 'JPY'", "5, null"]:
    case(f"${{formatCurrency({args})}}", None)

table = {
    "description": "数値・金額の整形（formatNumber・formatCurrency。仕様 5.4 節）。3 桁ごとに ','、小数点は '.'、"
    "負の数は先頭に '-'。丸めは最短の 10 進表記の桁を四捨五入（0 から遠い方へ）し、丸めて 0 なら '-' を付けない。"
    "小数の桁数は 0〜20 の整数。通貨のコードは ASCII の大文字 3 文字で、表に無いコードはコードと空白を前に付けて小数 2 桁。"
    "生成は schema/tools/gen_number_format.py",
    "scope": SCOPE,
    "cases": cases,
}
text = json.dumps(table, ensure_ascii=False, indent=2) + "\n"
if sys.argv[1:] == ["--check"]:
    if OUT.read_text(encoding="utf-8") != text:
        sys.exit(f"{OUT} is out of date: run python3 schema/tools/gen_number_format.py")
    print(f"ok ({len(cases)} cases)")
else:
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {len(cases)} cases to {OUT}")
