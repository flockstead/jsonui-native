"""一覧の行を指で並べ替える操作（list の reorder。仕様 14.1 節）のテスト表を作る。

- schema/samples/lists/reorder.json: props の読み方（parse）、置く番号（target）、端での流れる速さ（speed）、書く値（moved）。
  SduiListReorder と同じ計算を、ここで別に書いて期待値にする。

使い方:
    python3 schema/tools/gen_reorder.py           # 書き出す
    python3 schema/tools/gen_reorder.py --check   # 表と合うかを確かめる（CI）
"""
import json
import os
import random
import sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "samples", "lists", "reorder.json")
EDGE = 60.0
MAX_SPEED = 900.0
rows = []


def row(kind, name, expect, **fields):
    rows.append({"name": f"{kind}: {name}", "kind": kind, **fields, "expect": expect})


# ---- props（list の props として読む。expect は {bind, up, down} か null）----
EN = {"up": "Move up", "down": "Move down"}


def parse(name, props, expect, issues=()):
    row("parse", name, expect, props=props, issues=[f"invalidProp@props.{i}" for i in issues])


ON = {"bind": "blocks"}
parse("missing", {}, None)
parse("null", {"reorder": None}, None)
parse("bind only", {"reorder": ON}, {"bind": "state.blocks", **EN})
parse("a nested path", {"reorder": {"bind": "home.blocks"}}, {"bind": "state.home.blocks", **EN})
for tag, up, down in [("ja-JP", "上へ移動", "下へ移動"), ("zh-TW", "上移", "下移"), ("zh-CN", "上移", "下移"), ("ko", "위로 이동", "아래로 이동")]:
    parse(f"locale {tag}", {"reorder": {"bind": "blocks", "locale": tag}}, {"bind": "state.blocks", "up": up, "down": down})
parse("an unknown locale is reported and en is used", {"reorder": {"bind": "blocks", "locale": "fr"}}, {"bind": "state.blocks", **EN},
      ["reorder.locale"])
parse("bind is required", {"reorder": {}}, None, ["reorder.bind"])
parse("a null bind is missing", {"reorder": {"bind": None}}, None, ["reorder.bind"])
parse("bind is not a path", {"reorder": {"bind": "a..b"}}, None, ["reorder.bind"])
parse("bind is not a string", {"reorder": {"bind": 3}}, None, ["reorder.bind"])
parse("not an object", {"reorder": True}, None, ["reorder"])
parse("an unknown key is reported", {"reorder": {"bind": "blocks", "handle": True}}, {"bind": "state.blocks", **EN}, ["reorder.handle"])
parse("a horizontal list is not reordered", {"reorder": ON, "axis": "horizontal"}, None)
parse("a horizontal list still reports", {"reorder": {}, "axis": "horizontal"}, None, ["reorder.bind"])
parse("a sectioned list is not reordered", {"reorder": ON, "section": "date"}, None)


# ---- 置く番号 ----
def target(index, start, end, frames):
    centers = {i: (a + b) / 2 for i, a, b in frames}
    down = [i for i, c in centers.items() if i > index and end >= c]
    up = [i for i, c in centers.items() if i < index and start < c]
    return max(down) if down else min(up) if up else index


def stack(heights, gap=0, first=0, top=0):
    out, y = [], top
    for i, h in enumerate(heights):
        out.append([first + i, y, y + h])
        y += h + gap
    return out


def put(name, index, start, end, frames):
    row("target", name, target(index, start, end, frames), index=index, start=start, end=end, rows=frames)


EVEN = stack([50] * 5, gap=10)
put("not moved", 1, 60, 110, EVEN)
put("just before the next center", 1, 94, 144, EVEN)
put("at the next center", 1, 95, 145, EVEN)
put("just after the previous center", 1, 26, 76, EVEN)
put("at the previous center", 1, 25, 75, EVEN)
put("just past the previous center", 1, 24, 74, EVEN)
# 間隔の無い同じ高さの行でちょうど真ん中に届くと、入れ替えた後は上の端が前の行の真ん中に重なる。戻さない。
FLUSH = stack([50] * 5)
put("flush rows: exactly at the next center", 1, 75, 125, FLUSH)
put("flush rows: does not go back right after the swap", 2, 75, 125, FLUSH)
put("two rows down at once", 1, 160, 210, EVEN)
put("past the end", 1, 900, 950, EVEN)
put("past the start", 3, -900, -850, EVEN)
put("the first row up", 0, -40, 10, EVEN)
put("the last row down", 4, 300, 350, EVEN)
put("the order of the rows does not matter", 1, 160, 210, EVEN[::-1])
put("only the drawn rows", 7, 400, 450, stack([50] * 3, first=6, top=330))
put("no rows", 2, 0, 50, [])
TALL = stack([40, 200, 40])
put("a short row over a tall one, before its center", 0, 99, 139, TALL)
put("a short row over a tall one, at its center", 0, 100, 140, TALL)
put("right after that swap it stays", 1, 100, 140, [[0, 0, 200], [1, 200, 240], [2, 240, 280]])
put("a tall row over a short one", 1, 60, 260, TALL)
put("a row without a height", 0, 10, 10, stack([0, 20, 20]))
rng = random.Random(20261223)
for n in range(40):
    frames = stack([rng.randrange(1, 200) for _ in range(rng.randrange(1, 8))], gap=rng.randrange(0, 20), first=rng.randrange(0, 5))
    i, a, b = rng.choice(frames)
    move = rng.randrange(-400, 400)
    put(f"random {n}", i, a + move, b + move, frames)


