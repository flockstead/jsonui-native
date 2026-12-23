"""スタイルの解釈のテスト表（schema/samples/style/style.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 12 節）から決めて手で書いている。

    python3 schema/tools/gen_style.py schema/samples/style/style.json
"""
import json
import sys

cases = []


def case(name, props, expect, issues=(), theme=None):
    c = {"name": name, "props": props, "expect": expect, "issues": [f"invalidProp@props.{i}" for i in issues]}
    if theme is not None:
        c["theme"] = theme
    cases.append(c)


# テーマ（15 節）。トークンは @<種類>/<名前>。名前は / より後ろ全部（/ を含んでよい）
THEME = {
    "colors": {"primary": "#0066ff", "文字": "#333", "brand/main": "#ff000080", "🍎": "#e00", "\u304c": "#010203",
               "❤️": "#ff0000", "❤": "#00ff00", "/x": "#0000ff"},
    "spaces": {"m": 16, "s": 8, "zero": 0, "half": 0.5},
    "radii": {"card": 12},
    "typography": {
        "body": {"fontSize": 17, "fontWeight": "regular"},
        "title": {"fontSize": 28, "fontWeight": 700},
        "sizeOnly": {"fontSize": 13},
    },
}


def pad(top=0, start=0, bottom=0, end=0):
    return {"top": top, "start": start, "bottom": bottom, "end": end}


case("empty props", {}, {})
case("keys from a newer version are not reported (section 17)", {"shadow": {"radius": 4}, "blur": 3, "影": "x"}, {})
case("null means unset and is not reported", {k: None for k in [
    "padding", "width", "height", "aspectRatio", "background", "cornerRadius", "border", "opacity",
    "fontSize", "fontWeight", "color", "textAlign", "maxLines", "typography"]}, {})
case("other keys are left to the component", {"text": "こんにちは", "spacing": 8}, {})

# padding
case("padding: a number for all sides", {"padding": 16}, {"padding": pad(16, 16, 16, 16)})
case("padding: specific sides win over horizontal/vertical", {"padding": {"horizontal": 8, "vertical": 4, "top": 1, "end": 2}},
     {"padding": pad(1, 8, 4, 2)})
case("padding: missing sides are 0", {"padding": {"bottom": 12}}, {"padding": pad(0, 0, 12, 0)})
case("padding: an invalid side is reported and falls back", {"padding": {"vertical": 4, "top": -1, "start": "8", "left": 3}},
     {"padding": pad(4, 0, 4, 0)}, ["padding.top", "padding.start", "padding.left"])
case("padding: other types are reported", {"padding": [1, 2]}, {}, ["padding"])
case("padding: negative and fill are reported", {"padding": -1, "cornerRadius": "fill"}, {}, ["padding", "cornerRadius"])
case("padding: all sides invalid still gives a padding of 0", {"padding": {"top": -1, "bottom": "x"}},
     {"padding": pad()}, ["padding.top", "padding.bottom"])
case("padding: null sides are unset", {"padding": {"top": None, "vertical": 3}}, {"padding": pad(3, 0, 3, 0)})
case("padding: empty object is all 0", {"padding": {}}, {"padding": pad()})

# length boundaries
case("length: 0, 9999, 10000 are allowed", {"cornerRadius": 0, "width": 9999, "height": 10000},
     {"cornerRadius": 0, "width": 9999, "height": 10000})
case("length: negative and over 10000 are reported", {"cornerRadius": -0.5, "width": 10001, "height": 10000.5},
     {}, ["cornerRadius", "width", "height"])
case("length: fractions are kept", {"padding": 0.5, "cornerRadius": 12.25}, {"padding": pad(0.5, 0.5, 0.5, 0.5), "cornerRadius": 12.25})
case("length: strings and bools are reported", {"cornerRadius": "8", "width": True}, {}, ["cornerRadius", "width"])

