"""基本コンポーネントの props の解釈のテスト表（schema/samples/components/basic.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13 節）から決めて手で書いている。

    python3 schema/tools/gen_components.py schema/samples/components/basic.json
"""
import json
import sys

cases = []


def case(name, type_, props, expect, issues=(), theme=None):
    c = {"name": name, "type": type_, "props": props, "expect": expect,
         "issues": [f"invalidProp@props.{i}" for i in issues]}
    if theme is not None:
        c["theme"] = theme
    cases.append(c)


THEME = {"colors": {"line": "#ddd"}, "spaces": {"m": 16}, "radii": {"hairline": 0.5}}


# text
case("text: a string", "text", {"text": "こんにちは、世界🌏"}, {"component": "text", "text": "こんにちは、世界🌏"})
case("text: NFD and variation selectors are kept as they are", "text", {"text": "が❤️"}, {"component": "text", "text": "が❤️"})
case("text: missing and null are empty", "text", {}, {"component": "text", "text": ""})
case("text: null", "text", {"text": None}, {"component": "text", "text": ""})
case("text: numbers use the number format of section 4", "text", {"text": 1.0}, {"component": "text", "text": "1"})
case("text: small number", "text", {"text": 1e-7}, {"component": "text", "text": "1e-7"})
case("text: -0", "text", {"text": -0.0}, {"component": "text", "text": "0"})
case("text: bools", "text", {"text": False}, {"component": "text", "text": "false"})
case("text: arrays and objects are reported", "text", {"text": ["a"]}, {"component": "text", "text": ""}, ["text"])
case("text: object", "text", {"text": {"a": 1}}, {"component": "text", "text": ""}, ["text"])
case("text: style keys are not this table's business", "text", {"text": "a", "fontSize": 99999, "padding": "x"},
     {"component": "text", "text": "a"})
case("text: keys from a newer version are not reported (section 17)", "text",
     {"text": "a", "shadow": {"radius": 4}, "haptics": "light", "字幕": True}, {"component": "text", "text": "a"})
case("button: keys from a newer version are not reported (section 17)", "button",
     {"title": "共有❤️", "haptics": "light", "icon": "share"}, {"component": "button", "title": "共有❤️", "disabled": False})

# image
case("image: url, contentMode and alt", "image", {"url": "https://example.com/a.png", "contentMode": "fill", "alt": "商品の写真📷"},
     {"component": "image", "url": "https://example.com/a.png", "contentMode": "fill", "alt": "商品の写真📷"})
case("image: contentMode defaults to fit; alt to null", "image", {"url": "x"},
     {"component": "image", "url": "x", "contentMode": "fit", "alt": None})
case("image: a missing url is reported", "image", {}, {"component": "image", "url": None, "contentMode": "fit", "alt": None}, ["url"])
case("image: a null url is not reported (still loading)", "image", {"url": None},
     {"component": "image", "url": None, "contentMode": "fit", "alt": None})
case("image: an empty url is reported", "image", {"url": ""}, {"component": "image", "url": None, "contentMode": "fit", "alt": None}, ["url"])
case("image: wrong types are reported", "image", {"url": 1, "contentMode": "stretch", "alt": True},
     {"component": "image", "url": None, "contentMode": "fit", "alt": None}, ["url", "contentMode", "alt"])

# button
case("button: title and disabled", "button", {"title": "カートに追加🛒", "disabled": True},
     {"component": "button", "title": "カートに追加🛒", "disabled": True})
case("button: defaults", "button", {}, {"component": "button", "title": "", "disabled": False})
case("button: a number title", "button", {"title": 3}, {"component": "button", "title": "3", "disabled": False})
case("button: disabled must be a bool", "button", {"title": "a", "disabled": "true"},
     {"component": "button", "title": "a", "disabled": False}, ["disabled"])
case("button: disabled 1 is not a bool", "button", {"disabled": 1}, {"component": "button", "title": "", "disabled": False}, ["disabled"])
case("button: an array title is reported", "button", {"title": [1]}, {"component": "button", "title": "", "disabled": False}, ["title"])
case("choices are case-sensitive", "column", {"alignment": "Center"}, {"component": "column", "spacing": 0, "alignment": "start"}, ["alignment"])
case("choices with a trailing space", "row", {"alignment": "center "}, {"component": "row", "spacing": 0, "alignment": "center"}, ["alignment"])
case("image: an empty alt is decorative (null)", "image", {"url": "x", "alt": ""}, {"component": "image", "url": "x", "contentMode": "fit", "alt": None})
case("divider: thickness 10001 is reported", "divider", {"thickness": 10001}, {"component": "divider", "thickness": 1, "color": None}, ["thickness"])
case("spacer: -0 is 0", "spacer", {"minLength": -0.0}, {"component": "spacer", "minLength": 0})
case("button: null disabled is false", "button", {"disabled": None}, {"component": "button", "title": "", "disabled": False})

# column / row
case("column: defaults", "column", {}, {"component": "column", "spacing": 0, "alignment": "start"})
case("column: spacing and alignment", "column", {"spacing": 8, "alignment": "center"},
     {"component": "column", "spacing": 8, "alignment": "center"})
