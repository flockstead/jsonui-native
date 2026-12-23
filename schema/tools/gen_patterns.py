"""matches(text, pattern) の共有の表を作る（schema/samples/expressions/patterns.json）。

期待値は仕様（docs/spec/schema-v1.md 5.6 節）から手で決める。文法が Python の re と同じ意味になる行
（`\\s` を使わないもの）は、re.fullmatch（ASCII・DOTALL）とも一致することを確かめる。
後半は決まった種の乱数で作った小さなパターンと文字列で、期待値はすべて re.fullmatch から取る。

    python3 schema/tools/gen_patterns.py > schema/samples/expressions/patterns.json
"""
import json
import random
import re
import sys

NFD_GA = "\u304b\u3099"  # か + 濁点
HEART = "\u2764\ufe0f"  # ❤️
INVALID = "invalid"  # パターンの誤り: null と invalidPattern
LIMIT = "limit"  # 照合の仕事量の上限: null と evaluationStepLimit

rows = [
    # 基本
    (r"\d{3}-\d{4}", "123-4567", True),
    (r"\d{3}-\d{4}", "123-456", False),
    (r"\d{3}-\d{4}", "１２３-４５６７", False),  # \d は ASCII の数字だけ
    (r"^\d+$", "42", True),
    (r"^\d+$", "", False),
    ("", "", True),
    ("", "a", False),
    ("abc", "abc", True),
    ("abc", "ABC", False),  # 大文字小文字を区別する
    ("abc", "abcd", False),  # 全体に当てる
    ("abc", "xabc", False),
    ("a|", "", True),
    ("a|", "a", True),
    ("a|b|c", "b", True),
    ("ab|cd", "abd", False),
    ("(?:ab)+", "abab", True),
    ("(?:ab)+", "aba", False),
    ("(ab)?c", "c", True),
    ("a{2,3}", "a", False),
    ("a{2,3}", "aa", True),
    ("a{2,3}", "aaa", True),
    ("a{2,3}", "aaaa", False),
    ("a{2,}", "aaaaa", True),
    ("a{2,}", "a", False),
    ("a{0}", "", True),
    ("a{0}", "a", False),
    ("a{3}", "aaa", True),
    ("a+?", "aaa", True),  # 量指定子は重ねてよい（(a+)? と同じ）
    ("a**", "aaa", True),
    ("x*", "", True),
    # 1 文字 = 1 コードポイント
    (".", HEART, False),
    ("..", HEART, True),
    (".", NFD_GA, False),
    ("..", NFD_GA, True),
    (".", "が", True),
    (".", "\n", True),  # . は改行にも当たる
    ("a.c", "a\u200bc", True),
    ("\\u{1F600}", "😀", True),
    ("\\u{1F600}", "😃", False),
    ("\\u{304B}\\u{3099}", NFD_GA, True),
    ("が", NFD_GA, False),  # 正規化しない
    ("[ぁ-ん]+", "ひらがな", True),
    ("[ぁ-ん]+", "カタカナ", False),
    ("[\\u{3041}-\\u{3096}ー]+", "すーぱー", True),
    ("[👨‍👩‍👧]+", "👨‍👩‍👧", True),  # ZWJ もクラスの 1 文字
    # \d \w \s
    ("\\w+", "abc_123", True),
    ("\\w+", "abc-1", False),
    ("\\w+", "日本", False),
    ("\\s", "\u3000", True),  # 全角スペースは空白
    ("\\s", "\u200b", False),  # ゼロ幅スペースは空白ではない
    ("\\s+", " \t\n", True),
    ("\\S+", "a b", False),
    ("\\S+", "あ", True),
    ("[\\d\\s]+", "1 2", True),
    ("[\\D]", "a", True),
    ("[\\D]", "1", False),
    ("[^\\d]", "a", True),
    ("[^\\d]", "5", False),
    ("\\D", "５", True),
    # クラス
    ("[^a]", "b", True),
    ("[^a]", "a", False),
    ("[a-]", "-", True),
    ("[-a]", "-", True),
    ("[^-a]", "b", True),
    ("[\\-]", "-", True),
    ("[\\]]", "]", True),
    ("[a-c]", "d", False),
    ("[$^]+", "$^", True),
    ("[.]", "x", False),
    ("[--a]", "-", True),  # 範囲の端の - は書いてよい
    ("[--a]", "b", False),
    ("[!--]", ",", True),
    ("[a--]", "a", INVALID),  # 逆順
    ("[\\S]+", "a😀", True),  # クラスの中の補集合
    ("[\\W]", "_", False),
    ("[^\\S]", "\u3000", True),
    ("[^\\W]", "😀", False),
    # そのままの文字
    ("\\.", ".", True),
    ("\\.", "a", False),
    ("\\$", "$", True),
    ("\\^", "^", True),
    ("a\\$", "a$", True),
    ("a\\\\$", "a\\", True),  # \\ の後の $ は末尾の $
    ("a\\\\\\$", "a\\$", True),  # \\ \\$
    ("^^", "", INVALID),
    ("$$", "", INVALID),
    ("\\\\", "\\", True),
    ("\\/", "/", True),
    ("\\n", "\n", True),
    ("\\t", "\t", True),
    ("^$", "", True),
    ("^", "", True),
    ("$", "", True),
    # よく使う形
    ("[^@\\s]+@[^@\\s]+\\.[^@\\s]+", "a@b.co", True),
    ("[^@\\s]+@[^@\\s]+\\.[^@\\s]+", "a@b", False),
    ("[^@\\s]+@[^@\\s]+\\.[^@\\s]+", "あ@例え.jp", True),
    ("[^@\\s]+@[^@\\s]+\\.[^@\\s]+", "a b@c.d", False),
    ("\\d{3}-?\\d{4}", "1234567", True),
    ("0\\d{1,4}-\\d{1,4}-\\d{4}", "03-1234-5678", True),
    ("(?:\\d{4}[ -]?){3}\\d{4}", "4242 4242 4242 4242", True),
    # 時間が伸びる書き方でも線形で終わる
    ("(a*)*", "aaaa", True),
    ("(a|aa)*b", "a" * 30, False),
    ("(a+)+b", "a" * 50 + "c", False),
    ("([^" + "\\s" * 494 + "]?){999}", "a" * 999, True),  # 大きいクラスでも 1 文字の照合は軽い（範囲をまとめる）
    ("(?:a?){30}a{30}", "a" * 30, True),
    # 文法の誤り
    ("(", "", INVALID),
    (")", "", INVALID),
    ("a)", "a", INVALID),
    ("(?=a)", "a", INVALID),
    ("(?<n>a)", "a", INVALID),
    ("[", "", INVALID),
    ("[]", "", INVALID),
    ("[^]", "", INVALID),
    ("[]a]", "a", INVALID),
    ("[z-a]", "a", INVALID),
    ("[a-\\d]", "a", INVALID),
    ("[\\d-z]", "a", INVALID),
    ("[a-z-0]", "a", INVALID),
    ("[[]", "[", INVALID),
    ("*", "", INVALID),
    ("a|*", "a", INVALID),
    ("(*)", "", INVALID),
    ("{", "", INVALID),
    ("a{", "a", INVALID),
    ("a{2", "aa", INVALID),
    ("a{,3}", "a", INVALID),
    ("a{3,2}", "aa", INVALID),
    ("a{x}", "a", INVALID),
    ("]", "]", INVALID),
    ("}", "}", INVALID),
    ("a^", "a", INVALID),
    ("$a", "a", INVALID),
    ("a$b", "a", INVALID),
    ("\\", "", INVALID),
    ("a\\", "a", INVALID),
    ("\\b", "", INVALID),
    ("\\1", "", INVALID),
    ("\\a", "", INVALID),
    ("\\u1234", "", INVALID),
    ("\\u{}", "", INVALID),
    ("\\u{110000}", "", INVALID),
    ("\\u{D800}", "", INVALID),
    ("\\u{0000041}", "A", INVALID),  # 16 進は 6 桁まで
    ("\\u{000041}", "A", True),
    ("\\u{10FFFF}", "\U0010ffff", True),
    ("\\u{DFFF}", "", INVALID),
    ("\\u{E000}", "\ue000", True),
    ("\\u{0}", "\x00", True),
    # 上限: {n,m} は 1000 まで
    ("a{1000}", "a" * 1000, True),
    ("a{1001}", "a", INVALID),
    ("a{0,1001}", "a", INVALID),
    ("a{1,}", "a" * 1001, True),
    ("a{999}", "a" * 999, True),
    ("a{1,1000}", "a" * 998, True),  # 命令 1 + 999 × 2 + match = 2000、仕事量 999 × 2000
    ("a{1000,}", "a" * 1000, True),
    ("a{1000,}", "a" * 999, False),
    # 上限: パターンは 1000 コードポイントまで
    ("a" * 999, "a" * 999, True),
    ("a" * 1000, "a" * 1000, True),
    ("a" * 1001, "a" * 1001, INVALID),
    ("😀" * 1000, "😀" * 1000, True),  # コードポイントで数える（UTF-16 では 2000）
    ("😀" * 1001, "", INVALID),
    ("^" + "a" * 999 + "$", "a" * 999, INVALID),  # 長さは ^ と $ を含めて数える
    ("^" + "a" * 998 + "$", "a" * 998, True),
    # 上限: 命令の数は（最後の match を含めて）2000 まで
    ("a{998}a{1000}", "aaa", False),  # 命令 1999
    ("a{999}a{1000}", "", False),  # 命令 2000 はちょうど上限
    # 上限: 仕事量 (文字列のコードポイント数 + 1) × 命令の数 は 2,000,000 まで
    ("a{999}a{1000}", "a" * 999, False),  # (999 + 1) × 2000 = 2,000,000 はちょうど上限
    ("a{999}a{1000}", "a" * 1000, LIMIT),  # (1000 + 1) × 2000 は超える
    ("a{999}a{1000}", "😀" * 1000, LIMIT),  # コードポイントで数える
    ("a{1000}a{1000}", "", INVALID),
    ("(?:a{1000}){2}", "", INVALID),
    ("a{0,1000}", "", INVALID),  # 1000 個の「省けるa」は 2000 命令
    ("a{0,999}", "a" * 999, True),  # 命令 1999、仕事量 1000 × 1999
    # 中身が空（空文字にしか当たらない）本体の繰り返しも、必ず繰り返す 1 回を 1 命令と数える（重ねても組み立てが止まるように）
    ("(){1000}", "", True),
    ("(){999}a{1000}", "", False),  # 999 + 1000 + 最後の 1 = 2000 はちょうど上限
    ("(){1000}a{1000}", "", INVALID),
    ("(){1000}{2}", "", INVALID),
    ("(){1000}{1000}{1000}{1000}", "", INVALID),
    ("(()){1000}{1000}", "", INVALID),
    # 上限: 括弧の入れ子は 100 まで
    ("(" * 99 + "a" + ")" * 99, "a", True),
    ("(" * 100 + "a" + ")" * 100, "a", True),
    ("(?:" * 100 + ")" * 100, "", True),
    ("(?:" * 101 + ")" * 101, "", INVALID),
    ("(" * 101 + "a" + ")" * 101, "a", INVALID),
]

