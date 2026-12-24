"""`html` の解釈のテスト表（schema/samples/components/html.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13.7.1 節）から決めて手で書いている。表の形は components/markdown.json と同じで、
部品は `markdown`（読んだ後の形が同じ）。かたまりには、字下げの段があれば indent、画像は url・alt・width・height・aspectRatio・link を書く。

    python3 schema/tools/gen_html.py schema/samples/components/html.json
"""
import json
import sys
from html.entities import name2codepoint

cases = []
CODE_BG = "#7676801F"
LINK = "#007AFFFF"


def html(name, text, blocks, issues=(), extra=None, spacing=12, code_bg=CODE_BG, link_color=LINK):
    props = {} if text is None else {"text": text}
    props.update(extra or {})
    cases.append({"name": f"html: {name}", "type": "html", "props": props,
                  "expect": {"component": "markdown", "blocks": blocks, "spacing": spacing, "codeBackground": code_bg,
                             "linkColor": link_color},
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


def t(text, **kw):
    return {"text": text, **kw}


def spans(values):
    return [t(v) if isinstance(v, str) else v for v in values]


def p(*values):
    return {"type": "paragraph", "spans": spans(values)}


def h(level, *values):
    return {"type": "heading", "level": level, "spans": spans(values)}


def items(values):
    return [spans(v if isinstance(v, (list, tuple)) else [v]) for v in values]


def ul(*values):
    return {"type": "list", "ordered": False, "start": 0, "items": items(values)}


def ol(start, *values):
    return {"type": "list", "ordered": True, "start": start, "items": items(values)}


def code(text):
    return {"type": "code", "text": text, "language": None}


def img(url, alt=None, width=None, height=None, link=None):
    return {"type": "image", "url": url, "alt": alt, "width": width, "height": height,
            "aspectRatio": min(max(width / height, 1 / 20), 20) if width and height else 1.5, "link": link}


def ind(level, block):
    return {**block, "indent": level}


def cell(row, column, *values, rows=1, columns=1, head=False, align=None):
    """表のマス。head なら太字の見出し。"""
    text = [t(v, bold=True) if head and isinstance(v, str) else v for v in values]
    return {"row": row, "column": column, "rowSpan": rows, "columnSpan": columns, "header": head, "align": align,
            "spans": spans(text)}


def table(row_count, column_count, *cells_):
    return {"type": "table", "columnCount": column_count, "rowCount": row_count, "cells": list(cells_)}


HR = {"type": "divider"}

# 空・文字でないもの
html("no text", None, [])
html("an empty string", "", [])
html("only white space and empty tags", " \n<p> </p><div></div><b></b><ul><li></li></ul>", [])
html("a number is read as text", 12, [p("12")])
html("an array is reported", ["<b>"], [], ["text"])
html("plain text is a paragraph", "おはよう 🌏", [p("おはよう 🌏")])

# 段落と空白
html("paragraphs", "<p>一つ目</p><p>二つ目</p>", [p("一つ目"), p("二つ目")])
html("text around paragraphs", "前<p>中</p>後", [p("前"), p("中"), p("後")])
html("white space collapses to one space", "<p>  a \n\t b  <b> c </b> d </p>", [p("a b ", t("c ", bold=True), "d")])
html("white space between blocks is dropped", "<div>\n  <p>a</p>\n  <p>b</p>\n</div>", [p("a"), p("b")])
html("no-break and ideographic spaces are kept", "<p>a&nbsp;&nbsp;b　c</p><p>&nbsp;</p>", [p("a\u00a0\u00a0b　c"), p("\u00a0")])
html("line breaks", "<p>a<br>b<br/> c <br />\n d</p>", [p("a\nb\nc\nd")])
html("line breaks at the ends are dropped, in the middle are kept", "<p><br>a<br><br>b<br><br></p>", [p("a\n\nb")])
html("a closing br is a line break", "a</br>b", [p("a\nb")])
html("nested divs and sections cut paragraphs", "<section>a<div>b<div>c</div>d</div></section>e", [p("a"), p("b"), p("c"), p("d"), p("e")])
html("an open p closes at the next block", "<p>a<p>b<div>c</div>", [p("a"), p("b"), p("c")])
html("a block inside p closes the p", "<p>a<ul><li>b</ul>c</p>", [p("a"), ul("b"), p("c")])
html("NFD, variation selectors and joined emoji are kept", "<p>か\u3099 <b>❤️</b>👨‍👩‍👧</p>", [p("か\u3099 ", t("❤️", bold=True), "👨‍👩‍👧")])

# 文の中の飾り
html("bold and italic", "<strong>a</strong><b>b</b><em>c</em><i>d</i>", [p(t("ab", bold=True), t("cd", italic=True))])
html("strike, underline and code", "<s>a</s><del>b</del><u>c</u><ins>d</ins><code>e</code>",
     [p(t("ab", strike=True), t("cd", textDecoration="underline"), t("e", code=True))])
html("nested marks stack, strike wins over underline", "<b>a<i>b<u>c<s>d</s></u></i></b>e",
     [p(t("a", bold=True), t("b", bold=True, italic=True), t("c", bold=True, italic=True, textDecoration="underline"),
        t("d", bold=True, italic=True, strike=True), "e")])
html("marks closed in the wrong order", "<b>a<i>b</b>c</i>d", [p(t("a", bold=True), t("b", bold=True, italic=True), "cd")])
html("a mark around blocks", "<b><p>a</p><p>b</p></b>c", [p(t("a", bold=True)), p(t("b", bold=True)), p("c")])
html("a mark is closed with its paragraph", "<p><b>a</p>b", [p(t("a", bold=True)), p("b")])
html("a mark in a paragraph goes on into a block", "<p>x<strong>a<ul><li>b</li></ul>c</strong>d</p>e",
     [p("x", t("a", bold=True)), ul([t("b", bold=True)]), p(t("c", bold=True), "d"), p("e")])
html("a link in a paragraph goes on into a block", "<p><a href=/x><div>a<img src=b.png></div></a>c</p>",
     [p(t("a", link="/x")), {"type": "image", "url": "b.png", "alt": None, "width": None, "height": None, "aspectRatio": 1.5, "link": "/x"}, p("c")])
html("unknown tags in NFC and NFD are different tags", "<b>a<x\u00e9><i>b</xe\u0301>c", [p(t("a", bold=True), t("bc", bold=True, italic=True))])
html("tag names ignore case", "<P>a<STRONG>b</Strong></p>", [p("a", t("b", bold=True))])
html("unknown tags leave their text", "<p>a<span style=\"color:red\">b</span><x-y>c</x-y><font>d</font></p>", [p("abcd")])
html("closing tags without an opening are ignored", "a</b></div></li></table>b", [p("ab")])
html("a closing p without an opening cuts the paragraph", "a</p>b</p></p>c", [p("a"), p("b"), p("c")])

# 見出し
html("headings", "".join(f"<h{n}>{n}</h{n}>" for n in range(1, 7)), [h(n, str(n)) for n in range(1, 7)])
html("h7 is an unknown tag", "<h7>a</h7>b", [p("ab")])
html("a heading with marks closed by another heading tag", "<h2>a<em>b</em></h3>c", [h(2, "a", t("b", italic=True)), p("c")])
html("a heading split by a line break", "<h1>a<br>b</h1>", [h(1, "a\nb")])

# 箇条書き
html("an unordered list", "<ul><li>a</li><li>b <b>c</b></li></ul>", [ul("a", ["b ", t("c", bold=True)])])
html("an ordered list", "<ol>\n<li>a</li>\n<li>b</li>\n</ol>", [ol(1, "a", "b")])
html("li without closing tags", "<ol><li>a<li>b</ol>", [ol(1, "a", "b")])
html("start", "<ol start=5><li>a<li>b</ol>", [ol(5, "a", "b")])
html("start that is not a number", "<ol start=x><li>a</ol><ol start=''><li>b</ol>", [ol(1, "a"), ol(1, "b")])
html("start with a sign and trailing letters", "<ol start=' -3px'><li>a<li>b</ol>", [ol(-3, "a", "b")])
html("start of 9 digits, 10 digits are ignored", "<ol start=999999999><li>a</ol><ol start=1000000000><li>b</ol>", [ol(999999999, "a"), ol(1, "b")])
html("value starts a new number", "<ol><li>a<li value=5>b<li>c</ol>", [ol(1, "a"), ol(5, "b", "c")])
html("two lists in a row stay apart", "<ul><li>a</ul><ul><li>b</ul>", [ul("a"), ul("b")])
html("paragraphs in an item join with a line break", "<ul><li><p>a</p><p>b</p></li><li><p>c</p></li></ul>", [ul("a\nb", "c")])
html("a nested list", "<ol><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ol>", [ol(1, "a"), ind(1, ul("b", "c")), ol(2, "d")])
html("a list right inside a list is one level deeper", "<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>", [ul("a"), ind(1, ul("b")), ul("c")])
html("text after a nested list", "<ul><li>a<ul><li>b</ul>c<li>d</ul>", [ul("a"), ind(1, ul("b")), ind(1, p("c")), ul("d")])
html("an empty item still counts", "<ol><li>a<li><li>c</ol>", [ol(1, "a"), ol(3, "c")])
html("li outside a list", "<li>a<li>b", [ul("a", "b")])
html("a heading in an item is bold", "<ul><li><h3>a</h3>b</li></ul>", [ul([t("a", bold=True), "\nb"])])
html("a second heading in an item", "<ul><li>a<h3>b</h3></ul>", [ul("a"), ind(1, h(3, "b"))])
html("indent stops at 8", "<ul><li>" * 10 + "a", [ind(8, ul("a"))])
html("a definition list", "<dl><dt>a<dd>b<dt>c<dd>d</dl>", [p("a"), ind(1, p("b")), p("c"), ind(1, p("d"))])
html("a blockquote", "<blockquote><p>a</p><blockquote>b</blockquote></blockquote>c", [ind(1, p("a")), ind(2, p("b")), p("c")])

# コード・区切り線
html("a code block keeps white space", "<pre><code>a  b\n  c &lt;\n</code></pre>", [code("a  b\n  c <")])
html("a code block drops one leading line break", "<pre>\n\na\r\nb\rc</pre>", [code("\na\nb\nc")])
html("a code block drops only one leading CR", "<pre>\r\r\na</pre><pre>\r\r\ra</pre>", [code("\na"), code("\n\na")])
html("a code block with only white space", "<pre> \n </pre>", [])
html("a code block in an item", "<ul><li>a<pre>b</pre></ul>", [ul("a"), ind(1, code("b"))])
html("a divider", "a<hr>b<p>c<hr/>d", [p("a"), HR, p("b"), p("c"), HR, p("d")])

# 文字参照
html("references", "&lt;b&gt; &amp;amp; &quot;&apos; &copy; &yen;", [p("<b> &amp; \"' © ¥")])
html("numbered references", "&#12354;&#x3042;&#X1F30F;", [p("ああ🌏")])
html("references out of range", "a&#0;&#xD800;&#x110000;&#99999999999;b", [p("a" + "\ufffd" * 4 + "b")])
html("Windows-1252 numbers", "&#128;&#147;&#x81;", [p("€“\u0081")])
html("not a reference", "a & b &x; &amp &#; &#x; &#xG; &Copy; & &", [p("a & b &x; &amp &#; &#x; &#xG; &Copy; & &")])
html("a reference does not collapse or make a tag", "a&#32;&#32;b&#60;i>", [p("a b<i>")])
names = sorted({**name2codepoint, "apos": 0x27}.items())
html("every named reference", "<pre>" + "".join(f"&{k};" for k, _ in names) + "</pre>", [code("".join(chr(v) for _, v in names))])

# リンク
html("a link", "<a href=\"https://example.com/a?b=1&amp;c=2\">見る</a>", [p(t("見る", link="https://example.com/a?b=1&c=2"))])
html("a link with marks", "x<a href=/p><b>a</b>b</a>y", [p("x", t("a", bold=True, link="/p"), t("b", link="/p"), "y")])
html("mail, telephone, app and anchor links", "<a href=mailto:a@example.com>a</a><a href=tel:0312345678>b</a><a href=app://x>c</a><a href=#top>d</a>",
     [p(t("a", link="mailto:a@example.com"), t("b", link="tel:0312345678"), t("c", link="app://x"), t("d", link="#top"))])
html("a link without a scheme gets https", "<a href='//example.com/a'>a</a>", [p(t("a", link="https://example.com/a"))])
html("two slashes made by removing a line break", "<a href='/\n/example.com/a'>a</a><img src='/\t/example.com/b'>",
     [p(t("a", link="https://example.com/a")), {"type": "image", "url": "https://example.com/b", "alt": None, "width": None, "height": None,
                                                "aspectRatio": 1.5, "link": None}])
html("URLs in NFC and NFD are different links", "<a href=/\u00e9>a</a><a href=/e\u0301>b</a>", [p(t("a", link="/\u00e9"), t("b", link="/e\u0301"))])
html("script links are not links", "<a href='javascript:alert(1)'>a</a><a href=' JaVa\tScript:x'>b</a><a href='&#106;avascript:x'>c</a>"
     "<a href=vbscript:x>d</a><a href=data:text/html,x>e</a>", [p("abcde")])
html("no href and an empty href", "<a>a</a><a href=''>b</a><a name=x>c</a>", [p("abc")])
html("an open link closes at the next link", "<a href=/a>a<a href=/b>b</a>c", [p(t("a", link="/a"), t("b", link="/b"), "c")])
html("the link color and code background", "<a href=/a>a</a><code>b</code>", [p(t("a", link="/a", color="#FF0000FF"), t("b", code=True))],
     extra={"linkColor": "#FF0000", "codeBackground": "#00FF00", "spacing": 4}, spacing=4, code_bg="#00FF00FF", link_color="#FF0000FF")

# 画像
html("an image cuts the paragraph", "<p>a<img src=\"https://example.com/a.png\" alt=\"青い 皿\">b</p>",
     [p("a"), img("https://example.com/a.png", "青い 皿"), p("b")])
html("an image with a size", "<img src=a.png width=300 height=\"200px\">", [img("a.png", None, 300, 200)])
html("only a width", "<img src=a.png width=300>", [img("a.png", None, 300)])
html("a size in the style wins", "<img src=a.png width=9 style='max-width: 5px; WIDTH : 120.5PX;height:60px'><img src=b.png width=300 height=200 style='width:100%;height:auto'>",
     [img("a.png", None, 120, 60), img("b.png", None, 300, 200)])
html("the ratio stops at 1/20 and 20", "".join(f"<img src=a.png width={w} height={h}>" for w, h in [(100, 1999), (100, 2000), (100, 2001), (1999, 100), (2000, 100), (2001, 100), (1, 99999)]),
     [img("a.png", None, w, h) for w, h in [(100, 1999), (100, 2000), (100, 2001), (1999, 100), (2000, 100), (2001, 100), (1, 99999)]])
html("a lazy image uses data-src", "<img src='data:image/gif;base64,R0' data-src=a.png><img data-src=b.png><img src=c.png data-src=d.png><img src='data:x'>",
     [img("a.png"), img("b.png"), img("c.png"), img("data:x")])
html("sizes that are not numbers", "<img src=a.png width=100% height=0><img src=b.png width=auto height=100000>", [img("a.png"), img("b.png")])
html("an image without a scheme gets https", "<img src='//cdn.example.com/a.png'>", [img("https://cdn.example.com/a.png")])
html("an image in a link", "<a href=/p><img src=a.png>a</a>", [img("a.png", link="/p"), p(t("a", link="/p"))])
html("an image without a source leaves its alt", "<p>a <img alt=\"b  c\"></p>", [p("a b c")])
html("a tracking pixel is dropped", "a<img src=t.gif width=1 height=1><img src=t.gif width=0 height=0>b", [p("ab")])
html("superscripts are plain text", "10<sup>6</sup>", [p("106")])
html("an image in an item", "<ul><li><img src=a.png>b<li>c</ul>", [ind(1, img("a.png")), ul("b", "c")])

# 動かさないもの
html("scripts and styles are dropped", "a<script>document.write('<p>x</p>')</script><style>p{}</style><SCRIPT src=x></SCRIPT >b", [p("ab")])
html("an open script drops the rest", "a<script>x</scripty></b>", [p("a")])
html("embeds and forms", "<iframe src=x>i</iframe><object><p>o</p><object>o</object></object><video><source>v</video><svg><g><title>x</title></g></svg>"
     "<form>名前<input value=x><button>送る</button><select><option>1</select></form>", [p("名前送る")])
html("a self-closed svg", "<svg/>a", [p("a")])
html("event handlers and unknown attributes are ignored", "<p onclick=\"x()\" a='>' b=>a</p>", [p("a")])
html("comments, doctype and processing instructions", "<!DOCTYPE html><!-- a > <p>b</p> --><?php x ?>c<!---->d<![CDATA[e]]>", [p("cd")])
html("an open comment drops the rest", "a<!-- b <p>c</p>", [p("a")])
html("the page around the body", "<html><head><title>x</title><meta charset=utf-8></head><body>a</body></html>", [p("a")])

# 壊れた HTML
html("a less-than sign that is not a tag", "1 < 2 <3 a<", [p("1 < 2 <3 a<")])
html("an open tag at the end is dropped", "a<b", [p("a")])
html("an open attribute at the end is dropped", "a<a href=\"x>b</a>", [p("a")])
html("the first of the same attribute wins", "<a href=/a HREF=/b>a</a>", [p(t("a", link="/a"))])
html("attributes without spaces", "<a class='x'href='/a'>a</a>", [p(t("a", link="/a"))])

# 表
T = "<table>"
html("a table with omitted closes", T + "<tr><th>色</th><td>青</td></tr><tr><td>a<td>b</table>",
     [table(2, 2, cell(0, 0, "色", head=True), cell(0, 1, "青"), cell(1, 0, "a"), cell(1, 1, "b"))])
html("white space around the cells is dropped", "前\n" + T + "\n <tr>\n  <td> a\n b </td>\n  <td></td>\n </tr>\n</table>\n後",
     [p("前"), table(1, 2, cell(0, 0, "a b"), cell(0, 1)), p("後")])
html("thead comes first and tfoot last", T + "<tfoot><tr><td>f<td>f2</tfoot><tr><td>b<td>b2<thead><tr><th>h<th>h2</thead><tbody><tr><td>c<td>c2</table>",
     [table(4, 2, cell(0, 0, "h", head=True), cell(0, 1, "h2", head=True), cell(1, 0, "b"), cell(1, 1, "b2"), cell(2, 0, "c"), cell(2, 1, "c2"),
            cell(3, 0, "f"), cell(3, 1, "f2"))])
html("cells without a tr make one row", T + "<td>a<td>b<tr><td>c<td>d</tr><td>e<td>f</table>",
     [table(3, 2, cell(0, 0, "a"), cell(0, 1, "b"), cell(1, 0, "c"), cell(1, 1, "d"), cell(2, 0, "e"), cell(2, 1, "f"))])
html("a caption and text outside the cells come before the table", T + "<caption>サイズ <b>表</b></caption>迷子<tr>x<td>a<td>b</table>",
     [p("サイズ ", t("表", bold=True)), p("迷子"), p("x"), table(1, 2, cell(0, 0, "a"), cell(0, 1, "b"))])
html("paragraphs, headings and lists in a cell are joined by line breaks",
     T + "<tr><td><h3>題</h3><p>一<br>二</p><ul><li>三<ol start=3><li>四</ol><li>五</ul></td><td>b</td></tr></table>",
     [table(1, 2, cell(0, 0, t("題", bold=True), "\n一\n二\n• 三\n3. 四\n• 五"), cell(0, 1, "b"))])
html("marks and links in cells, and marks around the table", "<b><a href=/a>" + T + "<tr><td>a<td><i>b</i></table></a></b>",
     [table(1, 2, cell(0, 0, t("a", bold=True, link="/a")), cell(0, 1, t("b", bold=True, italic=True, link="/a")))])
html("a heading, pre and list around the table do not reach its cells", "<ol><li>x" + T + "<tr><td>a  b<td>c</table>y<li>z</ol>",
     [ol(1, "x"), ind(1, table(1, 2, cell(0, 0, "a b"), cell(0, 1, "c"))), ind(1, p("y")), ol(2, "z")])
html("alignment comes from style, align and the row",
     T + "<tr align=RIGHT><td>a<td align=center>b<td align=center style='color:red; TEXT-ALIGN : left !important'>c<td style=text-align:justify>d"
     "<tr><td style=text-align:end>e<td align=char>f<td style=text-align:inherit align=middle>g<td>h</table>",
     [table(2, 4, cell(0, 0, "a", align="end"), cell(0, 1, "b", align="center"), cell(0, 2, "c", align="start"), cell(0, 3, "d", align="start"),
            cell(1, 0, "e", align="end"), cell(1, 1, "f"), cell(1, 2, "g"), cell(1, 3, "h"))])
html("colspan and rowspan", T + "<tr><th rowspan=2>s<th colspan=2>t<tr><td>a<td>b<tr><td>c<td>d<td>e</table>",
     [table(3, 3, cell(0, 0, "s", head=True, rows=2), cell(0, 1, "t", head=True, columns=2), cell(1, 1, "a"), cell(1, 2, "b"),
            cell(2, 0, "c"), cell(2, 1, "d"), cell(2, 2, "e"))])
html("rowspan ends with its section, and 0 reaches the end of it",
     T + "<thead><tr><th rowspan=9>h<th>i</thead><tr><td rowspan=0>a<td>b<tr><td>c<tfoot><tr><td>d<td>e</table>",
     [table(4, 2, cell(0, 0, "h", head=True), cell(0, 1, "i", head=True), cell(1, 0, "a", rows=2), cell(1, 1, "b"), cell(2, 1, "c"),
            cell(3, 0, "d"), cell(3, 1, "e"))])
html("rowspan does not cross from a tbody to the next, nor to rows outside",
     T + "<tbody><tr><td rowspan=0>a<td>b</tbody><tbody><tr><td rowspan=5>c<td>d</tbody><tr><td>e<td>f</table>",
     [table(3, 2, cell(0, 0, "a"), cell(0, 1, "b"), cell(1, 0, "c"), cell(1, 1, "d"), cell(2, 0, "e"), cell(2, 1, "f"))])
html("a list in a heading cell is all bold, and the last text-align wins",
     T + "<tr><th><ul><li>a<li>b</ul><td style='text-align:left;text-align:right;text-align:x'>c</table>",
     [table(1, 2, cell(0, 0, "• a\n• b", head=True), cell(0, 1, "c", align="end"))])
html("spans that cannot be read are 1", T + "<tr><td colspan=0 rowspan=-2>a<td colspan=x rowspan=''>b<td colspan=-3>c<tr><td>d<td>e<td>f</table>",
     [table(2, 3, cell(0, 0, "a"), cell(0, 1, "b"), cell(0, 2, "c"), cell(1, 0, "d"), cell(1, 1, "e"), cell(1, 2, "f"))])
html("a colspan stops at a cell reaching down from above", T + "<tr><td>a<td rowspan=2>b<td>c<tr><td colspan=3>d<td>e</table>",
     [table(2, 3, cell(0, 0, "a"), cell(0, 1, "b", rows=2), cell(0, 2, "c"), cell(1, 0, "d"), cell(1, 2, "e"))])
html("columns and rows where no cell starts are removed", T + "<tr><td colspan=99>a<tr><td rowspan=3>b<td colspan=5>c<tr><tr><td>d</table>",
     [table(3, 2, cell(0, 0, "a", columns=2), cell(1, 0, "b", rows=2), cell(1, 1, "c"), cell(2, 1, "d"))])
html("a table without text is not drawn", T + "<tr><td> <td><br></table>", [])
html("a closing tag in a cell does not close tags outside the table", "<div><i>" + T + "<tr><td>a</i></div></ul>b<td>c</td></table>d</i></div>",
     [table(1, 2, cell(0, 0, t("ab", italic=True)), cell(0, 1, t("c", italic=True))), p(t("d", italic=True))])
html("tags opened in a cell end with it", T + "<tr><td><b>a<td>b</table>c", [table(1, 2, cell(0, 0, t("a", bold=True)), cell(0, 1, "b")), p("c")])
html("a link in a cell does not close a link outside", "<a href=/x>" + T + "<tr><td><a href=/y>a</a><td>b</table>c</a>",
     [table(1, 2, cell(0, 0, t("a", link="/y")), cell(0, 1, t("b", link="/x"))), p(t("c", link="/x"))])
html("a table in a quote is indented", "<blockquote>" + T + "<tr><td>a<td>b</table></blockquote>",
     [ind(1, table(1, 2, cell(0, 0, "a"), cell(0, 1, "b")))])
html("a cell with an image spreads the table into blocks", T + "<tr><td><img src=/a.png><td><p>b<p>c<tr><th>d<td></table>",
     [img("/a.png"), p("b"), p("c"), p(t("d", bold=True))])
html("one column spreads the table", T + "<tr><td>a<tr><td colspan=2>b</table>", [p("a"), p("b")])
html("a presentation table spreads", "<table role=' Presentation '><tr><td>a<td>b</table><table role=none><tr><td>c<td>d</table>", [p("a"), p("b"), p("c"), p("d")])
html("a rule or code in a cell spreads the table", T + "<tr><td>a<hr><td>b</table>" + T + "<tr><td><pre>c</pre><td>d</table>",
     [p("a"), HR, p("b"), code("c"), p("d")])
html("a table in a cell spreads the outer table", T + "<tr><td>左<td>" + T + "<caption>題<tr><td>a<td>b</table></table>",
     [p("左"), p("題"), table(1, 2, cell(0, 0, "a"), cell(0, 1, "b"))])
html("a one-cell table in a cell is only its text", T + "<tr><td>左<td>" + T + "<tr><td>右</table></table>",
     [table(1, 2, cell(0, 0, "左"), cell(0, 1, "右"))])
html("cap columns", T + "<tr>" + "<td>あ" * 12 + "</table>", [table(1, 12, *[cell(0, i, "あ") for i in range(12)])])
html("cap+1 columns spread the table", T + "<tr>" + "<td>あ" * 13 + "</table>", [p("あ")] * 13)
html("rows and cells without a table are paragraphs", "<tr><td>a</td><th>b</th></tr>c", [p("a"), p(t("b", bold=True)), p("c")])
html("NFD, variation selectors and joined emoji in cells are kept", T + "<tr><td>か\u3099<td>❤️👨‍👩‍👧</table>",
     [table(1, 2, cell(0, 0, "か\u3099"), cell(0, 1, "❤️👨‍👩‍👧"))])

# 上限（長さはコードポイント。タグも数える）
LIMIT = 50000


def repeat(name, unit, count, length, issues=(), suffix="", span_count=1, last=None):
    expect = {"length": length, "spanCount": span_count}
    if last is not None:
        expect["lastSpan"] = last
    cases.append({"name": f"html: {name}", "type": "html", "textRepeat": [unit, count] + ([suffix] if suffix else []), "props": {},
                  "expect": expect, "issues": [f"invalidProp@props.{i}" for i in issues]})


repeat("cap-1 characters are read", "あ", LIMIT - 1, LIMIT - 1)
repeat("cap characters are read", "🌏", LIMIT, LIMIT)
repeat("cap+1 characters are cut to cap and reported", "あ", LIMIT + 1, LIMIT, ["text"])
repeat("NFD counts two code points per letter", "か\u3099", LIMIT // 2 + 1, LIMIT, ["text"])
SPANS = 1000
repeat("cap-1 parts in a paragraph", "<b>あ</b>🌏", SPANS // 2 - 1, SPANS - 1, suffix="<b>あ</b>", span_count=SPANS - 1, last=t("あ", bold=True))
repeat("cap parts in a paragraph", "<b>あ</b>🌏", SPANS // 2, SPANS, span_count=SPANS, last=t("🌏"))
repeat("cap+1 parts are joined into one plain part", "<b>あ</b>🌏", SPANS // 2, SPANS + 1, ["text"], suffix="<b>あ</b>", span_count=SPANS, last=t("🌏あ"))
DEPTH = 256
repeat("the last mark within the depth is read", "<x>", DEPTH - 1, 1, suffix="<b>あ", last=t("あ", bold=True))
repeat("a mark over the depth leaves its text", "<x>", DEPTH, 1, suffix="<b>あ", last=t("あ"))
repeat("deep unclosed tags end", "<b><i>", 8000, 1, suffix="あ", last=t("あ", bold=True, italic=True))

doc = {
    "description": "html の解釈（仕様 13.7.1 節）。表の形は markdown.json と同じで、読んだ後の部品も markdown。かたまりの indent は字下げの段（無ければ字下げなし）。image の aspectRatio は枠の幅 ÷ 高さ。table の cells は置いたマス（row・column は 0 から。align が null ならノードの textAlign）。textRepeat の行は、最初のかたまりが段落のときの文字数・部分の数・最後の部分と報告だけを比べる",
    "cases": cases,
}
out = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
if len(sys.argv) > 1:
    open(sys.argv[1], "w", encoding="utf-8").write(out)
else:
    sys.stdout.write(out)
