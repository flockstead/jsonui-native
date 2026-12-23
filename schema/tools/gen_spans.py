"""`text` の `spans`（部分ごとに装飾した文字）の解釈のテスト表（schema/samples/components/spans.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 13 節）から決めて手で書いている。表の形は components/basic.json と同じ。
spans を読んだ text の expect には、spans（各部分は全部のキーを書く。指定の無いものは null。isLink はリンクか）と linkColor を足す。
resolved のある行は、部分ごとに描く文字の見た目（ノードの文字の見た目に部分の指定を重ねたもの）も比べる。

    python3 schema/tools/gen_spans.py schema/samples/components/spans.json
"""
import json
import sys

cases = []

KEYS = ["text", "fontSize", "fontWeight", "color", "backgroundColor", "italic", "fontFamily", "textDecoration", "link", "isLink"]
STYLE_KEYS = ["fontSize", "fontWeight", "color", "italic", "fontFamily", "textDecoration"]


def span(**kw):
    s = {k: None for k in KEYS}
    s["text"] = ""
    s.update(kw)
    # link が null（無い）とリンクを見分ける（null を値に持つリンクにしてしまう誤りを、表で捕まえる）。
    s["isLink"] = s["link"] is not None
    return s


def case(name, props, text, spans, link_color=None, issues=(), theme=None, resolved=None):
    expect = {"component": "text", "text": text}
    if spans is not None:
        expect["spans"] = spans
        expect["linkColor"] = link_color
    c = {"name": name, "type": "text", "props": props, "expect": expect,
         "issues": [f"invalidProp@props.{i}" for i in issues]}
    if theme is not None:
        c["theme"] = theme
    if resolved is not None:
        # 部分ごとに描く文字の見た目（ノードの props の文字の見た目に部分の指定を重ねたもの。JsonUITextSpan.style）。
        c["resolved"] = [{k: r.get(k) for k in STYLE_KEYS} for r in resolved]
    cases.append(c)


THEME = {"colors": {"accent": "#0a84ff"}}

case("spans: missing keeps text only", {"text": "こんにちは"}, "こんにちは", None)
case("spans: null keeps text only", {"text": "こんにちは", "spans": None}, "こんにちは", None)
case("spans: empty array draws nothing", {"spans": []}, "", [])
case("spans: not an array is reported and text is drawn", {"text": "代わり", "spans": "太字"}, "代わり", None, issues=["spans"])
case("spans: an object is not an array", {"spans": {"text": "a"}}, "", None, issues=["spans"])
case("spans: terms link with theme color", {
    "spans": [
        {"text": "続けると "},
        {"text": "利用規約", "color": "@color/accent", "textDecoration": "underline", "link": "https://example.com/terms"},
        {"text": " に同意したことになります"},
    ]}, "", [
    span(text="続けると "),
    span(text="利用規約", color="#0A84FFFF", textDecoration="underline", link="https://example.com/terms"),
    span(text=" に同意したことになります"),
], link_color="#0A84FFFF", theme=THEME)
case("spans: every style key", {
    "spans": [{"text": "コード", "fontSize": 13, "fontWeight": "bold", "color": "#123", "backgroundColor": "#eeeeee80",
               "italic": True, "fontFamily": "monospace", "textDecoration": "strikethrough"}]}, "", [
    span(text="コード", fontSize=13, fontWeight=700, color="#112233FF", backgroundColor="#EEEEEE80", italic=True,
         fontFamily="monospace", textDecoration="strikethrough"),
])
case("spans: numeric weight, custom font and none decoration", {
    "spans": [{"text": "見出し", "fontWeight": 600, "fontFamily": "@font/brand", "textDecoration": "none", "italic": False}]}, "", [
    span(text="見出し", fontWeight=600, fontFamily="@font/brand", textDecoration="none", italic=False),
])
case("spans: text is embedded like text", {
    "spans": [{"text": 1.0}, {"text": False}, {"text": None}, {}]}, "", [
    span(text="1"), span(text="false"), span(text=""), span(text=""),
])
case("spans: Japanese, emoji, NFD and variation selectors are kept", {
    "spans": [{"text": "が"}, {"text": "❤️👨‍👩‍👧"}, {"text": "ＡＢＣ"}]}, "", [
    span(text="が"), span(text="❤️👨‍👩‍👧"), span(text="ＡＢＣ"),
])
case("spans: a bad props.text is still reported when spans are drawn", {"text": ["x"], "spans": [{"text": "a"}]}, "", [span(text="a")],
     issues=["text"])
case("spans: props.text is not drawn when spans are drawn", {"text": "使わない", "spans": [{"text": "使う"}]}, "使わない", [span(text="使う")])
case("spans: elements that are not objects are reported and skipped, null is skipped quietly", {
    "spans": ["a", None, 3, {"text": "残る"}]}, "", [span(text="残る")], issues=["spans.0", "spans.2"])
case("spans: bad values are reported at the span and fall back to unset", {
    "spans": [{"text": ["x"], "fontSize": 0, "fontWeight": 450, "color": "blue", "backgroundColor": 1, "italic": "yes",
               "fontFamily": "Comic", "textDecoration": "overline"}]}, "", [span(text="")],
    issues=["spans.0.text", "spans.0.fontSize", "spans.0.fontWeight", "spans.0.color", "spans.0.backgroundColor",
            "spans.0.italic", "spans.0.fontFamily", "spans.0.textDecoration"])
case("spans: unknown tokens are reported", {"spans": [{"text": "a", "color": "@color/nothing"}]}, "", [span(text="a")],
     issues=["spans.0.color"], theme=THEME)
