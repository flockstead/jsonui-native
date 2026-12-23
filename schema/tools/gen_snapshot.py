"""画面の回転・プロセスの作り直しで state を保存して戻すときの、保存する文字列と戻す値のテスト表を作る（仕様 2.1 節）。

- schema/samples/state/snapshot.json

保存する文字列は {"initial": 文書の初めの state, "state": 今の state} の正規化した JSON（キーは UTF-16 の順、空白なし）。
戻すのは、読めて、initial が今の文書の初めの state と同じ（strictlyEquals）ときの state だけ。期待値は仕様から手で書いている。

    python3 schema/tools/gen_snapshot.py schema/samples
"""
import json
import os
import sys

NFC = "\u304c"
NFD = "\u304b\u3099"
LOC = "state"
cases = []


def enc(name, initial, state, expected, max_bytes=None, issues=()):
    c = {"name": name, "fn": "encode", "initial": initial, "state": state}
    if max_bytes is not None:
        c["maxBytes"] = max_bytes
    c["expected"] = expected
    c["issues"] = list(issues)
    cases.append(c)


def dec(name, initial, text, expected, max_bytes=None, issues=()):
    c = {"name": name, "fn": "decode", "initial": initial, "text": text}
    if max_bytes is not None:
        c["maxBytes"] = max_bytes
    c["expected"] = expected
    c["issues"] = list(issues)
    cases.append(c)


SAVED = '{"initial":{"n":0},"state":{"n":1}}'
enc("encode: initial and state as canonical JSON", {"n": 0}, {"n": 1}, SAVED)
enc("encode: keys in UTF-16 order, no spaces", {}, {"b": [1, 2], "a": {"y": True, "x": None}},
    '{"initial":{},"state":{"a":{"x":null,"y":true},"b":[1,2]}}')
enc("encode: Japanese, NFD and emoji are kept as they are", {}, {"名前": "たろう❤️", "k": NFD + "😀"},
    '{"initial":{},"state":{"k":"' + NFD + '😀","名前":"たろう❤️"}}')
# 上限は UTF-8 のバイト数（"あ" は 3 バイト）。
TEXT = '{"initial":{},"state":{"s":"あ"}}'
SIZE = len(TEXT.encode("utf-8"))
enc("encode: a text exactly at the limit is saved", {}, {"s": "あ"}, TEXT, max_bytes=SIZE)
enc("encode: a text 1 byte over the limit is not saved (reported)", {}, {"s": "あ"}, None, max_bytes=SIZE - 1,
    issues=[f"invalidState@{LOC}"])
enc("encode: a text 1 byte under the limit is saved", {}, {"s": "あ"}, TEXT, max_bytes=SIZE + 1)
# 既定の上限 65536（maxBytes を書かない行）。"あ" と ASCII で長さを合わせる。
DEFAULT = 65_536


