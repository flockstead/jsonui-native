#!/usr/bin/env python3
"""schema/samples/expressions/format-date.json を作る（formatDate。仕様 5.4 節）。

期待値は、この中の参照実装（時差の計算は Python の datetime、書式は下の小さな読み手）で出す。
両実装（Swift・Kotlin）とエディタのテストがこの表を読む。

    python3 schema/tools/gen_format_date.py           # 書き出す
    python3 schema/tools/gen_format_date.py --check   # 表と合うかを確かめる（CI）
"""

import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from date_words import WORDS, language

OUT = Path(__file__).resolve().parents[1] / "samples" / "expressions" / "format-date.json"
SCOPE = {
    "state": {"createdAt": "2026-11-23T10:00:00Z", "birthday": "2026-02-01", "count": 3},
    "env": {"locale": "ja-JP", "timeZone": "+09:00"},
}
LIMITS = {"y": 4, "M": 4, "d": 2, "E": 4, "H": 2, "h": 2, "m": 2, "s": 2, "a": 1}
DATETIME = re.compile(r"(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?", re.ASCII)


def offset(zone):
    if zone in ("Z", "UTC"):
        return 0
    m = re.fullmatch(r"([+-])(\d{2}):(\d{2})", zone, re.ASCII)
    if not m or int(m[2]) > 23 or int(m[3]) > 59:
        return None
    return (-1 if m[1] == "-" else 1) * (int(m[2]) * 60 + int(m[3]))


def tokens(pattern):
    """書式を (字, 数) と文字の並びにする。読めなければ None。"""
    if pattern == "":
        return None
    out, i = [], 0
    while i < len(pattern):
        c = pattern[i]
        if c == "'":
            if pattern[i + 1:i + 2] == "'":
                out.append(("lit", "'"))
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
            out.append(("lit", text))
            continue
        if not ("A" <= c <= "Z" or "a" <= c <= "z"):
            out.append(("lit", c))
            i += 1
            continue
        n = 1
        while i + n < len(pattern) and pattern[i + n] == c:
            n += 1
        if c not in LIMITS or n > LIMITS[c]:
            return None
        out.append((c, n))
        i += n
    return out


def format_date(value, pattern, tag=None, zone=None):
    m = DATETIME.fullmatch(value)
    if not m:
        return None
    try:
        day = date(int(m[1]), int(m[2]), int(m[3]))
    except ValueError:
        return None
    if day.year < 1:
        return None
    hour = int(m[4] or 0)
    minute = int(m[5] or 0)
    second = int(m[6] or 0)
    if hour > 23 or minute > 59 or second > 59:
        return None
    # 値の時差に UTC は書けない（Z か ±HH:MM）。
    if m[7] is not None and offset(m[7]) is None:
        return None
    words = WORDS[(language(tag) if tag is not None else None) or "en"]
    if zone is not None:
        target = offset(zone)
        if target is None:
            return None
        if m[7] is not None:
            # 日の通し番号（0001-01-01 が 1）と分の合計で直し、最後に 1 回だけ暦の範囲を確かめる。
            total = day.toordinal() * 1440 + hour * 60 + minute - offset(m[7]) + target
            ordinal, rest = divmod(total, 1440)
            if not 1 <= ordinal <= date.max.toordinal():
                return None
            day = date.fromordinal(ordinal)
            hour, minute = divmod(rest, 60)
    when = datetime(day.year, day.month, day.day, hour, minute, second)
    parts = tokens(pattern)
    if parts is None:
        return None
    weekday = (when.weekday() + 1) % 7
    out = ""
    for kind, n in parts:
        if kind == "lit":
            out += n
        elif kind == "y":
            out += str(when.year % 100).zfill(2) if n == 2 else str(when.year).zfill(n)
        elif kind == "M":
            if n <= 2:
                out += str(when.month).zfill(n)
            else:
                out += words["longMonths" if n == 4 else "months"][when.month - 1]
        elif kind == "d":
            out += str(when.day).zfill(n)
        elif kind == "E":
            out += words["longDays" if n == 4 else "days"][weekday]
        elif kind == "H":
            out += str(when.hour).zfill(n)
        elif kind == "h":
            out += str(when.hour % 12 or 12).zfill(n)
        elif kind == "m":
            out += str(when.minute).zfill(n)
        elif kind == "s":
            out += str(when.second).zfill(n)
        elif kind == "a":
            out += words["half"][0 if when.hour < 12 else 1]
    return out


cases = []


