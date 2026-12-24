"""月のカレンダー（calendar）のテスト表を作る。

- schema/samples/components/calendar.json: props の解釈（表の形は components/basic.json と同じ）。
- schema/samples/calendar/behavior.json: 升目・選んでいる日の読み方・押したときに書く値・印・初めに出す月・月の送り・名前
  （仕様 13.1 節。SduiComponent.Calendar）。

期待値は仕様から決めて、下の Python（datetime は先発グレゴリオ暦）で数えている。

    python3 schema/tools/gen_calendar.py           # 書き出す
    python3 schema/tools/gen_calendar.py --check   # 表と合うかを確かめる（CI）
"""
import calendar as pycal
import datetime
import json
import os
import sys

from date_words import WORDS

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "samples")
NFD_GA = "が"

# ---- props の解釈 ----

cases = []


def expect(bind=("state", "d"), range_=False, min_=None, max_=None, disabledDates=(), labels=None, weekStart="sunday", locale="en",
           today=None, disabled=False, tint=None):
    return {"component": "calendar", "bind": list(bind) if bind else None, "range": range_, "min": min_, "max": max_,
            "disabledDates": sorted(disabledDates), "labels": labels or {}, "weekStart": weekStart, "locale": locale, "today": today,
            "disabled": disabled, "tint": tint}