def sized(total):
    """保存する文字列がちょうど total バイトになる state の文字列の値。"""
    base = len('{"initial":{},"state":{"s":""}}'.encode("utf-8"))
    rest = total - base
    value = "あ" * (rest // 3) + "a" * (rest % 3)
    text = '{"initial":{},"state":{"s":"' + value + '"}}'
    assert len(text.encode("utf-8")) == total
    return value, text


AT, AT_TEXT = sized(DEFAULT)
OVER, OVER_TEXT = sized(DEFAULT + 1)
enc("encode: default limit, exactly 65536 bytes is saved", {}, {"s": AT}, AT_TEXT)
enc("encode: default limit, 65537 bytes is not saved (reported)", {}, {"s": OVER}, None,
    issues=[f"invalidState@{LOC}"])

dec("decode: the saved state comes back", {"n": 0}, SAVED, {"n": 1})
dec("decode: a different initial state (the document changed) is not restored, not reported", {"n": 5}, SAVED, None)
dec("decode: initial is compared strictly (NFD is not NFC)", {"k": NFC}, '{"initial":{"k":"' + NFD + '"},"state":{"k":"x"}}', None)
dec("decode: Japanese and emoji come back", {}, '{"initial":{},"state":{"名前":"たろう❤️"}}', {"名前": "たろう❤️"})
dec("decode: a text exactly at the limit", {}, TEXT, {"s": "あ"}, max_bytes=SIZE)
dec("decode: a text 1 byte under the limit", {}, TEXT, {"s": "あ"}, max_bytes=SIZE + 1)
dec("decode: a text 1 byte over the limit is not restored (reported)", {}, TEXT, None, max_bytes=SIZE - 1,
    issues=[f"invalidState@{LOC}"])
dec("decode: default limit, exactly 65536 bytes", {}, AT_TEXT, {"s": AT})
dec("decode: default limit, 65537 bytes is not restored (reported)", {}, OVER_TEXT, None,
    issues=[f"invalidState@{LOC}"])
# initial は型まで同じ値のときだけ（仕様 5 節の == と同じ。数値は 0 と -0、1 と 1.0 を同じとみなす）。キーは正規化しない。
for name, now, saved in [
    ("a number and a string", {"n": 0}, '{"n":"0"}'),
    ("false and 0", {"n": False}, '{"n":0}'),
    ("null and a missing key", {"n": None}, '{}'),
    ("an array and an object", {"n": []}, '{"n":{}}'),
    ("a type difference inside nesting", {"a": {"b": [1]}}, '{"a":{"b":["1"]}}'),
    ("an NFC key and an NFD key", {NFC: 1}, '{"' + NFD + '":1}'),
]:
    dec(f"decode: initial differs ({name}), not restored, not reported", now,
        '{"initial":' + saved + ',"state":{"k":1}}', None)
dec("decode: 0 and -0 are the same initial", {"n": 0}, '{"initial":{"n":-0},"state":{"k":1}}', {"k": 1})
dec("decode: 1 and 1.0 are the same initial", {"n": 1}, '{"initial":{"n":1.0},"state":{"k":1}}', {"k": 1})
dec("decode: extra keys in the saved text are ignored", {}, '{"initial":{},"state":{"k":1},"x":1}', {"k": 1})
dec("decode: the shape is checked before initial (reported even if initial differs)", {"n": 1},
    '{"initial":{},"state":[1]}', None, issues=[f"invalidState@{LOC}"])
# 保存した文字列の入れ子の深さも JSON の上限 512（仕様 5.5 節）に従う。initial を変えて、読めたか（報告なし）だけを見る。
def deep(depth):
    k = depth - 2  # 外のオブジェクトと state のオブジェクトの 2 段
    return '{"initial":{"x":1},"state":{"a":' + "[" * k + "]" * k + "}}"


dec("decode: nesting depth 512 can be read", {}, deep(512), None)
dec("decode: nesting depth 513 cannot be read (reported)", {}, deep(513), None, issues=[f"invalidState@{LOC}"])
dec("decode: an empty text is not restored (reported)", {}, "", None, issues=[f"invalidState@{LOC}"])
dec("decode: broken JSON is not restored (reported)", {}, '{"initial":{},"state":', None, issues=[f"invalidState@{LOC}"])
dec("decode: not an object (reported)", {}, "[1]", None, issues=[f"invalidState@{LOC}"])
dec("decode: no state key (reported)", {}, '{"initial":{}}', None, issues=[f"invalidState@{LOC}"])
dec("decode: no initial key (reported)", {}, '{"state":{}}', None, issues=[f"invalidState@{LOC}"])
dec("decode: state that is not an object (reported)", {}, '{"initial":{},"state":[1]}', None, issues=[f"invalidState@{LOC}"])

doc = {
    "description": (
        "state の保存と復元（仕様 2.1 節）。encode: initial（文書の初めの state）と state（今の state）から保存する文字列"
        "（maxBytes を超えたら null で報告）。decode: 保存した text を、今の文書の初めの state（initial）に対して戻す値"
        "（戻さないなら null）。maxBytes が無い行は既定の 65536。issues は報告（場所は state）"
    ),
    "cases": cases,
}
if len(sys.argv) != 2 or sys.argv[1].startswith("-"):
    sys.exit("usage: python3 schema/tools/gen_snapshot.py schema/samples")
path = os.path.join(sys.argv[1], "state", "snapshot.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"{len(cases)} cases written to state/snapshot.json")
