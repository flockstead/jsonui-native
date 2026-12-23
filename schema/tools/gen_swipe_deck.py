"""swipeCards の、指の動きから決めること（JsonUISwipeDeck）のテスト表を作る。

期待値は仕様（docs/spec/schema-v1.md の 14.4 節）の式から決める。式の順（割ってから掛ける）は仕様と両実装で同じ。

    python3 schema/tools/gen_swipe_deck.py schema/samples/swipe/deck.json
"""
import json
import math
import sys

FLING = 800.0
MAX_ROT = 12.0
SCALE_STEP = 0.05
OFFSET_STEP = 12.0
EXIT = 1.5
INF = "Infinity"
NAN = "NaN"


def val(x):
    if x == INF:
        return math.inf
    if x == "-Infinity":
        return -math.inf
    if x == NAN:
        return math.nan
    return x


top = []


def t(name, value, count, expect, reported=False):
    top.append({"name": name, "value": value, "count": count, "expect": expect, "reported": reported})


t("null is the first card", None, 3, 0)
t("0", 0, 3, 0)
t("the last card", 2, 3, 2)
t("count means every card is gone", 3, 3, 3)
t("past the end is held at count", 4, 3, 3)
t("far past the end", 1e9, 3, 3)
t("negative is held at 0", -1, 3, 0)
t("2.0 is an integer", 2.0, 3, 2)
t("no items and null", None, 0, 0)
t("no items and 1 is held at 0", 1, 0, 0)
t("a fraction is reported", 1.5, 3, 0, True)
t("a string is reported", "1", 3, 0, True)
t("a bool is reported", True, 3, 0, True)
t("an array is reported", [1], 3, 0, True)

current = []


def c(name, bound, local, pending, count, expect):
    current.append({"name": name, "bound": bound, "local": local, "pending": pending, "count": count, "expect": expect})


c("bind decides", 2, 0, None, 5, 2)
c("without bind the renderer's number", None, 3, None, 5, 3)
c("a pending number wins until bind changes", 0, 0, 1, 5, 1)
c("a pending number past the end is the end", 4, 0, 5, 5, 5)
c("bind past the end is held at count", 9, 0, None, 5, 5)
c("a negative local number is held at 0", None, -2, None, 5, 0)
c("no items", None, 0, None, 0, 0)

decide = []


def expect_decide(offset, velocity, width, threshold):
    o, v, w = val(offset), val(velocity), val(width)
    if not (math.isfinite(o) and math.isfinite(v) and math.isfinite(w)) or w <= 0 or o == 0:
        return None
    sign = 1.0 if o > 0 else -1.0
    along = v * sign
    passed = (o * sign >= w * threshold and along > -FLING) or along >= FLING
    if not passed:
        return None
    return "right" if sign > 0 else "left"


def d(name, offset, velocity, width, threshold, expect):
    got = expect_decide(offset, velocity, width, threshold)
    assert got == expect, (name, got, expect)
    decide.append({"name": name, "offset": offset, "velocity": velocity, "width": width, "threshold": threshold, "expect": expect})


# 幅 300・割合 0.3 なら 90 で払い切る。cap-1・cap・cap+1。
d("just short of the distance returns", 89, 0, 300, 0.3, None)
d("exactly the distance swipes right", 90, 0, 300, 0.3, "right")
d("past the distance swipes right", 91, 0, 300, 0.3, "right")
d("left past the distance", -91, 0, 300, 0.3, "left")
d("left exactly the distance", -90, 0, 300, 0.3, "left")
d("left just short", -89, 0, 300, 0.3, None)
d("a fast flick swipes even when short", 10, 800, 300, 0.3, "right")
d("just under the flick speed returns", 10, 799, 300, 0.3, None)
d("a flick to the left", -10, -800, 300, 0.3, "left")
d("a flick against the offset does not swipe", 10, -2000, 300, 0.3, None)
d("past the distance but thrown back fast returns", 120, -800, 300, 0.3, None)
d("past the distance and thrown back slowly still swipes", 120, -799, 300, 0.3, "right")
d("no offset never swipes", 0, 5000, 300, 0.3, None)
d("threshold 1 needs the whole width", 299, 0, 300, 1, None)
d("threshold 1 at the whole width", 300, 0, 300, 1, "right")
d("zero width never swipes", 100, 0, 0, 0.3, None)
d("negative width never swipes", 100, 0, -10, 0.3, None)
d("a non-finite offset never swipes", INF, 0, 300, 0.3, None)
d("a non-finite velocity never swipes", 100, NAN, 300, 0.3, None)
d("a non-finite width never swipes", 100, 0, INF, 0.3, None)