def quote(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n") + "'"


def case(*args):
    template = "${formatDate(" + ", ".join(quote(a) for a in args) + ")}"
    cases.append({"template": template, "expect": format_date(*args)})


def raw(template, expect):
    cases.append({"template": template, "expect": expect})


# 日付だけ。
case("2026-11-23", "yyyy/MM/dd")
case("2026-11-23", "M月d日(E)", "ja")
case("2026-11-23", "M月d日(EEEE)", "ja")
case("2026-11-23", "EEEE, MMMM d, y", "en-US")
case("2026-11-23", "EEE MMM d yy", "en")
case("2026-11-23", "MMMM", "ja")
case("0001-01-01", "y/yyyy/E", "en")
case("2026-11-23", "HH:mm:ss")
case("2026-11-23", "yyyy-MM-dd", "ja", "+09:00")
# 時刻と時差。
case("2026-11-23T10:00:00Z", "HH:mm")
case("2026-11-23T10:00:00Z", "yyyy/MM/dd HH:mm", "ja", "+09:00")
case("2026-11-23T19:00+09:00", "HH:mm", "en", "Z")
case("2026-11-23T19:00+09:00", "HH:mm", "en")
case("2026-11-23T19:00+09:00", "HH:mm", "en", "UTC")
case("2026-12-31T20:00:00Z", "yyyy-MM-dd HH:mm (E)", "ja", "+09:00")
case("2026-03-01T01:00:00+09:00", "yyyy-MM-dd HH:mm", "ja", "UTC")
case("2024-02-29T23:30:00Z", "M/d H:mm", "en", "+01:00")
case("2023-02-28T23:30:00Z", "M/d H:mm", "en", "+01:00")
case("2026-11-23T10:00:00Z", "H:mm", "en", "-05:30")
case("2026-11-23T10:00:00-03:45", "H:mm", "en", "+05:45")
case("2026-11-23T10:00:07.123Z", "HH:mm:ss")
case("2026-11-23T10:00:07.5Z", "HH:mm:ss")
case("2026-11-23T10:00:07.123456789Z", "H:m:s")
case("2026-11-23T10:00", "HH:mm", "ja", "+09:00")
# 12 時間制と午前・午後。
case("2026-11-23T00:05", "h:mm a", "en")
case("2026-11-23T12:00", "h:mm a", "en")
case("2026-11-23T13:07", "hh:mm a", "ja")
case("2026-11-23T09:05", "ah:mm", "ja")
case("2026-11-23T23:59:59", "a h:mm:ss", "ja")
# 書式の文字（引用・日本語・絵文字・結合文字）。
case("2026-11-23T09:05", "yyyy'年'M'月'd'日' H'時'm'分'", "ja")
case("2026-11-23T09:05", "'at' h a", "en")
case("2026-11-23", "M/d ❤️ E", "en")
case("2026-11-23", "d日が", "ja")
case("2026-11-23", "d日が", "ja")
case("2026-11-23", "''yy''", "en")
# 言語。
case("2026-11-23", "EEE", "fr")
case("2026-11-23", "EEE", "JA_jp")
case("2026-11-23", "EEE", "")
# 繁体字・簡体字・韓国語（月・曜日・午前午後の全部と、中国語のタグの読み方）。
for tag in ("zh-Hant", "zh-Hans", "ko"):
    for month in range(1, 13):
        case(f"2026-{month:02}-01", "MMM|MMMM", tag)
    for day in range(20, 27):
        case(f"2026-12-{day}", "E|EEEE", tag)
    case("2026-11-23T00:05", "ah:mm", tag)
    case("2026-11-23T11:59", "a h:mm", tag)
    case("2026-11-23T12:00", "ah:mm", tag)
case("2026-12-20", "M月d日(E)", "zh-Hant")
case("2026-12-20", "y년 M월 d일 (E)", "ko-KR")
for tag in ["zh", "ZH", "zh-TW", "zh_tw", "zh-HK", "zh-MO", "zh-Hant-TW", "zh-HANT", "zh_TW_#Hant", "zh-CN", "zh-SG", "zh-Hans-HK", "zh-Hans-TW", "zh-",
            "zh-x-tw", "zhx-TW", "zh–TW", "Zh-hAnT-hk", "kok", "ko_KR", "KO", "-zh", "zh--TW", "zh-cmn-Hant", "zh__#Hant",
            # 書記素で割る・正規等価や Unicode の小文字化で比べる実装だと変わる端（結合文字・CRLF・ケルビン記号）。
            "zh-TW\u0301", "zh-\u0301TW", "zh\u0301-TW", "zh-TW\r\n", "zh\r\n", "\u212ao"]:
    case("2026-12-20", "EEE", tag)
raw("${formatDate('2026-11-23', 'EEE', null)}", "Mon")
raw("${formatDate('2026-11-23', 'EEE', null, null)}", "Mon")
# 暦の端（年は 1〜9999）。
case("0001-01-01T00:30:00Z", "yyyy-MM-dd", "en", "-01:00")
case("0001-01-01T00:30:00Z", "yyyy-MM-dd HH:mm", "en", "+00:00")
case("9999-12-31T23:29:00Z", "y HH:mm", "en", "+00:30")
case("9999-12-31T23:30:00Z", "y HH:mm", "en", "+00:30")
case("9999-12-31T23:30:00Z", "y HH:mm", "en", "+23:59")
case("0001-01-01T00:00:00+23:59", "yyyy-MM-dd HH:mm", "en", "Z")
# 途中の UTC だけが暦の外に出る往復は、結果が暦の中なので出す。
case("0001-01-01T00:00+00:01", "yyyy-MM-dd HH:mm", "en", "+00:01")
case("9999-12-31T23:59:59-00:01", "MMM", "ja", "-00:01")
# 式から。
raw("${formatDate(state.createdAt, 'M/d(E) H:mm', env.locale, env.timeZone)}", format_date("2026-11-23T10:00:00Z", "M/d(E) H:mm", "ja-JP", "+09:00"))
raw("誕生日は${formatDate(state.birthday, 'M月d日', env.locale)}", "誕生日は2月1日")
# 読めない値は null（報告しない）。
for value in ["2026-11-23T24:00Z", "2026-11-23T10:60", "2026-11-2😀", "2026-11-23\n", "2026-11-23T10:00Z\n", "2026-11-23 10:00", "2026-02-30", "2026-11-23T10:00:60Z", "2026-11-23T10:00:00.Z",
              "2026-11-23T10:00:00.1234567890Z", "2026-11-23T10:00:00z", "2026-11-23T10:00:00UTC", "2026-11-23T10:00+0900",
              "2026-11-23T10:00+24:00", "２０２６-11-23", "2026-11-23T", "2026-11-23T10", "2026-11-23T10:0", "26-11-23",
              "0000-01-01", "2026-11-23T10:00:00Z ", " 2026-11-23", "2026-11-23T10:00:00+09:00❤️"]:
    case(value, "yyyy")
for pattern in ["", "yyyy Q", "HHH", "aa", "yyyyy", "hhh", "mmm", "sss", "'abc"]:
    case("2026-11-23", pattern)
case("2026-11-23", "yyyy", "en", "Asia/Tokyo")
case("2026-11-23T10:00", "yyyy", "en", "+9:00")
for zone in ["+24:00", "+09", "+0900", "Asia/Tokyo", "utc", "z", "+09:60", "＋09:00"]:
    case("2026-11-23T10:00Z", "HH:mm", "en", zone)
raw("${formatDate(20261123, 'yyyy')}", None)
raw("${formatDate('2026-11-23')}", None)
raw("${formatDate('2026-11-23', 'yyyy', 'en', 'Z', 1)}", None)
raw("${formatDate('2026-11-23', 5)}", None)
raw("${formatDate('2026-11-23', 'yyyy', 5)}", None)
raw("${formatDate('2026-11-23', 'yyyy', 'en', 9)}", None)
raw("${formatDate(state.missing, 'yyyy') ?? '未定'}", "未定")

table = {
    "description": "日付と時刻の整形（formatDate(値, 書式, 言語, 時差)。仕様 5.4 節）。値は YYYY-MM-DD か "
    "YYYY-MM-DDTHH:mm[:ss[.小数]][Z|±HH:MM]。時差は Z・UTC・±HH:MM で、値に時差があるときだけ直す（無ければ書いたまま）。"
    "書式は datePicker の y・M・d・E に H・h・m・s・a を足したもの。言語は ja・en・zh-Hant・zh-Hans・ko（ほかは en）。読めない値は null。"
    "生成は schema/tools/gen_format_date.py",
    "scope": SCOPE,
    "cases": cases,
}
text = json.dumps(table, ensure_ascii=False, indent=2) + "\n"
if sys.argv[1:] == ["--check"]:
    if OUT.read_text(encoding="utf-8") != text:
        sys.exit(f"{OUT} is out of date: run python3 schema/tools/gen_format_date.py")
    print(f"ok ({len(cases)} cases)")
else:
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {len(cases)} cases to {OUT}")
