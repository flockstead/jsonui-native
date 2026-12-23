"""一覧の行を横に払う操作（swipeActions。仕様 14.1 節）の判定のテスト表を作る。

- schema/samples/lists/swipe.json: 指の動き → 行のずれ（drag）、指を離したとき → 落ち着く先（settle）。
  JsonUISwipeGesture の dragged・settle・offset と同じ計算を、ここで別に書いて期待値にする。

使い方:
    python3 schema/tools/gen_swipe.py
"""
import json
import math

BUTTON_WIDTH = 74.0
FULL_SWIPE_RATIO = 0.6
FLING_VELOCITY = 300.0
RESISTANCE = 0.25


def reveal(count):
    return BUTTON_WIDTH * count


def usable_width(width):
    return math.isfinite(width) and width > 0


def dragged(raw, leading, trailing, full_swipe, width):
    """指の動きから決めた行のずれ `raw`（書き終わりの向きが正）を、描くずれに収める。"""
    if not math.isfinite(raw) or raw == 0:
        return 0.0
    count = leading if raw > 0 else trailing
    if count <= 0:
        return 0.0
    sign = 1.0 if raw > 0 else -1.0
    m = abs(raw)
    if full_swipe and usable_width(width):
        return sign * min(m, width)
    r = reveal(count)
    if m <= r:
        return sign * m
    return sign * (r + (m - r) * RESISTANCE)


def settle(offset, velocity, leading, trailing, full_swipe, width):
    """指を離したときの落ち着く先（closed / open / full と側）。"""
    if not math.isfinite(offset) or offset == 0:
        return ("closed", None)
    side = "leading" if offset > 0 else "trailing"
    count = leading if offset > 0 else trailing
    if count <= 0:
        return ("closed", None)
    m = abs(offset)
    if full_swipe and usable_width(width) and m >= width * FULL_SWIPE_RATIO:
        return ("full", side)
    v = 0.0 if math.isnan(velocity) else velocity
    opening = v if offset > 0 else -v
    if opening <= -FLING_VELOCITY:
        return ("closed", None)
    if opening >= FLING_VELOCITY:
        return ("open", side)
    return ("open", side) if m >= reveal(count) / 2 else ("closed", None)


def target(result, leading, trailing, width):
    kind, side = result
    if kind == "closed":
        return 0.0
    sign = 1.0 if side == "leading" else -1.0
    if kind == "open":
        return sign * reveal(leading if side == "leading" else trailing)
    return sign * (width if usable_width(width) else reveal(leading if side == "leading" else trailing))


def widths(count, revealed, full_swipe):
    """片側のボタンの幅（行の端に近い方から）。"""
    if count <= 0:
        return []
    if not math.isfinite(revealed) or revealed <= 0:
        return [0.0] * count
    if full_swipe and revealed > reveal(count):
        return [revealed - BUTTON_WIDTH * (count - 1)] + [BUTTON_WIDTH] * (count - 1)
    return [revealed / count] * count


def num(v):
    if isinstance(v, float) and math.isnan(v):
        return "NaN"
    if v == math.inf:
        return "Infinity"
    if v == -math.inf:
        return "-Infinity"
    return v


rows = []


def drag(name, raw, leading=2, trailing=1, full_swipe=False, width=375.0):
    rows.append({
        "name": name, "kind": "drag", "leading": leading, "trailing": trailing, "fullSwipe": full_swipe,
        "width": num(width), "offset": num(raw), "expect": {"offset": dragged(raw, leading, trailing, full_swipe, width)},
    })


def release(name, offset, velocity=0.0, leading=2, trailing=1, full_swipe=False, width=375.0):
    kind, side = settle(offset, velocity, leading, trailing, full_swipe, width)
    expect = {"settle": kind, "target": target((kind, side), leading, trailing, width)}
    if side is not None:
        expect["side"] = side
    rows.append({
        "name": name, "kind": "settle", "leading": leading, "trailing": trailing, "fullSwipe": full_swipe,
        "width": num(width), "offset": num(offset), "velocity": num(velocity), "expect": expect,
    })


def split(name, count, revealed, full_swipe=False):
    rows.append({
        "name": name, "kind": "widths", "count": count, "revealed": num(revealed), "fullSwipe": full_swipe,
        "expect": {"widths": widths(count, revealed, full_swipe)},
    })


# 払っている間のずれ。
drag("drag: no movement", 0)
drag("drag: toward the end reveals the leading buttons as is", 50)
drag("drag: toward the start reveals the trailing buttons as is", -30)
drag("drag: exactly all the leading buttons (cap)", 148)
drag("drag: one point past the buttons resists (cap+1)", 149)
drag("drag: far past the buttons resists by a quarter", 248)
drag("drag: one point before the buttons (cap-1)", 147)
drag("drag: a side without buttons does not move", -40, trailing=0)
drag("drag: a side without buttons does not move (leading)", 40, leading=0)
drag("drag: fullSwipe follows the finger past the buttons", 300, full_swipe=True)
drag("drag: fullSwipe stops at the row width", 500, full_swipe=True)
drag("drag: fullSwipe stops at the row width (trailing)", -500, full_swipe=True)
drag("drag: fullSwipe without a usable width resists like without fullSwipe", 248, full_swipe=True, width=0.0)
drag("drag: fullSwipe with an infinite width resists like without fullSwipe", 248, full_swipe=True, width=math.inf)
drag("drag: NaN does not move", math.nan)
drag("drag: infinity does not move", math.inf)
drag("drag: a negative zero does not move", -0.0)
drag("drag: the trailing side resists past its button too", -100)
drag("drag: no buttons on either side does not move", 60, leading=0, trailing=0)
drag("drag: fullSwipe with a NaN width resists like without fullSwipe", 248, full_swipe=True, width=math.nan)
drag("drag: fullSwipe with a negative width resists like without fullSwipe", 248, full_swipe=True, width=-375.0)

