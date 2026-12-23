"""アクション列の実行のテスト表（schema/samples/actions/run.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 9 節）から決めて手で書いている。calls の JSON の表記を
正規化した形（キーを並べ、空白なし）にそろえるためにスクリプトにしている。

    python3 schema/tools/gen_actions.py schema/samples/actions/run.json
"""
import json
import sys

from gen_actions_more import c, ss
from gen_actions_more import cases as more_cases


cases = []
cases.append({
    "name": "steps run in order and see earlier writes",
    "state": {"count": 1},
    "run": [ss("count", "${state.count + 1}"), ss("double", "${state.count * 2}")],
    "expect": {"outcome": "completed", "state": {"count": 2, "double": 4}},
})
cases.append({
    "name": "setState creates missing objects",
    "run": ss("form.email", "a@example.com"),
    "expect": {"outcome": "completed", "state": {"form": {"email": "a@example.com"}}},
})
cases.append({
    "name": "setState that cannot be written fails and stops the list",
    "state": {"items": [1]},
    "run": [ss("items.3", 0), ss("after", True)],
    "expect": {"outcome": "failed", "state": {"items": [1]}, "issues": ["actionFailed@run.0"]},
})
cases.append({
    "name": "failed request runs onFailure, stops, then runs finally",
    "state": {"cart": [1]},
    "run": {
        "do": [
            ss("submitting", True),
            {
                "type": "request",
                "request": {"endpoint": "order.create", "items": "${state.cart}"},
                "onSuccess": [ss("orderId", "${result.orderId}")],
                "onFailure": [ss("error", "${result.error.message}")],
            },
            ss("done", True),
        ],
        "finally": [ss("submitting", False)],
    },
    "fetch": [{"fail": "在庫がありません"}],
    "expect": {
        "outcome": "failed",
        "state": {"cart": [1], "submitting": False, "error": "在庫がありません"},
        "calls": ["fetch " + c({"endpoint": "order.create", "items": [1]})],
    },
})
cases.append({
    "name": "successful request runs onSuccess with result, then continues without result",
    "run": [
        {
            "type": "request",
            "request": {"endpoint": "order.create"},
            "onSuccess": [{"type": "navigate", "route": "orderComplete", "params": {"id": "${result.orderId}"}}],
        },
        ss("resultGone", "${result == null}"),
    ],
    "fetch": [{"ok": {"orderId": "A1"}}],
    "handler": {"navigate": {"handled": None}},
    "expect": {
        "outcome": "completed",
        "state": {"resultGone": True},
        "calls": [
            "fetch " + c({"endpoint": "order.create"}),
            "navigate " + c({"route": "orderComplete", "params": {"id": "A1"}, "presentation": "push"}),
        ],
    },
})
cases.append({
    "name": "request failure data is in result.error.data",
    "run": {"type": "request", "request": "ping", "onFailure": [ss("code", "${result.error.data.code}")]},
    "fetch": [{"fail": "bad", "data": {"code": 409}}],
    "expect": {"outcome": "failed", "state": {"code": 409}, "calls": ['fetch "ping"']},
})
cases.append({
    "name": "request without a fetcher is reported and fails without onFailure",
    "run": [{"type": "request", "request": "ping", "onFailure": [ss("failed", True)]}, ss("after", True)],
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionNotHandled@run.0"]},
})
cases.append({
    "name": "if picks a branch by truthiness",
    "state": {"n": 2},
    "run": [
        {"type": "if", "condition": "${state.n > 1}", "then": ss("a", "big"), "else": ss("a", "small")},
        {"type": "if", "condition": False, "then": ss("b", "then"), "else": [ss("b", "else")]},
        {"type": "if", "condition": "${state.missing}", "then": ss("c", "then")},
        {"type": "if", "condition": 0, "then": ss("d", "zero is truthy")},
    ],
    "expect": {"outcome": "completed", "state": {"n": 2, "a": "big", "b": "else", "d": "zero is truthy"}},
})
cases.append({
    "name": "call passes evaluated args and does not see the caller's locals",
    "state": {"total": 1, "step": 5},
    "locals": {"item": {"id": 3}},
    "actions": {"add": [ss("total", "${state.total + args.amount}"), ss("seen", "${item}")]},
    "run": [{"type": "call", "name": "add", "args": {"amount": "${state.step}"}}, ss("selected", "${item.id}")],
    "expect": {"outcome": "completed", "state": {"total": 6, "step": 5, "seen": None, "selected": 3}},
})
cases.append({
    "name": "call to an unknown name is reported and skipped",
    "run": [{"type": "call", "name": "nothing"}, ss("after", True)],
    "expect": {"outcome": "completed", "state": {"after": True}, "issues": ["unknownAction@run.0"]},
})
recursive = {
    "r": [{
        "type": "if",
        "condition": "${state.n < state.limit}",
        "then": [ss("n", "${state.n + 1}"), {"type": "call", "name": "r"}],
    }],
}
cases.append({
    "name": "call depth 31 is allowed (cap - 1)",
    "state": {"n": 0, "limit": 30},
    "actions": recursive,
    "run": {"type": "call", "name": "r"},
    "expect": {"outcome": "completed", "state": {"n": 30, "limit": 30}},
})
cases.append({
    "name": "call depth 32 is allowed (cap)",
    "state": {"n": 0, "limit": 31},
    "actions": recursive,
    "run": {"type": "call", "name": "r"},
    "expect": {"outcome": "completed", "state": {"n": 31, "limit": 31}},
})
cases.append({
    "name": "call depth 33 is stopped (cap + 1)",
    "state": {"n": 0, "limit": 32},
    "actions": recursive,
    "run": {"type": "call", "name": "r"},
    "expect": {"outcome": "failed", "state": {"n": 32, "limit": 32}, "issues": ["actionLimit@actions.r.0.then.1"]},
})
cases.append({
    "name": "at most 1000 actions run in one run (the 1001st is stopped)",
    "state": {"n": 0},
    "actions": {
        "a": [{"type": "call", "name": "b"}] * 10,
        "b": [{"type": "call", "name": "c"}] * 10,
        "c": [ss("n", "${state.n + 1}")] * 10,
    },
    "run": {"type": "call", "name": "a"},
    "expect": {"outcome": "failed", "state": {"n": 900}, "issues": ["actionLimit@actions.a.9"]},
})
# y を 1 回呼ぶと、call 1 個 + setState 110 個 = 111 個。9 回で 999 個。
counted = {"y": [ss("n", "${state.n + 1}")] * 110}
cases.append({
    "name": "999 actions run (cap - 1)",
    "state": {"n": 0},
    "actions": counted,
    "run": [{"type": "call", "name": "y"}] * 9,
    "expect": {"outcome": "completed", "state": {"n": 990}},
})
cases.append({
    "name": "1000 actions run (cap)",
    "state": {"n": 0},
    "actions": counted,
    "run": [{"type": "call", "name": "y"}] * 9 + [ss("n", "${state.n + 1}")],
    "expect": {"outcome": "completed", "state": {"n": 991}},
})
cases.append({
    "name": "after the action limit nothing runs, not even finally, and it is reported once",
    "state": {"n": 0},
    "actions": {
        "a": [{"type": "call", "name": "b"}] * 10,
        "b": [{"type": "call", "name": "c"}] * 10,
        "c": [ss("n", "${state.n + 1}")] * 10,
    },
    "run": {"do": [{"type": "call", "name": "a"}], "finally": [ss("cleaned", True)]},
    "expect": {"outcome": "failed", "state": {"n": 900}, "issues": ["actionLimit@actions.a.9"]},
})
cases.append({
    "name": "app handler: handled continues, notHandled is reported and continues, failed stops",
    "state": {"title": "りんご🍎", "id": 7},
    "run": [
        {"type": "custom", "name": "share", "params": {"text": "${state.title}"}},
        {"type": "vibrate", "strength": "${state.id}"},
        {"type": "track", "name": "view", "params": {"id": "${state.id}"}},
        {"type": "openURL", "url": "https://example.com/items/${state.id}"},
        {"type": "back"},
    ],
    "handler": {"custom:share": {"handled": None}, "track": {"handled": None}, "openURL": {"failed": "cannot open"}},
    "expect": {
        "outcome": "failed",
        "state": {"title": "りんご🍎", "id": 7},
        "calls": [
            "custom " + c({"name": "share", "params": {"text": "りんご🍎"}}),
            "vibrate " + c({"strength": 7}),
            "track " + c({"name": "view", "params": {"id": 7}}),
            "openURL " + c({"url": "https://example.com/items/7"}),
        ],
        "issues": ["actionNotHandled@run.1"],
    },
})
cases.append({
    "name": "navigate and back that the app does not handle are reported and skipped",
    "run": [{"type": "navigate", "route": "home", "presentation": "modal"}, {"type": "back"}, ss("after", True)],
    "expect": {
        "outcome": "completed",
        "state": {"after": True},
        "calls": ["navigate " + c({"route": "home", "params": {}, "presentation": "modal"}), "back {}"],
        "issues": ["actionNotHandled@run.0", "actionNotHandled@run.1"],
    },
})
cases.append({
    "name": "navigate: presentation root is passed to the app after the action before it (spec 1.3)",
    "run": [{"type": "custom", "name": "logout"}, {"type": "navigate", "route": "${'ho' + 'me'}", "presentation": "root"}],
    "handler": {"custom:logout": {"handled": None}},
    "expect": {
        "outcome": "completed",
        "state": {},
        "calls": [
            "custom " + c({"name": "logout", "params": {}}),
            "navigate " + c({"route": "home", "params": {}, "presentation": "root"}),
        ],
        "issues": ["actionNotHandled@run.1"],
    },
})
cases.append({
    "name": "navigate: presentation null is the default push (spec 1.3)",
    "run": {"type": "navigate", "route": "home", "presentation": None},
    "expect": {
        "outcome": "completed",
        "state": {},
        "calls": ["navigate " + c({"route": "home", "params": {}, "presentation": "push"})],
        "issues": ["actionNotHandled@run"],
    },
})
cases.append({'name': 'navigate: presentation sheet passes the detents, sorted and without duplicates; omitted or null detents are medium and '
         'large (spec 1.3)',
 'run': [{'type': 'navigate', 'route': "${'絞り' + '込み'}", 'presentation': 'sheet'},
         {'type': 'navigate', 'route': '選ぶ', 'presentation': 'sheet', 'detents': None},
         {'type': 'navigate', 'route': '大きい', 'presentation': 'sheet', 'detents': ['large']},
         {'type': 'navigate', 'route': '小さい', 'presentation': 'sheet', 'detents': ['medium']},
         {'type': 'navigate', 'route': '並べ直す', 'presentation': 'sheet', 'detents': ['large', 'medium', 'large']}],
 'expect': {'outcome': 'completed',
            'state': {},
            'calls': ['navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"絞り込み"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"選ぶ"}',
                      'navigate {"detents":["large"],"params":{},"presentation":"sheet","route":"大きい"}',
                      'navigate {"detents":["medium"],"params":{},"presentation":"sheet","route":"小さい"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"並べ直す"}'],
            'issues': ['actionNotHandled@run.0',
                       'actionNotHandled@run.1',
                       'actionNotHandled@run.2',
                       'actionNotHandled@run.3',
                       'actionNotHandled@run.4']}})
