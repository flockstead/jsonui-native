"""アクション列の実行のテスト表（gen_actions.py）の後ろ半分の行と、両方で使う書き方。1 ファイル 1,000 行の決まりのために分けた。

gen_actions.py が import して、自分の行の後ろに足す（順は変えない）。
"""
import json


def c(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def ss(path, value):
    return {"type": "setState", "path": path, "value": value}


cases = []


def deep(n, v):
    for _ in range(n):
        v = {"a": v}
    return v


# パスの区切りは 256 まで（cap-1・cap・cap+1）。
for n in (255, 256):
    cases.append({
        "name": f"setState path with {n} segments is written",
        "locals": {"p": ".".join(["a"] * n)},
        "run": ss("${p}", True),
        "expect": {"outcome": "completed", "state": deep(n, True)},
    })
cases.append({
    "name": "setState path with 257 segments fails",
    "locals": {"p": ".".join(["a"] * 257)},
    "run": ss("${p}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "fixed setState path with 257 segments fails",
    "run": ss(".".join(["a"] * 257), True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with an unclosed ${ fails instead of writing the raw text",
    "locals": {"item": {"id": "p1"}},
    "run": ss("liked.${item.id", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["expressionSyntax@run.path", "actionFailed@run"]},
})
cases.append({
    "name": "setState path with a syntax error followed by text fails",
    "run": ss("a.${1 +}x", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["expressionSyntax@run.path", "actionFailed@run"]},
})
cases.append({
    "name": "setState path that is a whole ${} of an array fails",
    "locals": {"xs": ["a", "b"]},
    "run": ss("${xs}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with a bool from ${} is the key true",
    "locals": {"b": True},
    "run": ss("f.${b}", True),
    "expect": {"outcome": "completed", "state": {"f": {"true": True}}},
})
cases.append({
    "name": "setState path with a negative index fails",
    "state": {"items": [0, 0]},
    "locals": {"i": -1},
    "run": ss("items.${i}", 5),
    "expect": {"outcome": "failed", "state": {"items": [0, 0]}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with -0 from ${} is the key 0",
    "locals": {"n": -0.0},
    "run": ss("a.${n}", True),
    "expect": {"outcome": "completed", "state": {"a": {"0": True}}},
})
cases.append({
    "name": "setState path with ${} in NFD writes the existing NFC key's spelling",
    "state": {"liked": {"が": True}},
    "locals": {"item": {"id": "か\u3099"}},
    # 読み出しは完全一致なので、トグルの式ではなく固定の値で書き先の綴りだけを確かめる（仕様 8 節）。
    "run": ss("liked.${item.id}", False),
    "expect": {"outcome": "completed", "state": {"liked": {"が": False}}},
})
cases.append({
    "name": "setState path with ${} that is an object fails",
    "locals": {"item": {"id": "p1"}},
    "run": ss("${item}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "a failure inside onSuccess fails the list",
    "run": [{"type": "request", "request": "r", "onSuccess": [{"type": "back"}]}, ss("after", True)],
    "fetch": [{"ok": True}],
    "handler": {"back": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {}, "calls": ['fetch "r"', "back {}"]},
})
cases.append({
    "name": "a failure inside a called action stops the caller",
    "actions": {"f": [{"type": "back"}, ss("inside", True)]},
    "run": [{"type": "call", "name": "f"}, ss("after", True)],
    "handler": {"back": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {}, "calls": ["back {}"]},
})
cases.append({
    "name": "a failure inside onFailure still fails the list",
    "run": {"type": "request", "request": "r", "onFailure": [{"type": "back"}, ss("inside", True)]},
    "fetch": [{"fail": "x"}],
    "handler": {"back": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {}, "calls": ['fetch "r"', "back {}"]},
})
cases.append({
    "name": "a fetcher error that is not a JsonUIError gets a fixed message and is reported",
    "run": {"type": "request", "request": "r", "onFailure": [ss("message", "${result.error.message}"), ss("data", "${result.error.data}")]},
    "fetch": [{"throw": "connection reset"}],
    "expect": {
        "outcome": "failed",
        "state": {"message": "request failed", "data": None},
        "calls": ['fetch "r"'],
        "issues": ["actionFailed@run"],
    },
})
cases.append({
    "name": "locations follow how the list is written (do / finally / single action)",
    "run": {
        "do": {"type": "call", "name": "missing1"},
        "finally": [ss("a", 1), {"type": "call", "name": "missing2"}, {"type": "if", "condition": True, "then": {"type": "call", "name": "missing3"}}],
    },
    "expect": {
        "outcome": "completed",
        "state": {"a": 1},
        "issues": ["unknownAction@run.do", "unknownAction@run.finally.1", "unknownAction@run.finally.2.then"],
    },
})
cases.append({
    "name": "expression errors are reported at the key they are written in",
    "actions": {"g": []},
    "run": [
        {"type": "navigate", "route": "home", "params": {"x": "${nope()}"}},
        {"type": "vibrate", "level": "${state.}"},
        {"type": "call", "name": "g", "args": {"v": "${nope()}"}},
        {"type": "request", "request": "${nope()}"},
    ],
    "expect": {
        "outcome": "failed",
        "state": {},
        "calls": [
            "navigate " + c({"route": "home", "params": {"x": None}, "presentation": "push"}),
            "vibrate " + c({"level": None}),
        ],
        "issues": [
            "unknownFunction@run.0.params.x", "actionNotHandled@run.0",
            "expressionSyntax@run.1.level", "actionNotHandled@run.1",
            "unknownFunction@run.2.args.v",
            "unknownFunction@run.3.request", "actionNotHandled@run.3",
        ],
    },
})
cases.append({
    "name": "call without args sees an empty args object",
    "actions": {"g": [ss("x", "${args.x}"), ss("all", "${args}")]},
    "run": {"type": "call", "name": "g"},
    "expect": {"outcome": "completed", "state": {"x": None, "all": {}}},
})
cases.append({
    "name": "setState into a key that is canonically equal keeps the existing spelling (NFD path, NFC key)",
    "state": {"\u304c": 1},
    "run": ss("\u304b\u3099", 2),
    "expect": {"outcome": "completed", "state": {"\u304c": 2}},
})
cases.append({
    "name": "reading back with the NFD path after writing with it gives null (reads are exact)",
    "state": {"\u304c": 1},
    "run": [ss("\u304b\u3099", 2), ss("nfd", "${state['\u304b\u3099']}"), ss("nfc", "${state['\u304c']}")],
    "expect": {"outcome": "completed", "state": {"\u304c": 2, "nfd": None, "nfc": 2}},
})
cases.append({
    "name": "setState with an NFC path into an NFD key keeps the NFD spelling",
    "state": {"\u304b\u3099": 1},
    "run": ss("\u304c", 2),
    "expect": {"outcome": "completed", "state": {"\u304b\u3099": 2}},
})
cases.append({
    "name": "call names are matched exactly (an NFD name does not find an NFC action)",
    "actions": {"\u304c": [ss("called", True)]},
    "run": [{"type": "call", "name": "\u304b\u3099"}, ss("after", True)],
    "expect": {"outcome": "completed", "state": {"after": True}, "issues": ["unknownAction@run.0"]},
})
cases.append({
    "name": "setState walks into a canonically equal key (KELVIN SIGN path, K key)",
    "state": {"K": {"a": 1}},
    "run": ss("\u212a.b", 2),
    "expect": {"outcome": "completed", "state": {"K": {"a": 1, "b": 2}}},
})
cases.append({
    "name": "an emoji with and without a variation selector are different keys",
    "state": {"\u2764": 1},
    "run": ss("\u2764\ufe0f", 2),
    "expect": {"outcome": "completed", "state": {"\u2764": 1, "\u2764\ufe0f": 2}},
})
cases.append({
    "name": "an empty list completes",
    "run": [],
    "expect": {"outcome": "completed", "state": {}},
})

cases.append({
    "name": "t() in action parameters uses the strings given to the runner",
    "strings": {"toast.added": "{0} をカートに入れました"},
    "run": [
        ss("message", "${t('toast.added', 'りんご')}"),
        {"type": "custom", "name": "showToast", "params": {"message": "${t('toast.added', 'みかん')}"}},
        ss("missing", "${t('no.such.key') ?? '既定'}"),
    ],
    "handler": {"custom:showToast": {"handled": None}},
    "expect": {
        "outcome": "completed",
        "state": {"message": "りんご をカートに入れました", "missing": "既定"},
        "calls": ["custom " + c({"name": "showToast", "params": {"message": "みかん をカートに入れました"}})],
        "issues": ["missingString@run.2.value"],
    },
})

# ダイアログ（alert）とトースト（仕様 1.3 節・9 節）。
def confirm_delete():
    a = {
        "type": "alert",
        "title": "${state.name} を削除しますか？",
        "message": "元に戻せません",
        "buttons": [
            {"label": "キャンセル", "role": "cancel"},
            {"label": "削除", "role": "destructive", "onTap": [ss("deleted", True)]},
        ],
    }
    return a


CONFIRM_CALL = "alert " + c({
    "title": "りんご を削除しますか？",
    "message": "元に戻せません",
    "buttons": [{"label": "キャンセル", "role": "cancel"}, {"label": "削除", "role": "destructive"}],
})

for answer, state, outcome, issues, label in [
    (1, {"name": "りんご", "deleted": True, "after": True}, "completed", [],
     "the chosen button's onTap runs, then the list continues (last index)"),
    (0, {"name": "りんご", "after": True}, "completed", [], "a button without onTap just continues (index 0)"),
    (None, {"name": "りんご", "after": True}, "completed", [], "null means closed without a button and continues"),
    (1.0, {"name": "りんご", "deleted": True, "after": True}, "completed", [],
     "an integral number is an index"),
    (2, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "index equal to the button count fails"),
    (-1, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "negative index fails"),
    (0.5, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "fractional index fails"),
    ("1", {"name": "りんご"}, "failed", ["actionFailed@run.0"], "a string is not an index"),
    (True, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "a boolean is not an index"),
    (3, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "index above the button count fails"),
    (-0.0, {"name": "りんご", "after": True}, "completed", [], "negative zero is index 0"),
    (1e20, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "a huge index fails"),
    (1e300, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "a very huge index fails"),
    (4294967296, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "an index beyond 32 bits fails"),
    ([1], {"name": "りんご"}, "failed", ["actionFailed@run.0"], "an array is not an index"),
    ({"index": 1}, {"name": "りんご"}, "failed", ["actionFailed@run.0"], "an object is not an index"),
]:
    cases.append({
        "name": "alert: " + label,
        "state": {"name": "りんご"},
        "run": [confirm_delete(), ss("after", True)],
        "handler": {"alert": {"handled": answer}},
        "expect": {"outcome": outcome, "state": state, "calls": [CONFIRM_CALL], "issues": issues},
    })

cases.append({
    "name": "alert: failed from the app stops the list and runs finally",
    "state": {"name": "りんご"},
    "run": {"do": [confirm_delete(), ss("after", True)], "finally": [ss("cleaned", True)]},
    "handler": {"alert": {"failed": "画面がありません"}},
    "expect": {"outcome": "failed", "state": {"name": "りんご", "cleaned": True}, "calls": [CONFIRM_CALL]},
})
cases.append({
    "name": "alert: not handled is reported and the list continues without running a button",
    "state": {"name": "りんご"},
    "run": [confirm_delete(), ss("after", True)],
    "expect": {
        "outcome": "completed", "state": {"name": "りんご", "after": True},
        "calls": [CONFIRM_CALL], "issues": ["actionNotHandled@run.0"],
    },
})
cases.append({
    "name": "alert: a failing onTap fails the list, at the button's location (single action)",
    "state": {"items": [1]},
    "run": {"type": "alert", "title": "OK?", "buttons": [{"label": "OK", "onTap": [ss("items.3", 0), ss("x", 1)]}]},
    "handler": {"alert": {"handled": 0}},
    "expect": {
        "outcome": "failed", "state": {"items": [1]},
        "calls": ["alert " + c({"title": "OK?", "message": None, "buttons": [{"label": "OK", "role": "default"}]})],
        "issues": ["actionFailed@run.buttons.0.onTap.0"],
    },
})
cases.append({
    "name": "alert: onTap sees the caller's locals; labels are evaluated with their own locations",
    "locals": {"item": {"id": "A1", "name": "か\u3099ラス"}},
    "run": {"do": {
        "type": "alert",
        "title": "${item.name}",
        "message": "${t('alert.body', item.id)}",
        "buttons": [
            {"label": "${1 +}"},
            {"label": "❤️ お気に入り", "onTap": {"type": "setState", "path": "favorite", "value": "${item.id}"}},
        ],
    }},
    "strings": {"alert.body": "{0} を登録します"},
    "handler": {"alert": {"handled": 1}},
    "expect": {
        "outcome": "completed", "state": {"favorite": "A1"},
        "calls": ["alert " + c({
            "title": "か\u3099ラス", "message": "A1 を登録します",
            "buttons": [{"label": None, "role": "default"}, {"label": "❤️ お気に入り", "role": "default"}],
        })],
        "issues": ["expressionSyntax@run.do.buttons.0.label"],
    },
})
cases.append({
    "name": "alert: without buttons, null (closed) continues",
    "run": [{"type": "alert", "title": "保存しました", "buttons": []}, ss("after", True)],
    "handler": {"alert": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"after": True},
        "calls": ["alert " + c({"title": "保存しました", "message": None, "buttons": []})],
    },
})
cases.append({
    "name": "alert: title and message errors are reported at their keys",
    "run": [{"type": "alert", "title": "${1 +}", "message": "${state.}", "buttons": [{"label": "OK"}]}],
    "handler": {"alert": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {},
        "calls": ["alert " + c({"title": None, "message": None, "buttons": [{"label": "OK", "role": "default"}]})],
        "issues": ["expressionSyntax@run.0.title", "expressionSyntax@run.0.message"],
    },
})
cases.append({
    "name": "alert: without buttons the app shows its own close button; any answer but null fails",
    "run": [{"type": "alert", "title": "保存しました"}, ss("after", True)],
    "handler": {"alert": {"handled": 0}},
    "expect": {
        "outcome": "failed", "state": {},
        "calls": ["alert " + c({"title": "保存しました", "message": None, "buttons": []})],
        "issues": ["actionFailed@run.0"],
    },
})
cases.append({
    "name": "alert: the chosen onTap can call named actions",
    "actions": {"remove": [ss("removed", "${args.id}")]},
    "run": [{"type": "alert", "title": "削除", "buttons": [
        {"label": "削除", "role": "destructive", "onTap": {"type": "call", "name": "remove", "args": {"id": 7}}},
    ]}],
    "handler": {"alert": {"handled": 0}},
    "expect": {
        "outcome": "completed", "state": {"removed": 7},
        "calls": ["alert " + c({"title": "削除", "message": None, "buttons": [{"label": "削除", "role": "destructive"}]})],
    },
})
BUTTONS = [{"label": "写真を撮る"}, {"label": "ライブラリから選ぶ"}, {"label": "キャンセル", "role": "cancel"}]
BUTTONS_OUT = [{"label": "写真を撮る", "role": "default"}, {"label": "ライブラリから選ぶ", "role": "default"}, {"label": "キャンセル", "role": "cancel"}]
cases.append({
    "name": "alert: style actionSheet is passed to the app; alert and null are the default dialog (spec 1.3)",
    "run": [
        {"type": "alert", "title": "写真を追加", "style": "actionSheet", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "alert", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": None, "buttons": BUTTONS},
    ],
    "handler": {"alert": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {},
        "calls": [
            "alert " + c({"title": "写真を追加", "message": None, "buttons": BUTTONS_OUT, "style": "actionSheet"}),
            "alert " + c({"title": "写真を追加", "message": None, "buttons": BUTTONS_OUT}),
            "alert " + c({"title": "写真を追加", "message": None, "buttons": BUTTONS_OUT}),
        ],
    },
})
cases.append({
    "name": "alert: an unreadable style is reported, and the alert still opens as the default dialog (spec 1.3, 17)",
    "run": [
        {"type": "alert", "title": "写真を追加", "style": "sheet", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "ActionSheet", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "アクションシート", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": 1, "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": ["actionSheet"], "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": True, "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": {}, "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "ａｃｔｉｏｎＳｈｅｅｔ", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": " actionSheet", "buttons": BUTTONS},
        {"type": "alert", "title": "写真を追加", "style": "actionsheet", "buttons": BUTTONS},
        # style は評価しない（式の形の文字列も、知らない値として読む）。
        {"type": "alert", "title": "写真を追加", "style": "${'action' + 'Sheet'}", "buttons": BUTTONS},
    ],
    "handler": {"alert": {"handled": 2}},
    "parseIssues": [f"invalidAction@run.{i}.style" for i in range(12)],
    "expect": {
        "outcome": "completed", "state": {},
        "calls": ["alert " + c({"title": "写真を追加", "message": None, "buttons": BUTTONS_OUT})] * 12,
    },
})
cases.append({
    "name": "alert: the chosen button of an actionSheet runs its onTap, with the message and labels evaluated (spec 1.3)",
    "state": {"name": "🐈 ねこ"},
    "run": [
        {"type": "alert", "title": "${state.name}", "message": "か\u3099ぞくに送ります", "style": "actionSheet", "buttons": [
            {"label": "写真を撮る", "onTap": [ss("chosen", "camera")]},
            {"label": "ライブラリから選ぶ", "onTap": [ss("chosen", "library")]},
            {"label": "キャンセル", "role": "cancel"},
        ]},
        ss("after", True),
    ],
    "handler": {"alert": {"handled": 1}},
    "expect": {
        "outcome": "completed", "state": {"name": "🐈 ねこ", "chosen": "library", "after": True},
        "calls": ["alert " + c({"title": "🐈 ねこ", "message": "か\u3099ぞくに送ります", "buttons": BUTTONS_OUT, "style": "actionSheet"})],
    },
})
cases.append({
    "name": "toast: message is evaluated and handed to the app; failed stops, not handled continues",
    "state": {"name": "🍎 りんご"},
    "run": [
        {"type": "toast", "message": "${state.name} をカートに入れました"},
        ss("shown", True),
    ],
    "handler": {"toast": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"name": "🍎 りんご", "shown": True},
        "calls": ["toast " + c({"message": "🍎 りんご をカートに入れました"})],
    },
})
cases.append({
    "name": "toast: not handled is reported and continues (NFD and a variation selector stay as they are)",
    "run": [{"type": "toast", "message": "か\u3099ラスを❤️に入れました"}, ss("after", True)],
    "expect": {
        "outcome": "completed", "state": {"after": True},
        "calls": ["toast " + c({"message": "か\u3099ラスを❤️に入れました"})], "issues": ["actionNotHandled@run.0"],
    },
})
cases.append({
    "name": "toast: failed stops the list",
    "run": [{"type": "toast", "message": ""}, ss("after", True)],
    "handler": {"toast": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {}, "calls": ["toast " + c({"message": ""})]},
})
cases.append({
    "name": "share: text and url are evaluated and handed to the app (Japanese, emoji, NFD)",
    "state": {"code": "か\u3099🍵-42", "id": 7},
    "run": [
        {"type": "share", "text": "招待コード ${state.code} ❤️", "url": "https://example.com/i/${state.id}"},
        ss("after", True),
    ],
    "handler": {"share": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"code": "か\u3099🍵-42", "id": 7, "after": True},
        "calls": ["share " + c({"text": "招待コード か\u3099🍵-42 ❤️", "url": "https://example.com/i/7"})],
    },
})
cases.append({
    "name": "share: only one of text and url; the other is null. A number is kept as a number",
    "state": {"n": 3},
    "run": [{"type": "share", "url": "https://example.com"}, {"type": "share", "text": "${state.n}"}],
    "handler": {"share": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"n": 3},
        "calls": ["share " + c({"text": None, "url": "https://example.com"}), "share " + c({"text": 3, "url": None})],
    },
})
cases.append({
    "name": "share: nothing to share after evaluation fails without calling the app (null and empty string)",
    "state": {"empty": ""},
    "run": {"do": [{"type": "share", "text": "${state.empty}", "url": "${state.missing}"}, ss("after", True)], "finally": ss("done", True)},
    "handler": {"share": {"handled": None}},
    "expect": {"outcome": "failed", "state": {"empty": "", "done": True}, "issues": ["actionFailed@run.do.0"]},
})
cases.append({
    "name": "share: a space is something to share",
    "run": [{"type": "share", "text": " "}],
    "handler": {"share": {"handled": None}},
    "expect": {"outcome": "completed", "state": {}, "calls": ["share " + c({"text": " ", "url": None})]},
})
cases.append({
    "name": "share: not handled is reported and continues (the screen shares by default; the core only reports)",
    "run": [{"type": "share", "text": "x"}, ss("after", True)],
    "expect": {
        "outcome": "completed", "state": {"after": True},
        "calls": ["share " + c({"text": "x", "url": None})], "issues": ["actionNotHandled@run.0"],
    },
})
cases.append({
    "name": "copy: text is evaluated and handed to the app; then a toast",
    "state": {"address": "東京都 か\u3099ーデン 1-2 🏠"},
    "run": [{"type": "copy", "text": "${state.address}"}, {"type": "toast", "message": "コピーしました"}],
    "handler": {"copy": {"handled": None}, "toast": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"address": "東京都 か\u3099ーデン 1-2 🏠"},
        "calls": ["copy " + c({"text": "東京都 か\u3099ーデン 1-2 🏠"}), "toast " + c({"message": "コピーしました"})],
    },
})
cases.append({
    "name": "copy: an empty string and a missing value are handed as they are; failed stops",
    "run": [{"type": "copy", "text": ""}, {"type": "copy", "text": "${state.missing}"}, ss("after", True)],
    "handler": {"copy": {"failed": "no clipboard"}},
    "expect": {"outcome": "failed", "state": {}, "calls": ["copy " + c({"text": ""})]},
})
cases.append({
    "name": "haptic: the style is handed to the app; omitted is medium",
    "run": [{"type": "haptic", "style": "success"}, {"type": "haptic"}, {"type": "haptic", "style": None}, ss("after", True)],
    "handler": {"haptic": {"handled": None}},
    "expect": {
        "outcome": "completed", "state": {"after": True},
        "calls": ["haptic " + c({"style": "success"}), "haptic " + c({"style": "medium"}), "haptic " + c({"style": "medium"})],
    },
})
cases.append({
    "name": "haptic: an unknown style is reported when read and plays as medium",
    "run": [{"type": "haptic", "style": "ぶるぶる"}, {"type": "haptic", "style": "Error"}, {"type": "haptic", "style": 1}],
    "handler": {"haptic": {"handled": None}},
    "parseIssues": ["invalidAction@run.0.style", "invalidAction@run.1.style", "invalidAction@run.2.style"],
    "expect": {
        "outcome": "completed", "state": {},
        "calls": ["haptic " + c({"style": "medium"})] * 3,
    },
})
cases.append({
    "name": "haptic: not handled is reported and continues",
    "run": [{"type": "haptic", "style": "light"}, ss("after", True)],
    "expect": {
        "outcome": "completed", "state": {"after": True},
        "calls": ["haptic " + c({"style": "light"})], "issues": ["actionNotHandled@run.0"],
    },
})
