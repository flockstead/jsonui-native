"""模型（jsonui-version-model）の出力を、共有の表 schema/samples/version/model-random.json の形に整える。

使い方: python3 difftest/table.py <模型の出力> > <表>
差分が読みやすいように 1 行に 1 件で書く。
"""
import json
import sys

KEY_ORDER = ["name", "kind", "versionText", "expected", "issues"]


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = sys.stdout
    out.write("{\n")
    desc = ("Lean の模型（formal/version）が決めた version の読み方の表。kind（screen・app・library）の文書の version に versionText を"
            "そのまま埋め込んで読む（versionText が null なら version を書かない）。screen は {\"version\": X, \"body\": {\"type\": \"text\"}}、"
            "app は {\"version\": X, \"tabs\": [{\"id\": \"t0\", \"label\": \"x\", \"route\": \"r0\"}]}、library は {\"version\": X, \"components\": {}}。"
            "expected は読んだ版、issues はすべての報告")
    out.write(f"  \"description\": {json.dumps(desc, ensure_ascii=False)},\n")
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        row = {k: case[k] for k in KEY_ORDER}
        out.write(f"    {json.dumps(row, ensure_ascii=False)}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