cases.append({'name': 'navigate: unreadable detents are reported, but the sheet still opens with the readable ones or the default (spec 1.3, '
         '17)',
 'run': [{'type': 'navigate', 'route': 'a', 'presentation': 'sheet', 'detents': ['fit', 'large']},
         {'type': 'navigate', 'route': 'b', 'presentation': 'sheet', 'detents': 'medium'},
         {'type': 'navigate', 'route': 'c', 'presentation': 'sheet', 'detents': []},
         {'type': 'navigate',
          'route': 'd',
          'presentation': 'sheet',
          'detents': ['Medium', 'ｌａｒｇｅ', 1, None, ['medium'], '半分', True, {'detent': 'large'}, '😀', 'が']},
         {'type': 'navigate', 'route': 'e', 'presentation': 'sheet', 'detents': 2},
         {'type': 'navigate', 'route': 'f', 'presentation': 'sheet', 'detents': False},
         {'type': 'navigate', 'route': 'g', 'presentation': 'sheet', 'detents': {'medium': True}}],
 'expect': {'outcome': 'completed',
            'state': {},
            'calls': ['navigate {"detents":["large"],"params":{},"presentation":"sheet","route":"a"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"b"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"c"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"d"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"e"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"f"}',
                      'navigate {"detents":["medium","large"],"params":{},"presentation":"sheet","route":"g"}'],
            'issues': ['actionNotHandled@run.0',
                       'actionNotHandled@run.1',
                       'actionNotHandled@run.2',
                       'actionNotHandled@run.3',
                       'actionNotHandled@run.4',
                       'actionNotHandled@run.5',
                       'actionNotHandled@run.6']},
 'parseIssues': ['invalidAction@run.0.detents.0',
                 'invalidAction@run.1.detents',
                 'invalidAction@run.3.detents.0',
                 'invalidAction@run.3.detents.1',
                 'invalidAction@run.3.detents.2',
                 'invalidAction@run.3.detents.3',
                 'invalidAction@run.3.detents.4',
                 'invalidAction@run.3.detents.5',
                 'invalidAction@run.3.detents.6',
                 'invalidAction@run.3.detents.7',
                 'invalidAction@run.3.detents.8',
                 'invalidAction@run.3.detents.9',
                 'invalidAction@run.4.detents',
                 'invalidAction@run.5.detents',
                 'invalidAction@run.6.detents']})
