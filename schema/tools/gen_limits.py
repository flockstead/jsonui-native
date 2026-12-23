import json, sys

MAX_LENGTH = 2048
MAX_HEIGHT = 64
MAX_RECURSION = 256

def pad(n):
    # 長さ n の式（"1" の後ろを空白で埋める）
    return "1" + " " * (n - 1)

cases = [
    {"template": "${" + pad(MAX_LENGTH - 1) + "}", "expect": 1},
    {"template": "${" + pad(MAX_LENGTH) + "}", "expect": 1},
    {"template": "${" + pad(MAX_LENGTH + 1) + "}", "expect": None, "issues": ["expressionTooLong"]},
    # 高さ: ! を k 個重ねると高さ k + 1
    {"template": "${" + "!" * (MAX_HEIGHT - 2) + "true}", "expect": True},
    {"template": "${" + "!" * (MAX_HEIGHT - 1) + "true}", "expect": False},
    {"template": "${" + "!" * MAX_HEIGHT + "true}", "expect": None, "issues": ["expressionTooDeep"]},
    # 足し算の連なりも高さで数える（1 + 1 + … は左に深い木）
    {"template": "${" + "+".join(["1"] * MAX_HEIGHT) + "}", "expect": MAX_HEIGHT},
    {"template": "${" + "+".join(["1"] * (MAX_HEIGHT + 1)) + "}", "expect": None, "issues": ["expressionTooDeep"]},
    # 括弧は高さに数えないが、再帰の見張り（入れ子 256 段）で止める
    {"template": "${" + "(" * (MAX_RECURSION - 1) + "1" + ")" * (MAX_RECURSION - 1) + "}", "expect": 1},
    {"template": "${" + "(" * MAX_RECURSION + "1" + ")" * MAX_RECURSION + "}", "expect": None, "issues": ["expressionTooDeep"]},
    # 関数の引数・添字の中の式も 1 段と数える（最上位 1 + 引数 1 + 括弧 254 = 256 段まで読める）
    {"template": "${length(" + "(" * (MAX_RECURSION - 2) + "'a'" + ")" * (MAX_RECURSION - 2) + ")}", "expect": 1},
    {"template": "${length(" + "(" * (MAX_RECURSION - 1) + "'a'" + ")" * (MAX_RECURSION - 1) + ")}", "expect": None, "issues": ["expressionTooDeep"]},
    {"template": "${state[" + "(" * (MAX_RECURSION - 2) + "'name'" + ")" * (MAX_RECURSION - 2) + "]}", "expect": "x"},
    {"template": "${state[" + "(" * (MAX_RECURSION - 1) + "'name'" + ")" * (MAX_RECURSION - 1) + "]}", "expect": None, "issues": ["expressionTooDeep"]},
    # 構文エラー
    {"template": "${}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${1 +}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${a b}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${state.}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${1..2}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${@}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${\"double\"}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${'bad \\x escape'}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${state.name.length()}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${true ? 1}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${(1}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${1e5}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "${.5}", "expect": None, "issues": ["expressionSyntax"]},
    {"template": "x${1 +}y", "expect": "xy", "issues": ["expressionSyntax"]},
    {"template": "abc ${state.x", "expect": "abc ${state.x", "issues": ["expressionSyntax"]},
    {"template": "${'abc}", "expect": "${'abc}", "issues": ["expressionSyntax"]},
    {"template": "${1 +} ${2 +}", "expect": " ", "issues": ["expressionSyntax", "expressionSyntax"]},
]
doc = {
    "description": "上限（式の長さ %d、木の高さ %d、入れ子の再帰 %d）と構文エラー。エラーの式は null として扱い、報告する" % (MAX_LENGTH, MAX_HEIGHT, MAX_RECURSION),
    "scope": {"state": {"name": "x"}},
    "cases": cases,
}
json.dump(doc, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("written", len(cases))
