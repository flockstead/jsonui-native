#!/usr/bin/env python3
"""schema/samples/expressions/time.json を作る（timestamp・durationParts・formatDuration・relativeTime。仕様 5.4 節）。

期待値は、この中の参照実装（時刻は Python の datetime で数える）で出す。両実装（Swift・Kotlin）とエディタのテストがこの表を読む。

    python3 schema/tools/gen_time_functions.py           # 書き出す
    python3 schema/tools/gen_time_functions.py --check   # 表と合うかを確かめる（CI）
"""

import json
import math
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from date_words import WORDS, language

OUT = Path(__file__).resolve().parents[1] / "samples" / "expressions" / "time.json"
MAX_MILLIS = 1e15
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
MOMENT = re.compile(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})", re.ASCII)
NOW = 1795428000000  # 2026-11-23T10:00:00Z
MIN, HOUR, DAY = 60_000, 3_600_000, 86_400_000
SCOPE = {
    "state": {
        "now": NOW,
        "endsAt": "2026-11-23T12:15:30Z",
        "postedAt": "2026-11-23T18:57:00+09:00",
        "cap": 1e15,
        "overCap": 1000000000000001,
        "big": 2e15,
        "overBig": 2000000000000002,
    },
    "env": {"locale": "ja-JP"},
}