cases.append({'name': 'navigate: detents are ignored, without reports, unless presentation is sheet (spec 1.3)',
 'run': [{'type': 'navigate', 'route': 'e', 'presentation': 'modal', 'detents': 'medium'},
         {'type': 'navigate', 'route': 'f', 'presentation': 'push', 'detents': ['fit']},
         {'type': 'navigate', 'route': 'g', 'presentation': None, 'detents': ['medium']},
         {'type': 'navigate', 'route': 'h', 'presentation': 'root', 'detents': 1}],
 'expect': {'outcome': 'completed',
            'state': {},
            'calls': ['navigate {"params":{},"presentation":"modal","route":"e"}',
                      'navigate {"params":{},"presentation":"push","route":"f"}',
                      'navigate {"params":{},"presentation":"push","route":"g"}',
                      'navigate {"params":{},"presentation":"root","route":"h"}'],
            'issues': ['actionNotHandled@run.0', 'actionNotHandled@run.1', 'actionNotHandled@run.2', 'actionNotHandled@run.3']}})
cases.append({
    "name": "reload goes to the data source hook",
    "run": {"type": "reload", "source": "reviews"},
    "reload": {"handled": None},
    "expect": {"outcome": "completed", "state": {}, "calls": ["reload " + c({"source": "reviews"})]},
})
cases.append({'name': 'loadMore goes to the data source hook',
 'run': [{'type': 'loadMore', 'source': 'results'}, {'type': 'setState', 'path': 'after', 'value': True}],
 'loadMore': {'handled': None},
 'expect': {'outcome': 'completed', 'state': {'after': True}, 'calls': ['loadMore {"source":"results"}']}})
