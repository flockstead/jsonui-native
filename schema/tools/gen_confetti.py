"""紙吹雪（confetti）のテスト表を作る。

- schema/samples/components/confetti.json: props の解釈（表の形は components/basic.json と同じ）。
- schema/samples/confetti/frames.json: 時刻 → 各片の位置・向き・色（仕様 13 節。JsonUIComponent.Confetti の pieces）。

期待値は仕様から決めて、下の式で書いている（両実装はこの式を写す）。

    python3 schema/tools/gen_confetti.py
"""
import json
import math
import os

M = 0xFFFFFFFF

# 仕様 13 節の定数（両実装と同じ値）
DEFAULT_COUNT, MAX_COUNT = 100, 300
DEFAULT_DURATION, MIN_DURATION, MAX_DURATION = 4000, 1000, 10000
MAX_DELAY = 10000
MAX_COLORS = 16
DEFAULT_COLORS = ["#FFC107FF", "#FF5252FF", "#40C4FFFF", "#69F0AEFF", "#E040FBFF", "#FFFFFFFF"]
PIECE_DELAY = 220  # 片ごとの出だしのずれの上限（ミリ秒）
DRAG = 3.0  # 空気の抵抗（毎秒）
FALL = 150.0  # 落ちる速さの行き着く先（pt / dp 毎秒）
WOBBLE, WOBBLE_SPEED = 10.0, 4.0  # 横の揺れの幅（pt / dp）と速さ（ラジアン毎秒）
FADE = 900  # 終わりに向けて薄くなる長さ（ミリ秒。長さの半分を超えない）
MIN_SQUASH = 0.08
SHADE = 0.45


def mulberry32(seed):
    state = seed & M

    def next_random():
        nonlocal state
        state = (state + 0x6D2B79F5) & M
        z = state
        z = ((z ^ (z >> 15)) * (z | 1)) & M
        z = (z ^ ((z + (((z ^ (z >> 7)) * (z | 61)) & M)) & M)) & M
        return ((z ^ (z >> 14)) & M) / 4294967296

    return next_random


def parse_color(text):
    h = text[1:]
    return [int(h[i:i + 2], 16) for i in range(0, 8, 2)]


def hex_color(rgba):
    return "#" + "".join(f"{v:02X}" for v in rgba)


def round_half_up(v):
    return int(math.floor(v + 0.5))


def pieces(count, colors, origin, duration, seed, width, height, ms):
    """時刻 ms（流し始めてからのミリ秒）に見えている片。見えない片（始まる前・下に抜けた・消えた）は入れない。"""
    values = [width, height, ms]
    if not all(math.isfinite(v) for v in values) or width <= 0 or height <= 0 or ms < 0 or ms >= duration:
        return []
    fade = min(FADE, duration / 2)
    opacity = 1.0 if ms <= duration - fade else (duration - ms) / fade
    r = mulberry32(seed)
    out = []
    for i in range(count):
        delay = r() * PIECE_DELAY
        shape_roll, a, b = r(), r(), r()
        if shape_roll < 0.6:
            shape, w, h = "strip", 4.5 + a * 3.75, 9 + b * 7.5
        elif shape_roll < 0.85:
            shape = "square"
            w = h = 4.5 + a * 2.25
        else:
            shape = "circle"
            w = h = 4.5 + a * 2.25
        color = parse_color(colors[min(int(r() * len(colors)), len(colors) - 1)])
        direction, speed = r(), r()
        spin = (r() * 2 - 1) * 8
        rotation0 = r() * 2 * math.pi
        flip0 = r() * 2 * math.pi
        flip_speed = 4.8 + r() * 8.4
        wobble0 = r() * 2 * math.pi
        if origin == "bottom":
            lane = i % 3
            spread = direction * 2 - 1
            x0, angle = [(0.5, -90 + spread * 35), (0.08, -62 + spread * 14), (0.92, -118 + spread * 14)][lane]
            x0 *= width
            y0 = height + 10
            launch = height * DRAG * (0.55 + 0.45 * speed)
            vx = launch * math.cos(math.radians(angle))
            vy = launch * math.sin(math.radians(angle))
        else:
            x0 = direction * width
            y0 = -10 - speed * height * 0.25
            vx, vy = 0.0, FALL
        tau = (ms - delay) / 1000
        if tau < 0:
            continue
        e = (1 - math.exp(-DRAG * tau)) / DRAG
        x = x0 + vx * e + WOBBLE * (math.sin(wobble0 + WOBBLE_SPEED * tau) - math.sin(wobble0))
        y = y0 + FALL * tau + (vy - FALL) * e
        if y > height + 40:
            continue
        rotation = rotation0 + spin * tau
        flip = flip0 + flip_speed * tau
        squash = max(abs(math.cos(flip)), MIN_SQUASH)
        shade = max(-1.0, min(1.0, math.cos(flip) * 0.9 + math.sin(rotation) * 0.25)) * SHADE
        if shade < 0:
            rgb = [round_half_up(c * (1 + shade)) for c in color[:3]]
        else:
            rgb = [round_half_up(c + (255 - c) * shade) for c in color[:3]]
        alpha = round_half_up(color[3] * opacity)
        if alpha == 0:
            continue
        out.append({"index": i, "shape": shape, "x": round(x, 6) + 0.0, "y": round(y, 6) + 0.0, "width": round(w, 6) + 0.0,
                    "height": round(h, 6) + 0.0, "rotation": round(rotation, 6) + 0.0, "squash": round(squash, 6) + 0.0,
                    "color": hex_color(rgb + [alpha])})
    return out


