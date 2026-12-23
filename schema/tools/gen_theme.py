"""テーマ（JsonUITheme の JSON の形）の読み方のテスト表（schema/samples/theme/theme.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 15 節）から決めて手で書いている。

    python3 schema/tools/gen_theme.py schema/samples/theme/theme.json schema/samples/theme/styles.json
"""
import json
import sys

cases = []


def case(name, theme, expect, issues=(), resolve=None):
    row = {"name": name, "theme": theme, "expect": expect, "issues": [f"invalidTheme@theme{i}" for i in issues]}
    if resolve is not None:
        row["resolve"] = resolve
    cases.append(row)


def out(colors=None, spaces=None, radii=None, typography=None, styles=None, defaults=None, darkColors=None, appearance="system"):
    return {"colors": colors or {}, "spaces": spaces or {}, "radii": radii or {}, "typography": typography or {},
            "styles": styles or {}, "defaults": defaults or {}, "darkColors": darkColors or {}, "appearance": appearance}


def resolved(light_scheme, light_colors, dark_scheme, dark_colors):
    """端末がライト / ダークのときの、描く見た目（colorScheme(system:)）とその見た目の色（resolved(for:) の colors）。"""
    return {"light": {"scheme": light_scheme, "colors": light_colors}, "dark": {"scheme": dark_scheme, "colors": dark_colors}}


case("all groups", {
    "colors": {"primary": "#06f", "背景": "#FFFFFF80", "🍎": "#e00"},
    "spaces": {"s": 8, "m": 16.5, "zero": 0, "max": 10000},
    "radii": {"card": 12},
    "typography": {"body": {"fontSize": 17, "fontWeight": "regular"}, "title": {"fontWeight": 700}, "empty": {}},
}, out(
    {"primary": "#0066FFFF", "背景": "#FFFFFF80", "🍎": "#EE0000FF"},
    {"s": 8, "m": 16.5, "zero": 0, "max": 10000},
    {"card": 12},
    {"body": {"fontSize": 17, "fontWeight": 400}, "title": {"fontWeight": 700}, "empty": {}},
))
case("empty object", {}, out())
case("null is no theme and is not reported", None, out())
case("null groups are skipped", {"colors": None, "typography": None}, out())
case("not an object", "#fff", out(), [""])
case("an array", [{"colors": {}}], out(), [""])
case("unknown top-level keys are reported", {"fonts": {}, "Colors": {}}, out(), [".Colors", ".fonts"])
case("a group that is not an object", {"radii": [12], "spaces": 8}, out(), [".radii", ".spaces"])
case("bad colors are skipped; null entries are skipped without a report", {"colors": {"ok": "#000", "name": "red", "num": 255, "nil": None, "empty": ""}},
     out({"ok": "#000000FF"}), [".colors.name", ".colors.num", ".colors.empty"])
case("a token is not an alias in the theme", {"colors": {"alias": "@color/primary"}, "spaces": {"alias": "@space/m"}},
     out(), [".colors.alias", ".spaces.alias"])
case("null in every group", {"spaces": {"a": None}, "radii": {"b": None}, "typography": {"c": None}}, out())
case("lengths: boundaries", {"spaces": {"neg": -1, "big": 10001, "text": "8", "minusZero": -0.0, "edge": 10000}},
     out(spaces={"minusZero": 0, "edge": 10000}), [".spaces.neg", ".spaces.big", ".spaces.text"])
case("typography: bad values are reported and dropped",
     {"typography": {"t": {"fontSize": 0, "fontWeight": "Bold", "lineHeight": 2}, "u": 5, "v": {"fontSize": 1000, "fontWeight": 900}}},
     out(typography={"t": {}, "v": {"fontSize": 1000, "fontWeight": 900}}),
     [".typography.t.fontSize", ".typography.t.fontWeight", ".typography.t.lineHeight", ".typography.u"])
case("styles: values are kept as written (tokens and ${} are not resolved here)",
     {"styles": {"primary": {"background": "@color/brand", "padding": {"horizontal": 16}, "color": "${state.x}"}, "空": {}}},
     out(styles={"primary": {"background": "@color/brand", "padding": {"horizontal": 16}, "color": "${state.x}"}, "空": {}}))