cases.append({'name': 'loadMore failure stops the list',
 'run': [{'type': 'loadMore', 'source': 'results'}, {'type': 'setState', 'path': 'after', 'value': True}],
 'loadMore': {'failed': 'offline'},
 'expect': {'outcome': 'failed', 'state': {}, 'calls': ['loadMore {"source":"results"}']}})
cases.append({'name': 'loadMore without the hook reports and continues',
 'run': [{'type': 'loadMore', 'source': 'results'}, {'type': 'setState', 'path': 'after', 'value': True}],
 'expect': {'outcome': 'completed', 'state': {'after': True}, 'calls': [], 'issues': ['actionNotHandled@run.0']}})
cases.append({
    "name": "reload failure stops the list",
    "run": [{"type": "reload", "source": "reviews"}, ss("after", True)],
    "reload": {"failed": "offline"},
    "expect": {"outcome": "failed", "state": {}, "calls": ["reload " + c({"source": "reviews"})]},
})
cases.append({
    "name": "reload that is not handled is reported and skipped",
    "run": [{"type": "reload", "source": "nope"}, ss("after", True)],
    "reload": {},
    "expect": {
        "outcome": "completed",
        "state": {"after": True},
        "calls": ["reload " + c({"source": "nope"})],
        "issues": ["actionNotHandled@run.0"],
    },
})
cases.append({
    "name": "reload without the data source hook is reported and skipped",
    "run": [{"type": "reload", "source": "reviews"}, ss("after", True)],
    "expect": {"outcome": "completed", "state": {"after": True}, "issues": ["actionNotHandled@run.0"]},
})
cases.append({
    "name": "expression errors in params are reported and become null",
    "run": [ss("a", "${state.}"), ss("b", "x${nope(1)}y")],
    "expect": {
        "outcome": "completed",
        "state": {"a": None, "b": "xy"},
        "issues": ["expressionSyntax@run.0.value", "unknownFunction@run.1.value"],
    },
})
cases.append({
    "name": "finally runs after success and its failure fails the list",
    "run": {"do": [ss("a", 1)], "finally": [{"type": "openURL", "url": "x"}, ss("b", 2)]},
    "handler": {"openURL": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {"a": 1}, "calls": ["openURL " + c({"url": "x"})]},
})
cases.append({
    "name": "a nested list's finally runs and its failure stops the outer list",
    "run": [
        {"type": "if", "condition": True, "then": {"do": [{"type": "back"}, ss("skipped", True)], "finally": [ss("cleaned", True)]}},
        ss("after", True),
    ],
    "handler": {"back": {"failed": "no"}},
    "expect": {"outcome": "failed", "state": {"cleaned": True}, "calls": ["back {}"]},
})
cases.append({
    "name": "strings with Japanese, emoji and combining marks are written as is",
    "state": {"first": "りんご", "ga": "が"},
    "run": ss("name", "${state.first + '❤️' + state.ga}"),
    "expect": {"outcome": "completed", "state": {"first": "りんご", "ga": "が", "name": "りんご❤️が"}},
})
cases.append({
    "name": "setState replaces array items in range but does not append",
    "state": {"items": [1, 2]},
    "run": [ss("items.0", "a"), ss("items.2", "b"), ss("after", True)],
    "expect": {"outcome": "failed", "state": {"items": ["a", 2]}, "issues": ["actionFailed@run.1"]},
})
cases.append({
    "name": "setState below a string fails",
    "state": {"s": "文字列"},
    "run": ss("s.x", 1),
    "expect": {"outcome": "failed", "state": {"s": "文字列"}, "issues": ["actionFailed@run"]},
})
# path の `${}` は実行の直前に評価し、埋め込みの文字列をドット区切りのパスとして読む（#197）。
cases.append({
    "name": "setState path with ${} writes the item's own key",
    "state": {"liked": {"p1": True}},
    "locals": {"item": {"id": "p2"}},
    "run": ss("liked.${item.id}", "${!(state.liked[item.id] == true)}"),
    "expect": {"outcome": "completed", "state": {"liked": {"p1": True, "p2": True}}},
})
cases.append({
    "name": "setState path with ${} toggles an existing key",
    "state": {"liked": {"p1": True}},
    "locals": {"item": {"id": "p1"}},
    "run": ss("liked.${item.id}", "${!(state.liked[item.id] == true)}"),
    "expect": {"outcome": "completed", "state": {"liked": {"p1": False}}},
})
cases.append({
    "name": "setState path with ${} keeps Japanese, emoji and combining marks as one key",
    "state": {"liked": {}},
    "locals": {"item": {"id": "か\u3099❤️"}},
    "run": ss("liked.${item.id}", True),
    "expect": {"outcome": "completed", "state": {"liked": {"か\u3099❤️": True}}},
})
cases.append({
    "name": "setState path that is a whole ${} is read as a dotted path",
    "locals": {"target": "form.email"},
    "run": ss("${target}", "a@example.com"),
    "expect": {"outcome": "completed", "state": {"form": {"email": "a@example.com"}}},
})
cases.append({
    "name": "setState path with a number from ${} is an array index",
    "state": {"items": [0, 0]},
    "locals": {"i": 1},
    "run": ss("items.${i}", 5),
    "expect": {"outcome": "completed", "state": {"items": [0, 5]}},
})
cases.append({
    "name": "setState path with ${} that leaves an empty segment fails and stops the list",
    "state": {"liked": {}},
    "locals": {"item": {}},
    "run": [ss("liked.${item.id}", True), ss("after", True)],
    "expect": {"outcome": "failed", "state": {"liked": {}}, "issues": ["actionFailed@run.0"]},
})
cases.append({
    "name": "setState path with a combining mark right after ${ is still a template (UTF-16, not graphemes)",
    "run": ss("a.${\u0301x}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["expressionSyntax@run.path", "actionFailed@run"]},
})
cases.append({
    "name": "setState path with $${ is the escaped text ${",
    "run": ss("a.$${x}", True),
    "expect": {"outcome": "completed", "state": {"a": {"${x}": True}}},
})
cases.append({
    "name": "setState evaluates path before value and skips value when path fails",
    "locals": {"item": {}},
    "run": ss("liked.${item.id}", "${unknownFn()}"),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with an object next to text embeds its JSON as the key",
    "locals": {"item": {"id": "p1"}},
    "run": ss("liked.${item}", True),
    "expect": {"outcome": "completed", "state": {"liked": {'{"id":"p1"}': True}}},
})
cases.append({
    "name": "setState path with a fractional number splits at its dot",
    "locals": {"n": 1.5},
    "run": ss("v.${n}", True),
    "expect": {"outcome": "completed", "state": {"v": {"1": {"5": True}}}},
})
cases.append({
    "name": "setState path that is a whole ${} of null is empty and fails",
    "run": ss("${missing}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with ${} out of the array range fails",
    "state": {"items": [0, 0]},
    "locals": {"i": 2},
    "run": ss("items.${i}", 5),
    "expect": {"outcome": "failed", "state": {"items": [0, 0]}, "issues": ["actionFailed@run"]},
})
cases.append({
    "name": "setState path with ${} has a syntax error",
    "run": ss("liked.${item.}", True),
    "expect": {"outcome": "failed", "state": {}, "issues": ["expressionSyntax@run.path", "actionFailed@run"]},
})

# 後ろ半分の行（gen_actions_more.py）。
cases += more_cases


# 見本の画面（documents/signup-form.json）の送信。仕様 13.2 節の書き方どおりに動くことを固定する。
import copy, os
with open(os.path.join(os.path.dirname(__file__), "..", "samples", "documents", "signup-form.json"), encoding="utf-8") as f:
    signup = json.load(f)
VALID = {"name": "山田 太郎", "email": "taro@example.jp", "postalCode": "123-4567", "age": "18", "agreed": True}


def signup_case(name, form, fetch, expect_state, outcome, calls, handler=None):
    state = copy.deepcopy(signup["state"])
    state["form"] = form
    after = copy.deepcopy(state)
    after.update({"submitted": True, "submitting": False})
    after.update(expect_state)
    case = {
        "name": name,
        "state": state,
        "actions": signup["actions"],
        "run": {"type": "call", "name": "submit"},
        "expect": {"outcome": outcome, "state": after, "calls": calls},
    }
    if fetch is not None:
        case["fetch"] = fetch
    if handler is not None:
        case["handler"] = handler
    cases.append(case)


SIGNUP_FETCH = "fetch " + c({"endpoint": "signup", "body": VALID})
signup_case(
    "signup sample: valid input is sent as one body, then navigates",
    VALID, [{"ok": {}}], {}, "completed",
    [SIGNUP_FETCH, "navigate " + c({"route": "welcome", "params": {}, "presentation": "push"})],
    handler={"navigate": {"handled": None}},
)
signup_case(
    "signup sample: field errors from the server are copied to serverErrors",
    VALID, [{"fail": "入力を確かめてください", "data": {"fields": {"email": "登録済みです"}}}],
    {"serverErrors": {"email": "登録済みです"}, "formError": "入力を確かめてください"}, "failed", [SIGNUP_FETCH],
)
signup_case(
    "signup sample: an error without field data shows only the message",
    VALID, [{"fail": "通信できませんでした"}],
    {"serverErrors": None, "formError": "通信できませんでした"}, "failed", [SIGNUP_FETCH],
)
signup_case(
    "signup sample: empty input is not sent",
    dict(signup["state"]["form"], agreed=True), [], {}, "completed", [],
)
signup_case(
    "signup sample: age 17 is not sent (18 is, above)",
    dict(VALID, age="17"), [], {}, "completed", [],
)
signup_case(
    "signup sample: full-width digits are not a number",
    dict(VALID, age="１８"), [], {}, "completed", [],
)
signup_case(
    "signup sample: a name of only spaces (including U+3000) is empty",
    dict(VALID, name=" \u3000 "), [], {}, "completed", [],
)

doc = {
    "description": (
        "アクション列の実行。run を場所 run のアクション列として実行し、終わったときの state・アプリへの呼び出し・報告を比べる。"
        "handler はアプリのハンドラの返事（キーは type。custom は custom:名前。{handled: 値} / {failed: 文言} / それ以外は notHandled）。"
        "reload はデータソースの取り直しの返事（handler と同じ形。キーが無ければ取り直しの仕組みなし）。"
        "fetch は Fetcher の返事を順に並べたもの（{ok: 値} / {fail: 文言, data: 値} は JsonUIError / {throw: 文言} はそれ以外のエラー。キーが無ければ Fetcher なし）。"
        "locals は外側の一時スコープ。strings は t() の文言の表。calls は「type と正規化した JSON」の形。parseIssues は run を読んだときの報告（無ければ報告なし。issues は実行の報告）。取り消しは両実装の API が違う（Swift は .cancelled、Kotlin は例外）ので、この表では比べない。"
    ),
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "cases written")
