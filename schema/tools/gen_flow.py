"""折り返しの並び（row の wrap）の置き方の表（schema/samples/layout/flow.json）を作る。

仕様 13 節の「折り返しの並び」。期待値は仕様から決めて、下の place で書いている（両 OS の SduiFlowLayout と同じ決まり）。

    python3 schema/tools/gen_flow.py
"""
import json
import math
import os

TOLERANCE = 0.5
COLUMN_TOLERANCE = 0.25
cases = []
column_cases = []


def length(v):
    return v if v > 0 else 0


def columns(width, spacing, minimum, limit=None):
    if width is None or minimum < 1:
        return None
    available, gap = length(width), length(spacing)
    count = max(1, math.floor((available + gap) / (minimum - COLUMN_TOLERANCE + gap)))
    if limit is not None:
        count = min(count, max(limit, 1))
    return {"count": count, "width": length((available - gap * (count - 1)) / count)}


def place(sizes, width, spacing, line_spacing, alignment, line_alignment="start", cols=None):
    gap, line_gap = length(spacing), length(line_spacing)
    limit = None if width is None else length(width)
    items = [(length(w), length(h)) for w, h in sizes]
    lines, current, used = [], [], 0
    for i, (w, _) in enumerate(items):
        full = len(current) >= cols["count"] if cols else limit is not None and used + gap + w > limit + TOLERANCE
        if current and full:
            lines.append(current)
            current, used = [], 0
        used += (gap if current else 0) + w
        current.append(i)
    if current:
        lines.append(current)
    positions = [[0, 0] for _ in items]
    top, widest = 0, 0
    for n, line in enumerate(lines):
        if n > 0:
            top += line_gap
        height = max(items[i][1] for i in line)
        used = sum(cols["width"] if cols else items[i][0] for i in line) + gap * (len(line) - 1)
        rest = 0 if limit is None or cols else max(0, limit - used)
        x = {"start": 0, "center": rest / 2, "end": rest}[line_alignment]
        for i in line:
            w, h = items[i]
            offset = {"start": 0, "center": (height - h) / 2, "end": height - h}[alignment]
            positions[i] = [x, top + offset]
            x += (cols["width"] if cols else w) + gap
        widest = max(widest, used)
        top += height
    return {"positions": positions, "lines": lines, "size": [widest if limit is None else limit, top]}


def case(name, sizes, width, spacing=0, lineSpacing=0, alignment="center", lineAlignment=None, cols=None):
    more = {**({"lineAlignment": lineAlignment} if lineAlignment else {}), **({"columns": cols} if cols else {})}
    cases.append({"name": name, "sizes": sizes, "width": width, "spacing": spacing, "lineSpacing": lineSpacing,
                  "alignment": alignment, **more,
                  "expect": place(sizes, width, spacing, lineSpacing, alignment, lineAlignment or "start", cols)})


def column_case(name, width, spacing, minimum, limit=None):
    column_cases.append({"name": name, "width": width, "spacing": spacing, "minColumnWidth": minimum,
                         **({} if limit is None else {"limit": limit}), "expect": columns(width, spacing, minimum, limit)})


case("no children: no lines and no height", [], 300)
case("one line when everything fits", [[80, 30], [60, 30], [100, 30]], 300, spacing=8)
case("the next child goes to a new line when it does not fit", [[120, 30], [120, 30], [120, 30]], 300, spacing=8)
case("exactly the width fits (cap)", [[146, 30], [146, 30]], 300, spacing=8)
case("half a point over the width still fits (tolerance cap)", [[146.25, 30], [146.25, 30]], 300, spacing=8)
case("just over the tolerance breaks the line (cap + 1)", [[146.5, 30], [146.25, 30]], 300, spacing=8.0625)
case("spacing alone can push a child to the next line", [[100, 20], [100, 20], [100, 20]], 300, spacing=1)
case("a child wider than the line still takes a line of its own", [[50, 20], [400, 40], [50, 20]], 300, spacing=8)
case("the first child wider than the line is placed at the start", [[400, 40]], 300)
case("lines are as tall as their tallest child, with line spacing between", [[100, 20], [100, 50], [100, 30], [100, 10]], 210, spacing=10, lineSpacing=12)
case("alignment start puts children at the top of their line", [[100, 20], [100, 50], [100, 30]], 300, alignment="start")
case("alignment center centers children in their line (the default)", [[100, 20], [100, 50], [100, 30]], 300)
case("alignment end puts children at the bottom of their line", [[100, 20], [100, 50], [100, 30]], 300, alignment="end")
case("fractional sizes keep their fractions", [[33.3, 17.5], [33.3, 20], [33.3, 17.5]], 70, spacing=1.5, lineSpacing=2.25)
case("no width: one line as wide as the children (not wrapped)", [[200, 20], [200, 30]], None, spacing=8)
case("zero width: every child takes a line of its own", [[10, 10], [10, 10]], 0, spacing=4)
case("zero-width children always fit on the line", [[300, 20], [0, 10], [0, 10]], 300)
case("negative sizes and spacing are read as 0", [[-10, -5], [100, 20]], 300, spacing=-8, lineSpacing=-4)
case("many small chips fill several lines", [[64, 32]] * 9, 220, spacing=8, lineSpacing=8)

