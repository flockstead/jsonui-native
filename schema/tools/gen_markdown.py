"""`markdown` の解釈のテスト表（schema/samples/components/markdown.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13.7 節）から決めて手で書いている。表の形は components/basic.json と同じ。
blocks の部分は短い形で書く: text と、指定のあるものだけ bold・italic・strike・code（等幅でコードの塗り）・link（URL）。
リンクの部分の色は linkColor（既定 #007AFFFF）で、表には書かない（テストが確かめる）。
textRepeat [文字, 数] のある行は、props.text をその文字の繰り返しにして読み、expect の length（全部の部分の文字数。
コードポイント）と報告だけを比べる。

    python3 schema/tools/gen_markdown.py schema/samples/components/markdown.json
"""
import json
import sys

cases = []
CODE_BG = "#7676801F"
LINK = "#007AFFFF"


def md(name, text, blocks, issues=(), spacing=12, code_bg=CODE_BG, extra=None, link_color=LINK):
    props = {} if text is None else {"text": text}
    if extra:
        props.update(extra)
    cases.append({"name": name, "type": "markdown", "props": props,
                  "expect": {"component": "markdown", "blocks": blocks, "spacing": spacing, "codeBackground": code_bg,
                             "linkColor": link_color},
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


def t(text, **kw):
    s = {"text": text}
    s.update(kw)
    return s


def p(*spans):
    return {"type": "paragraph", "spans": list(spans)}


def h(level, *spans):
    return {"type": "heading", "level": level, "spans": list(spans)}


def ul(*items):
    return {"type": "list", "ordered": False, "start": 0, "items": [list(i) for i in items]}


def ol(start, *items):
    return {"type": "list", "ordered": True, "start": start, "items": [list(i) for i in items]}


def code(text, language=None):
    return {"type": "code", "text": text, "language": language}


HR = {"type": "divider"}

# 空・文字でないもの
md("markdown: missing text is empty", None, [])
md("markdown: empty and blank lines only", "\n  \n\t\n", [])
md("markdown: numbers are embedded like text", 1.0, [p(t("1"))])
md("markdown: arrays are reported", ["# a"], [], ["text"])
md("markdown: bools are embedded like text", True, [p(t("true"))])
md("markdown: objects are reported", {"a": 1}, [], ["text"])
md("markdown: null text is empty", None, [], extra={"text": None})

# 段落と改行
md("markdown: a paragraph", "こんにちは、世界🌏", [p(t("こんにちは、世界🌏"))])
md("markdown: line breaks are kept, blank lines split paragraphs", "1行目\n2行目\n\n次の段落",
   [p(t("1行目\n2行目")), p(t("次の段落"))])
md("markdown: leading and trailing spaces of lines are dropped", "  前の空白  \n  後ろ", [p(t("前の空白\n後ろ"))])
md("markdown: CRLF and CR are line breaks", "a\r\nb\rc", [p(t("a\nb\nc"))])
md("markdown: NFD, variation selectors and ZWJ are kept", "\u304b\u3099❤️👨‍👩‍👧", [p(t("\u304b\u3099❤️👨‍👩‍👧"))])

# 見出し
md("markdown: headings 1 to 6", "# 一\n## 二\n### 三\n#### 四\n##### 五\n###### 六",
   [h(1, t("一")), h(2, t("二")), h(3, t("三")), h(4, t("四")), h(5, t("五")), h(6, t("六"))])
md("markdown: seven hashes is a paragraph", "####### 七", [p(t("####### 七"))])
md("markdown: a hash without a space is a paragraph", "#見出し", [p(t("#見出し"))])
md("markdown: closing hashes are dropped", "## 見出し ##  ", [h(2, t("見出し"))])
md("markdown: hashes inside a word stay", "# C#", [h(1, t("C#"))])
md("markdown: an empty heading", "#", [h(1)])
md("markdown: a heading interrupts a paragraph", "本文\n# 見出し\n続き", [p(t("本文")), h(1, t("見出し")), p(t("続き"))])
md("markdown: emphasis in a heading", "# **太字**の見出し", [h(1, t("太字", bold=True), t("の見出し"))])
md("markdown: four spaces before a hash is a paragraph", "    # 見出しでない", [p(t("# 見出しでない"))])

# 強調
md("markdown: bold, italic, strikethrough and code", "**太字**と*斜体*と~~取り消し~~と`コード`",
   [p(t("太字", bold=True), t("と"), t("斜体", italic=True), t("と"), t("取り消し", strike=True), t("と"), t("コード", code=True))])
md("markdown: underscores", "__太字__と_斜体_", [p(t("太字", bold=True), t("と"), t("斜体", italic=True))])
md("markdown: emphasis next to Japanese punctuation", "これは**「強調」**です", [p(t("これは"), t("「強調」", bold=True), t("です"))])
md("markdown: bold and italic together", "***両方***", [p(t("両方", bold=True, italic=True))])
md("markdown: italic inside bold", "**太字の中の*斜体*も**",
   [p(t("太字の中の", bold=True), t("斜体", bold=True, italic=True), t("も", bold=True))])
md("markdown: unclosed delimiters stay as text", "**閉じない と a * b と ~~半分", [p(t("**閉じない と a * b と ~~半分"))])
md("markdown: a single tilde is text", "~1~ と ~", [p(t("~1~ と ~"))])
md("markdown: underscores inside ASCII words stay", "snake_case_name", [p(t("snake_case_name"))])
md("markdown: an underscore after an ASCII letter does not open", "foo_bar_ baz", [p(t("foo_bar_ baz"))])
md("markdown: an underscore before an ASCII letter does not close", "foo _bar_baz", [p(t("foo _bar_baz"))])
md("markdown: underscores next to Japanese can emphasize", "日本_語_", [p(t("日本"), t("語", italic=True))])
md("markdown: space after an opener does not open", "** 太字でない**", [p(t("** 太字でない**"))])
md("markdown: ideographic space before a closer does not close", "**強調　**", [p(t("**強調　**"))])
md("markdown: crossing delimiters are not crossed", "*a **b* c**", [p(t("a b c", italic=True))])
md("markdown: emphasis across a line break", "**1行目\n2行目**", [p(t("1行目\n2行目", bold=True))])
md("markdown: emoji in bold", "**が❤️👨‍👩‍👧**", [p(t("が❤️👨‍👩‍👧", bold=True))])
md("markdown: three tildes keep one", "a~~~取り消し~~", [p(t("a~"), t("取り消し", strike=True))])
md("markdown: three tildes at the start of a line are a fence", "~~~取り消し~~", [code("", "取り消し~~")])

# エスケープ
md("markdown: backslash escapes ASCII punctuation", "\\*星\\* と \\# と \\\\", [p(t("*星* と # と \\"))])
md("markdown: backslash before other characters stays", "\\あ\\a", [p(t("\\あ\\a"))])

# 文の中のコード
md("markdown: code keeps emphasis marks", "`**x**`", [p(t("**x**", code=True))])
md("markdown: double backticks with a backtick inside", "`` a ` b ``", [p(t("a ` b", code=True))])
md("markdown: an unclosed backtick stays", "`閉じない", [p(t("`閉じない"))])
md("markdown: line breaks in code become spaces", "`a\nb`", [p(t("a b", code=True))])
md("markdown: only spaces in code are kept", "`  `", [p(t("  ", code=True))])

# リンク
md("markdown: a link", "続けると[利用規約](https://example.com/terms)に同意",
   [p(t("続けると"), t("利用規約", link="https://example.com/terms"), t("に同意"))])
md("markdown: emphasis inside and around a link", "**[太字の*リンク*](u)**",
   [p(t("太字の", bold=True, link="u"), t("リンク", bold=True, italic=True, link="u"))])
md("markdown: a url with a space is not a link", "[a](b c)", [p(t("[a](b c)"))])
md("markdown: brackets without a url stay", "[注] と [a] (b)", [p(t("[注] と [a] (b)"))])
md("markdown: nested brackets in the link text", "[[1]](#note)", [p(t("[1]", link="#note"))])
md("markdown: no links inside a link", "[a [b](c) d](e)", [p(t("a [b](c) d", link="e"))])
md("markdown: an autolink", "<https://example.com/a?b=1>", [p(t("https://example.com/a?b=1", link="https://example.com/a?b=1"))])
md("markdown: angle brackets that are not a link stay", "<a> と <b c:d>", [p(t("<a> と <b c:d>"))])
md("markdown: an image shows its alt text as a link", "![画像](u)", [p(t("!"), t("画像", link="u"))])
md("markdown: code inside link text", "[`x`](u)", [p(t("x", code=True, link="u"))])

# 箇条書き
md("markdown: bullets", "- りんご\n- みかん", [ul([t("りんご")], [t("みかん")])])
md("markdown: ordered from 1", "1. 一\n2. 二", [ol(1, [t("一")], [t("二")])])
md("markdown: ordered keeps the first number and a paren", "3) 三\n9) 四", [ol(3, [t("三")], [t("四")])])
md("markdown: different bullets start a new list", "- a\n* b\n+ c", [ul([t("a")]), ul([t("b")]), ul([t("c")])])
md("markdown: dot and paren lists are different", "1. a\n2) b", [ol(1, [t("a")]), ol(2, [t("b")])])
md("markdown: a blank line between items keeps the list", "- a\n\n- b", [ul([t("a")], [t("b")])])
md("markdown: continuation lines join the item", "- a\n  続き\n- b", [ul([t("a\n続き")], [t("b")])])
md("markdown: a paragraph after a blank line ends the list", "- a\n\n本文", [ul([t("a")]), p(t("本文"))])
md("markdown: nested markers become items of the same list", "- a\n  - b", [ul([t("a")], [t("b")])])
md("markdown: ten digits is not a list", "1234567890. x", [p(t("1234567890. x"))])
md("markdown: nine digits is a list", "123456789. x", [ol(123456789, [t("x")])])
md("markdown: a marker without a space is text", "-a と 1.b", [p(t("-a と 1.b"))])
md("markdown: an empty item", "-\n- b", [ul([], [t("b")])])
md("markdown: a list interrupts a paragraph", "本文\n- a", [p(t("本文")), ul([t("a")])])
md("markdown: emphasis in items", "- **太字**の項目", [ul([t("太字", bold=True), t("の項目")])])

# 区切り線
md("markdown: dividers", "---\n***\n* * *\n___", [HR, HR, HR, HR])
md("markdown: two dashes are text", "--", [p(t("--"))])
md("markdown: a divider between paragraphs", "a\n---\nb", [p(t("a")), HR, p(t("b"))])
md("markdown: a divider ends a list", "- a\n---", [ul([t("a")]), HR])
md("markdown: mixed marks are not a divider", "-*-", [p(t("-*-"))])

# コードのかたまり
md("markdown: a fenced code block", "```swift\nlet a = 1\n**太字でない**\n```",
   [code("let a = 1\n**太字でない**", "swift")])
md("markdown: an unclosed fence runs to the end", "```\na\n\nb", [code("a\n\nb")])
md("markdown: tilde fences and a longer closer", "~~~ py extra\nx\n~~~~", [code("x", "py")])
md("markdown: a shorter closer does not close", "````\na\n```\n````", [code("a\n```")])
md("markdown: indentation of the fence is removed", "  ```\n  a\n   b\nc\n  ```", [code("a\n b\nc")])
md("markdown: a fence interrupts a paragraph", "本文\n```\nx\n```\n後", [p(t("本文")), code("x"), p(t("後"))])
md("markdown: an empty code block", "```\n```", [code("")])
md("markdown: backticks in the info string are not a fence", "``` a`b\nx", [p(t("``` a`b\nx"))])

# props
md("markdown: link color and code background", "[a](u) `c`",
   [p(t("a", link="u", color="#FF0000FF"), t(" "), t("c", code=True))],
   code_bg="#EEEEEEFF", extra={"linkColor": "#f00", "codeBackground": "#eee"}, link_color="#FF0000FF")
md("markdown: spacing", "a", [p(t("a"))], spacing=8, extra={"spacing": 8})
md("markdown: bad props are reported and use the defaults", "a", [p(t("a"))], ["linkColor", "codeBackground", "spacing"],
   extra={"linkColor": "blue", "codeBackground": 1, "spacing": -1})
md("markdown: keys from a newer version are not reported (section 17)", "a", [p(t("a"))], extra={"tables": True})

# リンクの文字の上限（500 コードポイント）。cap-1・cap はリンク、cap+1 は文字のまま。
LINK_TEXT = 500
for n, ok in ((LINK_TEXT - 1, True), (LINK_TEXT, True), (LINK_TEXT + 1, False)):
    label = "あ" * (n - 1) + "🌏"
    md(f"markdown: link text of {n} code points " + ("is a link" if ok else "is text"), f"[{label}](u)",
       [p(t(label, link="u"))] if ok else [p(t(f"[{label}](u)"))])

# 閉じから開きを探すのは 32 個まで。間の **y（開くだけ・2 つ）は、両方になれる閉じ a*b と 3 の倍数の決まりで組にならない。
for n, ok in ((30, True), (31, True), (32, False)):
    middle = "**y " * n
    md(f"markdown: an opener {n + 1} delimiters back " + ("is found" if ok else "is not searched"), f"*x {middle}a*b",
       [p(t(f"x {middle}a", italic=True), t("b"))] if ok else [p(t(f"*x {middle}a*b"))])

md("markdown: an autolink inside link text stays text", "[<https://a.b>](u)", [p(t("<https://a.b>", link="u"))])
md("markdown: a link with an empty URL", "[a]()", [p(t("a", link=""))])
md("markdown: a link with empty text leaves nothing", "前[](u)後", [p(t("前後"))])
md("markdown: a backslash at the end of a line stays", "a\\\nb", [p(t("a\\\nb"))])
md("markdown: an ideographic space after a fence stays in the language", "```\u3000swift\nx\n```", [code("x", "\u3000swift")])

# 長さの上限（コードポイント。絵文字 1 つは 1、NFD の「が」は 2）
LIMIT = 20000


def repeat(name, unit, count, length, issues=(), suffix="", spans=1, last=None):
    expect = {"length": length, "spanCount": spans}
    if last is not None:
        expect["lastSpan"] = last
    cases.append({"name": name, "type": "markdown", "textRepeat": [unit, count] + ([suffix] if suffix else []), "props": {},
                  "expect": expect, "issues": [f"invalidProp@props.{i}" for i in issues]})


repeat("markdown: cap-1 characters are read", "あ", LIMIT - 1, LIMIT - 1)
repeat("markdown: cap characters are read", "🌏", LIMIT, LIMIT)
repeat("markdown: cap+1 characters are cut to cap and reported", "あ", LIMIT + 1, LIMIT, ["text"])
repeat("markdown: cap+1 emoji are cut by code points, not UTF-16", "🌏", LIMIT + 1, LIMIT, ["text"])
# 1 つの段落の部分は 1000 まで。超えたら 1000 番目から後ろを飾らない 1 つの部分にまとめて報告する。
SPANS = 1000
repeat("markdown: cap-1 parts in a paragraph", "*あ*🌏", SPANS // 2 - 1, SPANS - 1, suffix="*あ*", spans=SPANS - 1, last=t("あ", italic=True))
repeat("markdown: cap parts in a paragraph", "*あ*🌏", SPANS // 2, SPANS, spans=SPANS, last=t("🌏"))
repeat("markdown: cap+1 parts are joined into one plain part", "*あ*🌏", SPANS // 2, SPANS + 1, ["text"], suffix="*あ*", spans=SPANS,
       last=t("🌏あ"))
repeat("markdown: NFD counts two code points per letter", "\u304b\u3099", LIMIT // 2 + 1, LIMIT, ["text"])

doc = {
    "description": "markdown の解釈（仕様 13.7 節）。表の形は basic.json と同じ。blocks の部分は短い形: text と、指定のあるものだけ bold・italic・strike・code（等幅で codeBackground の塗り）・link（URL の文字列）・color。expect.linkColor は解決したリンクの色（既定 #007AFFFF）で、リンクの部分の色はこれと同じ（color を書かない行は既定の色）。textRepeat [文字, 数, 後ろに足す文字（省略可）] の行は props.text をその文字の繰り返し（と後ろの文字）にして読み、最初のかたまりの expect.length（部分の文字数の和。コードポイント）・expect.spanCount（部分の数）・expect.lastSpan（あれば、最後の部分）と報告だけを比べる。色は #RRGGBBAA（大文字）",
    "cases": cases,
}
out = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
if len(sys.argv) > 1:
    open(sys.argv[1], "w").write(out)
else:
    sys.stdout.write(out)