# 指を離したとき。
release("settle: closed stays closed", 0)
release("settle: less than half of the buttons closes", 73)
release("settle: exactly half of the buttons opens (>=)", 74)
release("settle: half of the trailing button opens", -37)
release("settle: less than half of the trailing button closes", -36.5)
release("settle: a fling toward opening opens even when short", 10, velocity=300)
release("settle: a fling just under the speed does not count (cap-1)", 10, velocity=299)
release("settle: a fling toward closing closes even when past half", 140, velocity=-300)
release("settle: a fling toward opening on the trailing side is negative", -10, velocity=-400)
release("settle: a fling toward closing on the trailing side is positive", -70, velocity=400)
release("settle: fullSwipe past 60% of the width runs the first button", 225, full_swipe=True)
release("settle: fullSwipe just under 60% of the width opens", 224.9, full_swipe=True)
release("settle: fullSwipe on the trailing side", -300, full_swipe=True)
release("settle: fullSwipe wins over a fling toward closing", 300, velocity=-2000, full_swipe=True)
release("settle: without fullSwipe a long swipe only opens", 300)
release("settle: fullSwipe without a usable width only opens", 300, full_swipe=True, width=0.0)
release("settle: a side without buttons closes", -60, trailing=0)
release("settle: NaN offset closes", math.nan)
release("settle: NaN velocity counts as no fling", 80, velocity=math.nan)
release("settle: an infinite velocity toward opening opens", 5, velocity=math.inf)
release("settle: a fling just over the speed opens (cap+1)", 10, velocity=301)
release("settle: a closing fling just under the speed keeps it open (cap-1)", 140, velocity=-299)
release("settle: an infinite velocity toward closing closes", 140, velocity=-math.inf)
release("settle: fullSwipe just over 60% of the width runs the first button (cap+1)", 225.1, full_swipe=True)
release("settle: no buttons on either side closes", 80, leading=0, trailing=0)
release("settle: buttons wider than the row still open to their full width", 120, leading=3, width=200.0)

# 片側のボタンの幅（行の端に近い方から。出した幅を分け合い、払い切れる側で幅を越えたら先頭が残りを取る）。
split("widths: half revealed shares the width", 2, 74)
split("widths: exactly all the buttons (cap)", 2, 148)
split("widths: one point before all the buttons (cap-1)", 2, 147)
split("widths: one point past the buttons without fullSwipe still shares (cap+1)", 2, 149)
split("widths: one point past the buttons with fullSwipe goes to the first button (cap+1)", 2, 149, full_swipe=True)
split("widths: exactly all the buttons with fullSwipe shares (cap)", 2, 148, full_swipe=True)
split("widths: far past the buttons with fullSwipe", 3, 375, full_swipe=True)
split("widths: one button", 1, 50)
split("widths: nothing revealed", 2, 0)
split("widths: a negative width is nothing", 2, -10)
split("widths: NaN is nothing", 2, math.nan)
split("widths: no buttons", 0, 100)

with open("schema/samples/lists/swipe.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "一覧の行を横に払う操作（swipeActions。仕様 14.1 節。JsonUISwipeGesture）。offset は行のずれ（pt / dp。行の書き終わりの向きが正 = "
            "leading のボタンが出る）。drag は指の動きから決めたずれ → 描くずれ（ボタンの無い側には動かない。ボタン 1 つの幅は 74、"
            "fullSwipe でなければボタンの幅を越えた分は 1/4 だけ動く。fullSwipe なら行の幅まで指に付いて動く）。settle は指を離したときのずれと速さ"
            "（pt / dp 毎秒。書き終わりの向きが正。NaN は 0）→ 落ち着く先（closed / open / full）と、そのときのずれ target。fullSwipe で行の幅の 60% 以上なら full"
            "（その側の先頭のボタンを押したのと同じ）、開く向きに 300 以上の速さなら open、閉じる向きに 300 以上なら closed、それ以外はその側のボタン全部の幅（74 × 個数）の半分以上で open。"
            "widths は片側のボタンの幅（行の端に近い方から）で、出した幅 revealed を等分し、fullSwipe でボタンの幅を越えたら先頭のボタンが残りを取る（0 以下・数でなければ 0）。幅が 0 以下・数でないときは fullSwipe を使わない。数でない値は \"Infinity\"・\"NaN\" と書く"
        ),
        "rows": rows,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
