"""進み具合（progress）の props の解釈のテスト表（schema/samples/components/progress.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13 節）から決めて手で書いている。表の形は components/basic.json と同じ。

    python3 schema/tools/gen_progress.py schema/samples/components/progress.json
"""
import json
import sys

cases = []


def case(name, props, value=None, shape="bar", color=None, track=None, issues=(), theme=None):
    c = {"name": name, "type": "progress", "props": props,
         "expect": {"component": "progress", "value": value, "shape": shape, "color": color, "trackColor": track},
         "issues": [f"invalidProp@props.{i}" for i in issues]}
    if theme is not None:
        c["theme"] = theme
    cases.append(c)


case("progress: defaults are an indeterminate bar", {})
case("progress: null value is indeterminate and not reported", {"value": None})
case("progress: a value in the middle", {"value": 0.25}, value=0.25)
case("progress: 0 is kept", {"value": 0}, value=0)
case("progress: 1 is done", {"value": 1}, value=1)
case("progress: -0 is 0", {"value": -0.0}, value=0)
case("progress: just under 1", {"value": 0.9999}, value=0.9999)
case("progress: over 1 is clamped and reported", {"value": 1.0001}, value=1, issues=["value"])
case("progress: a percent number is clamped and reported", {"value": 50}, value=1, issues=["value"])
case("progress: under 0 is clamped and reported", {"value": -0.5}, value=0, issues=["value"])
case("progress: a numeric string is not read", {"value": "0.5"}, issues=["value"])
case("progress: a full-width numeric string is not read", {"value": "０．５"}, issues=["value"])
case("progress: a percent string is not read", {"value": "50%"}, issues=["value"])
case("progress: a bool is not read", {"value": True}, issues=["value"])
case("progress: an array is not read", {"value": [0.5]}, issues=["value"])
case("progress: an object is not read", {"value": {"done": 1, "total": 2}}, issues=["value"])
case("progress: just over 0", {"value": 0.0001}, value=0.0001)
case("progress: just under 0 is clamped and reported", {"value": -0.0001}, value=0, issues=["value"])
case("progress: a huge number is clamped and reported", {"value": 1e308}, value=1, issues=["value"])
case("progress: a circle with colors", {"value": 0.5, "shape": "circle", "color": "#0a84ff", "trackColor": "#0001"},
     value=0.5, shape="circle", color="#0A84FFFF", track="#00000011")
case("progress: a bar written out", {"value": 1, "shape": "bar"}, value=1)
case("progress: null shape is the default", {"shape": None})
case("progress: shape names are case-sensitive", {"shape": "Circle"}, issues=["shape"])
case("progress: a full-width shape name is not read", {"shape": "ｃｉｒｃｌｅ"}, issues=["shape"])
case("progress: a shape name with spaces is not read", {"shape": " circle"}, issues=["shape"])
case("progress: the Material names are not shapes", {"shape": "circular"}, issues=["shape"])
case("progress: a number and a bool shape are not read", {"shape": 1, "trackColor": True}, issues=["shape", "trackColor"])
case("progress: bad colors are reported", {"value": 0.5, "color": "blue", "trackColor": 1}, value=0.5, issues=["color", "trackColor"])
case("progress: color tokens", {"color": "@color/accent", "trackColor": "@color/line"}, color="#FF9500FF", track="#DDDDDDFF",
     theme={"colors": {"accent": "#ff9500", "line": "#ddd"}})

d = {
    "description": "progress（進み具合のバー・円。仕様 13 節）の props の解釈。表の形は basic.json と同じ。expect.value は 0〜1 の数か null（終わりの見えない形）。色は #RRGGBBAA（大文字）、無ければ null。issues は invalidProp の場所（props の下）。形のキーは shape（style は名前付きのスタイル（15.1 節）なので、ここでは読まない）",
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"{len(cases)} cases written")