case("column: alignment end", "column", {"alignment": "end"}, {"component": "column", "spacing": 0, "alignment": "end"})
case("column: bad values are reported", "column", {"spacing": -1, "alignment": "top"},
     {"component": "column", "spacing": 0, "alignment": "start"}, ["spacing", "alignment"])
case("column: spacing 9999", "column", {"spacing": 9999}, {"component": "column", "spacing": 9999, "alignment": "start"})
case("column: spacing 10000", "column", {"spacing": 10000}, {"component": "column", "spacing": 10000, "alignment": "start"})
case("column: spacing over 10000", "column", {"spacing": 10001}, {"component": "column", "spacing": 0, "alignment": "start"}, ["spacing"])
case("row: defaults (alignment center)", "row", {}, {"component": "row", "spacing": 0, "alignment": "center"})
case("row: start and end mean top and bottom", "row", {"alignment": "start", "spacing": 4.5},
     {"component": "row", "spacing": 4.5, "alignment": "start"})
case("row: top is not accepted", "row", {"alignment": "top"}, {"component": "row", "spacing": 0, "alignment": "center"}, ["alignment"])

# stack
case("stack: defaults to topStart", "stack", {}, {"component": "stack", "alignment": "topStart"})
for a in ["topStart", "top", "topEnd", "start", "center", "end", "bottomStart", "bottom", "bottomEnd"]:
    case(f"stack: {a}", "stack", {"alignment": a}, {"component": "stack", "alignment": a})
case("stack: left is not accepted", "stack", {"alignment": "topLeft"}, {"component": "stack", "alignment": "topStart"}, ["alignment"])

# firstFit
case("firstFit: axis defaults to horizontal", "firstFit", {}, {"component": "firstFit", "axis": "horizontal"})
case("firstFit: vertical", "firstFit", {"axis": "vertical"}, {"component": "firstFit", "axis": "vertical"})
case("firstFit: null axis is the default", "firstFit", {"axis": None}, {"component": "firstFit", "axis": "horizontal"})
case("firstFit: axis names are case-sensitive", "firstFit", {"axis": "Vertical"}, {"component": "firstFit", "axis": "horizontal"}, ["axis"])
case("firstFit: both is not an axis", "firstFit", {"axis": "both"}, {"component": "firstFit", "axis": "horizontal"}, ["axis"])

# spacer
case("spacer: minLength defaults to 0", "spacer", {}, {"component": "spacer", "minLength": 0})
case("spacer: minLength", "spacer", {"minLength": 16}, {"component": "spacer", "minLength": 16})
case("spacer: bad minLength", "spacer", {"minLength": "16"}, {"component": "spacer", "minLength": 0}, ["minLength"])

# scroll
case("scroll: defaults", "scroll", {}, {"component": "scroll", "axis": "vertical", "showsIndicators": True})
case("scroll: horizontal without indicators", "scroll", {"axis": "horizontal", "showsIndicators": False},
     {"component": "scroll", "axis": "horizontal", "showsIndicators": False})
case("scroll: bad values", "scroll", {"axis": "both", "showsIndicators": 0},
     {"component": "scroll", "axis": "vertical", "showsIndicators": True}, ["axis", "showsIndicators"])

# divider
case("divider: defaults", "divider", {}, {"component": "divider", "thickness": 1, "color": None})
case("divider: thickness and color", "divider", {"thickness": 0.5, "color": "#e0e0e0"},
     {"component": "divider", "thickness": 0.5, "color": "#E0E0E0FF"})
case("divider: thickness 0 is allowed", "divider", {"thickness": 0}, {"component": "divider", "thickness": 0, "color": None})
case("divider: bad values", "divider", {"thickness": -1, "color": "gray"},
     {"component": "divider", "thickness": 1, "color": None}, ["thickness", "color"])

# テーマのトークン（15 節）
case("theme: spacing, thickness and color tokens", "column", {"spacing": "@space/m"},
     {"component": "column", "spacing": 16, "alignment": "start"}, theme=THEME)
case("theme: divider with tokens", "divider", {"thickness": "@radius/hairline", "color": "@color/line"},
     {"component": "divider", "thickness": 0.5, "color": "#DDDDDDFF"}, theme=THEME)
case("theme: an unknown token falls back to the default", "spacer", {"minLength": "@space/xl"},
     {"component": "spacer", "minLength": 0}, ["minLength"], theme=THEME)

# async（props は持たない。source とスロットはノードのパースで確かめる）
case("async is built-in", "async", {}, {"component": "async"})

# unknown
case("an unknown type is left to the app (custom components)", "chart", {"lat": 35.68},
     {"component": "unknown", "type": "chart"})
case("types are case-sensitive", "Text", {"text": "a"}, {"component": "unknown", "type": "Text"})
case("types are not normalized (full-width)", "ｔｅｘｔ", {}, {"component": "unknown", "type": "ｔｅｘｔ"})

doc = {
    "description": (
        "基本コンポーネントの props（スタイル以外）の解釈。type と評価済みの props を与え、解釈した結果（component に種類、"
        "残りは各 props の値。既定値も書く）と報告を比べる。色は #RRGGBBAA（大文字）、無ければ null。"
        "issues は invalidProp の場所（props の下）。知らない type は component: unknown。theme があればテーマとして渡す"
    ),
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "cases written")
