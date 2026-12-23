"""模型（jsonui-data-model）の出力を、schema/samples/data/ の表の形に整える。

使い方: python3 difftest/table.py <模型の出力> > <表>
差分が読みやすいように 1 行に 1 件で書く。見えない文字（結合文字・異体字セレクタなど）は \\u で書く。
"""
import json
import sys
import unicodedata

KEY_ORDER = ["name", "source", "initial", "steps", "event", "effects", "published", "refreshDelay", "page",
             "status", "value", "error", "loadingMore", "hasMore", "moreError"]


def escape(s: str) -> str:
    out = []
    for ch in s:
        if unicodedata.category(ch) in ("Mn", "Me", "Cf", "Cc") or 0xFE00 <= ord(ch) <= 0xFE0F:
            out.append(f"\\u{ord(ch):04x}" if ord(ch) < 0x10000 else ch)
        else:
            out.append(ch)
    return "".join(out)


def order(o):
    if isinstance(o, dict):
        keys = sorted(o, key=lambda k: (KEY_ORDER.index(k) if k in KEY_ORDER else len(KEY_ORDER), k))
        return {k: order(o[k]) for k in keys}
    if isinstance(o, list):
        return [order(x) for x in o]
    return o


def dumps(o) -> str:
    return escape(json.dumps(order(o), ensure_ascii=False))


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = sys.stdout
    out.write("{\n")
    desc = ("Lean の模型（formal/datasource）が決めた期待値。宣言と出来事の列は模型の実行ファイルがでたらめに作った"
            "（形は state.json と同じ。refreshDelay は毎段、page は取得を始めた段に書く）")
    out.write(f"  \"description\": {json.dumps(desc, ensure_ascii=False)},\n")
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        out.write(f"    {dumps(case)}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