# ---- props の解釈 ----
cases = []


def case(name, props, count=DEFAULT_COUNT, colors=None, origin="bottom", duration=DEFAULT_DURATION, delay=0, seed=0, trigger=None, issues=()):
    cases.append({"name": name, "type": "confetti", "props": props,
                  "expect": {"component": "confetti", "count": count, "colors": colors or DEFAULT_COLORS, "origin": origin,
                             "duration": duration, "delay": delay, "seed": seed, "trigger": trigger},
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


case("confetti: defaults (100 pieces from the bottom for 4 seconds)", {})
case("confetti: every prop", {"count": 40, "colors": ["#D4A842", "#FFECAA"], "origin": "top", "duration": 2500, "delay": 300, "seed": 7, "trigger": 2},
     count=40, colors=["#D4A842FF", "#FFECAAFF"], origin="top", duration=2500, delay=300, seed=7, trigger=2)
case("confetti: 1 piece (min)", {"count": 1}, count=1)
case("confetti: 0 pieces is reported", {"count": 0}, issues=["count"])
case("confetti: 299 pieces (cap-1)", {"count": 299}, count=299)
case("confetti: 300 pieces (cap)", {"count": 300}, count=300)
case("confetti: 301 pieces (over the cap) is reported", {"count": 301}, issues=["count"])
case("confetti: a fractional count is reported", {"count": 2.5}, issues=["count"])
case("confetti: a numeric string count is not read", {"count": "40"}, issues=["count"])
case("confetti: a full-width numeric string count is not read", {"count": "４０"}, issues=["count"])
case("confetti: null count is the default", {"count": None})
case("confetti: one color", {"colors": ["#FFF"]}, colors=["#FFFFFFFF"])
case("confetti: 16 colors (cap)", {"colors": ["#000"] * 16}, colors=["#000000FF"] * 16)
case("confetti: 17 colors (over the cap) is reported", {"colors": ["#000"] * 17}, issues=["colors"])
case("confetti: an empty color list is reported", {"colors": []}, issues=["colors"])
case("confetti: one unreadable color drops the list", {"colors": ["#FFF", "gold"]}, issues=["colors"])
case("confetti: a single color string is not a list", {"colors": "#FFF"}, issues=["colors"])
case("confetti: colors keep their alpha", {"colors": ["#FFFFFF80"]}, colors=["#FFFFFF80"])
case("confetti: origin names are case-sensitive", {"origin": "Top"}, issues=["origin"])
case("confetti: center is not an origin", {"origin": "center"}, issues=["origin"])
case("confetti: 1000 ms (min)", {"duration": 1000}, duration=1000)
case("confetti: 999 ms (under the min) is reported", {"duration": 999}, issues=["duration"])
case("confetti: 10000 ms (cap)", {"duration": 10000}, duration=10000)
case("confetti: 10001 ms (over the cap) is reported", {"duration": 10001}, issues=["duration"])
case("confetti: a fractional duration is read", {"duration": 1500.5}, duration=1500.5)
case("confetti: delay 0", {"delay": 0}, delay=0)
case("confetti: delay -0 is 0", {"delay": -0.0}, delay=0)
case("confetti: delay 9999 (cap-1)", {"delay": 9999}, delay=9999)
case("confetti: delay 10000 (cap)", {"delay": 10000}, delay=10000)
case("confetti: duration 1001 (min+1)", {"duration": 1001}, duration=1001)
case("confetti: duration 9999 (cap-1)", {"duration": 9999}, duration=9999)
case("confetti: seed 4294967294 (cap-1)", {"seed": 4294967294}, seed=4294967294)
case("confetti: 15 colors (cap-1)", {"colors": ["#000"] * 15}, colors=["#000000FF"] * 15)
case("confetti: #RGBA colors", {"colors": ["#F008"]}, colors=["#FF000088"])
case("confetti: a bool count is not read", {"count": True}, issues=["count"])
case("confetti: delay over the cap is reported", {"delay": 10001}, issues=["delay"])
case("confetti: a negative delay is reported", {"delay": -1}, issues=["delay"])
case("confetti: seed 4294967295 (cap)", {"seed": 4294967295}, seed=4294967295)
case("confetti: seed 4294967296 (over the cap) is reported", {"seed": 4294967296}, issues=["seed"])
case("confetti: a negative seed is reported", {"seed": -1}, issues=["seed"])
case("confetti: a fractional seed is reported", {"seed": 1.5}, issues=["seed"])
case("confetti: a string trigger is kept", {"trigger": "あ❤️"}, trigger="あ❤️")
case("confetti: an object trigger is kept", {"trigger": {"n": 1}}, trigger={"n": 1})
case("confetti: every prop wrong at once", {"count": "many", "colors": 1, "origin": 1, "duration": None, "delay": "0", "seed": True},
     issues=["count", "colors", "origin", "delay", "seed"])

with open("schema/samples/components/confetti.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "confetti（紙吹雪を一度だけ舞わせる。仕様 13 節）の props の解釈。表の形は basic.json と同じ。count は 1 以上 300 以下の整数（既定 100）、colors は 1 以上 16 以下の色の配列（1 つでも読めなければ全体を報告して既定）、origin は bottom（下の 3 か所から打ち上げる。既定）・top（上から降らせる）、duration は 1000 以上 10000 以下のミリ秒（既定 4000）、delay は 0 以上 10000 以下のミリ秒（既定 0）、seed は 0 以上 4294967295 以下の整数（既定 0）、trigger は何でもよい（変わると舞わせ直す。既定 null）。issues は invalidProp の場所（props の下）",
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")

# ---- 時刻ごとの片 ----
rows = []


def row(ms, width=390, height=800, count=6, colors=("#D4A842FF",), origin="bottom", duration=4000, seed=7):
    rows.append({"count": count, "colors": list(colors), "origin": origin, "duration": duration, "seed": seed,
                 "width": width, "height": height, "ms": ms,
                 "pieces": pieces(count, list(colors), origin, duration, seed, width, height, ms)})


for t in [0, 100, 250, 500, 1000, 2000, 3100, 3550, 3999, 4000]:
    row(t)
for t in [0, 300, 1500]:
    row(t, origin="top", colors=("#FF5252FF", "#40C4FFFF", "#FFFFFF80"), seed=1)
row(1000, count=12, seed=0, colors=tuple(DEFAULT_COLORS))
row(1000, count=12, seed=4294967295, colors=tuple(DEFAULT_COLORS))
row(1200, count=300, seed=42, colors=tuple(DEFAULT_COLORS))  # 上限の数（乱数の列の後ろの方まで）
# 長さが短いと、薄くなるのは後ろ半分（1000 ミリ秒なら 500 から）
for t in [400, 500, 750, 999]:
    row(t, duration=1000)
# 枠が無い・始まる前・壊れた値は何も出さない
row(500, width=0)
row(500, height=0)
row(-1)
row(float("nan"))
row(float("inf"))

os.makedirs("schema/samples/confetti", exist_ok=True)


def finite_or_string(value):
    if isinstance(value, float) and math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if isinstance(value, float) and math.isnan(value):
        return "NaN"
    return value


with open("schema/samples/confetti/frames.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "confetti の、流し始めてから ms ミリ秒の片（仕様 13 節。JsonUIComponent.Confetti の pieces）。width・height は紙吹雪の枠（pt / dp）。pieces は見えている片だけ（index は何番目の片か）。x・y は片の中心（枠の左上から）、width・height は片の大きさ、rotation は面の中の回転（ラジアン。時計回りが正）、squash は縦の縮み（裏返る見かけ。0.08 以上 1 以下）、color は陰と薄くなる分を掛けた色（#RRGGBBAA）。数は小数 6 桁で、色は 1 違いまで許して比べる。乱数は mulberry32（seed から）。数でない値は \"Infinity\"・\"NaN\" と書く",
        "rows": [{k: finite_or_string(v) for k, v in r.items()} for r in rows],
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