case("spans: keys from a newer version are not reported (section 17)", {
    "spans": [{"text": "a", "onTap": {"type": "back"}, "mention": "u1"}]}, "", [span(text="a")])
case("spans: link keeps any non-null value", {
    "spans": [{"text": "@hana", "link": {"user": "u1"}}, {"text": "#夜空", "link": 3}, {"text": "空", "link": ""},
              {"text": "無し", "link": None}, {"text": "偽", "link": False}, {"text": "零", "link": 0}, {"text": "空の配列", "link": []}]}, "", [
    span(text="@hana", link={"user": "u1"}), span(text="#夜空", link=3), span(text="空", link=""), span(text="無し"),
    span(text="偽", link=False), span(text="零", link=0), span(text="空の配列", link=[]),
])
case("spans: the first link has no color, so links use the node color", {
    "spans": [{"text": "a", "color": "#f00"}, {"text": "b", "link": "1"}, {"text": "c", "link": "2", "color": "#0f0"}]}, "", [
    span(text="a", color="#FF0000FF"), span(text="b", link="1"), span(text="c", link="2", color="#00FF00FF"),
], link_color=None)
case("spans: link color when the first link has a color", {
    "spans": [{"text": "b", "link": "1", "color": "#00f"}, {"text": "c", "link": "2", "color": "#0f0"}]}, "", [
    span(text="b", link="1", color="#0000FFFF"), span(text="c", link="2", color="#00FF00FF"),
], link_color="#0000FFFF")

# 多い部分の表は大きくなるので、spanCount で「props.spans の前に {"text": "あ"} を spanCount 個足す」と書き、
# expect は部分の数（spanCount）だけを比べる（足した部分がどれも「あ」だけの部分であることはテストが確かめる）。
case("spans: a null link is not a link and does not pick the link color", {
    "spans": [{"text": "a", "color": "#f00", "link": None}, {"text": "b", "link": "x"}]}, "", [
    span(text="a", color="#FF0000FF"), span(text="b", link="x"),
], link_color=None)
case("spans: styles are laid over the node's text style", {
    "fontSize": 15, "fontWeight": "regular", "color": "#333333", "italic": True, "textDecoration": "underline",
    "textAlign": "center", "maxLines": 2,
    "spans": [
        {"text": "そのまま"},
        {"text": "太字", "fontWeight": "bold", "italic": False, "textDecoration": "none", "fontFamily": "serif"},
        {"text": "リンク1", "link": "1", "color": "#00f", "fontSize": 20},
        {"text": "リンク2", "link": "2", "color": "#0f0", "textDecoration": "strikethrough"},
    ]}, "", [
    span(text="そのまま"),
    span(text="太字", fontWeight=700, italic=False, textDecoration="none", fontFamily="serif"),
    span(text="リンク1", link="1", color="#0000FFFF", fontSize=20),
    span(text="リンク2", link="2", color="#00FF00FF", textDecoration="strikethrough"),
], link_color="#0000FFFF", resolved=[
    {"fontSize": 15, "fontWeight": 400, "color": "#333333FF", "italic": True, "textDecoration": "underline"},
    {"fontSize": 15, "fontWeight": 700, "color": "#333333FF", "italic": False, "fontFamily": "serif", "textDecoration": "none"},
    {"fontSize": 20, "fontWeight": 400, "color": "#0000FFFF", "italic": True, "textDecoration": "underline"},
    {"fontSize": 15, "fontWeight": 400, "color": "#0000FFFF", "italic": True, "textDecoration": "strikethrough"},
])
case("spans: links use the node color when the first link has no color", {
    "color": "#333", "spans": [{"text": "a", "link": 1}, {"text": "b", "link": 2, "color": "#0f0"}, {"text": "c", "color": "#f00"}]}, "", [
    span(text="a", link=1), span(text="b", link=2, color="#00FF00FF"), span(text="c", color="#FF0000FF"),
], link_color=None, resolved=[
    {"color": "#333333FF"}, {"color": "#333333FF"}, {"color": "#FF0000FF"},
])

LIMIT = 1000


def many(name, count, extra, kept, issues=()):
    cases.append({"name": name, "type": "text", "spanCount": count, "props": {"spans": extra},
                  "expect": {"component": "text", "text": "", "spanCount": kept, "linkColor": None},
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


many("spans: cap-1 spans are all kept", LIMIT - 1, [], LIMIT - 1)
many("spans: cap spans are all kept", LIMIT, [], LIMIT)
many("spans: cap+1 spans keep the first cap and are reported", LIMIT, [{"text": "捨てる"}], LIMIT, ["spans"])
many("spans: cap+1 with a bad element after the cap reports only the count", LIMIT, ["bad"], LIMIT, ["spans"])

doc = {
    "description": "text の spans（部分ごとに装飾した文字）の解釈。表の形は basic.json と同じ。spans を読んだ text の expect には spans（各部分の全部のキー。指定が無ければ null。isLink は link が null 以外か）と linkColor（最初のリンクの部分の color）を足す。resolved のある行は、部分ごとに描く文字の見た目（ノードの文字の見た目に部分の指定を重ねたもの）も比べる（キーは fontSize・fontWeight・color・italic・fontFamily・textDecoration。無ければ null）。spanCount のある行は、props.spans の前に {\"text\": \"あ\"} を spanCount 個足して読み、expect の spanCount（読んだ部分の数。どれも「あ」だけの部分）と比べる。色は #RRGGBBAA（大文字）。issues は invalidProp の場所（props の下）",
    "cases": cases,
}
out = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
if len(sys.argv) > 1:
    open(sys.argv[1], "w").write(out)
else:
    sys.stdout.write(out)