shape = []


def progress(o, w, th):
    o, w, th = val(o), val(w), val(th)
    if not (math.isfinite(o) and math.isfinite(w)) or w <= 0 or not th > 0:
        return 0.0
    return min(max(abs(o) / (w * th), 0.0), 1.0)


def rotation(o, w):
    o, w = val(o), val(w)
    if not (math.isfinite(o) and math.isfinite(w)) or w <= 0:
        return 0.0
    r = min(max(o / w, -1.0), 1.0) * MAX_ROT
    return 0.0 if r == 0 else r


def s(name, offset, width, threshold):
    o = val(offset)
    shape.append({
        "name": name, "offset": offset, "width": width, "threshold": threshold,
        "progress": progress(offset, width, threshold),
        "rotation": rotation(offset, width),
        "leftOpacity": progress(offset, width, threshold) if o < 0 else 0.0,
        "rightOpacity": progress(offset, width, threshold) if o > 0 else 0.0,
    })


s("at rest", 0, 300, 0.3)
s("a little to the right", 30, 300, 0.3)
s("a little to the left", -45, 300, 0.3)
s("at the distance", 90, 300, 0.3)
s("past the distance stays at 1", 200, 300, 0.3)
s("the whole width tilts the most", 300, 300, 0.3)
s("past the width stays at the most tilt", -900, 300, 0.3)
s("threshold 1", 150, 300, 1)
s("zero width", 50, 0, 0.3)
s("a non-finite offset", NAN, 300, 0.3)
s("a non-finite width", 50, INF, 0.3)
s("threshold 0 is no progress", 50, 300, 0)
s("a NaN threshold is no progress", 50, 300, NAN)

stack = []


def lifted(depth, p):
    if depth <= 0:
        return 0.0
    p = min(max(p, 0.0), 1.0) if math.isfinite(val(p)) else 0.0
    return max(depth - p, 0.0)


def st(name, depth, p):
    lf = lifted(depth, p)
    stack.append({"name": name, "depth": depth, "progress": p, "scale": 1 - SCALE_STEP * lf, "offset": OFFSET_STEP * lf})


st("the top card", 0, 0)
st("the top card while dragging", 0, 0.5)
st("one below at rest", 1, 0)
st("one below halfway", 1, 0.5)
st("one below when the top is at the distance", 1, 1)
st("two below at rest", 2, 0)
st("two below at the distance", 2, 1)
st("four below", 4, 0.25)
st("progress over 1 is held at 1", 1, 3)
st("negative progress is held at 0", 2, -1)
st("negative depth is the top", -1, 0)
st("non-finite progress is 0", 1, NAN)

exits = []
for direction, width in [("right", 300), ("left", 300), ("right", 0), ("left", -5), ("right", INF)]:
    w = val(width)
    w = w if math.isfinite(w) and w > 0 else 0.0
    exits.append({"name": f"{direction} at width {width}", "direction": direction, "width": width,
                  "expect": (1 if direction == "right" else -1) * w * EXIT})

with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "swipeCards（仕様 14.4 節）の JsonUISwipeDeck。top は bind の値と項目の数からいちばん上のカードの番号（reported は invalidProp の報告）。current は描くときの番号（pending は払い終えて書いた番号、null は無し）。"
            "decide は指を離したときの横の動き・速さ・幅・割合から払った向き（null は戻す）。shape は横の動きからの進み具合・傾き（度）・"
            "左右に重ねる絵の不透明度。stack は上から depth 枚下のカードの縮め方とずらし。exit は飛ばす先。"
            "数の \"Infinity\"・\"NaN\" は文字列で書く（数に戻して渡す）。数は 1e-9 までの差を同じとみなす"
        ),
        "top": top, "current": current, "decide": decide, "shape": shape, "stack": stack, "exit": exits,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(top), len(decide), len(shape), len(stack), len(exits))
