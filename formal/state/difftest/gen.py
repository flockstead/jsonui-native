"""setState の書き込みの列をでたらめに作る（模型の実行ファイルの入力）。

使い方: python3 difftest/gen.py <件数> <乱数の種> > in.json

- キーには NFC と NFD の「が」、`K` と KELVIN SIGN、絵文字、添字に見える "0"・"01" を混ぜる。
- 値の中の "${state.x}" は、書く直前の state の値の写し（`x` と `y` と `a` と `b` だけ）。
- 深さの上限（512 段）の境目は、長いパス（途中のオブジェクト）と深い配列の値で作る。表のファイルそのものの
  入れ子が 512 段を超えないように、深い値を書いた後は同じ列で小さい値に書き戻す。
"""
import json
import random
import sys
import unicodedata

KEYS = ["a", "b", "x", "y", "items", "が", "が", "K", "K", "❤️", "名前", "0", "1", "01", "2"]
REF_KEYS = ["a", "b", "x", "y"]
STRINGS = ["", "が", "が", "❤️", "あいう", "x", "K"]


def scalar(r):
    k = r.randrange(5)
    if k == 0:
        return r.randrange(-5, 100)
    if k == 1:
        return r.choice(STRINGS)
    if k == 2:
        return r.choice([True, False])
    if k == 3:
        return None
    return r.randrange(0, 3)


def ref(r):
    p = [r.choice(REF_KEYS) for _ in range(r.randrange(1, 3))]
    return "${state." + ".".join(p) + "}"


def obj(r, depth, n):
    out = {}
    seen = set()
    for _ in range(n):
        k = r.choice(KEYS)
        c = unicodedata.normalize("NFC", k)
        if c in seen:
            continue
        seen.add(c)
        out[k] = value(r, depth - 1)
    return out


def value(r, depth, refs=False):
    k = r.randrange(10)
    if refs and k < 3:
        if k == 0:
            return [ref(r), ref(r)]
        return ref(r)
    if depth <= 0 or k < 5:
        return scalar(r)
    if k < 7:
        return [value(r, depth - 1, refs) for _ in range(r.randrange(4))]
    return obj(r, depth, r.randrange(4))


def paths_in(v, prefix):
    """state の中のパス（書き込みの的によく当てる）。"""
    out = [prefix] if prefix else []
    if isinstance(v, dict):
        for k, c in v.items():
            out += paths_in(c, prefix + [k])
    elif isinstance(v, list):
        for i, c in enumerate(v):
            out += paths_in(c, prefix + [str(i)])
    return out


def nested(d):
    """深さ d の配列（[[...[0]...]]）。"""
    v = 0
    for _ in range(d):
        v = [v]
    return v


def random_case(r):
    state = obj(r, 3, r.randrange(1, 5))
    known = paths_in(state, [])
    steps = []
    for _ in range(r.randrange(1, 6)):
        k = r.randrange(10)
        if known and k < 4:
            p = list(r.choice(known))
            if r.randrange(3) == 0:
                p.append(r.choice(KEYS + ["5"]))
            if r.randrange(4) == 0:
                # 正規等価な綴りに変える（書き込みは前の綴りのキーに書く）
                p = [{"が": "が", "が": "が", "K": "K", "K": "K"}.get(s, s) for s in p]
        else:
            p = [r.choice(KEYS) for _ in range(r.randrange(1, 4))]
        steps.append({"path": ".".join(p), "value": value(r, 2, refs=True)})
    return {"state": state, "run": steps}


def long_path_case(r):
    """区切りの数の上限（256）の境目。"""
    n = r.choice([255, 256, 257])
    return {"state": {}, "run": [{"path": ".".join(["a"] * n), "value": 1}, {"path": "after", "value": True}]}


def depth_case(r):
    """深さの上限（512 段）の境目。state が 1 段目、パスの最後の区切りを除く途中のオブジェクトが 1 段ずつ、配列が 1 段ずつ。"""
    d = r.randrange(256, 381)
    k = 512 - d + r.choice([-1, 0, 0, 1])
    k = max(1, min(k, 256))
    path = ".".join(["d"] * k)
    steps = [{"path": path, "value": nested(d)}, {"path": "d", "value": 0}]
    if r.randrange(2) == 0:
        # 深い値を state から写す（写しても段の数は同じ）
        steps = [{"path": "x", "value": nested(d)},
                 {"path": path, "value": "${state.x}"},
                 {"path": "d", "value": 0},
                 {"path": "x", "value": 0}]
    return {"state": {"n": 1}, "run": steps}


def main():
    count, seed = int(sys.argv[1]), int(sys.argv[2])
    r = random.Random(seed)
    cases = []
    for i in range(count):
        if i % 20 == 0:
            cases.append(long_path_case(r))
        elif i % 10 == 5:
            cases.append(depth_case(r))
        else:
            cases.append(random_case(r))
    print(json.dumps({"cases": cases}, ensure_ascii=False))


if __name__ == "__main__":
    main()
