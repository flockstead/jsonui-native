"""模型（jsonui-layout-model keep）の出力を schema/samples/layout/keep-position.json の形に整える。

使い方: .lake/build/bin/jsonui-layout-model keep <件数> <乱数の種> | python3 difftest/keep.py > ../../schema/samples/layout/keep-position.json
長さは 1/4 pt を 1 とする整数から pt に直す（1/4 の倍数なので小数でも誤差が出ない）。比（anchorY）は分数から小数にする。
項目のキーは番号から、日本語・結合文字（NFD の「か + U+3099」）・異体字セレクタ付きの絵文字を含む文字列にする。
"""
import json
import sys

NAMES = ["a", "が", "❤️", "日本", "e"]


def key(n: int) -> str:
    return f"{NAMES[n % len(NAMES)]}{n}"


def pt(v: int) -> float | int:
    q = v / 4
    return int(q) if q == int(q) else q


def rat(v: list[int]) -> float:
    return v[0] / v[1]


def row(r: list) -> list:
    return [key(r[0]), None] if r[1] is None else [key(r[0]), pt(r[1]), pt(r[2])]


def main() -> None:
    d = json.load(sys.stdin)
    cases = []
    for c in d["cases"]:
        restore = c["expect"]["restore"]
        cases.append({
            "frame": [pt(v) for v in c["frame"]],
            "entries": [key(i) for i in c["entries"]],
            "rows": [row(r) for r in c["rows"]],
            "willDraw": c["willDraw"],
            "after": [row(r) for r in c["after"]],
            "next": [key(i) for i in c["next"]],
            "expect": {
                "restore": None if restore is None else {
                    "id": key(restore["id"]), "anchorY": rat(restore["anchorY"]), "minY": pt(restore["minY"])},
                "holds": [key(i) for i in c["expect"]["holds"]],
            },
        })
    corrected = []
    for c in d["corrected"]:
        placed = rat(c["placed"]) / 4
        off = abs(placed - c["restore"]["minY"] / 4)
        if abs(off - 0.5) < 1e-6:
            continue  # ずれがちょうど 0.5 pt（小数の計算では境目のどちらにもなりうる）
        corrected.append({
            "frame": [pt(v) for v in c["frame"]],
            "restore": {"anchorY": rat(c["restore"]["anchorY"]), "minY": pt(c["restore"]["minY"])},
            "placed": placed,
            "expect": None if c["expect"] is None else rat(c["expect"]),
        })
    desc = ("前に項目が入っても見ている項目の位置を保つ判定（仕様 14.1 節。SwiftUI のレンダラの JsonUIKeepPosition。"
            "Compose の Lazy の並びは自分で保つので Kotlin には無い）。Lean の模型（formal/layout の KeepPosition.lean）が期待値を決めた。"
            "cases は 1 つの場面：frame [高さ, 上の余白, 下の余白] の枠で entries を受け取り、rows を順に測り（[キー, null] は忘れる）、"
            "willDraw が真なら next を描く前に書き留め、after を測り直してから next を受け取る。expect.restore は戻す先（無ければ null）、"
            "expect.holds はその後で onStartReached に伝えないキー（entries・next と古い項目のうち）。"
            "cases の 600 番目から後ろは、グリッドの行に上端をほぼそろえて（±0.75 pt まで）並べた場面。"
            "corrected は scrollTo が別の長さで合わせて placed に置いたときの合わせ直しの anchorY（合わせ直さないなら null）。長さは pt")
    w = sys.stdout
    w.write("{\n")
    w.write(f'  "description": {json.dumps(desc, ensure_ascii=False)},\n')
    for name, items, last in (("cases", cases, False), ("corrected", corrected, True)):
        w.write(f'  "{name}": [\n')
        for i, c in enumerate(items):
            w.write(f"    {json.dumps(c, ensure_ascii=False)}{',' if i + 1 < len(items) else ''}\n")
        w.write("  ]" + ("" if last else ",") + "\n")
    w.write("}\n")


if __name__ == "__main__":
    main()
