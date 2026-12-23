import json, sys

nfc_ga = "が"          # が
nfd_ga = "が"    # か + 濁点
heart = "❤️"     # ❤️
family = "\U0001F468‍\U0001F469‍\U0001F467"
apple = "\U0001F34E"
doc = {
    "description": "日本語・全角・絵文字・結合文字（NFD）・異体字セレクタ。文字列の長さはコードポイントで数え、比較はコードポイントの並び（大小は UTF-16）で行う。正規化はしない",
    "scope": {"state": {"nfc": nfc_ga, "nfd": nfd_ga, "heart": heart, "family": family, "emoji": apple, "fw": "ＡＢＣ", "nfdList": [nfd_ga], "keyNfc": {nfc_ga: 1}, "keyNfd": {nfd_ga: 1}, "zwsp": "\u200bあ\u200b"}},
    "cases": [
        {"template": "${length(state.nfc)}", "expect": 1},
        {"template": "${length(state.nfd)}", "expect": 2},
        {"template": "${state.nfc == state.nfd}", "expect": False},
        {"template": "${state.nfc != state.nfd}", "expect": True},
        {"template": "${state.nfd == '" + nfd_ga + "'}", "expect": True},
        {"template": "${contains(state.nfd, 'か')}", "expect": True},
        {"template": "${contains(state.nfc, 'か')}", "expect": False},
        {"template": "${contains(state.nfdList, state.nfc)}", "expect": False},
        {"template": "${contains(state.nfdList, state.nfd)}", "expect": True},
        {"template": "${state.keyNfc == state.keyNfd}", "expect": False},
        {"template": "${state.keyNfc['" + nfc_ga + "']}", "expect": 1},
        {"template": "${state.keyNfc['" + nfd_ga + "']}", "expect": None},
        {"template": "${length(trim(state.zwsp))}", "expect": 3},
        {"template": "${lowercase('ΟΔΟΣ')}", "expect": "οδοσ"},
        {"template": "${length(state.heart)}", "expect": 2},
        {"template": "${length(state.family)}", "expect": 5},
        {"template": "${length(state.emoji)}", "expect": 1},
        {"template": "${length(state.fw)}", "expect": 3},
        {"template": "${lowercase(state.fw)}", "expect": "ａｂｃ"},
        {"template": "${state.emoji < '￿'}", "expect": True},
        {"template": "${'～' < state.emoji}", "expect": False},
        {"template": "${state.heart + state.nfd}", "expect": heart + nfd_ga},
        {"template": "→${state.emoji}←", "expect": "→" + apple + "←"},
        {"template": "${trim('　' + state.nfd + '　')}", "expect": nfd_ga},
        {"template": "${'" + apple + "'}", "expect": apple},
        {"template": "${uppercase(state.heart)}", "expect": heart},
    ],
}
json.dump(doc, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=True, indent=2)
print("written")
