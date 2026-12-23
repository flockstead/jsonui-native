"""スライダー（slider）のテスト表を作る。

- schema/samples/components/slider.json: props の解釈（表の形は components/basic.json と同じ）
- schema/samples/inputs/slider.json: 値の読み方・動かしたときに書く値（表の形は inputs/values.json と同じ）

期待値は仕様（docs/spec/schema-v1.md の 13.1 節）から決める。刻みは 10 進の小数として数える決まりなので、
ここでは Decimal で数えて期待値を出す（実装の倍精度の計算を写さない）。

    python3 schema/tools/gen_slider.py schema/samples/components/slider.json schema/samples/inputs/slider.json
"""
import json
import math
import sys
from decimal import Decimal, ROUND_FLOOR

# ---- 仕様どおりの参照（13.1 節の slider）----


LIMIT = 1e15


def spec(props):
    lo = min(max(props.get("min", 0), -LIMIT), LIMIT)
    hi = min(max(props.get("max", 1), -LIMIT), LIMIT)
    if hi < lo:
        hi = lo
    step = props.get("step")
    return lo, hi, step


def decimals(x):
    """x の最短の 10 進表記の小数の桁数。"""
    e = Decimal(repr(x)).normalize().as_tuple().exponent
    return max(0, -e)


def short_decimals(*xs):
    """仕様: min・max・step が小数 9 桁まで、整数にして 2^53 未満なら 10 進で数える。"""
    d = max(decimals(x) for x in xs)
    return d <= 9 and all(abs(Decimal(repr(x)) * 10 ** d) < 2 ** 53 for x in xs)


def snap(props, raw):
    lo, hi, step = spec(props)
    c = min(max(raw, lo), hi)
    if step is None:
        return c + 0.0
    if not short_decimals(lo, hi, step):
        # 仕様: 10 進で表せないときは、倍精度のまま同じ式で数える。
        last = math.floor((hi - lo) / step)
        k = min(math.floor((c - lo) / step + 0.5), last)
        stop = lo + k * step
        if stop < hi and hi - c <= c - stop:
            return hi + 0.0
        return min(stop, hi) + 0.0
    D = lambda x: Decimal(repr(x))
    dl, dh, ds, dc = D(lo), D(hi), D(step), D(c)
    last = ((dh - dl) / ds).to_integral_value(rounding=ROUND_FLOOR)
    k = min(((dc - dl) / ds + Decimal("0.5")).to_integral_value(rounding=ROUND_FLOOR), last)
    stop = dl + k * ds
    if stop < dh and dh - dc <= dc - stop:
        return float(dh)
    return float(min(stop, dh)) + 0.0


def stops(props):
    lo, hi, step = spec(props)
    D = lambda x: Decimal(repr(x))
    dl, dh, ds = D(lo), D(hi), D(step)
    out = []
    k = 0
    while dl + k * ds <= dh:
        out.append(float(dl + k * ds))
        k += 1
    if out[-1] != float(dh):
        out.append(float(dh))
    return out


def neighbor(props, v, up):
    lo, hi, step = spec(props)
    if step is None:
        return snap(props, v + (hi - lo) / 10 * (1 if up else -1))
    s = stops(props)
    i = s.index(v)
    i = min(max(i + (1 if up else -1), 0), len(s) - 1)
    return s[i]


comp_cases = []
value_cases = []
SLIDER_DEFAULT = {"component": "slider", "bind": ["state", "v"], "min": 0, "max": 1, "step": None, "range": False, "disabled": False, "tint": None}


def comp(name, props, issues=(), **expect):
    e = dict(SLIDER_DEFAULT)
    e.update(expect)
    comp_cases.append({"name": name, "type": "slider", "props": props, "expect": e,
                       "issues": [f"invalidProp@props.{i}" for i in issues]})


def val(name, fn, props, issues=(), **fields):
    c = {"name": name, "fn": fn, "props": props}
    c.update(fields)
    c["issues"] = [f"invalidProp@props.{i}" for i in issues]
    value_cases.append(c)


# ---- props ----
comp("slider: defaults are 0 to 1 without steps", {"bind": "v"})
comp("slider: bind is required", {}, issues=["bind"], bind=None)
comp("slider: all props", {"bind": "filter.price", "min": 0, "max": 50000, "step": 500, "range": True, "disabled": True, "tint": "#ff9500"},
     bind=["state", "filter", "price"], max=50000, step=500, range=True, disabled=True, tint="#FF9500FF")
