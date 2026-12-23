"""スケルトン（skeleton）のテスト表を作る。

- schema/samples/components/skeleton.json: props の解釈（表の形は components/basic.json と同じ）。
- schema/samples/skeleton/pulse.json: 明滅の不透明度（時刻 → 不透明度）と、文字の行の幅・高さ。

期待値は仕様（docs/spec/schema-v1.md の 13 節）から決めて手で書いている（明滅は 0.7 + 0.3 × cos(2π × 時刻 ÷ 1.6)）。

    python3 schema/tools/gen_skeleton.py
"""
import json
import math

cases = []


def case(name, props, shape="text", lines=1, color=None, issues=(), theme=None):
    c = {"name": name, "type": "skeleton", "props": props,
         "expect": {"component": "skeleton", "shape": shape, "lines": lines, "color": color},
         "issues": [f"invalidProp@props.{i}" for i in issues]}
    if theme is not None:
        c["theme"] = theme
    cases.append(c)


case("skeleton: defaults are one text line", {})
case("skeleton: three text lines", {"lines": 3}, lines=3)
case("skeleton: 1 line is the lower bound", {"lines": 1})
case("skeleton: 0 lines is reported", {"lines": 0}, issues=["lines"])
case("skeleton: 19 lines (cap-1)", {"lines": 19}, lines=19)
case("skeleton: 20 lines (cap)", {"lines": 20}, lines=20)
case("skeleton: 21 lines (cap+1) is reported", {"lines": 21}, issues=["lines"])
case("skeleton: 3.0 is an integer", {"lines": 3.0}, lines=3)
case("skeleton: 2.5 lines is reported", {"lines": 2.5}, issues=["lines"])
case("skeleton: a numeric string is not read", {"lines": "3"}, issues=["lines"])
case("skeleton: a full-width numeric string is not read", {"lines": "３"}, issues=["lines"])
case("skeleton: a bool is not read", {"lines": True}, issues=["lines"])
case("skeleton: null lines is the default", {"lines": None})
case("skeleton: -1 lines is reported", {"lines": -1}, issues=["lines"])
case("skeleton: an array is not read as lines", {"lines": [3]}, issues=["lines"])
case("skeleton: an object is not read as lines", {"lines": {"n": 3}}, issues=["lines"])
case("skeleton: a rect", {"shape": "rect"}, shape="rect")
case("skeleton: a circle", {"shape": "circle"}, shape="circle")
case("skeleton: lines on a rect are read but not used", {"shape": "rect", "lines": 4}, shape="rect", lines=4)
case("skeleton: bad lines on a circle are still reported", {"shape": "circle", "lines": 0}, shape="circle", issues=["lines"])
case("skeleton: null shape is the default", {"shape": None})
case("skeleton: shape names are case-sensitive", {"shape": "Rect"}, issues=["shape"])
case("skeleton: a full-width shape name is not read", {"shape": "ｒｅｃｔ"}, issues=["shape"])
case("skeleton: progress shapes are not skeleton shapes", {"shape": "bar"}, issues=["shape"])
case("skeleton: a color", {"color": "#d1d1d6"}, color="#D1D1D6FF")
case("skeleton: a color token", {"color": "@color/placeholder"}, color="#EEEEEEFF", theme={"colors": {"placeholder": "#eee"}})
case("skeleton: a bad color is reported", {"color": "灰色"}, issues=["color"])
case("skeleton: a number shape and color are reported", {"shape": 1, "color": 1}, issues=["shape", "color"])

with open("schema/samples/components/skeleton.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "skeleton（読み込み中の形だけの仮の表示。仕様 13 節）の props の解釈。表の形は basic.json と同じ。expect.lines は文字の行の数（1〜20。text 以外では使わない）。色は #RRGGBBAA（大文字）、無ければ null（既定の #78788033）。issues は invalidProp の場所（props の下）",
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")


def opacity(t):
    return round(0.7 + 0.3 * math.cos(2 * math.pi * ((t % 1.6) / 1.6)), 9)


pulse = []
for t in [0, 0.4, 0.8, 1.2, 1.6, 2.0, 3.2, 100.4, 1e9, -0.4, -2.0]:
    pulse.append({"seconds": t, "reduceMotion": False, "opacity": opacity(t)})
for t in [0, 0.8, 1e9]:
    pulse.append({"seconds": t, "reduceMotion": True, "opacity": 1})
lines = []
for n in [1, 2, 3, 20]:
    lines.append({"lines": n, "height": n * 12 + (n - 1) * 8,
                  "widths": [0.6 if n > 1 and i == n - 1 else 1 for i in range(n)]})

import os
os.makedirs("schema/samples/skeleton", exist_ok=True)
with open("schema/samples/skeleton/pulse.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "skeleton の明滅と文字の行（仕様 13 節。JsonUIComponent.Skeleton）。pulse は時刻（秒）→ 不透明度（0.7 + 0.3 × cos(2π × 秒 ÷ 1.6)。小数 9 桁で比べる）。reduceMotion なら 1。lines は行の数 → 高さ（12 × 行 + 8 × (行 - 1)）と、各行の幅の割合（2 行以上の最後の行だけ 0.6）",
        "pulse": pulse,
        "lines": lines,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