def millis(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if abs(v) <= MAX_MILLIS else None
    if isinstance(v, str):
        m = MOMENT.fullmatch(v)
        if not m:
            return None
        hour, minute, second = int(m[4]), int(m[5]), int(m[6] or 0)
        if hour > 23 or minute > 59 or second > 59:
            return None
        zone = m[8]
        if zone == "Z":
            off = 0
        else:
            oh, om = int(zone[1:3]), int(zone[4:6])
            if oh > 23 or om > 59:
                return None
            off = (-1 if zone[0] == "-" else 1) * (oh * 60 + om)
        try:
            local = datetime(int(m[1]), int(m[2]), int(m[3]), hour, minute, second, tzinfo=timezone.utc)
        except ValueError:
            return None
        ms = int((m[7] or "").ljust(3, "0")[:3])
        delta = local - EPOCH - timedelta(minutes=off)
        return float((delta.days * 86400 + delta.seconds) * 1000 + ms)
    return None


def seconds(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or abs(v) > MAX_MILLIS * 2:
        return None
    return 0 if v <= 0 else math.floor(v / 1000)


def parts(ms):
    t = seconds(ms)
    if t is None:
        return None
    return {"days": t // 86400, "hours": t // 3600 % 24, "minutes": t // 60 % 60, "seconds": t % 60}


UNITS = [("d", 86400, 1), ("H", 3600, 2), ("m", 60, 2), ("s", 1, 2)]


def duration(ms, pattern):
    t = seconds(ms)
    if t is None or pattern == "":
        return None
    pieces, i = [], 0
    while i < len(pattern):
        c = pattern[i]
        if c == "'":
            if pattern[i + 1:i + 2] == "'":
                pieces.append(("lit", "'"))
                i += 2
                continue
            i += 1
            text, closed = "", False
            while i < len(pattern):
                if pattern[i] == "'":
                    if pattern[i + 1:i + 2] == "'":
                        text += "'"
                        i += 2
                        continue
                    closed, i = True, i + 1
                    break
                text += pattern[i]
                i += 1
            if not closed:
                return None
            pieces.append(("lit", text))
            continue
        if not ("A" <= c <= "Z" or "a" <= c <= "z"):
            pieces.append(("lit", c))
            i += 1
            continue
        n = 1
        while i + n < len(pattern) and pattern[i + n] == c:
            n += 1
        index = next((k for k, u in enumerate(UNITS) if u[0] == c), None)
        if index is None or n > UNITS[index][2]:
            return None
        pieces.append((index, n))
        i += n
    present = {p[0] for p in pieces if p[0] != "lit"}
    out = ""
    for kind, n in pieces:
        if kind == "lit":
            out += n
            continue
        size = UNITS[kind][1]
        value = t // size
        larger = [k for k in present if k < kind]
        if larger:
            value %= UNITS[max(larger)][1] // size
        out += str(value).zfill(n)
    return out


def relative(time, now, tag=None):
    a, b = millis(time), millis(now)
    if a is None or b is None:
        return None
    words = WORDS[language(tag or "") or "en"]
    diff = a - b
    future = diff > 0
    t = math.floor(abs(diff) / 1000)
    if t < 60:
        return words["now"][1 if future else 0]
    days = t // 86400
    if t < 3600:
        n, unit = t // 60, 0
    elif t < 86400:
        n, unit = t // 3600, 1
    elif days < 30:
        n, unit = days, 2
    elif days < 365:
        n, unit = days // 30, 3
    else:
        n, unit = days // 365, 4
    before, after = words["future" if future else "past"]
    return f"{before}{n}{words['units'][unit][0 if n == 1 else 1]}{after}"


def num(v):
    return int(v) if isinstance(v, float) and v.is_integer() else v


cases = []


def case(template, expect):
    cases.append({"template": template, "expect": num(expect) if isinstance(expect, float) else expect})


def q(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


assert millis("2026-11-23T10:00:00Z") == NOW

# timestamp。
for value in ["1970-01-01T00:00:00Z", "2026-11-23T10:00:00Z", "2026-11-23T19:00+09:00", "2026-11-23T10:00:00.5Z",
              "2026-11-23T10:00:00.123456Z", "2026-11-23T10:00:00.1239Z", "1969-12-31T23:59:59.999Z",
              "0001-01-01T00:00:00Z", "9999-12-31T23:59:59.999Z", "2026-11-23T10:00:00-03:30",
              "2026-11-23", "2026-11-23T10:00", "2026-11-23T10:00:00z", "2026-11-23T10:00:00UTC", "２０２６-11-23T10:00Z",
              "2026-02-30T10:00Z", "now", ""]:
    case(f"${{timestamp({q(value)})}}", millis(value))
for value in ["2026-11-23T10:00:00Z😀", "2026-11-23T10:00:00Z\u0301", "2026-11-23T10:00:01.0005Z"]:
    case(f"${{timestamp({q(value)})}}", millis(value))
for expr, value in [("5", 5), ("-5", -5), ("1.0005", 1.0005), ("state.cap", 1e15), ("-state.cap", -1e15),
                    ("state.cap - 1", 1e15 - 1), ("state.overCap", None), ("-state.overCap", None)]:
    case(f"${{timestamp({expr})}}", millis(value) if value is not None else None)
for args in ["true", "null", "", "'2026-11-23T10:00Z', 1", "state.missing"]:
    case(f"${{timestamp({args})}}", None)
case("${timestamp(state.endsAt) - state.now}", millis(SCOPE["state"]["endsAt"]) - NOW)

# durationParts（負は 0、小数の秒は切り捨て）。
for expr, value in [("0", 0), ("-5000", -5000), ("999", 999), ("59999", 59999), ("60000", 60000), ("90061000", 90061000),
                    ("86399999", 86399999), ("1.5", 1.5), ("state.big", 2e15), ("state.big - 1", 2e15 - 1), ("-state.big", -2e15)]:
    case(f"${{durationParts({expr})}}", parts(value))
case("${durationParts(state.overBig)}", None)
case("${durationParts(-state.overBig)}", None)
case("${formatDuration(-state.big, 'd')}", "0")
case("${formatDuration(-state.overBig, 'd')}", None)
case("${durationParts('60000')}", None)
case("${durationParts(null)}", None)
case("${durationParts()}", None)
case("${durationParts(timestamp(state.endsAt) - state.now).hours}", parts(millis(SCOPE["state"]["endsAt"]) - NOW)["hours"])

# formatDuration（各単位は、書式にあるすぐ上の単位で割った余り）。
for ms, pattern in [(8130000, "HH:mm:ss"), (5400000, "mm:ss"), (93784000, "d日H時間m分"), (93784000, "d's' s"),
                    (93784000, "H:mm"), (93784000, "s"), (-1000, "mm:ss"), (999, "s"), (0, "d'日' HH:mm:ss"),
                    (3599000, "m'分'ss'秒'"), (360000000, "HH"), (2e15, "d"), (61000, "'残り' m:ss ❤️"),
                    (61000, "m分が"), (61000, "''m''"), (61000, "m分😀ss"), (61000, "がm"),
                    (61000, "\u3099m")]:
    case(f"${{formatDuration({num(float(ms)) if isinstance(ms, float) else ms}, {q(pattern)})}}", duration(ms, pattern))
for pattern in ["hh", "dd", "HHH", "mmm", "sss", "x", "", "'abc", "M"]:
    case(f"${{formatDuration(1000, {q(pattern)})}}", duration(1000, pattern))
case("${formatDuration('3600000', 'HH')}", None)
case("${formatDuration(3600000)}", None)
case("${formatDuration(3600000, 5)}", None)
case("あと${formatDuration(timestamp(state.endsAt) - state.now, 'H:mm:ss')}", "あと" + duration(millis(SCOPE["state"]["endsAt"]) - NOW, "H:mm:ss"))

# relativeTime（時刻, 今, 言語）。
for offset in [0, -1, -30_000, -59_999, -MIN, -3 * MIN, -(HOUR - 1000), -HOUR, -(DAY - MIN), -DAY, -29 * DAY, -30 * DAY,
               -364 * DAY, -365 * DAY, -(800 * DAY), 1, 30_000, 59_999, MIN, 2 * HOUR, 3 * DAY, 29 * DAY, 30 * DAY,
               364 * DAY, 365 * DAY, 400 * DAY]:
    expr = "state.now" if offset == 0 else f"state.now - {-offset}" if offset < 0 else f"state.now + {offset}"
    case(f"${{relativeTime({expr}, state.now, 'ja')}}", relative(NOW + offset, NOW, "ja"))
    case(f"${{relativeTime({expr}, state.now, 'en')}}", relative(NOW + offset, NOW, "en"))
    for tag in ("zh-Hant", "zh-Hans", "ko"):
        case(f"${{relativeTime({expr}, state.now, '{tag}')}}", relative(NOW + offset, NOW, tag))
case("${relativeTime(state.postedAt, state.now, env.locale)}", relative(SCOPE["state"]["postedAt"], NOW, "ja-JP"))
case("${relativeTime(state.postedAt, '2026-11-23T10:00:00Z')}", relative(SCOPE["state"]["postedAt"], "2026-11-23T10:00:00Z"))
case("${relativeTime(state.now - 120000, state.now, 'fr')}", relative(NOW - 120000, NOW, "fr"))
case("${relativeTime(state.now - 120000, state.now, null)}", relative(NOW - 120000, NOW))
case("${relativeTime(state.now - 120000, state.now, 'JA_jp')}", relative(NOW - 120000, NOW, "JA_jp"))
case("${relativeTime(state.now - 120000, state.now, 'zh_HK')}", relative(NOW - 120000, NOW, "zh_HK"))
case("${relativeTime(-state.cap, state.cap, 'ja')}", relative(-1e15, 1e15, "ja"))
case("${relativeTime(state.now + 59999.9, state.now)}", relative(NOW + 59999.9, NOW))
case("${relativeTime(state.now - 60000.5, state.now)}", relative(NOW - 60000.5, NOW))
case("${relativeTime(state.now - 120000, state.now, 'já')}", relative(NOW - 120000, NOW, "já"))
case("${relativeTime(state.now, -state.overCap)}", None)
for args in ["'2026-11-23T10:00', state.now", "'2026-11-23', state.now", "state.now", "state.now, state.now, 'ja', 1",
             "state.now, state.now, 5", "state.overCap, state.now", "null, state.now", "state.now, 'now'"]:
    case(f"${{relativeTime({args})}}", None)

table = {
    "description": "時刻の差（timestamp・durationParts・formatDuration・relativeTime。仕様 5.4 節）。時刻はエポックからのミリ秒"
    "（絶対値は 1e15 まで）か、時差の付いた日時の文字列。差の負は 0、小数の秒は切り捨て。state.now は 2026-11-23T10:00:00Z。"
    "生成は schema/tools/gen_time_functions.py",
    "scope": SCOPE,
    "cases": cases,
}
text = json.dumps(table, ensure_ascii=False, indent=2) + "\n"
if sys.argv[1:] == ["--check"]:
    if OUT.read_text(encoding="utf-8") != text:
        sys.exit(f"{OUT} is out of date: run python3 schema/tools/gen_time_functions.py")
    print(f"ok ({len(cases)} cases)")
else:
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {len(cases)} cases to {OUT}")