case("styles: a style that is not an object is reported; null is skipped",
     {"styles": {"a": "@style/b", "b": [1], "c": None, "d": 1}},
     out(), [".styles.a", ".styles.b", ".styles.d"])
case("styles: only style props; other keys (style, bind, items, title, accessibilityLabel) are reported and removed; null values are dropped",
     {"styles": {"card": {"style": "@style/other", "bind": "state.x", "items": [], "title": "OK", "padding": 8, "color": None, "Padding": 1,
                         "accessibilityLabel": "閉じる"}}},
     out(styles={"card": {"padding": 8}}),
     [".styles.card.style", ".styles.card.bind", ".styles.card.items", ".styles.card.title", ".styles.card.Padding",
      ".styles.card.accessibilityLabel"])
case("defaults: a name or an array of names in styles, per type",
     {"styles": {"p": {"padding": 8}, "主": {}}, "defaults": {"button": "@style/p", "text": ["@style/主", "@style/p"], "が": "@style/p"}},
     out(styles={"p": {"padding": 8}, "主": {}}, defaults={"button": ["p"], "text": ["主", "p"], "が": ["p"]}))
# 文字列・配列を書いたら、使える名前が無くてもキーを残す（組み込みの既定の代わりになる。仕様 15.2 節）。それ以外の形は取り除く。
case("defaults: names not in styles and wrong values are reported; a string or an array is kept even when no name is usable; null is skipped",
     {"styles": {"p": {}}, "defaults": {"a": "@style/missing", "b": ["@style/p", "p", 1, None], "c": 1, "d": None, "e": "@color/p", "f": {}}},
     out(styles={"p": {}}, defaults={"a": [], "b": ["p"], "e": []}),
     [".defaults.a", ".defaults.b.1", ".defaults.b.2", ".defaults.b.3", ".defaults.c", ".defaults.e", ".defaults.f"])
case("defaults: an empty array is kept (it turns the standard style off)", {"defaults": {"button": []}}, out(defaults={"button": []}))
case("names are kept as they are (NFD, slash, spaces)", {"colors": {"が": "#111", "brand/main": "#222", " a ": "#333"}},
     out({"が": "#111111FF", "brand/main": "#222222FF", " a ": "#333333FF"}))

