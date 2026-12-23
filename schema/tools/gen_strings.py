"""t(key, 値…) の共有の表を作る。期待値は仕様 16 節から決める。

strings.json（表のキーは NFC）と strings-nfd.json（表のキーは NFD）。正規等価なキーは 1 つの表に 2 つ置けない
（Swift の Dictionary が同一視する）ので、向きごとに表を分ける。

    python3 schema/tools/gen_strings.py schema/samples/expressions
"""
import json
import sys

NFC_GA = "が"
NFD_GA = "が"

strings = {
    "cart.title": "カート",
    "cart.count": "{0} 点の商品",
    "greeting": "こんにちは、{0}さん。{1} 件のお知らせがあります",
    "order": "{1} から {0} へ",
    "repeat": "{0}{0}{0}",
    "braces": "{{0}} は {0}",
    "closeBraces": "a }} b } c",
    "unclosed": "{0",
    "spaces": "{ 0 }",
    "name": "{name}",
    "negative": "{-1}",
    "leadingZero": "{01}",
    "huge": "{99999999999999999999}",
    "ten": "{10}",
    "empty": "",
    "emoji": "❤️ {0}",
    NFC_GA: "NFC のキー",
    "family": "👨‍👩‍👧 {0}",
    "fullwidth": "{０}",
    "arabicDigit": "{\u0660}",
    "mathDigit": "{\U0001D7CE}",
    "astral": "😀{0}😀",
    "emojiName": "{😀}",
    "emptyBraces": "{}",
    "lone{": "a{",
    "lone}": "a}",
    "openOpen": "{{0}",
    "closeClose": "{0}}",
    "triple": "{{{0}}}",
    "max-1": "{2147483646}",
    "max": "{2147483647}",
    "max+1": "{2147483648}",
    # 結果の長さの上限（JsonUITemplate.maxLength = 1,000,000。UTF-16 で数える）の境界
    "fill": "{0}" * 1000,
    "fillPlus": "{0}" * 1000 + "!",
    "fillMinus": "{0}" * 999 + "{1}",
    "pair": "{0}{0}",
}

# 1000（UTF-16）の引数。日本語・絵文字（2 単位）・結合文字・異体字セレクタを入れる。
FILL_ARG = "あ" * 990 + "😀" + "か\u3099" + "❤️" + "xxxx"
assert len(FILL_ARG.encode("utf-16-le")) // 2 == 1000
FILL_ARG_SHORT = FILL_ARG[:-1]  # 999

