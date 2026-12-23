"""模型（jsonui-snapshot-model）の出力を、schema/samples/state/snapshot.json と同じ形の表に整える。

使い方: python3 difftest/table.py <模型の出力> > <表>
差分が読みやすいように 1 行に 1 件で書く。見えない文字（結合文字・制御文字・異体字セレクタなど）は \\u で書く。
"""
import json
import sys
import unicodedata

KEY_ORDER = ["name", "fn", "initial", "state", "stateText", "text", "maxBytes", "expected", "expectedText", "issues"]


def order(o):
    if isinstance(o, dict):
        keys = sorted(o, key=lambda k: (KEY_ORDER.index(k) if k in KEY_ORDER else len(KEY_ORDER), k))
        return {k: o[k] for k in keys}
    return o


def escape(s: str) -> str:
    out = []
    for ch in s:
        if unicodedata.category(ch) in ("Mn", "Me", "Cf", "Cc", "Zl", "Zp", "Cs", "Co", "Cn") or 0xFE00 <= ord(ch) <= 0xFE0F:
            out.append(json.dumps(ch)[1:-1] if ord(ch) < 0x10000 else json.dumps(ch, ensure_ascii=True)[1:-1])
        else:
            out.append(ch)
    return "".join(out)


def main() -> None:
    cases = json.load(open(sys.argv[1], encoding="utf-8"))["cases"]
    out = sys.stdout
    out.write("{\n")
    desc = ("Lean の模型（formal/snapshot）が決めた state の保存と復元の期待値（形は snapshot.json と同じ）。初めの state・今の state・"
            "保存した文字列は模型の実行ファイルがでたらめに作った。保存の行のすぐ後にその文字列を戻す行を置く。"
            "表のファイルも入れ子 512 段の上限で読むので、深い state は stateText・expectedText に JSON の文字列で書く")
    out.write(f"  \"description\": {json.dumps(desc, ensure_ascii=False)},\n")
    out.write('  "cases": [\n')
    for i, case in enumerate(cases):
        sep = "," if i + 1 < len(cases) else ""
        out.write(f"    {escape(json.dumps(order(case), ensure_ascii=False))}{sep}\n")
    out.write("  ]\n}\n")


if __name__ == "__main__":
    main()
