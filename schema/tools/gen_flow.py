"""折り返しの並び（row の wrap）の置き方の表（schema/samples/layout/flow.json）を作る。

仕様 13 節の「折り返しの並び」。期待値は仕様から決めて、下の place で書いている（両 OS の JsonUIFlowLayout と同じ決まり）。

    python3 schema/tools/gen_flow.py
"""
import json
import os

TOLERANCE = 0.5
cases = []


def length(v):
    return v if v > 0 else 0


def place(sizes, width, spacing, line_spacing, alignment):
    gap, line_gap = length(spacing), length(line_spacing)
    limit = None if width is None else length(width)
    items = [(length(w), length(h)) for w, h in sizes]
    lines, current, used = [], [], 0
    for i, (w, _) in enumerate(items):
        if limit is not None and current and used + gap + w > limit + TOLERANCE:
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
        x = 0
        for i in line:
            w, h = items[i]
            offset = {"start": 0, "center": (height - h) / 2, "end": height - h}[alignment]
            positions[i] = [x, top + offset]
            x += w + gap
        widest = max(widest, x - gap)
        top += height
    return {"positions": positions, "lines": lines, "size": [widest if limit is None else limit, top]}


def case(name, sizes, width, spacing=0, lineSpacing=0, alignment="center"):
    cases.append({"name": name, "sizes": sizes, "width": width, "spacing": spacing, "lineSpacing": lineSpacing,
                  "alignment": alignment, "expect": place(sizes, width, spacing, lineSpacing, alignment)})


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

out = {
    "description": "折り返しの並び（row の wrap。仕様 13 節）の置き方。sizes は子の [幅, 高さ]、width は行の幅（null は決まらない）。"
                   "expect の positions は子の [x, y]（書き始めの側から）、lines は行ごとの子の番号、size は並び全体の [幅, 高さ]。"
                   "入るかは「今の行の幅 + spacing + 子の幅 ≤ 行の幅 + 0.5」",
    "tolerance": TOLERANCE,
    "cases": cases,
}
path = os.path.join(os.path.dirname(__file__), "..", "samples", "layout", "flow.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"{len(cases)} cases written")