ORACLE_SKIP = re.compile(r"\\[sS]|\*\*|\+\?|\[\]a\]|\$\^")


def to_python(p):
    return re.sub(r"\\u\{([0-9A-Fa-f]{1,6})\}", lambda m: "\\U%08x" % int(m.group(1), 16), p)


def oracle(p, t):
    try:
        return re.fullmatch(to_python(p), t, re.ASCII | re.DOTALL) is not None
    except re.error:
        return None


for p, t, e in rows:
    # Python の re はバックトラックで時間が伸びるので、長い文字列は比べない
    if e in (INVALID, LIMIT) or ORACLE_SKIP.search(p) or len(p) > 900 or len(t) > 20:
        continue
    o = oracle(p, t)
    if o is not None and o != e:
        sys.exit(f"oracle disagrees: {p!r} {t!r} expect={e} re={o}")

# 乱数のパターン（期待値は re.fullmatch）
rng = random.Random(20261120)
ATOMS = ["a", "b", ".", "[ab]", "[^a]", "\\d", "\\w", "[a-c]", "あ", "\\u{1F600}"]
QUANTS = ["", "", "", "*", "+", "?", "{2}", "{0,2}", "{1,}"]


def random_pattern(depth=0):
    items = []
    for _ in range(rng.randint(1, 3)):
        if depth < 2 and rng.random() < 0.25:
            atom = "(?:" + random_pattern(depth + 1) + ")"
        else:
            atom = rng.choice(ATOMS)
        items.append(atom + rng.choice(QUANTS))
    p = "".join(items)
    if depth < 2 and rng.random() < 0.2:
        p += "|" + random_pattern(depth + 1)
    return p


