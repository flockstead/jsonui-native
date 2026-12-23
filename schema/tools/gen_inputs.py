"""入力系コンポーネント（textField・toggle・picker・datePicker）と pager の今のページのテスト表を作る。

- schema/samples/components/inputs.json: props の解釈（basic.json と同じ形）
- schema/samples/inputs/values.json: Store の値の読み方と、入力の受け付け

期待値は仕様（docs/spec/schema-v1.md の 13.1 節）から決めて手で書いている。

注意: 今の表には、このスクリプトに無い行（textField の行数・確定キー、datePicker の format・locale など）が手で足してある。
回すとそれらの行が消えるので、行を足すときは表を直接直し、このスクリプトは回さない（足りない行をここへ移すまで）。

    python3 schema/tools/gen_inputs.py schema/samples
"""
import json
import os
import sys

NFC = "が"
NFD = "が"

cases = []


def case(name, type_, props, expect, issues=()):
    cases.append({"name": name, "type": type_, "props": props, "expect": expect,
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


def tf(bind=None, placeholder="", keyboard="text", contentType=None, secure=False, maxLength=None, disabled=False,
       minRows=1, maxRows=1, submitLabel=None):
    return {"component": "textField", "bind": bind, "placeholder": placeholder, "keyboard": keyboard,
            "contentType": contentType, "secure": secure, "maxLength": maxLength, "disabled": disabled,
            "minRows": minRows, "maxRows": maxRows, "submitLabel": submitLabel,
            "isMultiline": maxRows > 1, "returnInsertsNewline": maxRows > 1 and submitLabel is None}


def tg(bind=None, label="", disabled=False, tint=None, variant="switch"):
    return {"component": "toggle", "bind": bind, "label": label, "disabled": disabled, "tint": tint, "variant": variant}


def dp(bind=None, placeholder="", min=None, max=None, disabled=False):
    return {"component": "datePicker", "bind": bind, "placeholder": placeholder, "min": min, "max": max, "disabled": disabled}


def pk(bind=None, options=(), placeholder="", disabled=False):
    return {"component": "picker", "bind": bind, "options": [{"value": v, "label": l} for v, l in options],
            "placeholder": placeholder, "disabled": disabled}


# textField
case("textField: all props", "textField",
     {"bind": "form.email", "placeholder": "メールアドレス📧", "keyboard": "email", "contentType": "email",
      "secure": False, "maxLength": 254, "disabled": True},
     tf(["state", "form", "email"], "メールアドレス📧", "email", "email", False, 254, True))
case("textField: defaults (bind is required)", "textField", {}, tf(), ["bind"])
case("textField: null bind is reported too (the field cannot be typed into)", "textField", {"bind": None}, tf(), ["bind"])
case("textField: bind is a dot-separated path under state without the state prefix", "textField",
     {"bind": "items.0.name"}, tf(["state", "items", "0", "name"]))
case("textField: a bind starting with state. writes under state.state", "textField",
     {"bind": "state.x"}, tf(["state", "state", "x"]))
case("textField: empty bind", "textField", {"bind": ""}, tf(), ["bind"])
case("textField: empty segment", "textField", {"bind": "form..email"}, tf(), ["bind"])
case("textField: trailing dot", "textField", {"bind": "form."}, tf(), ["bind"])
case("textField: bind must be a string", "textField", {"bind": ["form"]}, tf(), ["bind"])
case("textField: Japanese and NFD segments are kept as they are", "textField",
     {"bind": "フォーム." + NFD}, tf(["state", "フォーム", NFD]))
case("textField: password", "textField", {"bind": "p", "secure": True, "contentType": "newPassword"},
     tf(["state", "p"], contentType="newPassword", secure=True))
for kb in ["text", "email", "number", "decimal", "phone", "url"]:
    case(f"textField: keyboard {kb}", "textField", {"bind": "x", "keyboard": kb}, tf(["state", "x"], keyboard=kb))
case("textField: unknown keyboard", "textField", {"bind": "x", "keyboard": "emoji"}, tf(["state", "x"]), ["keyboard"])
case("textField: keyboard names are case-sensitive", "textField", {"bind": "x", "keyboard": "Email"}, tf(["state", "x"]), ["keyboard"])
for ct in ["name", "givenName", "familyName", "email", "username", "password", "newPassword", "oneTimeCode",
           "phone", "postalCode", "addressLine1", "addressLine2", "city", "region", "country", "creditCardNumber"]:
    case(f"textField: contentType {ct}", "textField", {"bind": "x", "contentType": ct}, tf(["state", "x"], contentType=ct))
case("textField: unknown contentType", "textField", {"bind": "x", "contentType": "birthday"}, tf(["state", "x"]), ["contentType"])
case("textField: contentType names are case-sensitive", "textField", {"bind": "x", "contentType": "Email"}, tf(["state", "x"]), ["contentType"])
case("textField: maxLength 9999 (cap-1)", "textField", {"bind": "x", "maxLength": 9999}, tf(["state", "x"], maxLength=9999))
case("textField: maxLength true is not 1", "textField", {"bind": "x", "maxLength": True}, tf(["state", "x"]), ["maxLength"])
case("textField: maxLength -1", "textField", {"bind": "x", "maxLength": -1}, tf(["state", "x"]), ["maxLength"])
case("textField: a bind built in a template (props are evaluated first)", "textField", {"bind": "items.3.name"},
     tf(["state", "items", "3", "name"]))
case("textField: placeholder like text", "textField", {"bind": "x", "placeholder": 3}, tf(["state", "x"], "3"))
case("textField: placeholder object", "textField", {"bind": "x", "placeholder": {"a": 1}}, tf(["state", "x"]), ["placeholder"])
case("textField: maxLength 1", "textField", {"bind": "x", "maxLength": 1}, tf(["state", "x"], maxLength=1))
case("textField: maxLength 254.0 is an integer", "textField", {"bind": "x", "maxLength": 254.0}, tf(["state", "x"], maxLength=254))
case("textField: maxLength 10000 (cap)", "textField", {"bind": "x", "maxLength": 10000}, tf(["state", "x"], maxLength=10000))
case("textField: maxLength 10001", "textField", {"bind": "x", "maxLength": 10001}, tf(["state", "x"]), ["maxLength"])
case("textField: maxLength 0", "textField", {"bind": "x", "maxLength": 0}, tf(["state", "x"]), ["maxLength"])
case("textField: maxLength 1.5", "textField", {"bind": "x", "maxLength": 1.5}, tf(["state", "x"]), ["maxLength"])
case("textField: maxLength as a string", "textField", {"bind": "x", "maxLength": "10"}, tf(["state", "x"]), ["maxLength"])
case("textField: secure must be a bool", "textField", {"bind": "x", "secure": "yes"}, tf(["state", "x"]), ["secure"])
case("textField: null props are not specified", "textField",
     {"bind": "x", "keyboard": None, "contentType": None, "maxLength": None, "secure": None, "disabled": None},
     tf(["state", "x"]))

# toggle
case("toggle: all props", "toggle", {"bind": "settings.notify", "label": "通知を受け取る🔔", "disabled": True},
     tg(["state", "settings", "notify"], "通知を受け取る🔔", True))
case("toggle: defaults (bind is required)", "toggle", {}, tg(), ["bind"])
case("toggle: bad bind", "toggle", {"bind": ".x"}, tg(), ["bind"])
case("toggle: label like text", "toggle", {"bind": "x", "label": True}, tg(["state", "x"], "true"))
case("toggle: disabled must be a bool", "toggle", {"bind": "x", "disabled": 0}, tg(["state", "x"]), ["disabled"])
case("toggle: tint", "toggle", {"bind": "x", "tint": "#10a37f"}, tg(["state", "x"], tint="#10A37FFF"))
case("toggle: tint must be a color", "toggle", {"bind": "x", "tint": "緑"}, tg(["state", "x"]), ["tint"])
THEME = {"colors": {"brand": "#2F6B5A"}}
case("toggle: tint from the theme", "toggle", {"bind": "x", "tint": "@color/brand"}, tg(["state", "x"], tint="#2F6B5AFF"))
cases[-1]["theme"] = THEME
case("toggle: tint token not in the theme", "toggle", {"bind": "x", "tint": "@color/x"}, tg(["state", "x"]), ["tint"])
cases[-1]["theme"] = THEME
case("toggle: tint must be a string", "toggle", {"bind": "x", "tint": 1}, tg(["state", "x"]), ["tint"])
case("toggle: null tint is not specified", "toggle", {"bind": "x", "tint": None}, tg(["state", "x"]))
case("toggle: type is case-sensitive", "Toggle", {"bind": "x"}, {"component": "unknown", "type": "Toggle"})

# picker（options の要素は {value, label}。value は文字列・数値・bool。label が無ければ value を埋め込みの形で）
SIZES = [{"value": "s", "label": "S"}, {"value": "m", "label": "M"}, {"value": "l", "label": "L（大きめ）👕"}]
case("picker: all props", "picker",
     {"bind": "order.size", "options": SIZES, "placeholder": "サイズを選ぶ", "disabled": True},
     pk(["state", "order", "size"], [("s", "S"), ("m", "M"), ("l", "L（大きめ）👕")], "サイズを選ぶ", True))
case("picker: defaults (bind is required, no options)", "picker", {}, pk(), ["bind"])
case("picker: null options are empty", "picker", {"bind": "x", "options": None}, pk(["state", "x"]))
case("picker: empty options", "picker", {"bind": "x", "options": []}, pk(["state", "x"]))
case("picker: options must be an array", "picker", {"bind": "x", "options": {"value": "a"}}, pk(["state", "x"]), ["options"])
case("picker: numbers and bools are values; a missing label is the value as text", "picker",
     {"bind": "x", "options": [{"value": 1}, {"value": 2.5, "label": None}, {"value": True}, {"value": -0.0}]},
     pk(["state", "x"], [(1, "1"), (2.5, "2.5"), (True, "true"), (-0.0, "0")]))
case("picker: a label is read like text", "picker",
     {"bind": "x", "options": [{"value": "a", "label": 3}, {"value": "b", "label": False}]},
     pk(["state", "x"], [("a", "3"), ("b", "false")]))
case("picker: a label that is not text is reported and the value is shown", "picker",
     {"bind": "x", "options": [{"value": "a", "label": ["A"]}, {"value": "b", "label": {"t": "B"}}]},
     pk(["state", "x"], [("a", "a"), ("b", "b")]), ["options.0.label", "options.1.label"])
case("picker: an element that is not an object is reported and skipped", "picker",
     {"bind": "x", "options": ["a", {"value": "b"}, None, 1]},
     pk(["state", "x"], [("b", "b")]), ["options.0", "options.2", "options.3"])
case("picker: a missing, null, array or object value is reported and skipped", "picker",
     {"bind": "x", "options": [{"label": "A"}, {"value": None}, {"value": ["c"]}, {"value": {"d": 1}}, {"value": "e"}]},
     pk(["state", "x"], [("e", "e")]), ["options.0.value", "options.1.value", "options.2.value", "options.3.value"])
case("picker: a value equal to an earlier one is reported and skipped (the first wins)", "picker",
     {"bind": "x", "options": [{"value": "a", "label": "1"}, {"value": "a", "label": "2"}, {"value": 1}, {"value": 1.0}]},
     pk(["state", "x"], [("a", "1"), (1, "1")]), ["options.1.value", "options.3.value"])
case("picker: -0 and 0 are the same value", "picker",
     {"bind": "x", "options": [{"value": 0}, {"value": -0.0}]}, pk(["state", "x"], [(0, "0")]), ["options.1.value"])
case("picker: NFC and NFD are different values (compared by code points)", "picker",
     {"bind": "x", "options": [{"value": NFC}, {"value": NFD}]}, pk(["state", "x"], [(NFC, NFC), (NFD, NFD)]))
case("picker: the string 1 and the number 1 are different values", "picker",
     {"bind": "x", "options": [{"value": "1"}, {"value": 1}]}, pk(["state", "x"], [("1", "1"), (1, "1")]))
case("picker: true and 1 are different values", "picker",
     {"bind": "x", "options": [{"value": 1}, {"value": True}]}, pk(["state", "x"], [(1, "1"), (True, "true")]))
case("picker: an empty label is shown as it is (not replaced with the value)", "picker",
     {"bind": "x", "options": [{"value": "a", "label": ""}]}, pk(["state", "x"], [("a", "")]))
case("picker: an NFD label is kept as it is", "picker",
     {"bind": "x", "options": [{"value": "ga", "label": NFD + "🙂"}]}, pk(["state", "x"], [("ga", NFD + "🙂")]))
case("picker: a number value becomes a label in the number format of section 4", "picker",
     {"bind": "x", "options": [{"value": 1e21}, {"value": 0.1}, {"value": 1e-7}]},
     pk(["state", "x"], [(1e21, "1e+21"), (0.1, "0.1"), (1e-7, "1e-7")]))
case("picker: the label of a skipped element is not checked", "picker",
     {"bind": "x", "options": [{"value": "a"}, {"value": "a", "label": ["x"]}, {"value": None, "label": {"y": 1}}]},
     pk(["state", "x"], [("a", "a")]), ["options.1.value", "options.2.value"])
case("picker: an empty string is a value", "picker",
     {"bind": "x", "options": [{"value": "", "label": "指定なし"}]}, pk(["state", "x"], [("", "指定なし")]))
case("picker: other keys of an option are ignored", "picker",
     {"bind": "x", "options": [{"value": "a", "icon": "x"}]}, pk(["state", "x"], [("a", "a")]))
for n, issues in [(999, []), (1000, []), (1001, ["options"])]:
    case(f"picker: {n} options" + (" (over the cap; the rest is not read)" if issues else ""), "picker",
         {"bind": "x", "options": [{"value": i} for i in range(n)]},
         pk(["state", "x"], [(i, str(i)) for i in range(min(n, 1000))]), issues)
case("picker: elements over the cap are not checked", "picker",
     {"bind": "x", "options": [{"value": i} for i in range(1000)] + [None]},
     pk(["state", "x"], [(i, str(i)) for i in range(1000)]), ["options"])
case("picker: placeholder like text", "picker", {"bind": "x", "placeholder": 0}, pk(["state", "x"], placeholder="0"))
case("picker: disabled must be a bool", "picker", {"bind": "x", "disabled": "true"}, pk(["state", "x"]), ["disabled"])
case("picker: bad bind", "picker", {"bind": "a..b", "options": [{"value": "a"}]}, pk(None, [("a", "a")]), ["bind"])

# datePicker（min・max は "YYYY-MM-DD"。解釈した結果も "YYYY-MM-DD" で、指定なしは null）
case("datePicker: all props", "datePicker",
     {"bind": "form.birthday", "placeholder": "生年月日🎂", "min": "1900-01-01", "max": "2026-12-31", "disabled": True},
     dp(["state", "form", "birthday"], "生年月日🎂", "1900-01-01", "2026-12-31", True))
case("datePicker: defaults (bind is required)", "datePicker", {}, dp(), ["bind"])
case("datePicker: min equal to max", "datePicker", {"bind": "d", "min": "2026-02-28", "max": "2026-02-28"},
     dp(["state", "d"], min="2026-02-28", max="2026-02-28"))
case("datePicker: max before min is reported and max is not used", "datePicker", {"bind": "d", "min": "2026-03-01", "max": "2026-02-28"},
     dp(["state", "d"], min="2026-03-01"), ["max"])
case("datePicker: a bad min is reported", "datePicker", {"bind": "d", "min": "2026-02-30", "max": "2026-12-31"},
     dp(["state", "d"], max="2026-12-31"), ["min"])
case("datePicker: a bad max is reported", "datePicker", {"bind": "d", "max": "2026/12/31"}, dp(["state", "d"]), ["max"])
case("datePicker: year 0000 min is reported", "datePicker", {"bind": "d", "min": "0000-01-01"}, dp(["state", "d"]), ["min"])
case("datePicker: min must be a string", "datePicker", {"bind": "d", "min": 20260101}, dp(["state", "d"]), ["min"])
case("datePicker: null min and max are not specified", "datePicker", {"bind": "d", "min": None, "max": None}, dp(["state", "d"]))
case("datePicker: placeholder like text", "datePicker", {"bind": "d", "placeholder": 1}, dp(["state", "d"], "1"))
case("datePicker: disabled must be a bool", "datePicker", {"bind": "d", "disabled": 1}, dp(["state", "d"]), ["disabled"])
case("datePicker: type is case-sensitive", "DatePicker", {"bind": "d"}, {"component": "unknown", "type": "DatePicker"})

components = {
    "description": (
        "入力系コンポーネント（textField・toggle・picker・datePicker）の props の解釈。basic.json と同じ形。bind は Store の中のパス"
        "（state から書く。読めなければ null）。contentType・maxLength は指定なしなら null"
    ),
    "cases": cases,
}

values = []


def v(name, fn, expected, **kw):
    c = {"name": name, "fn": fn}
    c.update(kw)
    c["expected"] = expected
    values.append(c)


# textField が表示する文字列
v("text: a string as it is", "text", "たろう🙂", value="たろう🙂")
v("text: NFD stays NFD", "text", NFD, value=NFD)
v("text: unset (null) is empty", "text", "", value=None)
v("text: numbers use the number format of section 4", "text", "1200", value=1200.0)
v("text: a small number", "text", "1e-7", value=1e-7)
v("text: bools", "text", "true", value=True)
v("text: -0", "text", "0", value=-0.0)
v("text: a large number", "text", "1e+21", value=1e21)
v("text: arrays are reported and empty", "text", "", value=["a"], issues=["invalidProp@props.bind"])
v("text: objects are reported and empty", "text", "", value={"a": 1}, issues=["invalidProp@props.bind"])

# toggle の状態
v("isOn: true", "isOn", True, value=True)
v("isOn: false", "isOn", False, value=False)
v("isOn: unset (null) is off", "isOn", False, value=None)
v("isOn: the string true is not a bool", "isOn", False, value="true", issues=["invalidProp@props.bind"])
v("isOn: 1 is not a bool", "isOn", False, value=1, issues=["invalidProp@props.bind"])

# picker の選んでいる選択肢（selected: options の値の並びと bind の値から、選んでいる添字。無ければ null）
def sel(name, expected, value, options, issues=()):
    v(name, "selected", expected, value=value, options=options, **({"issues": list(issues)} if issues else {}))


sel("selected: a string value", 1, "m", ["s", "m", "l"])
sel("selected: unset (null) is none", None, None, ["s", "m"])
sel("selected: a value that is not an option is none (not reported)", None, "xl", ["s", "m"])
sel("selected: no options", None, "s", [])
sel("selected: 1.0 is the option 1", 0, 1.0, [1, 2])
sel("selected: -0 is the option 0", 0, -0.0, [0, 1])
sel("selected: the string 1 is not the number 1", None, "1", [1, 2])
sel("selected: the number 1 is not the string 1", None, 1, ["1", "2"])
sel("selected: true", 1, True, [False, True])
sel("selected: true is not the number 1", None, True, [1, 0])
sel("selected: NFD is not NFC (compared by code points)", None, NFD, [NFC])
sel("selected: NFD matches NFD", 1, NFD, [NFC, NFD])
sel("selected: an emoji with a variation selector", 0, "\u2764\ufe0f", ["\u2764\ufe0f", "\u2764"])
sel("selected: an empty string is a value", 0, "", ["", "a"])
sel("selected: an array is reported", None, ["s"], ["s"], ["invalidProp@props.bind"])
sel("selected: an object is reported", None, {"v": "s"}, ["s"], ["invalidProp@props.bind"])

# picker で選んだときに書く値（select: index は選んだ添字、value は今の値。書く値か、書かないなら null）
def sl(name, expected, index, value, options):
    v(name, "select", expected, index=index, value=value, options=options)


sl("select: a new value is written", "l", 2, "m", ["s", "m", "l"])
sl("select: the same value is not written", None, 1, "m", ["s", "m", "l"])
sl("select: from unset", "s", 0, None, ["s", "m"])
sl("select: 1.0 is the same as 1", None, 0, 1.0, [1, 2])
sl("select: -0 is the same as 0", None, 0, -0.0, [0, 1])
sl("select: replacing 1 with true", True, 0, 1, [True])
sl("select: replacing a value that is not an option", "s", 0, "xl", ["s"])
sl("select: replacing the string 1 with the number 1", 1, 0, "1", [1])
sl("select: replacing NFD with NFC (compared by code points)", NFC, 0, NFD, [NFC])
sl("select: an index past the end is not written", None, 2, None, ["s", "m"])
sl("select: a negative index is not written", None, -1, None, ["s", "m"])
sl("select: replacing an array value", "s", 0, ["s"], ["s"])

# datePicker の日付の読み方（date: bind の値から、選んでいる日付を "YYYY-MM-DD" で。無ければ null）
def dt(name, expected, value, issues=()):
    v(name, "date", expected, value=value, **({"issues": list(issues)} if issues else {}))


BAD = ["invalidProp@props.bind"]
dt("date: a date", "2026-11-21", "2026-11-21")
dt("date: unset (null) is none", None, None)
dt("date: the first day (0001-01-01)", "0001-01-01", "0001-01-01")
dt("date: the last day (9999-12-31)", "9999-12-31", "9999-12-31")
dt("date: year 0000 is reported", None, "0000-12-31", BAD)
dt("date: Feb 29 in a leap year", "2024-02-29", "2024-02-29")
dt("date: Feb 29 in a common year is reported", None, "2026-02-29", BAD)
dt("date: Feb 29 in 2000 (divisible by 400)", "2000-02-29", "2000-02-29")
dt("date: Feb 29 in 1900 (divisible by 100) is reported", None, "1900-02-29", BAD)
dt("date: Feb 28", "2026-02-28", "2026-02-28")
dt("date: Apr 30", "2026-04-30", "2026-04-30")
dt("date: Apr 31 is reported", None, "2026-04-31", BAD)
dt("date: Jun 31 is reported", None, "2026-06-31", BAD)
dt("date: Feb 30 in a leap year is reported", None, "2024-02-30", BAD)
dt("date: a combining mark is reported", None, "2026-11-2" + "1\u0301", BAD)
dt("date: a variation selector is reported", None, "2026-11-21\ufe0f", BAD)
dt("date: an NFD kana is reported", None, "2026-11-" + NFD, BAD)
dt("date: Dec 31", "2026-12-31", "2026-12-31")
dt("date: month 13 is reported", None, "2026-13-01", BAD)
dt("date: month 00 is reported", None, "2026-00-10", BAD)
dt("date: day 00 is reported", None, "2026-01-00", BAD)
dt("date: day 32 is reported", None, "2026-01-32", BAD)
dt("date: one-digit month is reported", None, "2026-1-01", BAD)
dt("date: slashes are reported", None, "2026/11/21", BAD)
dt("date: a time is reported", None, "2026-11-21T00:00:00Z", BAD)
dt("date: a trailing space is reported", None, "2026-11-21 ", BAD)
dt("date: a five-digit year is reported", None, "10000-01-01", BAD)
dt("date: a sign is reported", None, "+2026-11-21", BAD)
dt("date: full-width digits are reported", None, "２０２６-１１-２１", BAD)
dt("date: Arabic-Indic digits are reported", None, "\u0662\u0660\u0662\u0666-11-21", BAD)
dt("date: an emoji is reported", None, "2026-11-2🙂", BAD)
dt("date: an empty string is reported", None, "", BAD)
dt("date: Japanese is reported", None, "2026年11月21日", BAD)
dt("date: a number is reported", None, 20261121, BAD)
dt("date: a bool is reported", None, True, BAD)
dt("date: an object is reported", None, {"year": 2026}, BAD)

# datePicker で選んだときに書く値（pickDate: picked は選ばれた日、value は今の値。範囲に収めて書く文字列か、今と同じなら null）
def pd(name, expected, picked, value, min=None, max=None):
    v(name, "pickDate", expected, picked=picked, value=value, min=min, max=max)


pd("pickDate: a new date is written", "2026-11-22", "2026-11-22", "2026-11-21")
pd("pickDate: the same date is not written", None, "2026-11-21", "2026-11-21")
pd("pickDate: from unset", "2026-11-21", "2026-11-21", None)
pd("pickDate: replacing a value that is not a date", "2026-11-21", "2026-11-21", "2026/11/21")
pd("pickDate: replacing a number", "2026-11-21", "2026-11-21", 20261121)
pd("pickDate: before min is clamped to min", "2026-01-01", "2025-12-31", None, min="2026-01-01")
pd("pickDate: min itself", "2026-01-01", "2026-01-01", None, min="2026-01-01")
pd("pickDate: the day after min", "2026-01-02", "2026-01-02", None, min="2026-01-01")
pd("pickDate: after max is clamped to max", "2026-12-31", "2027-01-01", None, max="2026-12-31")
pd("pickDate: max itself", "2026-12-31", "2026-12-31", None, max="2026-12-31")
pd("pickDate: the day before max", "2026-12-30", "2026-12-30", None, max="2026-12-31")
pd("pickDate: clamped to the current value is not written", None, "2027-05-01", "2026-12-31", max="2026-12-31")
pd("pickDate: the same day as an out-of-range value is clamped and written", "2026-01-01", "2025-06-01", "2025-06-01", min="2026-01-01")
pd("pickDate: min equal to max", "2026-02-28", "2026-03-01", None, min="2026-02-28", max="2026-02-28")

# datePicker を開くときに選んでおく日と、選べる範囲（opening: value は bind の日、today は端末の今日。
# 範囲は min・max を 1582-10-15〜9999-12-31 に収めたもの。それより前は端末の暦の部品がユリウス暦で数えるので選ばせない）
def op(name, day, lower, upper, value, today, min=None, max=None):
    v(name, "opening", {"day": day, "lower": lower, "upper": upper}, value=value, today=today, min=min, max=max)


op("opening: the chosen day", "2026-11-21", "1582-10-15", "9999-12-31", "2026-11-21", "2030-01-01")
op("opening: today when nothing is chosen", "2030-01-01", "1582-10-15", "9999-12-31", None, "2030-01-01")
op("opening: the first pickable day without a today", "1582-10-15", "1582-10-15", "9999-12-31", None, None)
op("opening: the min without a today", "2026-01-01", "2026-01-01", "2026-12-31", None, None, min="2026-01-01", max="2026-12-31")
op("opening: a day before min opens at min", "2026-01-01", "2026-01-01", "2026-12-31", "2025-06-01", None, min="2026-01-01", max="2026-12-31")
op("opening: a day after max opens at max", "2026-12-31", "2026-01-01", "2026-12-31", "2027-06-01", None, min="2026-01-01", max="2026-12-31")
op("opening: today outside the range is clamped", "2026-12-31", "2026-01-01", "2026-12-31", None, "2030-01-01", min="2026-01-01", max="2026-12-31")
op("opening: 1582-10-14 is before the first pickable day", "1582-10-15", "1582-10-15", "9999-12-31", "1582-10-14", None)
op("opening: 1582-10-15 is the first pickable day", "1582-10-15", "1582-10-15", "9999-12-31", "1582-10-15", None)
op("opening: 1582-10-16", "1582-10-16", "1582-10-15", "9999-12-31", "1582-10-16", None)
op("opening: a min before 1582-10-15 is raised", "1582-10-15", "1582-10-15", "9999-12-31", "0001-01-01", None, min="0001-01-01")
op("opening: the last day 9999-12-31", "9999-12-31", "1582-10-15", "9999-12-31", "9999-12-31", None)
op("opening: a max before 1582-10-15 picks only max", "1500-03-01", "1500-03-01", "1500-03-01", None, "2026-11-21", max="1500-03-01")
op("opening: min equal to max", "2026-02-28", "2026-02-28", "2026-02-28", "2026-11-21", None, min="2026-02-28", max="2026-02-28")

# pager の今のページ（count は項目の数。整数は 0〜count-1 に収め、整数でない値は報告して 0）
v("page: unset (null) is the first page", "page", 0, value=None, count=3)
v("page: an integer within range", "page", 1, value=1, count=3)
v("page: the last page (count-1)", "page", 2, value=2, count=3)
v("page: count is clamped to the last page", "page", 2, value=3, count=3)
v("page: a large integer is clamped", "page", 2, value=1e300, count=3)
v("page: a negative integer is clamped to 0", "page", 0, value=-1, count=3)
v("page: -0 is the first page", "page", 0, value=-0.0, count=3)
v("page: 1.0 is an integer", "page", 1, value=1.0, count=3)
v("page: no items is page 0", "page", 0, value=2, count=0)
v("page: no items and unset is page 0", "page", 0, value=None, count=0)
v("page: a fraction is reported", "page", 0, value=1.5, count=3, issues=["invalidProp@props.bind"])
v("page: a numeric string is reported", "page", 0, value="1", count=3, issues=["invalidProp@props.bind"])
v("page: a bool is reported", "page", 0, value=True, count=3, issues=["invalidProp@props.bind"])
v("page: an array is reported", "page", 0, value=[1], count=3, issues=["invalidProp@props.bind"])
v("page: a fraction is reported even without items", "page", 0, value=0.5, count=0, issues=["invalidProp@props.bind"])
v("page: an object is reported", "page", 0, value={"page": 1}, count=3, issues=["invalidProp@props.bind"])
v("page: a full-width digit is reported", "page", 0, value="１", count=3, issues=["invalidProp@props.bind"])
v("page: an empty string is reported", "page", 0, value="", count=3, issues=["invalidProp@props.bind"])
v("page: one item, 0", "page", 0, value=0, count=1)
v("page: one item, 1 is clamped", "page", 0, value=1, count=1)
v("page: one item, -1 is clamped", "page", 0, value=-1, count=1)
v("page: a tiny fraction is reported", "page", 0, value=1e-300, count=3, issues=["invalidProp@props.bind"])

# めくって止まったページ settled を書くか（書くならその番号、書かないなら null。null なら Store も onChange も動かない）。
# value は今の Store の値、bound は bind があるか。今の値から決めたページ（page）と同じなら書かない（報告はしない）。
v("settle: a new page is written", "settle", 2, settled=2, value=1, count=3, bound=True)
v("settle: the same page is not written", "settle", None, settled=1, value=1, count=3, bound=True)
v("settle: without bind nothing is written", "settle", None, settled=2, value=None, count=3, bound=False)
v("settle: an out-of-range value is compared after clamping (not written back)", "settle", None, settled=2, value=5, count=3, bound=True)
v("settle: moving away from a clamped value is written", "settle", 1, settled=1, value=5, count=3, bound=True)
v("settle: unset is page 0", "settle", None, settled=0, value=None, count=3, bound=True)
v("settle: leaving page 0 from unset is written", "settle", 1, settled=1, value=None, count=3, bound=True)
v("settle: a non-integer value is page 0 (not reported here)", "settle", None, settled=0, value="1", count=3, bound=True)
v("settle: page 1 over a non-integer value is written", "settle", 1, settled=1, value="1", count=3, bound=True)

# 入力の受け付け（maxLength はコードポイントで数える。超える入力は丸ごと受け付けない。
# ただし今の値より短くなる入力は受け付ける。今の値と同じなら書かない）
v("edit: no maxLength accepts anything", "edit", "a" * 20000, current="", input="a" * 20000, maxLength=None)
v("edit: empty input clears", "edit", "", current="ab", input="", maxLength=3)
v("edit: maxLength-1", "edit", "ab", current="a", input="ab", maxLength=3)
v("edit: maxLength", "edit", "abc", current="ab", input="abc", maxLength=3)
v("edit: maxLength+1 is rejected", "edit", None, current="abc", input="abcd", maxLength=3)
v("edit: at the cap", "edit", "a" * 10000, current="", input="a" * 10000, maxLength=10000)
v("edit: over the cap", "edit", None, current="", input="a" * 10001, maxLength=10000)
v("edit: Japanese counts one per code point", "edit", "あいう", current="", input="あいう", maxLength=3)
v("edit: an emoji outside the BMP is one (UTF-16 would be two)", "edit", "🍎🍎🍎", current="", input="🍎🍎🍎", maxLength=3)
v("edit: NFD が is two code points", "edit", None, current="あ", input="あ" + NFD, maxLength=2)
v("edit: NFC が is one code point", "edit", "あ" + NFC, current="あ", input="あ" + NFC, maxLength=2)
v("edit: a variation selector counts", "edit", None, current="", input="\u2764\ufe0f", maxLength=1)
v("edit: a ZWJ family counts every code point", "edit", None, current="",
  input="\U0001F468\u200D\U0001F469\u200D\U0001F467", maxLength=4)
v("edit: full-width letters are one each", "edit", "ＡＢ", current="", input="ＡＢ", maxLength=2)
v("edit: the input is kept as it is (not normalized or trimmed)", "edit", " " + NFD + " ", current="", input=" " + NFD + " ", maxLength=10)
v("edit: the same value is not written", "edit", None, current="abc", input="abc", maxLength=None)
v("edit: NFC replacing NFD is a change (compared by code points)", "edit", NFC, current=NFD, input=NFC, maxLength=None)
v("edit: an over-long value can still be shortened", "edit", "a" * 19, current="a" * 20, input="a" * 19, maxLength=10)
v("edit: an over-long value cannot grow", "edit", None, current="a" * 20, input="a" * 21, maxLength=10)
v("edit: an over-long value cannot be replaced with the same length", "edit", None, current="a" * 20, input="b" * 20, maxLength=10)

# 打たれた入力の扱い（accept: write は書く文字列、revert は表示を戻す先。どちらも null なら何もしない）。
# composing は変換中（IME の未確定の文字がある）か。変換中に受け付けない入力は表示を戻さず、確定したときに確かめ直す。
def a(name, write, revert, **kw):
    v(name, "accept", {"write": write, "revert": revert}, **kw)


a("accept: an accepted input is written", "あい", None, current="あ", input="あい", maxLength=3, composing=False)
a("accept: an accepted input is written while composing", "あいk", None, current="あい", input="あいk", maxLength=3, composing=True)
a("accept: a rejected input reverts the display", None, "あいう", current="あいう", input="あいうえ", maxLength=3, composing=False)
a("accept: a rejected input while composing keeps the display", None, None, current="あいう", input="あいうky", maxLength=4, composing=True)
a("accept: confirming within maxLength is written", "あいうき", None, current="あいう", input="あいうき", maxLength=4, composing=False)
a("accept: confirming over maxLength reverts", None, "あいう", current="あいう", input="あいうきゃ", maxLength=4, composing=False)
a("accept: the same input does nothing", None, None, current="abc", input="abc", maxLength=None, composing=False)
a("accept: the same input does nothing while composing", None, None, current="abc", input="abc", maxLength=None, composing=True)
a("accept: NFD replacing NFC is written (compared by code points)", NFD, None, current=NFC, input=NFD, maxLength=None, composing=False)
a("accept: an NFD が over maxLength while composing keeps the display", None, None, current="あ", input="あ" + NFD, maxLength=2, composing=True)
a("accept: an emoji with a variation selector over maxLength reverts", None, "", current="", input="\u2764\ufe0f", maxLength=1, composing=False)
a("accept: an over-long value can still be shortened while composing", "a" * 19, None, current="a" * 20, input="a" * 19, maxLength=10, composing=True)
a("accept: cap-1 while composing is written", "あk", None, current="あ", input="あk", maxLength=3, composing=True)
a("accept: cap-1 is written", "あい", None, current="あ", input="あい", maxLength=3, composing=False)
a("accept: cap is written", "あいう", None, current="あい", input="あいう", maxLength=3, composing=False)
a("accept: composing into an empty field is written", "k", None, current="", input="k", maxLength=3, composing=True)
a("accept: clearing is written", "", None, current="abc", input="", maxLength=3, composing=False)
a("accept: a ZWJ family over maxLength while composing keeps the display", None, None, current="",
  input="\U0001F468\u200D\U0001F469\u200D\U0001F467", maxLength=4, composing=True)
a("accept: a ZWJ family at maxLength is written", "\U0001F468\u200D\U0001F469\u200D\U0001F467", None, current="",
  input="\U0001F468\u200D\U0001F469\u200D\U0001F467", maxLength=5, composing=False)
a("accept: an over-long value replaced with the same length while composing keeps the display", None, None,
  current="a" * 20, input="b" * 20, maxLength=10, composing=True)
a("accept: an over-long value replaced with the same length reverts", None, "a" * 20,
  current="a" * 20, input="b" * 20, maxLength=10, composing=False)

values_doc = {
    "description": (
        "入力系コンポーネントが Store の値をどう読むか（text: textField が表示する文字列、isOn: toggle の状態、selected: picker の選んでいる選択肢の添字で options は選択肢の value の並び、select: picker で index を選んだときに書く値（書かないなら null）、date: datePicker が選んでいる日付（YYYY-MM-DD。無ければ null）、pickDate: datePicker で picked が選ばれたときに書く文字列（min・max に収める。今の値と同じなら null）、opening: datePicker を開くときの日と選べる範囲、page: pager の今のページで count は項目の数）と、めくって止まったページを書くか（settle: settled が止まったページ、bound は bind があるか。書く番号か、書かないなら null で、null なら Store も onChange も動かない）と、"
        "入力を受け付けるか（edit: current が今の表示、input が入力。書き込む文字列か、書かないなら null。null なら Store も onChange も動かない）、打たれた入力の扱い（accept: composing は変換中か。write は書く文字列、revert は表示を戻す先で、どちらも null なら何もしない）。"
        "issues は報告（bind の場所を props.bind として渡す）"
    ),
    "cases": values,
}

root = sys.argv[1]
for rel, doc in [("components/inputs.json", components), ("inputs/values.json", values_doc)]:
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(len(doc["cases"]), "cases written to", rel)
