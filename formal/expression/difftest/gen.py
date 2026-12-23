"""式をでたらめに作る（差分テストの入力）。

使い方: python3 gen.py <件数> <乱数の種> > input.json
出力は Lean の模型（Main.lean）の入力 {"scope": ..., "templates": [...]}（仕様 3 節の文字列の値）。
模型が持たない関数（整形・時刻・正規表現・大文字小文字・t）は作らない。
"""

import json
import math
import random
import sys

# 端の値を集めた scope。日本語・全角・絵文字・NFD・異体字セレクタ・サロゲートの境目・-0・大きな数を入れる。
SCOPE = {
    "state": {
        "n": 7, "f": 2.5, "z": 0, "nz": -0.0, "neg": -3, "half": 0.5, "big": 1e21, "tiny": 1e-7,
        "safe": 9007199254740993, "huge": 1e308, "dec": 0.1,
        "s": "abc", "e": "", "ja": "日本語", "fw": "１２３", "heart": "❤️", "nfd": "が", "nfc": "が",
        "ws": "　 12 　", "zw": "​1", "sup": "😀", "hw": "｡", "num": " -12.50 ", "lead": "007",
        "t": True, "fa": False, "nul": None,
        "list": [1, 2, 3], "mixed": [1, "1", None, True, [1], {"a": 1}, 1.0, -0.0], "empty": [],
        "nested": [[1, 2], [3]],
        "objs": [{"k": 2, "n": "b"}, {"k": 1, "n": "a"}, {"n": "c"}, {"k": "x"}, {"k": 2, "n": "d"},
                 {"k": -0.0, "n": "z"}, {"k": "😀"}, {"k": "｡"}, {"k": {"d": 1}}, 5],
        "o": {"k": 1, "日本": 2, "0": "zero", "a.b": 3, "null": "n", "true": "t"}, "eo": {},
        "名前": "x",
    },
    "data": {"feed": {"value": [{"id": 1, "tags": ["a", "b"]}, {"id": 2, "tags": []}]}},
    "env": {"locale": "ja"},
    "item": {"id": 3, "meta": {"tier": "gold"}},
    "index": 0,
}

STATE_KEYS = [k for k in SCOPE["state"] if k.isascii() and k.isidentifier()]
NUM_LITS = ["0", "1", "2", "3", "7", "10", "0.1", "0.2", "1.5", "2.5", "100", "1000000", "007", "9007199254740993",
            "123456789012345678901234567890", "0.000001", "0.0000001"]
STR_LITS = ["''", "'a'", "'abc'", "'b'", "'B'", "'1'", "'0.1'", "' 1 '", "'日本'", "'１'", "'❤️'", "'が'", "'が'",
            "'😀'", "'｡'", "'\\''", "'\\\\'", "'\\n'", "'\\t'", "'　'", "'-0'", "'1.'", "'.5'", "'1e3'",
            "'+1'", "'1,000'", "'k'", "'n'", "'a.b'", "'0'", "'日本'", "'asc'", "'desc'", "'id'", "'meta.tier'",
            "'k.d'", "'a..b'", "'.k'", "'tags'"]

FUNCS = {
    "length": 1, "isEmpty": 1, "trim": 1, "contains": 2, "toNumber": 1,
    "append": 2, "remove": 2, "toggle": 2, "concat": 2, "slice": (2, 3), "move": 3,
    "filter": 3, "sortBy": (2, 3),
}


MAX_INT = int(sys.float_info.max)