comp("slider: negative and fractional bounds", {"bind": "v", "min": -1.5, "max": 2.25, "step": 0.25}, min=-1.5, max=2.25, step=0.25)
comp("slider: -0 bounds are 0", {"bind": "v", "min": -0.0, "max": 3}, min=0, max=3)
comp("slider: max equal to min is a fixed slider", {"bind": "v", "min": 5, "max": 5}, min=5, max=5)
comp("slider: max under min is reported and becomes min", {"bind": "v", "min": 10, "max": 5}, issues=["max"], min=10, max=10)
comp("slider: min over the default max needs max", {"bind": "v", "min": 2}, issues=["max"], min=2, max=2)
comp("slider: null props are the defaults", {"bind": "v", "min": None, "max": None, "step": None, "range": None})
comp("slider: numeric strings are not read", {"bind": "v", "min": "0", "max": "１００", "step": "1"}, issues=["min", "max", "step"])
comp("slider: step 0 is reported and not used", {"bind": "v", "step": 0}, issues=["step"])
comp("slider: a negative step is reported", {"bind": "v", "step": -1}, issues=["step"])
comp("slider: a step larger than the span is kept", {"bind": "v", "step": 5}, step=5)
comp("slider: a tiny step is kept", {"bind": "v", "step": 1e-9}, step=1e-9)
comp("slider: range must be a bool", {"bind": "v", "range": "true"}, issues=["range"])
comp("slider: disabled must be a bool", {"bind": "v", "disabled": 1}, issues=["disabled"])
comp("slider: a bad tint is reported", {"bind": "v", "tint": "orange"}, issues=["tint"])
comp("slider: bounds beyond 1e15 are clamped and reported", {"bind": "v", "min": -1e16, "max": 2e15}, issues=["min", "max"], min=-1e15, max=1e15)
comp("slider: 1e15 itself is kept", {"bind": "v", "min": -1e15, "max": 1e15}, min=-1e15, max=1e15)
comp("slider: a tint token", {"bind": "v", "tint": "@color/accent"}, tint="#FF9500FF")
comp_cases[-1]["theme"] = {"colors": {"accent": "#ff9500"}}

# ---- value ----
P01 = {}
PRICE = {"min": 0, "max": 50000, "step": 500}
TENTH = {"min": 0, "max": 1, "step": 0.1}
THREE = {"min": 0, "max": 10, "step": 3}
SIGNED = {"min": -1, "max": 1, "step": 0.5}


def value(name, props, v, issues=()):
    lo, hi, _ = spec(props)
    if v is None:
        e = lo
    elif isinstance(v, bool) or not isinstance(v, (int, float)):
        e = lo
    else:
        e = snap(props, v)
    val(name, "sliderValue", props, issues, value=v, expected=e)


value("sliderValue: null is min", P01, None)
value("sliderValue: null is min, not 0", {"min": 10, "max": 20}, None)
value("sliderValue: a value inside", P01, 0.5)
value("sliderValue: min itself", P01, 0)
value("sliderValue: max itself", P01, 1)
value("sliderValue: -0 is 0", P01, -0.0)
value("sliderValue: over max is clamped and reported", P01, 1.5, ["bind"])
value("sliderValue: just over max", P01, 1.000001, ["bind"])
value("sliderValue: under min is clamped and reported", P01, -2, ["bind"])
value("sliderValue: a numeric string is reported", P01, "0.5", ["bind"])
value("sliderValue: a bool is reported", P01, True, ["bind"])
value("sliderValue: an array is reported", P01, [0.5], ["bind"])
value("sliderValue: an object is reported", P01, {"v": 1}, ["bind"])
value("sliderValue: an off-step value goes to the nearest step without a report", PRICE, 1234)
value("sliderValue: halfway goes up", PRICE, 1250)
value("sliderValue: just under halfway goes down", PRICE, 1249.999)
value("sliderValue: tenths are decimal (0.3)", TENTH, 0.3)
value("sliderValue: tenths are decimal (0.7)", TENTH, 0.7)
value("sliderValue: halfway between tenths goes up (0.25 is 0.3)", TENTH, 0.25)
value("sliderValue: halfway between tenths goes up (0.35 is 0.4)", TENTH, 0.35)
value("sliderValue: an uneven last step (9.4 is 9)", THREE, 9.4)
value("sliderValue: an uneven last step (halfway to max goes to max)", THREE, 9.5)
value("sliderValue: an uneven last step (9.6 is max)", THREE, 9.6)
value("sliderValue: an uneven step in the middle (4.5 is 6)", THREE, 4.5)
value("sliderValue: negative steps (-0.3 is -0.5)", SIGNED, -0.3)
value("sliderValue: negative steps (-0.25 is 0, not -0)", SIGNED, -0.25)
value("sliderValue: a fixed slider", {"min": 5, "max": 5}, 7, ["bind"])
value("sliderValue: a step larger than the span (0.4 is 0)", {"step": 5}, 0.4)
value("sliderValue: a step larger than the span (0.5 is max)", {"step": 5}, 0.5)
value("sliderValue: fractional min and step", {"min": 0.15, "max": 1.15, "step": 0.2}, 0.56)
value("sliderValue: a huge range", {"min": 0, "max": 1e12, "step": 1}, 123456789012.4)
value("sliderValue: max under min is min", {"min": 10, "max": 5}, 3, ["max", "bind"])
value("sliderValue: a step that is not a short decimal still snaps", {"step": 0.3333333333333333}, 0.5)