# 行の寄せ方（lineAlignment）。
case("lineAlignment center puts each line in the middle", [[100, 20], [100, 20], [100, 20]], 230, spacing=10, lineSpacing=5, lineAlignment="center")
case("lineAlignment end puts each line at the end", [[100, 20], [100, 20], [100, 20]], 230, spacing=10, lineSpacing=5, lineAlignment="end")
case("lineAlignment start is the default", [[100, 20]], 230, lineAlignment="start")
case("lineAlignment center leaves a line wider than the width at the start", [[400, 20], [100, 20]], 300, lineAlignment="center")
case("lineAlignment center within the tolerance does not move the line", [[146.25, 30], [146.25, 30]], 300, spacing=8, lineAlignment="center")
case("lineAlignment center without a width does not move the line", [[200, 20], [200, 30]], None, spacing=8, lineAlignment="center")
# 同じ幅の列（minColumnWidth）。
case("columns put children at equal steps, whatever their own width", [[50, 20], [160, 40], [20, 30]], 330, spacing=10, lineSpacing=8, alignment="start",
     cols={"count": 2, "width": 160})
case("columns keep their width in a last line that is not full", [[100, 20]] * 4, 320, spacing=10, cols={"count": 3, "width": 100})
case("columns ignore lineAlignment (the last line stays at the start)", [[100, 20]] * 4, 320, spacing=10, lineAlignment="center",
     cols={"count": 3, "width": 100})
case("a child wider than its column does not push the next one", [[300, 20], [100, 20]], 320, spacing=20, cols={"count": 2, "width": 150})
case("one column: every child takes a line", [[100, 20], [100, 30]], 120, lineSpacing=6, cols={"count": 1, "width": 120})
case("columns without children: no lines", [], 320, spacing=10, cols={"count": 3, "width": 100})

column_case("two columns on a phone", 358, 12, 160)
column_case("four columns on a tablet", 768, 16, 160)
column_case("exactly the width fits (cap)", 332, 12, 160)
column_case("a quarter point short per column still fits (tolerance cap)", 331.5, 12, 160)
column_case("just over the tolerance drops a column (cap + 1)", 331.375, 12, 160)
column_case("narrower than one column: one column as wide as the space", 120, 12, 160)
column_case("no space: one column of width 0", 0, 12, 160)
column_case("negative space is read as 0", -20, 12, 160)
column_case("negative spacing is read as 0", 320, -8, 160)
column_case("no width: undetermined", None, 12, 160)
column_case("the smallest minimum", 10, 0, 1)
column_case("a minimum under 1 is not usable", 320, 0, 0.5)
column_case("limit: fewer children share the line", 768, 16, 160, limit=3)
column_case("limit: more children than columns", 768, 16, 160, limit=9)
column_case("limit: no children counts as one", 768, 16, 160, limit=0)
column_case("three columns share the rest evenly", 375, 10, 100)

out = {
    "description": "折り返しの並び（row の wrap。仕様 13 節）の置き方。sizes は子の [幅, 高さ]、width は行の幅（null は決まらない）。"
                   "expect の positions は子の [x, y]（書き始めの側から）、lines は行ごとの子の番号、size は並び全体の [幅, 高さ]。"
                   "入るかは「今の行の幅 + spacing + 子の幅 ≤ 行の幅 + 0.5」。lineAlignment は行の寄せ方（無ければ start）、"
                   "columns は同じ幅の列（minColumnWidth）。columnCases は幅から列の数と幅を決める表（expect の null は決まらない）で、"
                   "grid の列の数も同じ",
    "tolerance": TOLERANCE,
    "columnTolerance": COLUMN_TOLERANCE,
    "cases": cases,
    "columnCases": column_cases,
}
path = os.path.join(os.path.dirname(__file__), "..", "samples", "layout", "flow.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"{len(cases)} cases written")