# size
case("width/height: fill", {"width": "fill", "height": "fill"}, {"width": "fill", "height": "fill"})
case("width/height: other strings are reported", {"width": "wrap", "height": "Fill"}, {}, ["width", "height"])
case("aspectRatio: boundaries", {"aspectRatio": 1000}, {"aspectRatio": 1000})
case("aspectRatio: 0 and over 1000 are reported", {"aspectRatio": 0}, {}, ["aspectRatio"])
case("aspectRatio: over 1000", {"aspectRatio": 1001}, {}, ["aspectRatio"])
case("aspectRatio: fraction", {"aspectRatio": 1.7777}, {"aspectRatio": 1.7777})

# color
case("color: #RGB / #RGBA / #RRGGBB / #RRGGBBAA, case-insensitive",
     {"background": "#f0a", "color": "#F0A8"},
     {"background": "#FF00AAFF", "color": "#FF00AA88"})
case("color: 6 and 8 digits", {"background": "#12abEF", "color": "#12ABef00"},
     {"background": "#12ABEFFF", "color": "#12ABEF00"})
case("color: wrong lengths and non-hex digits are reported",
     {"background": "#12345", "color": "#GGG", "border": {"color": "#"}},
     {}, ["background", "color", "border.color"])
case("color: 9 digits", {"background": "#123456789"}, {}, ["background"])
case("color: full-width and emoji are reported", {"background": "＃FFF", "color": "#FF❤️"}, {}, ["background", "color"])
case("color: names and hex without # are reported (theme tokens come with #14)",
     {"background": "red", "color": "FF0000"}, {}, ["background", "color"])
case("color: Japanese, empty and trailing newline", {"background": "赤", "color": "", "border": {"color": "#fff\n"}},
     {}, ["background", "color", "border.color"])
case("color: surrogate pair and NFD", {"background": "#😀", "color": "#か\u3099"}, {}, ["background", "color"])
case("color: numbers and objects are reported", {"background": 255, "color": {"r": 1}}, {}, ["background", "color"])

# border
case("border: width defaults to 1", {"border": {"color": "#000"}}, {"border": {"width": 1, "color": "#000000FF"}})
case("border: width and color", {"border": {"width": 0.5, "color": "#0000001f"}}, {"border": {"width": 0.5, "color": "#0000001F"}})
case("border: without a color is dropped", {"border": {"width": 2}}, {}, ["border"])
case("border: an invalid width falls back to 1; unknown keys are reported",
     {"border": {"width": -1, "color": "#fff", "style": "dashed"}},
     {"border": {"width": 1, "color": "#FFFFFFFF"}}, ["border.width", "border.style"])
case("border: not an object", {"border": "#000"}, {}, ["border"])
case("border: a null color is a missing color", {"border": {"color": None}}, {}, ["border"])
case("border: empty object", {"border": {}}, {}, ["border"])
case("border: a color of the wrong type is reported only at .color", {"border": {"color": 5}}, {}, ["border.color"])
case("padding: canonically equal keys are one key (first spelling, last value)",
     {"padding": {"\u304c": 1, "\u304b\u3099": 2}}, {"padding": pad()}, ["padding.\u304c"])
case("border: keys are not normalized (NFD か + U+3099 is unknown)", {"border": {"color": "#000", "\u304b\u3099": 1}},
     {"border": {"width": 1, "color": "#000000FF"}}, ["border.\u304b\u3099"])

# opacity
case("opacity: 0 and 1", {"opacity": 0}, {"opacity": 0})
case("opacity: 0.01 and 0.99", {"opacity": 0.01, "fontSize": 999.5}, {"opacity": 0.01, "fontSize": 999.5})
case("opacity: 0.99", {"opacity": 0.99}, {"opacity": 0.99})
case("opacity: strings, arrays and objects are reported", {"opacity": "0.5", "aspectRatio": [1], "fontSize": {"size": 1}},
     {}, ["opacity", "aspectRatio", "fontSize"])
case("-0 is read as 0", {"opacity": -0.0, "padding": -0.0, "cornerRadius": -0.0},
     {"opacity": 0, "padding": pad(), "cornerRadius": 0})
case("opacity: 1", {"opacity": 1}, {"opacity": 1})
case("opacity: out of range is reported", {"opacity": 1.01}, {}, ["opacity"])
case("opacity: negative", {"opacity": -0.01}, {}, ["opacity"])