def case(name, props, issues=(), **kw):
    cases.append({"name": f"calendar: {name}", "type": "calendar", "props": props, "expect": expect(**kw),
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


case("defaults (one day, Sunday first, en)", {"bind": "d"})
case("a missing bind is reported and nothing can be picked", {}, issues=["bind"], bind=None)
case("range, min, max, Monday first, ja-JP, today and tint",
     {"bind": "trip.stay", "range": True, "min": "2026-12-01", "max": "2027-03-31", "weekStart": "monday", "locale": "ja-JP",
      "today": "2026-12-05", "tint": "#ff5a1f", "disabled": False},
     bind=("state", "trip", "stay"), range_=True, min_="2026-12-01", max_="2027-03-31", weekStart="monday", locale="ja",
     today="2026-12-05", tint="#FF5A1FFF")
case("max before min is reported and max is not used", {"bind": "d", "min": "2026-12-10", "max": "2026-12-09"}, issues=["max"],
     min_="2026-12-10")
case("min equal to max is one day", {"bind": "d", "min": "2026-12-10", "max": "2026-12-10"}, min_="2026-12-10", max_="2026-12-10")
case("disabledDates: duplicates are one day", {"bind": "d", "disabledDates": ["2026-12-24", "2026-12-25", "2026-12-24"]},
     disabledDates=["2026-12-24", "2026-12-25"])
case("disabledDates: elements that are not dates are reported and skipped",
     {"bind": "d", "disabledDates": ["2026-12-24", 20261225, "2026/12/26", None]},
     issues=["disabledDates.1", "disabledDates.2", "disabledDates.3"], disabledDates=["2026-12-24"])
case("disabledDates: a day not in the calendar is reported and skipped", {"bind": "d", "disabledDates": ["2026-02-29", "2028-02-29"]},
     issues=["disabledDates.0"], disabledDates=["2028-02-29"])
case("disabledDates: not an array is reported", {"bind": "d", "disabledDates": "2026-12-24"}, issues=["disabledDates"])
case("disabledDates: an empty array", {"bind": "d", "disabledDates": []})


def days_from(start, count):
    d = datetime.date.fromisoformat(start)
    return [(d + datetime.timedelta(days=i)).isoformat() for i in range(count)]


case("disabledDates: 999 dates (cap-1)", {"bind": "d", "disabledDates": days_from("2026-01-01", 999)},
     disabledDates=days_from("2026-01-01", 999))
case("disabledDates: 1000 dates (cap)", {"bind": "d", "disabledDates": days_from("2026-01-01", 1000)},
     disabledDates=days_from("2026-01-01", 1000))
case("disabledDates: 1001 dates (cap+1) are reported once and the last is not read",
     {"bind": "d", "disabledDates": days_from("2026-01-01", 1001)}, issues=["disabledDates"],
     disabledDates=days_from("2026-01-01", 1000))
case("labels: strings, numbers and bools are texts; null is skipped",
     {"bind": "d", "labels": {"2026-12-05": "¥12,000", "2026-12-06": 9800, "2026-12-07": None, "2026-12-08": True, "2026-12-09": 1.5}},
     labels={"2026-12-05": "¥12,000", "2026-12-06": "9800", "2026-12-08": "true", "2026-12-09": "1.5"})
case("labels: Japanese, emoji, NFD and variation selectors are kept as they are",
     {"bind": "d", "labels": {"2026-12-05": "満席", "2026-12-06": "🍎", "2026-12-07": NFD_GA, "2026-12-08": "❤️", "2026-12-09": ""}},
     labels={"2026-12-05": "満席", "2026-12-06": "🍎", "2026-12-07": NFD_GA, "2026-12-08": "❤️", "2026-12-09": ""})
case("labels: keys that are not dates and arrays or objects are reported and skipped",
     {"bind": "d", "labels": {"12/05": "x", "2026-12-06": ["a"], "2026-12-07": {"a": 1}, "2026-12-08": "ok"}},
     issues=["labels.12/05", "labels.2026-12-06", "labels.2026-12-07"], labels={"2026-12-08": "ok"})
case("labels: a key not in the calendar is reported", {"bind": "d", "labels": {"2026-02-30": "x"}}, issues=["labels.2026-02-30"])
case("labels: not an object is reported", {"bind": "d", "labels": ["2026-12-05"]}, issues=["labels"])
LABELS_1001 = {d: str(i) for i, d in enumerate(days_from("2026-01-01", 1001))}
case("labels: 1001 labels (cap+1) are reported once and the last date is not read", {"bind": "d", "labels": LABELS_1001},
     issues=["labels"], labels={d: v for d, v in LABELS_1001.items() if d != days_from("2026-01-01", 1001)[-1]})
LABELS_1000 = {d: "¥" for d in days_from("2026-01-01", 1000)}
LABELS_999 = {d: "空き" for d in days_from("2026-01-01", 999)}
case("labels: 999 labels (cap-1)", {"bind": "d", "labels": LABELS_999}, labels=LABELS_999)
case("labels: an empty object", {"bind": "d", "labels": {}})
case("labels: a Japanese key is reported where it is", {"bind": "d", "labels": {"12月5日": "x"}}, issues=["labels.12月5日"])
# キーを日付の逆順に書いても、読むのは UTF-16 の順（日付の順）の 1000 個。最後の日付が読まれない。
DAYS_1001 = days_from("2026-01-01", 1001)
case("labels: 1001 labels written in reverse are read in UTF-16 order",
     {"bind": "d", "labels": {d: "x" for d in reversed(DAYS_1001)}}, issues=["labels"], labels={d: "x" for d in DAYS_1001[:1000]})
# 先頭 1000 個の中の読めない要素は報告し、cap の報告が先に出る。1001 個目は読まない（読めなくても報告しない）。
BROKEN = DAYS_1001[:5] + ["2026/01/06"] + DAYS_1001[6:1000] + ["nope"]
case("disabledDates: over the cap, the cap is reported first and the 1001st is not checked",
     {"bind": "d", "disabledDates": BROKEN}, issues=["disabledDates", "disabledDates.5"],
     disabledDates=DAYS_1001[:5] + DAYS_1001[6:1000])
case("labels: 1000 labels (cap)", {"bind": "d", "labels": LABELS_1000}, labels=LABELS_1000)
case("weekStart: an unknown day is reported and Sunday is used", {"bind": "d", "weekStart": "saturday"}, issues=["weekStart"])
case("weekStart: names are case sensitive", {"bind": "d", "weekStart": "Monday"}, issues=["weekStart"])
case("locale: en_US is en, JA is ja", {"bind": "d", "locale": "JA"}, locale="ja")
case("locale: zh_TW is zh-Hant", {"bind": "d", "locale": "zh_TW"}, locale="zh-Hant")
case("locale: zh-CN is zh-Hans", {"bind": "d", "locale": "zh-CN"}, locale="zh-Hans")
case("locale: ko-KR is ko", {"bind": "d", "locale": "ko-KR"}, locale="ko")
case("locale: an unsupported language is reported and en is used", {"bind": "d", "locale": "fr"}, issues=["locale"])
case("today: not a date is reported", {"bind": "d", "today": 20261205}, issues=["today"])
case("range: not a bool is reported", {"bind": "d", "range": "yes"}, issues=["range"])
case("tint: a bad color is reported", {"bind": "d", "tint": "orange"}, issues=["tint"])
case("disabled", {"bind": "d", "disabled": True}, disabled=True)

components = {
    "description": "calendar（その場に出す月のカレンダー。仕様 13.1 節）の props の解釈。表の形は basic.json と同じ。disabledDates は"
                   "日付の小さい順、labels は日付 → 文字、tint は #RRGGBBAA。issues は invalidProp の場所（props の下）",
    "cases": cases,
}

# ---- 振る舞い ----

rows = []


def iso(d):
    return d.isoformat() if d else None


def parse(text):
    try:
        if not isinstance(text, str) or len(text) != 10 or not text[:4].isdigit():
            return None
        return datetime.date.fromisoformat(text)
    except ValueError:
        return None


class Cal:
    def __init__(self, props):
        self.range = props.get("range", False)
        self.min = parse(props.get("min"))
        self.max = parse(props.get("max"))
        self.disabled_dates = {parse(x) for x in props.get("disabledDates", [])}
        self.week_start = 1 if props.get("weekStart") == "monday" else 0
        self.words = WORDS[props.get("locale", "en")]
        self.today = parse(props.get("today"))
        self.disabled = props.get("disabled", False)
        self.labels = props.get("labels", {})

    def selection(self, value):
        """(選んでいる日, 報告があるか)。"""
        if value is None:
            return None, False
        if not self.range:
            d = parse(value)
            return ((d, d), False) if d else (None, True)
        if not isinstance(value, dict) or parse(value.get("start")) is None:
            return None, True
        start = parse(value["start"])
        end_raw = value.get("end")
        if end_raw is None:
            return (start, None), False
        end = parse(end_raw)
        if end is None:
            return (start, None), True
        if end < start:
            return (end, start), True
        return (start, end), False

    def selectable(self, d):
        if self.disabled:
            return False
        if self.min and d < self.min:
            return False
        if self.max and d > self.max:
            return False
        return d not in self.disabled_dates

    def select(self, d, current):
        if not self.selectable(d):
            return None
        if self.range:
            now, _ = self.selection(current)
            if now and now[1] is None and now[0] <= d and not any(now[0] < x < d for x in self.disabled_dates):
                nxt = {"start": iso(now[0]), "end": iso(d)}
            else:
                nxt = {"start": iso(d), "end": None}
        else:
            nxt = iso(d)
        return None if nxt == current else nxt

    def first_month(self):
        return (self.min.year, self.min.month) if self.min else (1, 1)

    def last_month(self):
        return (self.max.year, self.max.month) if self.max else (9999, 12)

    def opening(self, selection, device_today):
        d = (selection[0] if selection else None) or self.today or device_today
        if d is None:
            return self.first_month()
        return min(max((d.year, d.month), self.first_month()), self.last_month())

    def move(self, month, delta):
        total = month[0] * 12 + month[1] - 1 + delta
        if total < 12:  # 0001 年より前
            return None
        nxt = (total // 12, total % 12 + 1)
        if nxt[0] > 9999 or nxt < self.first_month() or nxt > self.last_month():
            return None
        return nxt

    def weeks(self, year, month):
        first_weekday = (datetime.date(year, month, 1).weekday() + 1) % 7  # 0 が日曜
        blanks = (first_weekday - self.week_start) % 7
        cells = [None] * blanks + list(range(1, pycal.monthrange(year, month)[1] + 1))
        cells += [None] * ((7 - len(cells) % 7) % 7)
        return [cells[i:i + 7] for i in range(0, len(cells), 7)]


def ym(m):
    return f"{m[0]:04d}-{m[1]:02d}"


def row(fn, name, **fields):
    rows.append({"fn": fn, "name": f"{fn}: {name}", **fields})


# selection: bind の値の読み方。location は "bind"。
for name, props, value in [
    ("null is nothing", {}, None),
    ("one day", {}, "2026-12-05"),
    ("a day not in the calendar is reported", {}, "2026-02-29"),
    ("a leap day", {}, "2028-02-29"),
    ("a number is reported", {}, 20261205),
    ("full-width digits are reported", {}, "２０２６-１２-０５"),
    ("a range value in a one-day calendar is reported", {}, {"start": "2026-12-05", "end": None}),
    ("range: null is nothing", {"range": True}, None),
    ("range: only the start", {"range": True}, {"start": "2026-12-05", "end": None}),
    ("range: a missing end is only the start", {"range": True}, {"start": "2026-12-05"}),
    ("range: start and end", {"range": True}, {"start": "2026-12-05", "end": "2026-12-08"}),
    ("range: the same day", {"range": True}, {"start": "2026-12-05", "end": "2026-12-05"}),
    ("range: an end before the start is reported and swapped", {"range": True}, {"start": "2026-12-08", "end": "2026-12-05"}),
    ("range: a bad end is reported and only the start is kept", {"range": True}, {"start": "2026-12-05", "end": "12/08"}),
    ("range: a missing start is reported", {"range": True}, {"end": "2026-12-08"}),
    ("range: a string is reported", {"range": True}, "2026-12-05"),
    ("range: an array is reported", {"range": True}, ["2026-12-05", "2026-12-08"]),
]:
    sel, reported = Cal(props).selection(value)
    row("selection", name, props=props, value=value,
        expect=None if sel is None else {"start": iso(sel[0]), "end": iso(sel[1])},
        issues=["invalidProp@bind"] if reported else [])

# selectable
for name, props, day in [
    ("any day without limits", {}, "2026-12-05"),
    ("min itself", {"min": "2026-12-05"}, "2026-12-05"),
    ("the day before min", {"min": "2026-12-05"}, "2026-12-04"),
    ("max itself", {"max": "2026-12-05"}, "2026-12-05"),
    ("the day after max", {"max": "2026-12-05"}, "2026-12-06"),
    ("a disabled date", {"disabledDates": ["2026-12-05"]}, "2026-12-05"),
    ("the day after a disabled date", {"disabledDates": ["2026-12-05"]}, "2026-12-06"),
    ("nothing when disabled", {"disabled": True}, "2026-12-05"),
]:
    row("selectable", name, props=props, day=day, expect=Cal(props).selectable(parse(day)))

# select: 押したときに書く値（null は書かない）。
for name, props, current, day in [
    ("one day: a new day", {}, None, "2026-12-05"),
    ("one day: another day", {}, "2026-12-01", "2026-12-05"),
    ("one day: the same day is not written", {}, "2026-12-05", "2026-12-05"),
    ("one day: a broken value is replaced", {}, 42, "2026-12-05"),
    ("one day: a disabled date is not written", {"disabledDates": ["2026-12-05"]}, None, "2026-12-05"),
    ("one day: before min is not written", {"min": "2026-12-06"}, None, "2026-12-05"),
    ("one day: after max is not written", {"max": "2026-12-04"}, None, "2026-12-05"),
    ("one day: nothing when disabled", {"disabled": True}, None, "2026-12-05"),
    ("range: the first tap is the start", {"range": True}, None, "2026-12-05"),
    ("range: a later day is the end", {"range": True}, {"start": "2026-12-05", "end": None}, "2026-12-08"),
    ("range: the start again is a one-day range", {"range": True}, {"start": "2026-12-05", "end": None}, "2026-12-05"),
    ("range: an earlier day is a new start", {"range": True}, {"start": "2026-12-05", "end": None}, "2026-12-03"),
    ("range: after a full range a tap starts again", {"range": True}, {"start": "2026-12-05", "end": "2026-12-08"}, "2026-12-10"),
    ("range: the start of a full range starts again", {"range": True}, {"start": "2026-12-05", "end": "2026-12-08"}, "2026-12-05"),
    ("range: a disabled date between is a new start", {"range": True, "disabledDates": ["2026-12-07"]},
     {"start": "2026-12-05", "end": None}, "2026-12-09"),
    ("range: a disabled date just after the end is fine", {"range": True, "disabledDates": ["2026-12-09"]},
     {"start": "2026-12-05", "end": None}, "2026-12-08"),
    ("range: a disabled date before the start does not matter", {"range": True, "disabledDates": ["2026-12-04"]},
     {"start": "2026-12-05", "end": None}, "2026-12-08"),
    ("range: a value without the end key is a pending start", {"range": True}, {"start": "2026-12-05"}, "2026-12-05"),
    ("range: across a month and a year", {"range": True}, {"start": "2026-12-30", "end": None}, "2027-01-02"),
    ("range: a disabled tap does nothing", {"range": True, "disabledDates": ["2026-12-08"]}, {"start": "2026-12-05", "end": None}, "2026-12-08"),
    ("range: a swapped value is read as start and end", {"range": True}, {"start": "2026-12-08", "end": "2026-12-05"}, "2026-12-10"),
    ("range: a disabled start does not block the end", {"range": True, "disabledDates": ["2026-12-05"]},
     {"start": "2026-12-05", "end": None}, "2026-12-08"),
    ("range: a broken end is a pending start", {"range": True}, {"start": "2026-12-05", "end": "12/08"}, "2026-12-08"),
    ("range: a one-day string value starts again", {"range": True}, "2026-12-05", "2026-12-08"),
]:
    row("select", name, props=props, current=current, day=day, expect=Cal(props).select(parse(day), current))


# mark
def mark(sel, d):
    if sel is None:
        return "unselected"
    start, end = sel
    if end is None or end == start:
        return "single" if d == start else "unselected"
    if d == start:
        return "start"
    if d == end:
        return "end"
    return "middle" if start < d < end else "unselected"


for name, sel, day in [
    ("nothing selected", None, "2026-12-05"),
    ("the selected day", ("2026-12-05", "2026-12-05"), "2026-12-05"),
    ("another day", ("2026-12-05", "2026-12-05"), "2026-12-06"),
    ("the start of a pending range", ("2026-12-05", None), "2026-12-05"),
    ("a day after a pending start", ("2026-12-05", None), "2026-12-06"),
    ("the start of a range", ("2026-12-05", "2026-12-08"), "2026-12-05"),
    ("between", ("2026-12-05", "2026-12-08"), "2026-12-06"),
    ("the end of a range", ("2026-12-05", "2026-12-08"), "2026-12-08"),
    ("after the end", ("2026-12-05", "2026-12-08"), "2026-12-09"),
    ("before the start", ("2026-12-05", "2026-12-08"), "2026-12-04"),
    ("a two-day range has no middle", ("2026-12-05", "2026-12-06"), "2026-12-06"),
]:
    s = None if sel is None else (parse(sel[0]), parse(sel[1]) if sel[1] else None)
    row("mark", name, selection=None if sel is None else {"start": sel[0], "end": sel[1]}, day=day, expect=mark(s, parse(day)))

# weeks: 升目（日の数。月の外は null）。
for name, props, month in [
    ("December 2026 from Sunday", {}, (2026, 12)),
    ("December 2026 from Monday", {"weekStart": "monday"}, (2026, 12)),
    ("February 2026 fits in four weeks", {}, (2026, 2)),
    ("February 2026 from Monday", {"weekStart": "monday"}, (2026, 2)),
    ("a leap February", {}, (2028, 2)),
    ("May 2026 needs six weeks", {}, (2026, 5)),
    ("August 2026 from Monday needs six weeks", {"weekStart": "monday"}, (2026, 8)),
    ("0001-01 starts on Monday", {}, (1, 1)),
    ("9999-12", {}, (9999, 12)),
    ("1582-10 is the proleptic Gregorian month (31 days)", {}, (1582, 10)),
]:
    row("weeks", name, props=props, month=ym(month), expect=Cal(props).weeks(*month))

# opening: 初めに出す月。
for name, props, value, device_today in [
    ("the selected day's month", {}, "2027-03-10", "2026-12-05"),
    ("the start of a range", {"range": True}, {"start": "2027-01-30", "end": "2027-02-02"}, "2026-12-05"),
    ("today from props wins over the device", {"today": "2027-05-01"}, None, "2026-12-05"),
    ("the device's today", {}, None, "2026-12-05"),
    ("nothing at all is the first month", {"min": "2026-11-20"}, None, None),
    ("nothing at all without min is 0001-01", {}, None, None),
    ("clamped to min", {"min": "2027-02-14"}, None, "2026-12-05"),
    ("clamped to max", {"max": "2026-10-31"}, None, "2026-12-05"),
    ("a selected day outside the range is clamped too", {"min": "2026-12-01", "max": "2027-01-31"}, "2027-06-01", None),
    ("a broken value falls back to today", {}, "nope", "2026-12-05"),
]:
    c = Cal(props)
    sel, _ = c.selection(value)
    row("opening", name, props=props, value=value, deviceToday=device_today, expect=ym(c.opening(sel, parse(device_today))))

# move: 月の送り（送れなければ null）。
for name, props, month, delta in [
    ("next month", {}, (2026, 12), 1),
    ("previous month", {}, (2026, 1), -1),
    ("twelve months", {}, (2026, 5), 12),
    ("up to max's month", {"max": "2027-01-15"}, (2026, 12), 1),
    ("past max's month", {"max": "2027-01-15"}, (2027, 1), 1),
    ("down to min's month", {"min": "2026-11-30"}, (2026, 12), -1),
    ("before min's month", {"min": "2026-11-30"}, (2026, 11), -1),
    ("before 0001-01", {}, (1, 1), -1),
    ("after 9999-12", {}, (9999, 12), 1),
    ("zero stays", {}, (2026, 12), 0),
]:
    nxt = Cal(props).move(month, delta)
    row("move", name, props=props, month=ym(month), delta=delta, expect=ym(nxt) if nxt else None)


# names: 曜日の見出し・月の見出し・読み上げ。
def names(props, month, day):
    c = Cal(props)
    order = [(c.week_start + i) % 7 for i in range(7)]
    weekdays = [c.words["headers"][i] for i in order]
    title = c.words["title"].format(y=month[0], M=c.words["longMonths"][month[1] - 1])
    d = parse(day)
    wd = (d.weekday() + 1) % 7
    spoken = c.words["spoken"].format(y=d.year, M=c.words["longMonths"][d.month - 1], d=d.day, E=c.words["longDays"][wd], e=c.words["days"][wd])
    label = c.labels.get(day)
    if label not in (None, ""):
        spoken += f", {label}"
    return {"weekdays": weekdays, "title": title, "spoken": spoken, "previous": c.words["moves"][0], "next": c.words["moves"][1]}


for name, props, month, day in [
    ("en from Sunday", {}, (2026, 12), "2026-12-05"),
    ("en from Monday", {"weekStart": "monday"}, (2026, 12), "2026-12-07"),
    ("ja from Sunday", {"locale": "ja"}, (2026, 12), "2026-12-05"),
    ("ja from Monday", {"locale": "ja", "weekStart": "monday"}, (2027, 1), "2027-01-01"),
    ("zh-Hant from Sunday", {"locale": "zh-Hant"}, (2026, 12), "2026-12-05"),
    ("zh-Hant from Monday", {"locale": "zh-Hant", "weekStart": "monday"}, (2027, 1), "2027-01-01"),
    ("zh-Hans from Sunday", {"locale": "zh-Hans"}, (2026, 12), "2026-12-05"),
    ("ko from Sunday", {"locale": "ko"}, (2026, 12), "2026-12-05"),
    ("a label follows the spoken day", {"locale": "ja", "labels": {"2026-12-05": "¥12,000"}}, (2026, 12), "2026-12-05"),
    ("an empty label is not spoken", {"labels": {"2026-12-05": ""}}, (2026, 12), "2026-12-05"),
    ("emoji and NFD labels are spoken as they are", {"labels": {"2026-12-05": "🍎 " + NFD_GA}}, (2026, 12), "2026-12-05"),
    ("year 1 is not padded", {}, (1, 1), "0001-01-01"),
]:
    row("names", name, props=props, month=ym(month), day=day, expect=names(props, month, day))

behavior = {
    "description": "calendar の振る舞い（仕様 13.1 節）。fn ごとに: selection は bind の値 → 選んでいる日 {start, end}（null は無し。"
                   "issues は場所を bind として報告）、selectable は押せるか、select は押したときに書く値（null は書かない）、mark は升目の印、"
                   "weeks は month の升目（週ごとに 7 つ、日の数、月の外は null）、opening は初めに出す月（deviceToday は端末の今日）、"
                   "move は month から delta か月送った月（送れなければ null）、names は曜日の見出し・month の見出し・day の読み上げ・前の月と次の月へ送るボタンの読み上げ。"
                   "props は calendar の props（bind は書かない。読むときに d を足す）",
    "cases": rows,
}

for path, doc in [("components/calendar.json", components), ("calendar/behavior.json", behavior)]:
    full = os.path.join(ROOT, path)
    text = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
    if sys.argv[1:] == ["--check"]:
        with open(full, encoding="utf-8") as f:
            if f.read() != text:
                sys.exit(f"{path} is out of date: run python3 schema/tools/gen_calendar.py")
        print(f"{path} ok ({len(doc['cases'])} cases)")
        continue
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)
