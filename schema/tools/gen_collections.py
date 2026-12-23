"""list・grid・pager・swipeCards の props と、async の出し分けのテスト表を作る。

期待値は仕様（docs/spec/schema-v1.md の 14 節）から決めて手で書いている。

    python3 schema/tools/gen_collections.py schema/samples/components/collections.json schema/samples/async/async.json
"""
import json
import sys

MAX_ITEMS = 10000
cases = []


def case(name, type_, props, expect, issues=()):
    cases.append({"name": name, "type": type_, "props": props, "expect": expect,
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


def lst(entries, spacing=0, axis="vertical"):
    return {"component": "list", "axis": axis, "spacing": spacing, "entries": entries}


def grid(entries, columns=2, spacing=0):
    return {"component": "grid", "columns": columns, "spacing": spacing, "entries": entries}


def e(index, key):
    return {"index": index, "key": key}


products = [{"id": "p1", "name": "りんご🍎"}, {"id": "p2", "name": "みかん"}, {"id": 3, "name": "がき"}]

case("list: no key gives index keys", "list", {"items": ["a", "b"]}, lst([e(0, "i:0"), e(1, "i:1")]))
case("list: a key path into each item", "list", {"items": products, "key": "id"},
     lst([e(0, "k:p1"), e(1, "k:p2"), e(2, "k:3")]))
case("list: a nested key path", "list", {"items": [{"sku": {"code": "A-1"}}, {"sku": {"code": "日本"}}], "key": "sku.code"},
     lst([e(0, "k:A-1"), e(1, "k:日本")]))
case("list: number keys use the number format", "list", {"items": [{"id": 1.0}, {"id": 1e21}, {"id": -0.0}], "key": "id"},
     lst([e(0, "k:1"), e(1, "k:1e+21"), e(2, "k:0")]))
case("list: a missing or unusable key falls back to the index and is reported once", "list",
     {"items": [{"id": "a"}, {}, {"id": None}, {"id": True}, {"id": [1]}], "key": "id"},
     lst([e(0, "k:a"), e(1, "i:1"), e(2, "i:2"), e(3, "i:3"), e(4, "i:4")]), ["key"])
case("list: duplicate keys fall back to the index and are reported once", "list",
     {"items": [{"id": "a"}, {"id": "a"}, {"id": "b"}, {"id": "a"}], "key": "id"},
     lst([e(0, "k:a"), e(1, "i:1"), e(2, "k:b"), e(3, "i:3")]), ["key"])
case("list: a key that looks like a fallback does not collide", "list",
     {"items": [{"id": "i:1"}, {"id": "x"}], "key": "id"}, lst([e(0, "k:i:1"), e(1, "k:x")]))
case("list: NFC and NFD keys are different", "list",
     {"items": [{"id": "が"}, {"id": "が"}], "key": "id"}, lst([e(0, "k:が"), e(1, "k:が")]))
case("list: null and missing items are empty without a report", "list", {"items": None}, lst([]))
case("list: missing items", "list", {}, lst([]))
case("list: items that are not an array are reported", "list", {"items": {"a": 1}}, lst([]), ["items"])
case("list: items as a string", "list", {"items": "abc"}, lst([]), ["items"])
case("list: a key that is not a string is reported", "list", {"items": [1], "key": 5}, lst([e(0, "i:0")]), ["key"])
case("list: an empty key path is reported", "list", {"items": [1], "key": ""}, lst([e(0, "i:0")]), ["key"])
case("list: axis and spacing", "list", {"items": [], "axis": "horizontal", "spacing": 12},
     lst([], spacing=12, axis="horizontal"))
case("list: bad axis and spacing", "list", {"items": [], "axis": "diagonal", "spacing": -1}, lst([]), ["axis", "spacing"])
case("list: a key starting with a combining mark is still checked for duplicates", "list",
     {"items": [{"id": "\u0301x"}, {"id": "\u0301x"}], "key": "id"}, lst([e(0, "k:\u0301x"), e(1, "i:1")]), ["key"])
case("list: the number 1 and the string \"1\" are the same key", "list",
     {"items": [{"id": 1}, {"id": "1"}], "key": "id"}, lst([e(0, "k:1"), e(1, "i:1")]), ["key"])
case("list: -0 and 0 are the same key", "list",
     {"items": [{"id": -0.0}, {"id": 0}], "key": "id"}, lst([e(0, "k:0"), e(1, "i:1")]), ["key"])
case("list: emoji, variation selectors and ZWJ sequences are different keys", "list",
     {"items": [{"id": "❤️"}, {"id": "❤"}, {"id": "👨\u200d👩\u200d👧"}, {"id": "👨👩👧"}], "key": "id"},
     lst([e(0, "k:❤️"), e(1, "k:❤"), e(2, "k:👨\u200d👩\u200d👧"), e(3, "k:👨👩👧")]))
case("list: a key path through an array index", "list",
     {"items": [{"tags": ["夏"]}, {"tags": ["冬"]}], "key": "tags.0"}, lst([e(0, "k:夏"), e(1, "k:冬")]))
case("list: items that are arrays with key 0", "list", {"items": [["a"], ["b"]], "key": "0"}, lst([e(0, "k:a"), e(1, "k:b")]))
case("list: 01 is an object key, not an index", "list",
     {"items": [{"01": "z"}, ["a", "b"]], "key": "01"}, lst([e(0, "k:z"), e(1, "i:1")]), ["key"])
case("list: missing and duplicate keys are each reported once", "list",
     {"items": [{"tags": ["x"]}, {"tags": []}, {"tags": ["x"]}, {}, {"tags": ["x"]}], "key": "tags.0"},
     lst([e(0, "k:x"), e(1, "i:1"), e(2, "i:2"), e(3, "i:3"), e(4, "i:4")]), ["key", "key"])
# 上限の境界は項目が多いので、items を書かずに itemCount（items は 0, 1, … の数の配列）で与え、
# expect の entries の代わりに entryCount（描く項目の数。key は i:<添字>）で比べる。
for n, reported in [(MAX_ITEMS - 1, False), (MAX_ITEMS, False), (MAX_ITEMS + 1, True)]:
    cases.append({"name": f"list: {n} items", "type": "list", "itemCount": n, "props": {},
                  "expect": {"component": "list", "axis": "vertical", "spacing": 0, "entryCount": min(n, MAX_ITEMS)},
                  "issues": ["invalidProp@props.items"] if reported else []})

case("grid: defaults to 2 columns", "grid", {"items": ["a", "b", "c"]}, grid([e(0, "i:0"), e(1, "i:1"), e(2, "i:2")]))
case("grid: columns and spacing", "grid", {"items": [], "columns": 3, "spacing": 8}, grid([], columns=3, spacing=8))
case("grid: 12 columns", "grid", {"items": [], "columns": 12}, grid([], columns=12))
case("grid: 1 column", "grid", {"items": [], "columns": 1}, grid([], columns=1))
case("grid: 0 columns is reported", "grid", {"items": [], "columns": 0}, grid([]), ["columns"])
case("grid: 13 columns is reported", "grid", {"items": [], "columns": 13}, grid([]), ["columns"])
case("grid: fractional columns", "grid", {"items": [], "columns": 2.5}, grid([]), ["columns"])
case("grid: 11 columns", "grid", {"items": [], "columns": 11}, grid([], columns=11))
case("grid: 12.0 is 12", "grid", {"items": [], "columns": 12.0}, grid([], columns=12))
case("grid: a string column count is reported", "grid", {"items": [], "columns": "3"}, grid([]), ["columns"])
case("grid: key works like list", "grid", {"items": products[:2], "key": "id"}, grid([e(0, "k:p1"), e(1, "k:p2")]))


def pager(entries, bind=None, shows=True, color="#C8C8C8FF", active="#5F6368FF"):
    return {"component": "pager", "entries": entries, "bind": bind, "showsIndicator": shows,
            "indicatorColor": color, "indicatorActiveColor": active}


case("pager: defaults (no bind is fine, indicator on, default colors)", "pager", {"items": ["a", "b"]}, pager([e(0, "i:0"), e(1, "i:1")]))
case("pager: key works like list", "pager", {"items": products, "key": "id"}, pager([e(0, "k:p1"), e(1, "k:p2"), e(2, "k:3")]))
case("pager: bind is a path under state", "pager", {"items": [], "bind": "carousel.page"}, pager([], ["state", "carousel", "page"]))
case("pager: a Japanese bind path", "pager", {"items": [], "bind": "ページ"}, pager([], ["state", "ページ"]))
case("pager: null bind is not reported", "pager", {"items": [], "bind": None}, pager([]))
case("pager: a number bind is reported", "pager", {"items": [], "bind": 1}, pager([]), ["bind"])
case("pager: an unreadable bind path is reported", "pager", {"items": [], "bind": "a..b"}, pager([]), ["bind"])
case("pager: indicator off and colors", "pager",
     {"items": [], "showsIndicator": False, "indicatorColor": "#fff", "indicatorActiveColor": "#1A73E880"},
     pager([], shows=False, color="#FFFFFFFF", active="#1A73E880"))
case("pager: unreadable indicator props are reported and use the defaults", "pager",
     {"items": [], "showsIndicator": "yes", "indicatorColor": "red", "indicatorActiveColor": 1},
     pager([]), ["showsIndicator", "indicatorColor", "indicatorActiveColor"])
case("pager: items that are not an array are reported", "pager", {"items": "abc"}, pager([]), ["items"])



def swipe(entries, bind=None, visible=3, threshold=0.3, left="Swipe left", right="Swipe right"):
    return {"component": "swipeCards", "entries": entries, "bind": bind, "visibleCount": visible, "threshold": threshold,
            "leftLabel": left, "rightLabel": right}


case("swipeCards: defaults (no bind is fine)", "swipeCards", {"items": ["a", "b"]}, swipe([e(0, "i:0"), e(1, "i:1")]))
case("swipeCards: key works like list", "swipeCards", {"items": products, "key": "id"},
     swipe([e(0, "k:p1"), e(1, "k:p2"), e(2, "k:3")]))
case("swipeCards: bind is a path under state", "swipeCards", {"items": [], "bind": "deck.top"}, swipe([], ["state", "deck", "top"]))
case("swipeCards: a Japanese bind path", "swipeCards", {"items": [], "bind": "めくった数"}, swipe([], ["state", "めくった数"]))
case("swipeCards: an unreadable bind path is reported", "swipeCards", {"items": [], "bind": "a..b"}, swipe([]), ["bind"])
case("swipeCards: visibleCount 1", "swipeCards", {"items": [], "visibleCount": 1}, swipe([], visible=1))
case("swipeCards: visibleCount 5", "swipeCards", {"items": [], "visibleCount": 5.0}, swipe([], visible=5))
case("swipeCards: visibleCount 0 is reported", "swipeCards", {"items": [], "visibleCount": 0}, swipe([]), ["visibleCount"])
case("swipeCards: visibleCount 6 is reported", "swipeCards", {"items": [], "visibleCount": 6}, swipe([]), ["visibleCount"])
case("swipeCards: visibleCount 2.5 is reported", "swipeCards", {"items": [], "visibleCount": 2.5}, swipe([]), ["visibleCount"])
case("swipeCards: threshold up to 1", "swipeCards", {"items": [], "threshold": 1}, swipe([], threshold=1))
case("swipeCards: a small threshold", "swipeCards", {"items": [], "threshold": 0.05}, swipe([], threshold=0.05))
case("swipeCards: threshold 0 is reported", "swipeCards", {"items": [], "threshold": 0}, swipe([]), ["threshold"])
case("swipeCards: threshold over 1 is reported", "swipeCards", {"items": [], "threshold": 1.01}, swipe([]), ["threshold"])
case("swipeCards: a string threshold is reported", "swipeCards", {"items": [], "threshold": "0.5"}, swipe([]), ["threshold"])
case("swipeCards: labels in Japanese with emoji", "swipeCards", {"items": [], "leftLabel": "イマイチ👎", "rightLabel": "いいかも❤️"},
     swipe([], left="イマイチ👎", right="いいかも❤️"))
case("swipeCards: empty labels use the defaults", "swipeCards", {"items": [], "leftLabel": "", "rightLabel": None}, swipe([]))
case("swipeCards: an object label is reported and uses the default", "swipeCards", {"items": [], "leftLabel": {"a": 1}}, swipe([]),
     ["leftLabel"])
case("swipeCards: null bind is not reported", "swipeCards", {"items": [], "bind": None}, swipe([]))
case("swipeCards: visibleCount 1.0 is 1", "swipeCards", {"items": [], "visibleCount": 1.0}, swipe([], visible=1))
case("swipeCards: visibleCount -1 is reported", "swipeCards", {"items": [], "visibleCount": -1}, swipe([]), ["visibleCount"])
case("swipeCards: number and bool labels are text", "swipeCards", {"items": [], "leftLabel": 1, "rightLabel": True},
     swipe([], left="1", right="true"))
case("swipeCards: items that are not an array are reported", "swipeCards", {"items": 3}, swipe([]), ["items"])

async_cases = []


def acase(name, published, phase):
    async_cases.append({"name": name, "published": published, "expect": phase})


def pub(status, value=None, error=None):
    return {"status": status, "value": value, "error": error}


acase("success shows the content", pub("success", {"name": "りんご"}), "content")
acase("success with a null value still shows the content", pub("success"), "content")
acase("loading without a value shows loading", pub("loading"), "loading")
acase("idle without a value shows loading", pub("idle"), "loading")
acase("loading with an old value keeps the content", pub("loading", [1]), "content")
acase("idle with an initial value shows the content", pub("idle", {"items": []}), "content")
acase("error without a value shows the error", pub("error", None, {"message": "圏外です", "data": None}), "error")
acase("error with an old value keeps the content", pub("error", [1], {"message": "x", "data": None}), "content")
acase("false and 0 are values", pub("loading", False), "content")
acase("an empty string is a value", pub("loading", ""), "content")
acase("an unknown status shows loading", pub("done", 1), "loading")
acase("a source that is not published shows loading", None, "loading")
acase("not an object", "success", "loading")
acase("no value key at all", {"status": "loading"}, "loading")
acase("an error without a value key", {"status": "error", "error": {"message": "x", "data": None}}, "error")
acase("a status that is a number", {"status": 1, "value": 1}, "loading")
acase("an array", ["success"], "loading")
acase("status names are case-sensitive", pub("Success", 1), "loading")

with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "list・grid・pager・swipeCards の props の解釈。表の読み方は basic.json と同じ。entries は描く項目（index と key）。"
            "key は k:<値>（key のパスで引いた文字列・数値）か、引けない・重なったときの i:<添字>。"
            "itemCount があれば items は 0 から itemCount-1 までの数の配列で、entries の代わりに entryCount で数を比べる"
        ),
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "async ノードの出し分け。published は data.<source> の値（null は未公開）、expect は描くスロット"
            "（content / loading / error）"
        ),
        "cases": async_cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "collection cases,", len(async_cases), "async cases written")