# text
case("fontSize: boundaries", {"fontSize": 1000}, {"fontSize": 1000})
case("fontSize: 0 and over 1000 are reported", {"fontSize": 0}, {}, ["fontSize"])
case("fontSize: over 1000", {"fontSize": 1000.5}, {}, ["fontSize"])
case("fontSize: fraction", {"fontSize": 13.5}, {"fontSize": 13.5})
case("fontWeight: names", {"fontWeight": "semibold"}, {"fontWeight": 600})
for name, weight in [("ultraLight", 100), ("thin", 200), ("light", 300), ("regular", 400), ("medium", 500),
                     ("bold", 700), ("heavy", 800), ("black", 900)]:
    case(f"fontWeight: {name}", {"fontWeight": name}, {"fontWeight": weight})
case("fontWeight: numbers 100 to 900 by 100", {"fontWeight": 100}, {"fontWeight": 100})
case("fontWeight: 900", {"fontWeight": 900}, {"fontWeight": 900})
case("fontWeight: other numbers are reported", {"fontWeight": 450}, {}, ["fontWeight"])
case("fontWeight: 0", {"fontWeight": 0}, {}, ["fontWeight"])
case("fontWeight: 1000", {"fontWeight": 1000}, {}, ["fontWeight"])
case("fontWeight: names are case-sensitive", {"fontWeight": "Bold"}, {}, ["fontWeight"])
case("fontWeight: KELVIN SIGN is not k", {"fontWeight": "blac\u212a"}, {}, ["fontWeight"])
case("keys are not normalized (KELVIN SIGN in background)", {"bac\u212aground": "#000"}, {})
case("fontWeight: Japanese", {"fontWeight": "太字"}, {}, ["fontWeight"])
case("textAlign", {"textAlign": "center"}, {"textAlign": "center"})
case("textAlign: start and end", {"textAlign": "end"}, {"textAlign": "end"})
case("textAlign: left/right are not accepted (use start/end)", {"textAlign": "left"}, {}, ["textAlign"])
case("maxLines: boundaries", {"maxLines": 1}, {"maxLines": 1})
case("maxLines: 999 and 1000", {"maxLines": 999, "aspectRatio": 999}, {"maxLines": 999, "aspectRatio": 999})
case("maxLines: 1000", {"maxLines": 1000}, {"maxLines": 1000})
case("bools are reported", {"maxLines": True, "fontWeight": True, "opacity": False}, {}, ["maxLines", "fontWeight", "opacity"])
case("maxLines: 0 is reported", {"maxLines": 0}, {}, ["maxLines"])
case("maxLines: over 1000", {"maxLines": 1001}, {}, ["maxLines"])
case("maxLines: fractions are reported", {"maxLines": 1.5}, {}, ["maxLines"])
case("everything together", {
    "padding": {"horizontal": 16, "vertical": 8}, "width": "fill", "height": 48, "background": "#FFF",
    "cornerRadius": 8, "border": {"width": 1, "color": "#ddd"}, "opacity": 0.5,
    "fontSize": 17, "fontWeight": "bold", "color": "#333", "textAlign": "start", "maxLines": 2,
    "text": "カートに追加🛒",
}, {
    "padding": pad(8, 16, 8, 16), "width": "fill", "height": 48, "background": "#FFFFFFFF",
    "cornerRadius": 8, "border": {"width": 1, "color": "#DDDDDDFF"}, "opacity": 0.5,
    "fontSize": 17, "fontWeight": 700, "color": "#333333FF", "textAlign": "start", "maxLines": 2,
})

# テーマのトークン
case("theme: color tokens", {"background": "@color/primary", "color": "@color/文字", "border": {"color": "@color/brand/main", "width": "@space/s"}},
     {"background": "#0066FFFF", "color": "#333333FF", "border": {"width": 8, "color": "#FF000080"}}, theme=THEME)
case("theme: emoji token names", {"background": "@color/🍎"}, {"background": "#EE0000FF"}, theme=THEME)
case("theme: length tokens (space and radius both work anywhere a length goes)",
     {"padding": "@space/m", "cornerRadius": "@radius/card", "width": "@space/half", "height": "@radius/card"},
     {"padding": pad(16, 16, 16, 16), "cornerRadius": 12, "width": 0.5, "height": 12}, theme=THEME)