value("sliderValue: a step as wide as the span (0.4 is 0)", {"step": 1}, 0.4)
value("sliderValue: a step as wide as the span (0.5 is max)", {"step": 1}, 0.5)
value("sliderValue: 9 decimals is the last counted in decimal (1.4e-9)", {"step": 1e-9}, 1.4e-9)
value("sliderValue: 9 decimals is the last counted in decimal (1.6e-9)", {"step": 1e-9}, 1.6e-9)
value("sliderValue: 8 decimals", {"step": 1e-8}, 2.6e-8)
value("sliderValue: 10 decimals are counted in binary", {"step": 1e-10}, 2.4e-10)
value("sliderValue: a min with 9 decimals", {"min": 0.123456789, "max": 1, "step": 0.1}, 0.2)
value("sliderValue: a large min with a half", {"min": 10000000000000.5, "max": 10000000000010.5, "step": 1}, None)
value("sliderValue: a large min with a half (on a step)", {"min": 10000000000000.5, "max": 10000000000010.5, "step": 1}, 10000000000003.2)
value("sliderValue: a max with 7 decimals can be chosen", {"min": 0, "max": 1000000.0000001, "step": 1}, 1000000.0000001)
value("sliderValue: large odd integers", {"min": 999999999999981, "max": 999999999999991, "step": 2}, 999999999999984)
value("sliderValue: 1e15 bounds", {"min": -1e15, "max": 1e15, "step": 1e14}, 1.5e14)
value("sliderValue: bounds beyond 1e15 are clamped", {"min": -1e300, "max": 1e300}, 1e300, ["min", "max", "bind"])
value("sliderValue: a value beyond the clamped max is reported too", {"min": 0, "max": 1e300}, 2e15, ["max", "bind"])


def bounds(name, props, v, expected, issues=()):
    p = dict(props)
    p["range"] = True
    val(name, "sliderBounds", p, issues, value=v, expected=expected)


R = {"min": 0, "max": 100}
bounds("sliderBounds: null is min to max", R, None, [0, 100])
bounds("sliderBounds: a range inside", R, [20, 80], [20, 80])
bounds("sliderBounds: the same lower and upper", R, [50, 50], [50, 50])
bounds("sliderBounds: the whole span", R, [0, 100], [0, 100])
bounds("sliderBounds: reversed is swapped and reported", R, [80, 20], [20, 80], ["bind"])
bounds("sliderBounds: outside is clamped and reported once", R, [-10, 120], [0, 100], ["bind"])
bounds("sliderBounds: both under min", R, [-10, -5], [0, 0], ["bind"])
bounds("sliderBounds: reversed and outside", R, [120, -10], [0, 100], ["bind", "bind"])
bounds("sliderBounds: steps", dict(R, step=10), [12, 87], [10, 90])
bounds("sliderBounds: steps can meet", dict(R, step=10), [44, 46], [40, 50])
bounds("sliderBounds: one number is reported", R, [10], [0, 100], ["bind"])
bounds("sliderBounds: three numbers are reported", R, [1, 2, 3], [0, 100], ["bind"])
bounds("sliderBounds: an empty array is reported", R, [], [0, 100], ["bind"])
bounds("sliderBounds: a string element is reported", R, [1, "2"], [0, 100], ["bind"])
bounds("sliderBounds: a null element is reported", R, [None, 50], [0, 100], ["bind"])
bounds("sliderBounds: a single number is reported", R, 50, [0, 100], ["bind"])
bounds("sliderBounds: a string is reported", R, "20-80", [0, 100], ["bind"])
bounds("sliderBounds: an object is reported", R, {"lower": 20, "upper": 80}, [0, 100], ["bind"])