TEXT_CHARS = ["a", "b", "c", "1", "あ", "😀", "_"]
random_rows = []
for _ in range(300):
    p = random_pattern()
    t = "".join(rng.choice(TEXT_CHARS) for _ in range(rng.randint(0, 6)))
    o = oracle(p, t)
    assert o is not None, p
    random_rows.append((p, t, o))

all_rows = rows + random_rows
cases = []
state = {"c": []}
for i, (p, t, e) in enumerate(all_rows):
    state["c"].append({"t": t, "p": p})
    case = {"template": "${matches(state.c.%d.t, state.c.%d.p)}" % (i, i)}
    if e == INVALID:
        case["expect"] = None
        case["issues"] = ["invalidPattern"]
    elif e == LIMIT:
        case["expect"] = None
        case["issues"] = ["evaluationStepLimit"]
    else:
        case["expect"] = e
    cases.append(case)

# 1 回の評価の中の照合の仕事量は合計で 2,000,000 まで（(499 + 1) × 2000 = 1,000,000 を 2 回までは通る）
state["half"] = {"t": "a" * 499, "p": "a{999}a{1000}"}
H = "matches(state.half.t, state.half.p)"
cases += [
    {"template": "${" + H + "}", "expect": False},
    {"template": "${" + H + " || " + H + "}", "expect": False},
    {"template": "${" + H + " || " + H + " || " + H + "}", "expect": False, "issues": ["evaluationStepLimit"]},
    {"template": "${" + H + " ?? 'over'}${" + H + " ?? 'over'}${" + H + " ?? 'over'}", "expect": "falsefalsefalse"},  # 式ごとに数え直す
]