case("theme: padding sides with tokens", {"padding": {"horizontal": "@space/m", "top": "@space/zero", "bottom": 4}},
     {"padding": pad(0, 16, 4, 16)}, theme=THEME)
case("theme: width fill still works with a theme", {"width": "fill"}, {"width": "fill"}, theme=THEME)
case("theme: unknown names are reported and unset", {"background": "@color/secondary", "padding": "@space/xl", "cornerRadius": "@radius/m"},
     {}, ["background", "padding", "cornerRadius"], theme=THEME)
case("theme: a token of the wrong kind is reported", {"background": "@space/m", "cornerRadius": "@color/primary", "padding": "@typography/body"},
     {}, ["background", "cornerRadius", "padding"], theme=THEME)
case("theme: malformed tokens are reported", {"background": "@color/", "color": "@colour/primary", "cornerRadius": "@radius",
                                               "width": "space/m", "height": "＠space/m"},
     {}, ["background", "color", "cornerRadius", "width", "height"], theme=THEME)
case("theme: names and kinds are case-sensitive", {"background": "@color/Primary", "color": "@COLOR/primary"}, {}, ["background", "color"], theme=THEME)
case("theme: names are not normalized (NFD か + U+3099 is not NFC が)", {"background": "@color/\u304b\u3099", "color": "@color/\u304c"},
     {"color": "#010203FF"}, ["background"], theme=THEME)
case("theme: without a theme every token is reported", {"background": "@color/primary", "padding": "@space/m", "typography": "@typography/body"},
     {}, ["background", "padding", "typography"])
case("theme: typography sets fontSize and fontWeight", {"typography": "@typography/body"}, {"fontSize": 17, "fontWeight": 400}, theme=THEME)
case("theme: fontSize and fontWeight in props win over typography",
     {"typography": "@typography/title", "fontSize": 30, "fontWeight": "light"}, {"fontSize": 30, "fontWeight": 300}, theme=THEME)
case("theme: typography with only a size", {"typography": "@typography/sizeOnly", "fontWeight": 600}, {"fontSize": 13, "fontWeight": 600}, theme=THEME)
case("theme: an invalid fontSize falls back to typography (the bad value is reported)",
     {"typography": "@typography/body", "fontSize": 0}, {"fontSize": 17, "fontWeight": 400}, ["fontSize"], theme=THEME)
case("theme: bad typography values are reported", {"typography": "@color/primary"}, {}, ["typography"], theme=THEME)
case("theme: unknown typography", {"typography": "@typography/caption"}, {}, ["typography"], theme=THEME)
case("theme: an invalid fontWeight falls back to typography", {"typography": "@typography/title", "fontWeight": 450},
     {"fontSize": 28, "fontWeight": 700}, ["fontWeight"], theme=THEME)
case("theme: a null fontSize lets typography decide", {"typography": "@typography/body", "fontSize": None}, {"fontSize": 17, "fontWeight": 400}, theme=THEME)
case("theme: emoji names with and without a variation selector are different", {"background": "@color/❤️", "color": "@color/❤"},
     {"background": "#FF0000FF", "color": "#00FF00FF"}, theme=THEME)
case("theme: the name is everything after the first slash", {"background": "@color//x"}, {"background": "#0000FFFF"}, theme=THEME)
case("theme: empty kind or name", {"background": "@/primary", "typography": "@typography/"}, {}, ["background", "typography"], theme=THEME)
case("theme: typography must be a token", {"typography": {"fontSize": 12}}, {}, ["typography"], theme=THEME)

doc = {
    "description": (
        "props に書いたスタイル（全コンポーネント共通の JsonUIStyle と、文字の JsonUITextStyle）の解釈。"
        "props は評価済みの値。expect は解釈した結果を 1 つのオブジェクトにまとめたもの（指定されたものだけ）。"
        "色は #RRGGBBAA（大文字）。issues は invalidProp の場所（props の下）。theme があればそれをテーマとして渡す（JsonUITheme の JSON の形）"
    ),
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "cases written")
