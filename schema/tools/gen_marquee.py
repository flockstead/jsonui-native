"""横に流れ続ける帯（marquee）のテスト表を作る。

- schema/samples/components/marquee.json: props の解釈（表の形は components/basic.json と同じ）。
- schema/samples/marquee/offset.json: 時刻 → 中身の位置（仕様 13 節。JsonUIComponent.Marquee の offset）。

期待値は仕様から決めて、下の式で書いている。

    python3 schema/tools/gen_marquee.py
"""
import json
import math
import os

cases = []


def case(name, props, speed=30, direction="start", spacing=0, alignment="center", issues=()):
    cases.append({"name": name, "type": "marquee", "props": props,
                  "expect": {"component": "marquee", "speed": speed, "direction": direction, "spacing": spacing, "alignment": alignment},
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


case("marquee: defaults (30 pt/s toward the start, children centered vertically)", {})
case("marquee: speed and direction", {"speed": 60, "direction": "end"}, speed=60, direction="end")
case("marquee: a fractional speed", {"speed": 12.5}, speed=12.5)
case("marquee: 999 pt/s (cap-1)", {"speed": 999}, speed=999)
case("marquee: 1000 pt/s (cap)", {"speed": 1000}, speed=1000)
case("marquee: 1000.5 pt/s (over the cap) is reported", {"speed": 1000.5}, issues=["speed"])
case("marquee: 0 speed is reported (it would never move)", {"speed": 0}, issues=["speed"])
case("marquee: a negative speed is reported (use direction)", {"speed": -30}, issues=["speed"])
case("marquee: a tiny positive speed is read", {"speed": 0.001}, speed=0.001)
case("marquee: a numeric string speed is not read", {"speed": "30"}, issues=["speed"])
case("marquee: a full-width numeric string speed is not read", {"speed": "３０"}, issues=["speed"])
case("marquee: a bool speed is not read", {"speed": True}, issues=["speed"])
case("marquee: an array speed is not read", {"speed": [30]}, issues=["speed"])
case("marquee: null speed is the default", {"speed": None})
case("marquee: direction names are case-sensitive", {"direction": "Start"}, issues=["direction"])
case("marquee: left and right are not directions (start and end follow the layout direction)", {"direction": "left"}, issues=["direction"])
case("marquee: a full-width direction is not read", {"direction": "ｅｎｄ"}, issues=["direction"])
case("marquee: spacing and alignment like a row", {"spacing": 12, "alignment": "start"}, spacing=12, alignment="start")
case("marquee: bottom alignment is end", {"alignment": "end"}, alignment="end")
case("marquee: top is not accepted (use start)", {"alignment": "top"}, issues=["alignment"])
case("marquee: a negative spacing is reported", {"spacing": -4}, issues=["spacing"])
case("marquee: every prop wrong at once", {"speed": "fast", "direction": 1, "spacing": "8", "alignment": None}, issues=["speed", "direction", "spacing"])

with open("schema/samples/components/marquee.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "marquee（中身を横に流し続ける帯。仕様 13 節）の props の解釈。表の形は basic.json と同じ。speed は pt / dp 毎秒（0 より大きく 1000 以下、既定 30）、direction は中身が進む向き（start / end、既定 start）、spacing・alignment は row と同じ。issues は invalidProp の場所（props の下）",
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")


def offset(speed, direction, content, frame, seconds, paused):
    """中身の先頭の、帯の先頭からの位置（帯の書き終わりの向きが正）。"""
    # 速さは部品を作るときにならす（0 以下・数でなければ既定の 30、1000 を超えれば 1000。仕様 13 節）。
    speed = min(speed, 1000) if math.isfinite(speed) and speed > 0 else 30
    values = [content, frame, seconds]
    if paused or not all(math.isfinite(v) for v in values) or seconds <= 0 or content <= 0 or frame <= 0:
        return 0
    period = content + frame
    d = math.fmod(speed * seconds, period)
    if direction == "start":
        x = -d if d <= content else period - d
    else:
        x = d if d <= frame else d - period
    return round(x, 9) + 0.0


rows = []


def row(speed, direction, content, frame, seconds, paused=False):
    rows.append({"speed": speed, "direction": direction, "contentWidth": content, "frameWidth": frame,
                 "seconds": seconds, "paused": paused, "offset": offset(speed, direction, content, frame, seconds, paused)})


# 帯 300・中身 200 を 50 pt/s で。1 周は 500 pt = 10 秒。
for t in [0, 1, 3.9, 4, 4.1, 6, 9.9, 10, 10.1, 25, 1e6]:
    row(50, "start", 200, 300, t)
for t in [0, 1, 6, 6.1, 9, 10, 12]:
    row(50, "end", 200, 300, t)
# 中身が帯より長い（中身 500・帯 300）。短い中身と同じく流れ、出切ってから反対の端から入る。
for t in [0, 5, 10, 10.1, 16]:
    row(50, "start", 500, 300, t)
# 止める・始まる前・測れていない・壊れた値は動かさない（0）
row(50, "start", 200, 300, 3, paused=True)
row(50, "end", 200, 300, 3, paused=True)
row(50, "start", 200, 300, -1)
row(50, "start", 0, 300, 3)
row(50, "start", 200, 0, 3)
row(50, "start", 200, 300, float("inf"))
row(50, "start", 200, 300, float("nan"))
row(50, "start", float("inf"), 300, 3)
# 速さのならし: 0 以下・数でないものは既定の 30、上限 1000 を超えるものは 1000 で動く
for v in [0, -1, float("nan"), float("inf"), 1000, 1000.5, 999]:
    row(v, "start", 200, 300, 0.1)

os.makedirs("schema/samples/marquee", exist_ok=True)


def finite_or_string(value):
    if isinstance(value, float) and math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if isinstance(value, float) and math.isnan(value):
        return "NaN"
    return value


with open("schema/samples/marquee/offset.json", "w", encoding="utf-8") as f:
    json.dump({
        "description": "marquee の中身の位置（仕様 13 節。JsonUIComponent.Marquee の offset）。offset は中身の先頭の、帯の先頭からの位置（書き終わりの向きが正。小数 9 桁で比べる）。1 周は中身の幅 + 帯の幅を speed で進む時間。start は 0 から中身が先頭の端の外へ出切るまで進み、出切ったら末尾の端の外から入って 0 に戻る。end はその逆。paused（視差効果を減らす・裏にいる・スクショのテスト）、0 秒以下、幅が 0 以下、数でない値（\"Infinity\"・\"NaN\" と書く）は 0。speed は部品を作るときにならす（0 以下・数でなければ 30、1000 を超えれば 1000）",
        "rows": [{k: finite_or_string(v) for k, v in r.items()} for r in rows],
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