# \s は trim と同じ空白
for cp in [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0x85, 0xA0, 0x1680, 0x2000, 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0x180E, 0x200B, 0xFEFF]:
    key = "s%X" % cp
    state[key] = chr(cp)
    cases.append({"template": "${matches(state.%s, '\\\\s') == (trim(state.%s) == '')}" % (key, key), "expect": True})

# パターンを式の文字列リテラルに直接書く（式の \\ が \ になる）
cases += [
    {"template": "${matches('123', '\\\\d+')}", "expect": True},
    {"template": "${matches('1.5', '\\\\d\\\\.\\\\d')}", "expect": True},
    {"template": "${matches('1x5', '\\\\d\\\\.\\\\d')}", "expect": False},
]

# 型の誤りは null（報告なし）
cases += [
    {"template": "${matches(1, 'a')}", "expect": None},
    {"template": "${matches('a')}", "expect": None},
    {"template": "${matches('a', null)}", "expect": None},
    {"template": "${matches(null, 'a')}", "expect": None},
    {"template": "${matches('a', 'a', 'a')}", "expect": None},
    {"template": "${matches('a', 'a')}", "expect": True},
    {"template": "${matches('', '')}", "expect": True},
    # 誤ったパターンは null なので、?? で既定値を書ける
    {"template": "${matches('a', '(') ?? 'bad'}", "expect": "bad", "issues": ["invalidPattern"]},
]

json.dump(
    {
        "description": "matches(text, pattern)（5.6 節）。パターンと文字列は state.c に置く。"
        "後半は乱数のパターンで、期待値は Python の re.fullmatch（ASCII・DOTALL）から取った",
        "scope": {"state": state},
        "cases": cases,
    },
    sys.stdout,
    ensure_ascii=False,
    indent=1,
)
print()