def slide(name, props, raw, current, expected):
    val(name, "slide", props, (), raw=raw, value=current, expected=expected)


slide("slide: continuous writes the position", P01, 0.42, None, 0.42)
slide("slide: past min from null does not write", P01, -5, None, None)
slide("slide: past max is max", P01, 5, 0.3, 1)
slide("slide: the same position does not write", P01, 0.3, 0.3, None)
slide("slide: snaps to a step", PRICE, 1490, 1000, 1500)
slide("slide: snapping to the current step does not write", PRICE, 1240, 1000, None)
slide("slide: tenths are written as decimals", TENTH, 0.29, 0.2, 0.3)
slide("slide: halfway between tenths", TENTH, 0.25, 0, 0.3)
slide("slide: an out-of-range value is compared where it is shown", {"min": 0, "max": 100}, 100, 150, None)
slide("slide: an out-of-range value moves when the position changes", {"min": 0, "max": 100}, 99, 150, 99)
slide("slide: an unreadable value is shown at min", P01, 0.5, "abc", 0.5)
slide("slide: an off-step value moves to the step it is shown at", PRICE, 1000, 1234, None)
slide("slide: the uneven last step to max", THREE, 9.8, 9, 10)
slide("slide: a fixed slider never writes", {"min": 5, "max": 5}, 9, None, None)


def thumb(name, props, which, raw, current, expected):
    p = dict(props)
    p["range"] = True
    val(name, "slideThumb", p, (), thumb=which, raw=raw, value=current, expected=expected)


thumb("slideThumb: lower moves", R, "lower", 30, [20, 80], [30, 80])
thumb("slideThumb: upper moves", R, "upper", 95, [20, 80], [20, 95])
thumb("slideThumb: lower stops at upper", R, "lower", 90, [20, 80], [80, 80])
thumb("slideThumb: upper stops at lower", R, "upper", 10, [20, 80], [20, 20])
thumb("slideThumb: lower past max stops at upper", R, "lower", 200, [20, 80], [80, 80])
thumb("slideThumb: upper past min stops at lower", R, "upper", -50, [20, 80], [20, 20])
thumb("slideThumb: from null, lower", R, "lower", 10, None, [10, 100])
thumb("slideThumb: from null, upper", R, "upper", 60, None, [0, 60])
thumb("slideThumb: snapping to the same step does not write", dict(R, step=1), "lower", 20.4, [20, 80], None)
thumb("slideThumb: steps", dict(R, step=10), "upper", 66, [20, 80], [20, 70])
thumb("slideThumb: a lower at upper can go back down", R, "lower", 40, [80, 80], [40, 80])
thumb("slideThumb: a reversed value moves from where it is shown", R, "lower", 30, [80, 20], [30, 80])
thumb("slideThumb: an unreadable value moves from min to max", R, "upper", 50, "x", [0, 50])
thumb("slideThumb: steps from a reversed value", dict(R, step=10), "upper", 66, [80, 20], [20, 70])
thumb("slideThumb: the same position does not write", R, "upper", 80, [20, 80], None)


def nudge(name, props, which, up, current, expected):
    val(name, "nudge", props, (), thumb=which, up=up, value=current, expected=expected)


nudge("nudge: up one step", PRICE, None, True, 1000, 1500)
nudge("nudge: down one step", PRICE, None, False, 1000, 500)
nudge("nudge: up at max does not write", PRICE, None, True, 50000, None)
nudge("nudge: down at min does not write", PRICE, None, False, 0, None)
nudge("nudge: down from null (min) does not write", PRICE, None, False, None, None)
nudge("nudge: from an off-step value goes from the step it is shown at", PRICE, None, True, 1234, 1500)
nudge("nudge: continuous moves a tenth of the span", {"min": 0, "max": 10}, None, True, 5, 6)
nudge("nudge: continuous stops at max", {"min": 0, "max": 10}, None, True, 9.5, 10)
nudge("nudge: tenths stay decimal", TENTH, None, True, 0.2, 0.3)
nudge("nudge: up to the uneven max", THREE, None, True, 9, 10)
nudge("nudge: down from the uneven max goes to the last step", THREE, None, False, 10, 9)
nudge("nudge: down from an even max", {"min": 0, "max": 9, "step": 3}, None, False, 9, 6)
nudge("nudge: a range moves the lower thumb by default", dict(R, step=10, range=True), None, True, [20, 80], [30, 80])
nudge("nudge: a range upper thumb", dict(R, step=10, range=True), "upper", True, [20, 80], [20, 90])
nudge("nudge: a range lower thumb stops at upper", dict(R, step=10, range=True), "lower", True, [80, 80], None)
nudge("nudge: a range upper thumb stops at lower", dict(R, step=10, range=True), "upper", False, [40, 40], None)
nudge("nudge: a range from null moves the lower thumb", dict(R, step=10, range=True), None, True, None, [10, 100])
nudge("nudge: the thumb is ignored without range", PRICE, "upper", True, 1000, 1500)


