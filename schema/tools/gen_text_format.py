"""`text` の `format: markdown`（文の中の記法だけを読む）のテスト表（schema/samples/components/text-format.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13.6 節）から決めて手で書いている。表の形は components/spans.json と同じ
（expect の text は部分をつないだ文字。spans の各部分は全部のキーを書く）。
state のある行は、type と props（評価前。`${}` を含む）をノードとして読み、state を入れたスコープで描くときの props
（JsonUINode.resolvedProps）にしてから読む。埋め込んだ値の記号が記法にならないことを確かめる。
textRepeat [文字, 数, 後ろに足す文字] の行は props.text をその文字の繰り返しにして読み、expect の length
（部分の文字数の和。コードポイント）・spanCount（部分の数）・lastSpan（あれば最後の部分）と報告だけを比べる。

    python3 schema/tools/gen_text_format.py schema/samples/components/text-format.json
"""
import json
import sys

cases = []

KEYS = ["text", "fontSize", "fontWeight", "color", "backgroundColor", "italic", "fontFamily", "textDecoration", "link", "isLink"]
LINK = "#007AFFFF"
CODE_BG = "#7676801F"


def span(text, **kw):
    s = {k: None for k in KEYS}
    s["text"] = text
    s.update(kw)
    s["isLink"] = s["link"] is not None
    return s


def bold(text):
    return span(text, fontWeight=700)


def italic(text):
    return span(text, italic=True)


def strike(text):
    return span(text, textDecoration="strikethrough")


def code(text, bg=CODE_BG):
    return span(text, backgroundColor=bg, fontFamily="monospace")


def link(text, url, color=LINK):
    return span(text, color=color, link=url)


def case(name, props, spans, issues=(), state=None, text=None, theme=None):
    joined = "".join(s["text"] for s in spans or [])
    expect = {"component": "text", "text": text if text is not None else joined}
    if spans is not None:
        expect["spans"] = spans
        expect["linkColor"] = next((s["color"] for s in spans if s["isLink"]), None)
    c = {"name": name, "type": "text", "props": props, "expect": expect,
         "issues": [f"invalidProp@props.{i}" for i in issues]}
    if state is not None:
        c["state"] = state
    if theme is not None:
        c["theme"] = theme
    cases.append(c)


def md(text, **extra):
    p = {"text": text, "format": "markdown"}
    p.update(extra)
    return p


# 既定と format の値
case("format: missing keeps marks as text", {"text": "**太字**"}, None, text="**太字**")
case("format: plain keeps marks as text", {"text": "**太字**", "format": "plain"}, None, text="**太字**")
case("format: null is plain", {"text": "**太字**", "format": None}, None, text="**太字**")
case("format: unknown value is reported and plain", {"text": "**太字**", "format": "html"}, None, ["format"], text="**太字**")
case("format: not a string is reported and plain", {"text": "**太字**", "format": True}, None, ["format"], text="**太字**")
case("format: names are not normalized", {"text": "**太字**", "format": "Markdown"}, None, ["format"], text="**太字**")

# 文の中の記法
case("markdown: bold, italic and strike", md("**太字**と*斜体*と~~取り消し~~"),
     [bold("太字"), span("と"), italic("斜体"), span("と"), strike("取り消し")])
case("markdown: underscores and nesting", md("__太字__ と _斜体_ と ***両方***"),
     [bold("太字"), span(" と "), italic("斜体"), span(" と "), span("両方", fontWeight=700, italic=True)])
case("markdown: code is monospace with the background", md("`npm i` を実行"), [code("npm i"), span(" を実行")])
case("markdown: link puts the URL in link", md("[利用規約](https://example.com/terms)に同意"),
     [link("利用規約", "https://example.com/terms"), span("に同意")])
case("markdown: autolink", md("<https://example.com>"), [link("https://example.com", "https://example.com")])
case("markdown: backslash escapes", md("\\*星\\* と \\\\"), [span("*星* と \\")])
case("markdown: author URLs are used as written", md("[a](u\\_v)"), [link("a", "u\\_v")])
case("markdown: snake_case stays", md("snake_case_name"), [span("snake_case_name")])
case("markdown: no marks", md("ただの文"), [span("ただの文")])
case("markdown: Japanese, emoji, NFD and variation selectors", md("**か\u3099❤️**👨‍👩‍👧 *全角　ＡＢ*"),
     [bold("か\u3099❤️"), span("👨‍👩‍👧 "), italic("全角　ＡＢ")])

# かたまりは作らない（改行・空白・行頭の記号はそのまま）
case("markdown: headings and lists are text", md("# 見出し\n- 項目\n1. 番号"), [span("# 見出し\n- 項目\n1. 番号")])
case("markdown: blank lines and spaces are kept", md("  前\n\n後ろ  "), [span("  前\n\n後ろ  ")])
case("markdown: an unclosed fence is text", md("```\nlet a = 1"), [span("```\nlet a = 1")])
case("markdown: CRLF and CR are line breaks", md("a\r\n**b**\rc"), [span("a\n"), bold("b"), span("\nc")])
case("markdown: emphasis can cross a line break", md("**一行目\n二行目**"), [bold("一行目\n二行目")])

# 空・文字でないもの
case("markdown: empty text draws nothing", md(""), None, text="")
case("markdown: missing text draws nothing", {"format": "markdown"}, None, text="")
case("markdown: numbers are embedded like text", md(12.5), [span("12.5")])
case("markdown: arrays are reported", md(["**a**"]), None, ["text"], text="")

# 色の指定
case("markdown: linkColor and codeBackground", md("[a](u) `c`", linkColor="#ff0000", codeBackground="@color/code"),
     [link("a", "u", "#FF0000FF"), span(" "), code("c", "#EEEEEEFF")], theme={"colors": {"code": "#eeeeee"}})
