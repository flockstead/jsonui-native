"""パス（`a.b.0`）の分け方のテスト表（schema/samples/paths/paths.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 2 節）から決めて手で書いている。区切りは `.`（U+002E）そのもので、
文字（書記素）単位ではない。`.` の直後に結合文字や ZWJ があっても、そこで区切る。

    python3 schema/tools/gen_paths.py schema/samples/paths/paths.json
"""
import json
import sys

cases = []


def case(name, path, segments):
    cases.append({"name": name, "path": path, "segments": segments})


case("plain", "a.b.0", ["a", "b", "0"])
case("one segment", "id", ["id"])
case("Japanese", "商品.名前", ["商品", "名前"])
case("a combining mark right after the dot still splits", "a.́b", ["a", "́b"])
case("a segment that is only a combining mark", "a.́", ["a", "́"])
case("ZWJ right after the dot still splits", "a.‍b", ["a", "‍b"])
case("a combining mark before the dot", "á.b", ["á", "b"])
case("NFD is kept as it is", "が.x", ["が", "x"])
case("emoji with a variation selector and a ZWJ sequence", "❤️.👨‍👩‍👧", ["❤️", "👨‍👩‍👧"])
case("a variation selector right after the dot", "a.️", ["a", "️"])
case("a full-width dot is not a separator", "a．b", ["a．b"])
case("spaces are part of the segment", " a. b", [" a", " b"])
case("leading zeros stay as text", "items.01", ["items", "01"])
case("a dot after a prepend character (no grapheme rule joins them)", "\u0600.b", ["\u0600", "b"])
case("a spacing mark right after the dot", "a.\u0903", ["a", "\u0903"])
case("empty", "", None)
case("a leading dot followed by a combining mark", ".\u0301", None)
case("an empty segment hidden by a combining mark", "a..\u0301", None)
case("only a dot", ".", None)
case("an empty segment in the middle", "a..b", None)
case("a leading dot", ".a", None)
case("a trailing dot", "a.", None)
case("a trailing dot after a combining mark", "á.", None)

with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({
        "description": (
            "パスの分け方（JsonPath のパース）。path を `.`（U+002E）で区切った segments。空の区切りを含むものは null。"
            "区切りは正規化せず、文字（書記素）単位でもなく、コードポイントの `.` で切る"
        ),
        "cases": cases,
    }, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "path cases written")