def release(name, start, end, expected):
    value_cases.append({"name": name, "fn": "release", "start": start, "end": end, "expected": expected})


release("release: a moved value runs onChange", 1000, 1500, True)
release("release: back to the start does not run onChange", 1000, 1000, False)
release("release: 1 and 1.0 are the same", 1, 1.0, False)
release("release: from null runs onChange", None, 0, True)
release("release: the same range does not run onChange", [20, 80], [20, 80], False)
release("release: a moved range runs onChange", [20, 80], [20, 90], True)
release("release: from null back to min and max still runs onChange (the store changed)", None, [0, 100], True)


def near(name, x, lower, upper, expected):
    value_cases.append({"name": name, "fn": "nearestThumb", "x": x, "lower": lower, "upper": upper, "expected": expected})


near("nearestThumb: closer to lower", 30, 20, 80, "lower")
near("nearestThumb: closer to upper", 60, 20, 80, "upper")
near("nearestThumb: halfway is not decided", 50, 20, 80, None)
near("nearestThumb: just under 1 apart is not decided", 50.49, 20, 80, None)
near("nearestThumb: 1 apart is decided", 50.5, 20, 80, "upper")
near("nearestThumb: on top of both is not decided", 50, 50, 50, None)
near("nearestThumb: outside, beyond upper", 200, 20, 80, "upper")


def moving(name, dx, rtl, expected):
    value_cases.append({"name": name, "fn": "thumbMovingBy", "dx": dx, "rightToLeft": rtl, "expected": expected})


moving("thumbMovingBy: to the end is upper", 3, False, "upper")
moving("thumbMovingBy: to the start is lower", -3, False, "lower")
moving("thumbMovingBy: right to left, leftward is upper", -3, True, "upper")
moving("thumbMovingBy: right to left, rightward is lower", 3, True, "lower")
moving("thumbMovingBy: not moved is not decided", 0, False, None)

# ---- 参照の自己点検（上の期待値が仕様の言葉どおりか）----
assert snap(TENTH, 0.25) == 0.3 and snap(TENTH, 0.35) == 0.4
assert snap(THREE, 9.5) == 10 and snap(THREE, 9.4) == 9 and snap(THREE, 4.5) == 6
assert snap(SIGNED, -0.25) == 0 and math.copysign(1, snap(SIGNED, -0.25)) == 1
assert neighbor(THREE, 10, False) == 9
assert snap({"min": 10000000000000.5, "max": 10000000000010.5, "step": 1}, 10000000000003.2) == 10000000000003.5
assert snap({"min": 999999999999981, "max": 999999999999991, "step": 2}, 999999999999984) == 999999999999985
assert snap({"step": 1e-9}, 1.6e-9) == 2e-9

comp_doc = {
    "description": "slider（数値・範囲を選ぶ。仕様 13.1 節）の props の解釈。表の形は basic.json と同じ。expect.bind は Store のパスの区切り、"
                   "min・max・step は数（step は無ければ null）、range は props.range。色は #RRGGBBAA（大文字）。issues は invalidProp の場所",
    "cases": comp_cases,
}
value_doc = {
    "description": "slider の値の読み方と、動かしたときに書く値（仕様 13.1 節）。props はノードの props（bind は書かなくてよい。表を読む側が足す）。"
                   "sliderValue は 1 つの値の位置、sliderBounds は範囲の [下限, 上限]（value は bind の値）。slide は raw の位置まで動かしたとき、"
                   "slideThumb は範囲の thumb（lower・upper）を動かしたときに書く値（書かないなら null）。nudge は読み上げなどで 1 段動かしたとき"
                   "（thumb は null・lower・upper、up は増やすか）。release は指を離したときに onChange を実行するか（start は動かし始めの値、end は今の値）。"
                   "issues は値を読んだとき（props の読み方の報告も含む）の invalidProp の場所",
    "cases": value_cases,
}
for path, doc in ((sys.argv[1], comp_doc), (sys.argv[2], value_doc)):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