# ---- 端での速さ ----
def speed(position, picked, start, end):
    if end - start <= 0:
        return 0.0
    edge = min(EDGE, (end - start) / 4)
    if position < start + edge and position < picked:
        return -MAX_SPEED * min(1.0, (start + edge - position) / edge)
    if position > end - edge and position > picked:
        return MAX_SPEED * min(1.0, (position - (end - edge)) / edge)
    return 0.0


for name, position, start, end in [
    ("the middle", 300, 0, 600), ("at the top edge", 60, 0, 600), ("inside the top edge", 59, 0, 600), ("half way", 30, 0, 600),
    ("the top", 0, 0, 600), ("above the top", -100, 0, 600), ("at the bottom edge", 540, 0, 600), ("inside the bottom edge", 541, 0, 600),
    ("the bottom", 600, 0, 600), ("below the bottom", 900, 0, 600), ("a viewport that does not start at 0", 110, 100, 700),
    ("a short viewport uses a quarter", 20, 0, 100), ("a short viewport, the middle", 50, 0, 100), ("no height", 0, 0, 0), ("upside down", 5, 10, 0),
]:
    middle = (start + end) / 2
    row("speed", name, speed(position, middle, start, end), position=position, picked=middle, start=start, end=end)
for name, position, picked in [("picked up at the top", 30, 30), ("picked up at the top, moved down", 40, 30), ("picked up at the top, moved up", 29, 30),
                               ("picked up at the bottom", 580, 580), ("picked up at the bottom, moved up", 570, 580),
                               ("picked up at the bottom, moved down", 581, 580), ("moved from the top to the bottom", 590, 10)]:
    row("speed", name, speed(position, picked, 0, 600), position=position, picked=picked, start=0, end=600)


# ---- 書く値 ----
def moved(name, current, items, start, to):
    ok = isinstance(current, list) and same(current, items) and start != to and 0 <= start < len(items) and 0 <= to < len(items)
    out = None
    if ok:
        out = list(items)
        out.insert(to, out.pop(start))
    row("moved", name, {"value": out, "mismatched": not (isinstance(current, list) and same(current, items))},
        current=current, items=items, **{"from": start}, to=to)


def same(a, b):
    """型・文字の並びまで同じか（true と 1 を分ける）。"""
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


ABC = [{"id": "a"}, {"id": "b"}, {"id": "c"}]
moved("down", ABC, ABC, 0, 2)
moved("up", ABC, ABC, 2, 0)
moved("next", ABC, ABC, 0, 1)
moved("the same place", ABC, ABC, 1, 1)
moved("from is out of range", ABC, ABC, 3, 0)
moved("to is out of range", ABC, ABC, 0, 3)
moved("negative", ABC, ABC, 0, -1)
moved("one was added meanwhile", ABC + [{"id": "d"}], ABC, 0, 1)
moved("one was changed meanwhile", [{"id": "a", "n": 1}, *ABC[1:]], ABC, 0, 1)
moved("bind is not there", None, ABC, 0, 1)
moved("bind is not an array", {"0": 1}, ABC, 0, 1)
moved("the items are a filtered view", ABC, ABC[:2], 0, 1)
moved("equal items", ["x", "x", "y"], ["x", "x", "y"], 0, 2)
moved("true is not 1", [True, 2], [1, 2], 0, 1)
moved("NFC is not NFD", ["\u304c", "a"], ["\u304b\u3099", "a"], 0, 1)
moved("emoji and NFD stay as they are", ["\u304b\u3099", "❤️", "日本"], ["\u304b\u3099", "❤️", "日本"], 0, 1)

table = {
    "description": "一覧の行を指で並べ替える操作の判定（仕様 14.1 節の reorder。SduiListReorder）。kind ごとに: parse は list の props → "
                   "{bind, up, down}（並べ替えないなら null）、target は index の行を start〜end へ動かしたときに置く番号（rows は [番号, 始まり, 終わり]）、"
                   "speed は指の位置とつかんだ所 → 流れる速さ、moved は bind の今の値 current と描いている項目 items → 書く値（書かないなら null）と、"
                   "別の並びだったか。生成は schema/tools/gen_reorder.py",
    "rows": rows,
}
text = json.dumps(table, ensure_ascii=False, indent=2) + "\n"
if sys.argv[1:] == ["--check"]:
    with open(OUT, encoding="utf-8") as f:
        if f.read() != text:
            sys.exit("lists/reorder.json is out of date: run python3 schema/tools/gen_reorder.py")
    print(f"ok ({len(rows)} rows)")
else:
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"wrote {len(rows)} rows")
