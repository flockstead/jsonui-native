"""読み上げの指定の解釈のテスト表（schema/samples/accessibility/accessibility.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 12.1 節）から決めて手で書いている。

    python3 schema/tools/gen_accessibility.py schema/samples/accessibility/accessibility.json schema/samples/accessibility/applied.json
"""
import json
import sys

cases = []


def case(name, props, expect, issues=()):
    cases.append({"name": name, "props": props, "expect": expect, "issues": [f"invalidProp@props.{i}" for i in issues]})


KEYS = ["accessibilityLabel", "accessibilityHint", "accessibilityHidden", "accessibilityHeading", "accessibilitySelected"]

case("empty props", {}, {})
case("null means unset and is not reported", {k: None for k in KEYS}, {})
case("all five keys", {"accessibilityLabel": "閉じる", "accessibilityHint": "画面を閉じます", "accessibilityHidden": False, "accessibilityHeading": True,
                       "accessibilitySelected": True},
     {"label": "閉じる", "hint": "画面を閉じます", "hidden": False, "heading": True, "selected": True})
case("selected false is kept as written", {"accessibilitySelected": False}, {"selected": False})
case("strings are kept as written (emoji, NFD, variation selector, halfwidth)",
     {"accessibilityLabel": "が❤️🍎", "accessibilityHint": "ｶﾞ全角Ａ"},
     {"label": "が❤️🍎", "hint": "ｶﾞ全角Ａ"})
case("whitespace-only strings are labels (not trimmed)", {"accessibilityLabel": " ", "accessibilityHint": "　\n​"},
     {"label": " ", "hint": "　\n​"})
case("empty strings are reported", {"accessibilityLabel": "", "accessibilityHint": ""}, {}, ["accessibilityLabel", "accessibilityHint"])
case("a valid key is kept when another is reported", {"accessibilityLabel": "閉じる", "accessibilityHint": "", "accessibilityHeading": 0},
     {"label": "閉じる"}, ["accessibilityHint", "accessibilityHeading"])
case("other types are reported", {"accessibilityLabel": 1, "accessibilityHint": True, "accessibilityHidden": "true", "accessibilityHeading": 1,
                                  "accessibilitySelected": "true"},
     {}, KEYS)
case("false, 0, arrays and objects are not strings", {"accessibilityLabel": False, "accessibilityHint": [], "accessibilityHidden": {}, "accessibilityHeading": "false",
                                                      "accessibilitySelected": 0},
     {}, KEYS)
case("objects and arrays are reported", {"accessibilityLabel": {"text": "x"}, "accessibilityHidden": [True]}, {}, ["accessibilityLabel", "accessibilityHidden"])
case("keys are case-sensitive; unknown keys are not reported", {"AccessibilityLabel": "x", "accessibilitylabel": "y", "accessibilityRole": "button",
                                                                "accessibilityselected": True}, {})
case("hidden with a label keeps both values (hidden wins when drawing)", {"accessibilityLabel": "飾り", "accessibilityHidden": True},
     {"label": "飾り", "hidden": True})
case("other keys are left to the component", {"text": "見出し", "padding": 8, "alt": "", "accessibilityHeading": False}, {"heading": False})

# applied.json: 読んだ指定のうち、type のノードに実際に掛けるもの（JsonUIAccessibility.applied）。
applied = []


def apply(name, type_, props, expect):
    applied.append({"name": name, "type": type_, "props": props, "expect": expect})


ALL = {"accessibilityLabel": "閉じる", "accessibilityHint": "画面を閉じます", "accessibilityHeading": True, "accessibilitySelected": True}
apply("button keeps label, hint, heading and selected", "button", ALL, {"label": "閉じる", "hint": "画面を閉じます", "heading": True, "selected": True})
apply("text drops the hint", "text", ALL, {"label": "閉じる", "heading": True, "selected": True})
apply("selected alone on a pressable frame", "row", {"accessibilitySelected": True}, {"selected": True})
apply("selected false is the same as unset", "button", {"accessibilitySelected": False, "accessibilityLabel": "すべて"}, {"label": "すべて"})
apply("progress drops the hint", "progress", {"accessibilityLabel": "読み込み", "accessibilityHint": "しばらく待つ"}, {"label": "読み込み"})
apply("image: a label is used even without alt", "image", {"accessibilityLabel": "写真", "alt": ""}, {"label": "写真"})
apply("containers and unknown types are like text", "column", ALL, {"label": "閉じる", "heading": True, "selected": True})
apply("an app component type is like text", "badge", ALL, {"label": "閉じる", "heading": True, "selected": True})
for t in ["textField", "toggle", "picker", "datePicker", "calendar", "slider", "map"]:
    apply(f"{t} ignores label, hint, heading and selected", t, ALL, {})
    apply(f"{t} can be hidden", t, {"accessibilityHidden": True}, {"hidden": True})
apply("hidden wins over everything", "button", dict(ALL, accessibilityHidden=True), {"hidden": True})
apply("false is the same as unset", "text", {"accessibilityHidden": False, "accessibilityHeading": False}, {})
apply("false hidden keeps the others", "text", {"accessibilityHidden": False, "accessibilityLabel": "あ"}, {"label": "あ"})
apply("type names are case-sensitive", "Button", {"accessibilityHint": "x"}, {})
apply("type names are case-sensitive for inputs", "TextField", {"accessibilityLabel": "x"}, {"label": "x"})
apply("empty props", "text", {}, {})

if len(sys.argv) != 3:
    sys.exit("usage: python3 schema/tools/gen_accessibility.py <accessibility.json> <applied.json>")
doc = {
    "description": "props に書いた読み上げの指定（JsonUIAccessibility）の解釈（仕様 12.1 節）。props は評価済みの値。"
                   "expect は指定されたものだけ（label・hint は文字列、hidden・heading・selected は true / false）。issues は invalidProp の場所（props の下）",
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    f.write(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
doc = {
    "description": "読んだ指定のうち、type のノードに実際に掛けるもの（JsonUIAccessibility.applied。仕様 12.1 節）。"
                   "props を resolve してから applied を呼ぶ（表の props に報告は無い）。expect は指定のあるものだけ",
    "cases": applied,
}
with open(sys.argv[2], "w", encoding="utf-8") as f:
    f.write(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
print(f"{len(cases)} accessibility cases and {len(applied)} applied cases written")