case("markdown: bad linkColor is reported and default", md("[a](u)", linkColor="blue"), [link("a", "u")], ["linkColor"])

# spans と一緒に書いたとき
case("markdown: spans wins and format is reported", {"text": "**無視**", "format": "markdown", "spans": [{"text": "部分"}]},
     [span("部分")], ["format"], text="**無視**")

# 埋め込んだ値（state のある行）
S = {"name": "*星*", "md": "**太字** [x](y) <https://a.b> `c` ~~d~~", "url": "https://example.com/a_b?q=(1)&r=*",
     "n": 12, "path": "*x*", "jp": "か\u3099❤️_全角_", "fmt": "markdown", "empty": "", "list": [1],
     "code": "SAVE-10", "tick": "x`y", "bs": "a\\b", "tail": "x\\", "neg": -1.5, "yes": True, "nil": None, "obj": {"a": 1},
     "host": "//a.com", "stars": "*" * 20000}
case("value: marks in a value stay text", md("**${state.name}**さん"), [bold("*星*"), span("さん")], state=S)
case("value: a whole-value text has no marks", md("${state.md}"), [span(S["md"])], state=S)
case("value: author marks around a value", md("*${state.md}*"), [italic(S["md"])], state=S)
case("value: URL from a value in an author link", md("[利用規約](${state.url})"), [link("利用規約", S["url"])], state=S)
case("value: link text from a value stays text", md("[${state.name}](u)"), [link("*星*", "u")], state=S)
case("value: author backslash before a value", md("C:\\${state.path}"), [span("C:\\*x*")], state=S)
case("value: author escaped backslash before a value", md("C:\\\\${state.path}"), [span("C:\\*x*")], state=S)
case("value: numbers", md("**${state.n}**個"), [bold("12"), span("個")], state=S)
case("value: Japanese, emoji, NFD", md("${state.jp}"), [span(S["jp"])], state=S)
case("value: missing value is empty", md("**${state.none}**"), [span("****")], state=S)
case("value: empty value", md("a${state.empty}b"), [span("ab")], state=S)
case("value: format from an expression", {"text": "**${state.name}**", "format": "${state.fmt}"}, [bold("*星*")], state=S)
case("value: plain keeps the value as is", {"text": "**${state.name}**"}, None, state=S, text="***星***")
case("value: array value is reported", md("${state.list}"), None, ["text"], state=S, text="")
case("value: inside an author code span", md("`${state.code}` を入力"), [code("SAVE-10"), span(" を入力")], state=S)
case("value: a backtick in a value does not close the code span", md("`a${state.tick}b` と *c*"),
     [code("ax`yb"), span(" と "), italic("c")], state=S)
case("value: backslashes in a value", md("${state.bs} と ${state.tail}*b*"), [span("a\\b と x\\"), italic("b")], state=S)
case("value: author backslash before an empty value", md("\\${state.empty}*b*"), [span("*b*")], state=S)
case("value: whole negative number", md("${state.neg}"), [span("-1.5")], state=S)
case("value: whole bool", md("${state.yes}"), [span("true")], state=S)
case("value: whole null draws nothing", md("${state.nil}"), None, state=S, text="")
case("value: whole object is reported", md("${state.obj}"), None, ["text"], state=S, text="")
case("value: no autolink with a value inside", md("<https:${state.host}>"), [span("<https://a.com>")], state=S)
case("value: 20000 marked characters are read", md("${state.stars}"), [span("*" * 20000)], state=S)
case("value: marks are not counted for the length", md("a${state.stars}"), [span("a" + "*" * 19999)], ["text"], state=S)
case("value: $${ is author text", md("$${**a**}"), [span("${"), bold("a"), span("}")], state=S)


# 上限（長さ 20000 コードポイント、部分 1000）
def rep(name, unit, count, suffix, expect, issues=()):
    cases.append({"name": name, "type": "text", "props": {"format": "markdown"}, "textRepeat": [unit, count, suffix],
                  "expect": expect, "issues": [f"invalidProp@props.{i}" for i in issues]})


rep("markdown: 20000 characters are read", "あ", 20000, "", {"length": 20000, "spanCount": 1})
rep("markdown: 20001 characters are cut and reported", "あ", 20001, "", {"length": 20000, "spanCount": 1}, ["text"])
rep("markdown: 19999 characters with variation selectors", "❤️", 9999, "あ", {"length": 19999, "spanCount": 1})
rep("markdown: 999 parts", "*a* ", 499, "*a*", {"length": 999, "spanCount": 999, "lastSpan": italic("a")})
rep("markdown: 1000 parts", "*a* ", 500, "", {"length": 1000, "spanCount": 1000, "lastSpan": span(" ")})
rep("markdown: 1001 parts are capped and reported", "*a* ", 500, "*a*",
    {"length": 1001, "spanCount": 1000, "lastSpan": span(" a")}, ["text"])

doc = {
    "description": "text の format: markdown（文の中の記法だけを読む。仕様 13.6 節）。表の形は spans.json と同じ（expect の text は部分を"
                   "つないだ文字）。state のある行は、type と props（評価前）をノードとして読み、state を入れて描くときの props"
                   "（JsonUINode.resolvedProps）にしてから読む。textRepeat [文字, 数, 後ろに足す文字] の行は props.text をその繰り返しに"
                   "して読み、expect の length（部分の文字数の和。コードポイント）・spanCount・lastSpan（あれば最後の部分）と報告だけを"
                   "比べる。色は #RRGGBBAA（大文字）。issues は invalidProp の場所（props の下）",
    "cases": cases,
}
out = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
if len(sys.argv) > 1:
    with open(sys.argv[1], "w") as f:
        f.write(out)
else:
    sys.stdout.write(out)