# ライト・ダーク（仕様 15.3 節）。
PAIR = {"bg": {"light": "#fff", "dark": "#111"}, "brand": "#06f"}
case("appearance: system by default; a {light, dark} color is split into colors and darkColors", {"colors": PAIR},
     out({"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, darkColors={"bg": "#111111FF"}),
     resolve=resolved("light", {"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, "dark", {"bg": "#111111FF", "brand": "#0066FFFF"}))
case("appearance: system follows the device", {"appearance": "system", "colors": PAIR},
     out({"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, darkColors={"bg": "#111111FF"}),
     resolve=resolved("light", {"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, "dark", {"bg": "#111111FF", "brand": "#0066FFFF"}))
case("appearance: light is drawn light even when the device is dark", {"appearance": "light", "colors": PAIR},
     out({"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, darkColors={"bg": "#111111FF"}, appearance="light"),
     resolve=resolved("light", {"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, "light", {"bg": "#FFFFFFFF", "brand": "#0066FFFF"}))
case("appearance: dark is drawn dark even when the device is light (single colors are used as they are)", {"appearance": "dark", "colors": PAIR},
     out({"bg": "#FFFFFFFF", "brand": "#0066FFFF"}, darkColors={"bg": "#111111FF"}, appearance="dark"),
     resolve=resolved("dark", {"bg": "#111111FF", "brand": "#0066FFFF"}, "dark", {"bg": "#111111FF", "brand": "#0066FFFF"}))
case("appearance: null is system and is not reported", {"appearance": None},
     out(), resolve=resolved("light", {}, "dark", {}))
case("appearance: unknown values are reported and treated as system (case-sensitive, not trimmed)", {"appearance": "Dark"},
     out(), [".appearance"], resolve=resolved("light", {}, "dark", {}))
case("appearance: other types are reported", {"appearance": True}, out(), [".appearance"])
case("appearance: an array is reported", {"appearance": ["dark"]}, out(), [".appearance"])
case("appearance: numbers and objects are reported", {"appearance": 1}, out(), [".appearance"])
case("appearance: an object is reported", {"appearance": {"light": True}}, out(), [".appearance"])
case("appearance: spaces are not trimmed", {"appearance": " dark"}, out(), [".appearance"])
case("appearance: an empty string is reported", {"appearance": ""}, out(), [".appearance"])
case("appearance: auto is not a value", {"appearance": "auto"}, out(), [".appearance"])
case("colors: {light, dark} needs both keys with colors and nothing else",
     {"colors": {"onlyLight": {"light": "#fff"}, "extra": {"light": "#fff", "dark": "#000", "contrast": "#888"}, "badDark": {"light": "#fff", "dark": "black"},
                 "nullDark": {"light": "#fff", "dark": None}, "token": {"light": "@color/a", "dark": "#000"}, "empty": {}, "upper": {"Light": "#fff", "Dark": "#000"},
                 "ok": {"dark": "#000", "light": "#fff"}}},
     out({"ok": "#FFFFFFFF"}, darkColors={"ok": "#000000FF"}),
     [".colors.onlyLight", ".colors.extra", ".colors.badDark", ".colors.nullDark", ".colors.token", ".colors.empty", ".colors.upper"])
case("colors: {light, dark} values must be color strings (no numbers, no nested pairs)",
     {"colors": {"num": {"light": 255, "dark": "#000"}, "nested": {"light": {"light": "#fff", "dark": "#000"}, "dark": "#000"}}},
     out(), [".colors.num", ".colors.nested"])
case("colors: {light, dark} accept every color form (#rgb, #rgba, #rrggbb, #rrggbbaa)", {"colors": {"a": {"light": "#f00a", "dark": "#00000080"}}},
     out({"a": "#FF0000AA"}, darkColors={"a": "#00000080"}),
     resolve=resolved("light", {"a": "#FF0000AA"}, "dark", {"a": "#00000080"}))
case("colors: the same color for both is allowed; names are kept as they are", {"colors": {"が": {"light": "#123", "dark": "#123"}, "❤️": {"light": "#fff", "dark": "#000"}}},
     out({"が": "#112233FF", "❤️": "#FFFFFFFF"}, darkColors={"が": "#112233FF", "❤️": "#000000FF"}),
     resolve=resolved("light", {"が": "#112233FF", "❤️": "#FFFFFFFF"}, "dark", {"が": "#112233FF", "❤️": "#000000FF"}))

if len(sys.argv) != 3 or any(a.startswith("-") for a in sys.argv[1:]):
    sys.exit("usage: python3 schema/tools/gen_theme.py <theme.json> <styles.json>")
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "テーマの JSON（{appearance, colors, spaces, radii, typography, styles, defaults}）の読み方。expect は読んだ結果（色は #RRGGBBAA、"
            "typography は指定されたものだけ、fontWeight は数値）。issues は invalidTheme の場所。resolve（あれば）は端末がライト / ダークのときの"
            "描く見た目（colorScheme(system:)）と、その見た目で選んだ色（resolved(for:) の colors）"
        ),
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "theme cases written")


# 名前付きのスタイル（仕様 15.1 節）。props（評価済み）にテーマの defaults・styles を重ねた結果。
THEME = {
    "colors": {"brand": "#06f"},
    "styles": {
        "primary": {"background": "@color/brand", "color": "#fff", "padding": {"horizontal": 16, "vertical": 8}, "cornerRadius": 8},
        "large": {"fontSize": 20, "padding": 24},
        "主": {"opacity": 0.5},
        "が": {"opacity": 0.25},
        "❤️": {"background": "#f00"},
        "empty": {},
    },
    "defaults": {"button": "@style/primary", "badge": ["@style/large", "@style/主"]},
}
styles = []


def expand(name, props, expect, issues=(), type="text"):
    styles.append({"name": name, "theme": THEME, "type": type, "props": props, "expect": expect,
                   "issues": [f"invalidProp@props.style{i}" for i in issues]})


P = THEME["styles"]["primary"]
L = THEME["styles"]["large"]
expand("no style key and no default: props stay as they are", {"padding": 4}, {"padding": 4})
expand("one style under the node's props", {"style": "@style/large", "title": "OK"}, {**L, "title": "OK"})
expand("the node's keys win", {"style": "@style/primary", "color": "#000"}, {**P, "color": "#000"})
expand("a node value that is null uses the style's value", {"style": "@style/primary", "color": None}, P)
expand("a node key with null and no style value stays null", {"style": "@style/large", "color": None}, {**L, "color": None})
expand("an array is applied in order, later wins (whole keys, not merged inside)", {"style": ["@style/primary", "@style/large"]}, {**P, **L})
expand("the order of an array matters", {"style": ["@style/large", "@style/primary"]}, {**L, **P})
expand("null items in an array are skipped (a style chosen by an expression may be null)", {"style": [None, "@style/large", None]}, L)
expand("an empty style adds nothing", {"style": "@style/empty", "padding": 4}, {"padding": 4})
expand("an unknown name is reported and skipped", {"style": ["@style/missing", "@style/large"]}, L, [".0"])
expand("an empty name is reported", {"style": "@style/"}, {}, [""])
expand("names are case sensitive", {"style": "@style/Primary"}, {}, [""])
expand("Japanese and emoji names", {"style": ["@style/主", "@style/❤️"]}, {"opacity": 0.5, "background": "#f00"})
expand("an emoji name without the variation selector is another name", {"style": "@style/❤"}, {}, [""])
expand("names are not normalized (NFD is not NFC)", {"style": "@style/\u304b\u3099"}, {}, [""])
expand("the same style twice", {"style": ["@style/large", "@style/large"]}, L)
expand("style values are not expressions", {"style": "@style/primary"}, P)
# @style/ の形でない style は、アプリのコンポーネント（ここでは badge2）の props として残す（報告しない）。
for label, value in [("a plain name", "warning"), ("a number", 1), ("true", True), ("an empty string", ""), ("an object", {"name": "primary"}),
                     ("another kind of token", "@color/brand"), ("a different case of the kind", "@Style/primary"),
                     ("a full-width at sign", "＠style/主"), ("null", None), ("an empty array", []), ("an array of nulls", [None]),
                     ("an array with a plain name", ["@style/primary", "warning"]), ("a nested array", [["@style/primary"]])]:
    expand(f"not a style reference ({label}) is kept for the component and not reported", {"style": value, "padding": 4},
           {"style": value, "padding": 4}, type="badge2")
# type ごとの既定（defaults）。
expand("defaults of the type come first", {"padding": 4}, {**P, "padding": 4}, type="button")
expand("defaults, then props.style, then the node", {"style": "@style/large", "color": "#000"}, {**P, **L, "color": "#000"}, type="button")
expand("defaults with an array", {}, {**L, "opacity": 0.5}, type="badge")
expand("defaults apply even when style is not a reference (and style is kept)", {"style": "warning"}, {**L, "opacity": 0.5, "style": "warning"}, type="badge")
expand("defaults with a null style", {"style": None}, {**L, "opacity": 0.5, "style": None}, type="badge")
expand("types are compared by code points", {}, {}, type="Button")
# 組み込みの既定（仕様 15.2 節）。テーマの defaults に type のキーが無いときだけ重ねる。値はプラットフォームで違うので、
# Swift は expectIOS、Kotlin は expectAndroid と比べる。
IOS = {"background": "#007AFF", "color": "#FFFFFF", "cornerRadius": 10, "padding": {"horizontal": 16, "vertical": 10},
       "fontWeight": "semibold", "textAlign": "center"}
ANDROID = {"background": "#6750A4", "color": "#FFFFFF", "cornerRadius": 20, "padding": {"horizontal": 24, "vertical": 10},
           "fontSize": 14, "fontWeight": "medium", "textAlign": "center"}
OTHER = {"styles": {"card": {"padding": 8}, "brand": {"background": "#E91E63", "cornerRadius": 4}}, "defaults": {"text": "@style/card"}}


def over(base, props):
    """base の上に props を重ねる（null はスタイルの値を使う）。"""
    merged = dict(base)
    for k, v in props.items():
        if v is None and k in merged:
            continue
        merged[k] = v
    return merged


def standard(name, theme, props, under=None, type="button"):
    """組み込みの既定が重なる行。under は組み込みとノードの間に重ねるもの（props.style の中身）。"""
    row = {"name": f"standard: {name}", "theme": theme, "type": type, "props": props}
    ref = {k: v for k, v in props.items() if k != "style"} if under is not None else props
    row["expectIOS"] = over({**IOS, **(under or {})}, ref)
    row["expectAndroid"] = over({**ANDROID, **(under or {})}, ref)
    row["issues"] = []
    styles.append(row)


def plain(name, theme, props, expect, type="button"):
    styles.append({"name": f"standard: {name}", "theme": theme, "type": type, "props": props, "expect": expect, "issues": []})


standard("a button without a theme gets the platform's standard filled look", None, {"title": "OK"})
standard("a Japanese title and disabled are kept", None, {"title": "カートに追加 🛒", "disabled": True})
plain("only button has a standard style", None, {"text": "OK"}, {"text": "OK"}, type="text")
standard("a theme without defaults.button keeps the standard", OTHER, {"title": "OK"})
standard("the node's keys win key by key; null uses the standard", None, {"title": "OK", "background": "#000000", "padding": 4, "color": None})
standard("props.style goes over the standard", OTHER, {"title": "OK", "style": "@style/brand"}, under=OTHER["styles"]["brand"])
plain("defaults.button replaces the standard as a whole",
      {"styles": {"brand": {"background": "#E91E63", "cornerRadius": 4}}, "defaults": {"button": "@style/brand"}},
      {"title": "OK"}, {"background": "#E91E63", "cornerRadius": 4, "title": "OK"})
plain("an empty defaults.button turns the standard off (text only)", {"defaults": {"button": []}}, {"title": "OK", "color": None},
      {"title": "OK", "color": None})
standard("a null defaults.button is no entry, so the standard stays", {"defaults": {"button": None}}, {"title": "OK"})
# typography を書いたら、組み込みの既定の fontSize・fontWeight は重ねない（typography を効かせる）。ほかのキーは重ねる。
TYPO = {"styles": {"headline": {"typography": "@typography/headline"}, "big": {"typography": "@typography/headline", "fontSize": 30}}}
for theme, props, label in [(None, {"title": "見出し", "typography": "@typography/headline"}, "on the node"),
                            (TYPO, {"title": "見出し", "style": "@style/headline"}, "in props.style")]:
    under = TYPO["styles"]["headline"] if "style" in props else {}
    node = {k: v for k, v in props.items() if k != "style"}
    no_font = lambda base: {k: v for k, v in base.items() if k not in ("fontSize", "fontWeight")}
    styles.append({"name": f"standard: typography {label} drops the standard fontSize and fontWeight", "theme": theme, "type": "button",
                   "props": props, "expectIOS": {**no_font(IOS), **under, **node}, "expectAndroid": {**no_font(ANDROID), **under, **node},
                   "issues": []})
styles.append({"name": "standard: a style's own fontSize stays with its typography", "theme": TYPO, "type": "button",
               "props": {"title": "OK", "style": "@style/big"},
               "expectIOS": {**{k: v for k, v in IOS.items() if k != "fontWeight"}, "typography": "@typography/headline", "fontSize": 30, "title": "OK"},
               "expectAndroid": {**{k: v for k, v in ANDROID.items() if k != "fontWeight"}, "typography": "@typography/headline", "fontSize": 30, "title": "OK"},
               "issues": []})
standard("a null typography keeps the standard fontSize and fontWeight", None, {"title": "OK", "typography": None})
plain("with defaults.button, typography does not drop the theme's fontSize",
      {"styles": {"p": {"fontSize": 20}}, "defaults": {"button": "@style/p"}}, {"title": "OK", "typography": "@typography/headline"},
      {"fontSize": 20, "title": "OK", "typography": "@typography/headline"})
# 配列の名前は 32 個まで。
expand("32 names in an array are all used", {"style": ["@style/empty"] * 31 + ["@style/large"]}, L)
expand("33 names: the 33rd is not used and it is reported once", {"style": ["@style/empty"] * 32 + ["@style/large"]}, {}, [""])
expand("33 items with a null: 32 names are all used", {"style": [None] + ["@style/empty"] * 31 + ["@style/large"]}, L)

with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "名前付きのスタイル（仕様 15.1 節）。type のノードの props（評価済み）に、テーマの defaults と、props.style が参照する styles を"
            "重ねた結果（expect）。issues は invalidProp の場所。expectIOS・expectAndroid は、組み込みの既定（仕様 15.2 節。"
            "プラットフォームで値が違う）が重なる行で、Swift は expectIOS、Kotlin は expectAndroid と比べる"
        ),
        "cases": styles,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