# 構文の端（空白の位置・予約語のメンバー名・前に 0 の付いた数・演算子の並び・ASCII でない空白）
ODD = [
    "state. n", "state .n", "state.n .k", "state.o.null", "state.o.true", "state.o.false", "state.null", "1 .5",
    "- -1", "--1", "!-1", "1--1", "1 - -1", "'a'.length", "length", "length (state.s)", "(state).n",
    "state['n']", '"a"', "state.list.1.0", "00", "01.5", "1.50", "state.n?state.s:state.e", "true?1:2?3:4",
    "state.n ?? state.s ? 1 : 2", "!state.n == false", "-state.n % 3", "-7 % -2", "1 + 2 == 3",
    "'a' < 'b' == true", "state.t && state.n || state.e", "null ?? null ?? 3", "1 ?? 2 || 3", "state.n > 5 > 0",
    "'\\u0041'", "'\\x'", "state.ja[0]", "state.list[0.0]", "state.list[true]", "state.o[0]",
    "state.list['1']", "toNumber('٣')", "trim('​ x')", "state.n\t+\n1", "state.n\r\n+ 1",
    "state.n　+ 1", "state.n + 1", "state.list.0.", ".5", "1.", "state..n", "state.n.", "()",
    "length()", "length(,)", "length(1,)", "state.n(1)", "(length)(state.s)", "state[]", "state['n'", "1 +",
    "state.list[ 1 ]", "state.list [1]", "state .list. 1", "-0", "0 * -1", "-0 == 0", "1 / -0", "state.nz",
    "state.o.日本", "state.名前", "_x", "state._", "state.n0", "state.0n", "state.list.00", "state.list.-1",
    "state.list.1e0", "state.list.1.5", "1.5.0", "'a''b'", "'it\\'s'", "true.x", "null.x", "null[0]",
    "!!!state.e", "-(-(-state.n))", "1 < 2 == 2 > 1", "state.s < state.s", "state.s <= state.s",
    "state.hw < state.sup", "state.sup < state.hw", "state.nfc == state.nfd", "state.nfc < state.nfd",
    "1.a", "1 .a", "1. 5", "1.5 .0", "1.5.a", "state.list.0 .0", "state.\n n", "state.　n", "1.0.0.0",
    "state.list.4294967296", "state.list.999999999", "state.list.1000000000", "state.list[4294967296]",
    "state.list[9007199254740993]", "state.list[-1]", "state.list[1e0]", "item['id']", "item.meta['tier']",
    # 数値リテラルの上限：倍精度の最大の整数（読める）、そこから丸めて最大になる最後の値（読める）、無限大に丸まる最初の値（誤り）
    str(MAX_INT), str(MAX_INT + 2**970 - 1), str(MAX_INT + 2**970), "1" + "0" * 309, "1" + "0" * 308,
    str(MAX_INT) + ".5", "0." + "0" * 400 + "1",
]