S = "state"
cases = [
    ("${t('cart.title')}", "カート"),
    ("${t('cart.count', 3)}", "3 点の商品"),
    ("${t('cart.count', state.count)}", "12 点の商品"),
    ("${t('cart.count', 1.5)}", "1.5 点の商品"),
    ("${t('cart.count', 1.0)}", "1 点の商品"),  # 4 節の数値の表現
    ("${t('cart.count', true)}", "true 点の商品"),
    ("${t('cart.count', null)}", " 点の商品"),  # null は空文字（引数はある）
    ("${t('cart.count', state.list)}", "[1,\"a\"] 点の商品"),  # 配列は正規化した JSON
    ("${t('cart.count', state.obj)}", "{\"a\":1,\"b\":2} 点の商品"),
    ("${t('greeting', state.user, 2)}", "こんにちは、山田さん。2 件のお知らせがあります"),
    ("${t('order', 'A', 'B')}", "B から A へ"),
    ("${t('repeat', 'あ')}", "あああ"),
    ("${t('braces', 5)}", "{0} は 5"),
    ("${t('closeBraces')}", "a } b } c"),
    ("${t('unclosed', 1)}", "{0"),
    ("${t('spaces', 1)}", "{ 0 }"),
    ("${t('name', 1)}", "{name}"),
    ("${t('negative', 1)}", "{-1}"),
    ("${t('leadingZero', 'x', 'y')}", "y"),
    ("${t('emoji', 1)}", "❤️ 1"),
    ("${t('family', '👨‍👩‍👧')}", "👨‍👩‍👧 👨‍👩‍👧"),
    ("${t('empty')}", ""),
    ("${t('cart.title', 'extra')}", "カート"),  # 余った引数は使わない
    ("${t('" + NFC_GA + "')}", "NFC のキー"),
    ("前 ${t('cart.title')} 後", "前 カート 後"),
    ("${t('cart.title') == 'カート'}", True),
    ("${length(t('cart.count', 10))}", 7),
    # ASCII の数字だけが番号。星の外の文字もそのまま
    ("${t('fullwidth', 'x')}", "{０}"),
    ("${t('arabicDigit', 'x')}", "{\u0660}"),
    ("${t('mathDigit', 'x')}", "{\U0001D7CE}"),
    ("${t('astral', 'x')}", "😀x😀"),
    ("${t('emojiName', 'x')}", "{😀}"),
    # 括弧の端
    ("${t('emptyBraces', 'x')}", "{}"),
    ("${t('lone{')}", "a{"),
    ("${t('lone}')}", "a}"),
    ("${t('openOpen', 'x')}", "{0}"),
    ("${t('closeClose', 'x')}", "x}"),
    ("${t('triple', 'x')}", "{x}"),
    # 余った引数は型を問わず使わない
    ("${t('cart.title', state.list, state.obj)}", "カート"),
    # 型の誤りは null（報告なし）
    ("${t(true)}", None),
    ("${t(state.list)}", None),
    ("${t(state.obj)}", None),
    ("${t(1.5)}", None),
    ("${t()}", None),
    ("${t(1)}", None),
    ("${t(null)}", None),
]
issue_cases = [
    # 無いキーは null と missingString。?? で既定の文言を書ける
    ("${t('no.such.key')}", None),
    ("${t('no.such.key') ?? 'カート'}", "カート"),
    ("${t('" + NFD_GA + "')}", None),  # NFD のキーは NFC のキーに当たらない（正規化しない）
    ("${t('Cart.Title')}", None),  # 大文字小文字を区別する
    ("${t('')}", None),
    # 引数が足りない番号は空文字と missingString（1 つの番号につき 1 つ）
    ("${t('cart.count')}", " 点の商品"),
    ("${t('greeting', '山田')}", "こんにちは、山田さん。 件のお知らせがあります"),
    ("${t('ten', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9)}", ""),
    ("${t('huge', 1)}", ""),
    ("${t('max-1', 1)}", ""),
    ("${t('max', 1)}", ""),
    ("${t('max+1', 1)}", ""),
]
out = [{"template": t, "expect": e} for t, e in cases]
out += [{"template": t, "expect": e, "issues": ["missingString"]} for t, e in issue_cases]
out.append({"template": "${t('ten', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'J')}", "expect": "J"})
out.append({"template": "${t('repeat')}", "expect": "", "issues": ["missingString", "missingString", "missingString"]})
# 結果の長さ: 上限ちょうど（1000 × 1000）までは文字列、1 つでも超えたら null と evaluationStepLimit
out.append({"template": "${t('fillMinus', state.fill, state.fillShort) == null}", "expect": False})  # 999,999
out.append({"template": "${t('fill', state.fill) == null}", "expect": False})  # 1,000,000
out.append({"template": "${t('fillPlus', state.fill) == null}", "expect": True, "issues": ["evaluationStepLimit"]})  # 1,000,001
# {0}{0} を入れ子にすると倍々に伸びる。10 × 2^16 は通り、10 × 2^17 で止まる
nested = "'xxxxxxxxxx'"
for _ in range(17):
    nested = "t('pair', " + nested + ")"
out.append({"template": "${" + nested + " ?? 'none'}", "expect": "none", "issues": ["evaluationStepLimit"]})
import os

out_dir = sys.argv[1]


def write(name, doc):
    with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")


write("strings.json", {
    "description": "t(key, 値…)（16 節）。strings は文言の表（キー → 文言）。{0} は 2 つ目の引数、{{ と }} は { と }",
    "strings": strings,
    "scope": {"state": {"count": 12, "user": "山田", "list": [1, "a"], "obj": {"b": 2, "a": 1}, "fill": FILL_ARG, "fillShort": FILL_ARG_SHORT}},
    "cases": out,
})
# 表のキーが NFD のとき、NFC で引いても当たらない（逆向き）
write("strings-nfd.json", {
    "description": "t(key)（16 節）。表のキーが NFD（か + U+3099）のとき。キーは正規化せずに比べる",
    "strings": {NFD_GA: "NFD のキー"},
    "cases": [
        {"template": "${t('" + NFD_GA + "')}", "expect": "NFD のキー"},
        {"template": "${t('" + NFC_GA + "')}", "expect": None, "issues": ["missingString"]},
    ],
})
