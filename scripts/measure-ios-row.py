"""scripts/measure-ios.sh の 1 画面ぶんの結果（JSONUI_MEASURE の JSON を 1 行ずつ）から、中央値の表の 1 行を出す。

使い方: python3 scripts/measure-ios-row.py <行の名前> <結果のファイル>
"""

import json
import statistics
import sys


def row(name: str, rows: list[dict]) -> str:
    if not rows:
        return f"| {name} |" + " ? |" * 12

    def med(key: str) -> float:
        return statistics.median(r[key] for r in rows)

    content = [r["contentMs"] for r in rows]
    ok = [r for r in rows if r["frames"]]
    late = statistics.median(100 * r["late"] / r["frames"] for r in ok) if ok else 0
    per = statistics.median(r["mainCpuMs"] / r["frames"] for r in ok) if ok else 0
    drop = statistics.median(100 * r["dropped"] / (r["frames"] + r["dropped"]) for r in ok) if ok else 0
    hitches = [r["hitchMs"] / (r["wallMs"] / 1000) for r in ok if r["wallMs"]]
    hitch = statistics.median(hitches) if hitches else 0
    span = f"{min(hitches):.0f}〜{max(hitches):.0f}" if hitches else "?"
    return (
        f"| {name} | {med('firstFrameMs'):.0f} | {med('contentMs'):.0f} | {min(content)}〜{max(content)} |"
        f" {med('libraryMs'):.0f} | {med('parseMs'):.0f} | {med('frames'):.0f} | {late:.1f} % | {drop:.1f} % |"
        f" {hitch:.0f} | {span} | {med('mainCpuMs'):.0f} | {per:.1f} |"
    )


if __name__ == "__main__":
    name, path = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as f:
        print(row(name, [json.loads(line) for line in f if line.strip()]))