class Gen:
    def __init__(self, rnd: random.Random):
        self.r = rnd

    def leaf(self) -> str:
        r = self.r
        k = r.random()
        if k < 0.15:
            return r.choice(NUM_LITS)
        if k < 0.27:
            return r.choice(STR_LITS)
        if k < 0.33:
            return r.choice(["null", "true", "false"])
        if k < 0.85:
            return self.path()
        return r.choice(["item", "item.id", "item.meta.tier", "index", "data.feed.value", "data.feed.value.0.tags",
                         "env.locale", "missing", "state", "data.feed.value[index]"])

    def path(self) -> str:
        r = self.r
        p = "state." + r.choice(STATE_KEYS)
        k = r.random()
        if k < 0.12:
            p += "." + r.choice(["0", "1", "2", "3", "01", "k", "n", "d", "length", "null", "true", "a"])
        elif k < 0.2:
            p += "[" + r.choice(["0", "1", "-0", "1.5", "'0'", "'k'", "'日本'", "'a.b'", "2", "-1", "1e1" if False else "10",
                                 "state.z", "state.nz", "index", "state.half"]) + "]"
        elif k < 0.23:
            p = "state['名前']"
        return p

    def expr(self, depth: int) -> str:
        r = self.r
        if depth <= 0 or r.random() < 0.25:
            return self.leaf()
        k = r.random()
        if k < 0.10:
            return r.choice(["!", "-", "- ", "!!"]) + self.atom(depth - 1)
        if k < 0.45:
            op = r.choice(["+", "-", "*", "/", "%", "==", "!=", "<", "<=", ">", ">=", "&&", "||", "??"])
            return f"{self.expr(depth - 1)} {op} {self.expr(depth - 1)}"
        if k < 0.52:
            return f"{self.expr(depth - 1)} ? {self.expr(depth - 1)} : {self.expr(depth - 1)}"
        if k < 0.60:
            return f"({self.expr(depth - 1)})"
        if k < 0.66:
            return f"({self.expr(depth - 1)})[{self.expr(depth - 1)}]"
        return self.call(depth - 1)

    def atom(self, depth: int) -> str:
        e = self.expr(depth)
        return e if self.r.random() < 0.5 and " " not in e else f"({e})"

    def call(self, depth: int) -> str:
        r = self.r
        name = r.choice(list(FUNCS))
        arity = FUNCS[name]
        if isinstance(arity, tuple):
            arity = r.choice(arity)
        if r.random() < 0.05:
            arity += r.choice([-1, 1])
        args = [self.arg(name, i, depth) for i in range(max(arity, 0))]
        return f"{name}({', '.join(args)})"

    def arg(self, name: str, i: int, depth: int) -> str:
        r = self.r
        if r.random() < 0.6:
            if name in ("append", "remove", "toggle", "concat", "slice", "move", "filter", "sortBy") and i == 0:
                return r.choice(["state.list", "state.mixed", "state.empty", "state.nested", "state.objs", "null",
                                 "state.nul", "data.feed.value", "state.s"])
            if name in ("slice", "move") and i > 0:
                return r.choice(["0", "1", "2", "3", "-1", "-2", "-0", "10", "-10", "1.5", "state.big", "-state.big",
                                 "state.huge", "-state.huge", "state.safe", "'1'", "null", "state.nz"])
            if name in ("filter", "sortBy") and i == 1:
                return r.choice(["'k'", "'n'", "'id'", "'k.d'", "'a..b'", "''", "'.k'", "1", "'tags.0'"])
            if name == "sortBy" and i == 2:
                return r.choice(["'asc'", "'desc'", "'DESC'", "null", "1"])
            if name in ("length", "isEmpty", "trim", "toNumber", "contains"):
                return r.choice(["state." + k for k in STATE_KEYS] + STR_LITS)
        return self.expr(depth)


def main() -> None:
    count = int(sys.argv[1])
    seed = int(sys.argv[2])
    g = Gen(random.Random(seed))
    r = g.r
    seen = set()
    templates = []
    for odd in ODD:
        templates.append("${" + odd + "}")
        templates.append("[${" + odd + "}]")
    while len(templates) < count:
        k = r.random()
        if k < 0.6:
            t = "${" + g.expr(4) + "}"
        elif k < 0.9:
            parts = []
            for _ in range(r.randint(1, 3)):
                parts.append(r.choice(["", "x", "¥", "合計 ", " 円", "$", "$${", "}", "❤️", "'", "\\"]))
                parts.append("${" + g.expr(3) + "}")
            parts.append(r.choice(["", "!", "円", "}", "$"]))
            t = "".join(parts)
        elif k < 0.95:
            t = r.choice(["a${", "${'}'", "x${state.n", "${'a", "$${${state.n}", "${state.n}${", "${}"])
            t += r.choice(["", "b", "}"])
        else:
            t = "${" + r.choice(ODD) + " " + r.choice(["+", "==", "??", "&&", "<"]) + " " + g.expr(2) + "}"
        if t in seen:
            continue
        seen.add(t)
        templates.append(t)
    # Lean の JSON は -0 を持てないので、-0 は {"__negzero__": true} で渡す（table.py が -0 に戻す）
    json.dump({"scope": mark_negzero(SCOPE), "templates": templates}, sys.stdout, ensure_ascii=False)


def mark_negzero(v):
    if isinstance(v, float) and v == 0 and math.copysign(1, v) < 0:
        return {"__negzero__": True}
    if isinstance(v, list):
        return [mark_negzero(x) for x in v]
    if isinstance(v, dict):
        return {k: mark_negzero(x) for k, x in v.items()}
    return v


if __name__ == "__main__":
    main()
