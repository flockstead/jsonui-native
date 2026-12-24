"""日付と「3 日前」の言語ごとの言葉（仕様 5.4 節の表）。gen_format_date.py・gen_time_functions.py・gen_calendar.py の参照実装が使う。"""

import re

EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]


def words(months, days, long_days, headers, half, title, spoken, moves, now, units, past, future):
    """units は (1 のときの単位, ほかの単位) を分・時間・日・月・年の順に。past・future は数と単位の (前, 後ろ)。"""
    return {"months": months[0], "longMonths": months[1], "days": days, "longDays": long_days, "headers": headers, "half": half,
            "title": title, "spoken": spoken, "moves": moves, "now": now, "units": units, "past": past, "future": future}


def cjk_months(suffix):
    names = [f"{m}{suffix}" for m in range(1, 13)]
    return names, names


def same(*units):
    return [(u, u) for u in units]


HAN = list("日一二三四五六")
WORDS = {
    "en": words(([m[:3] for m in EN_MONTHS], EN_MONTHS), [d[:3] for d in EN_DAYS], EN_DAYS, [d[:3] for d in EN_DAYS], ("AM", "PM"),
                "{M} {y}", "{E}, {M} {d}, {y}", ("Previous month", "Next month"), ("just now", "in a moment"),
                [(f" {u}", f" {u}s") for u in ("minute", "hour", "day", "month", "year")], ("", " ago"), ("in ", "")),
    "ja": words(cjk_months("月"), list("日月火水木金土"), [d + "曜日" for d in "日月火水木金土"], list("日月火水木金土"), ("午前", "午後"),
                "{y}年{M}", "{y}年{M}{d}日({e})", ("前の月", "次の月"), ("たった今", "まもなく"),
                same("分", "時間", "日", "か月", "年"), ("", "前"), ("", "後")),
    "zh-Hant": words(cjk_months("月"), ["週" + d for d in HAN], ["星期" + d for d in HAN], HAN, ("上午", "下午"),
                     "{y}年{M}", "{y}年{M}{d}日 {E}", ("上個月", "下個月"), ("剛剛", "馬上"),
                     same(" 分鐘", " 小時", " 天", " 個月", " 年"), ("", "前"), ("", "後")),
    "zh-Hans": words(cjk_months("月"), ["周" + d for d in HAN], ["星期" + d for d in HAN], HAN, ("上午", "下午"),
                     "{y}年{M}", "{y}年{M}{d}日 {E}", ("上个月", "下个月"), ("刚刚", "马上"),
                     same("分钟", "小时", "天", "个月", "年"), ("", "前"), ("", "后")),
    "ko": words(cjk_months("월"), list("일월화수목금토"), [d + "요일" for d in "일월화수목금토"], list("일월화수목금토"), ("오전", "오후"),
                "{y}년 {M}", "{y}년 {M} {d}일 {E}", ("이전 달", "다음 달"), ("방금", "곧"),
                same("분", "시간", "일", "개월", "년"), ("", " 전"), ("", " 후")),
}


def lower(text):
    return "".join(c.lower() if "A" <= c <= "Z" else c for c in text)


def language(tag):
    """言語のタグ → WORDS のキー。対応していなければ None。"""
    parts = [lower(p) for p in re.split(r"[-_]", tag)]
    if parts[0] == "zh":
        return "zh-Hant" if parts[1:2] and parts[1] in ("hant", "tw", "hk", "mo") else "zh-Hans"
    return parts[0] if parts[0] in ("en", "ja", "ko") else None
