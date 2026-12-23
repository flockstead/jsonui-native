"""データソースの状態の移り変わりのテスト表（schema/samples/data/state.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 11 節）から決めて手で書いている。published の形を毎回書かずに済むよう、
スクリプトにしている。

    python3 schema/tools/gen_data.py schema/samples/data/state.json
"""
import json
import sys


def pub(status, value=None, error=None):
    return {"status": status, "value": value, "error": error}


def err(message, data=None):
    return {"message": message, "data": data}


def step(event, effects, published):
    return {"event": event, "effects": effects, "published": published}


cases = []
cases.append({
    "name": "onAppear: start fetches, success publishes the value",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"succeeded": 1, "value": {"name": "りんご🍎"}}, [], pub("success", {"name": "りんご🍎"})),
        step("start", [], pub("success", {"name": "りんご🍎"})),
    ],
})
cases.append({
    "name": "initial is the value before loading; the old value stays while reloading and on error",
    "source": {"load": "onAppear", "initial": {"items": []}},
    "initial": pub("idle", {"items": []}),
    "steps": [
        step("start", ["fetch 1"], pub("loading", {"items": []})),
        step({"succeeded": 1, "value": {"items": [1]}}, [], pub("success", {"items": [1]})),
        step("reload", ["fetch 2"], pub("loading", {"items": [1]})),
        step({"failed": 2, "message": "圏外です", "data": {"code": 503}}, [], pub("error", {"items": [1]}, err("圏外です", {"code": 503}))),
        step("reload", ["fetch 3"], pub("loading", {"items": [1]}, err("圏外です", {"code": 503}))),
        step({"succeeded": 3, "value": {"items": [2]}}, [], pub("success", {"items": [2]})),
    ],
})
cases.append({
    "name": "manual: only reload loads",
    "source": {"load": "manual"},
    "initial": pub("idle"),
    "steps": [
        step("start", [], pub("idle")),
        step("changed", [], pub("idle")),
        step("reload", ["fetch 1"], pub("loading")),
        step({"succeeded": 1, "value": 1}, [], pub("success", 1)),
        step("changed", ["fetch 2"], pub("loading", 1)),
    ],
})
cases.append({
    "name": "a change while loading cancels the old request; its late result is ignored",
    "source": {"load": "onAppear", "reloadOn": ["state.sort"]},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step("changed", ["cancel 1", "fetch 2"], pub("loading")),
        step({"succeeded": 1, "value": "old"}, [], pub("loading")),
        step({"failed": 1, "message": "late"}, [], pub("loading")),
        step({"succeeded": 2, "value": "new"}, [], pub("success", "new")),
        step({"succeeded": 2, "value": "again"}, [], pub("success", "new")),
    ],
})
cases.append({
    "name": "reload while loading cancels the old request",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step("reload", ["cancel 1", "fetch 2"], pub("loading")),
    ],
})
cases.append({
    "name": "a change before start is ignored for onAppear",
    "source": {"load": "onAppear", "reloadOn": ["state.q"]},
    "initial": pub("idle"),
    "steps": [
        step("changed", [], pub("idle")),
        step("start", ["fetch 1"], pub("loading")),
    ],
})
cases.append({
    "name": "stop while loading cancels and goes back to idle; start loads again",
    "source": {"load": "onAppear", "initial": "x"},
    "initial": pub("idle", "x"),
    "steps": [
        step("start", ["fetch 1"], pub("loading", "x")),
        step("stop", ["cancel 1"], pub("idle", "x")),
        step({"succeeded": 1, "value": "late"}, [], pub("idle", "x")),
        step("changed", [], pub("idle", "x")),
        step("start", ["fetch 2"], pub("loading", "x")),
    ],
})
cases.append({
    "name": "stop after loading keeps the result; start does not load again",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"failed": 1, "message": "no"}, [], pub("error", None, err("no"))),
        step("stop", [], pub("error", None, err("no"))),
        step("start", [], pub("error", None, err("no"))),
        step("reload", ["fetch 2"], pub("loading", None, err("no"))),
    ],
})
cases.append({
    "name": "a stopped source ignores changes; reload still loads",
    "source": {"load": "onAppear", "reloadOn": ["state.q"]},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"succeeded": 1, "value": 1}, [], pub("success", 1)),
        step("stop", [], pub("success", 1)),
        step("changed", [], pub("success", 1)),
        step("reload", ["fetch 2"], pub("loading", 1)),
    ],
})
cases.append({
    "name": "a success can publish null",
    "source": {"load": "onAppear", "initial": 5},
    "initial": pub("idle", 5),
    "steps": [
        step("start", ["fetch 1"], pub("loading", 5)),
        step({"succeeded": 1, "value": None}, [], pub("success", None)),
    ],
})
cases.append({
    "name": "watch: each received value publishes success; the subscription stays current until finished",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": {"count": 1}}, [], pub("success", {"count": 1})),
        step({"received": 1, "value": {"count": 2, "label": "カート🛒"}}, [], pub("success", {"count": 2, "label": "カート🛒"})),
        step({"finished": 1}, [], pub("success", {"count": 2, "label": "カート🛒"})),
        step({"received": 1, "value": "late"}, [], pub("success", {"count": 2, "label": "カート🛒"})),
        step("start", [], pub("success", {"count": 2, "label": "カート🛒"})),
    ],
})
cases.append({
    "name": "watch: a failure after values ends the subscription and keeps the last value",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": 1}, [], pub("success", 1)),
        step({"failed": 1, "message": "切断"}, [], pub("error", 1, err("切断"))),
        step({"received": 1, "value": 2}, [], pub("error", 1, err("切断"))),
        step({"received": 1, "value": 3}, [], pub("error", 1, err("切断"))),
    ],
})
cases.append({
    "name": "watch: a value after an error clears the error while subscribed",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"failed": 1, "message": "x"}, [], pub("error", None, err("x"))),
        step("reload", ["fetch 2"], pub("loading", None, err("x"))),
        step({"received": 2, "value": "ok"}, [], pub("success", "ok")),
        step({"received": 2, "value": "ok2"}, [], pub("success", "ok2")),
    ],
})
cases.append({
    "name": "watch: finishing without a value is an error",
    "source": {"load": "onAppear", "initial": "x"},
    "initial": pub("idle", "x"),
    "steps": [
        step("start", ["fetch 1"], pub("loading", "x")),
        step({"finished": 1}, [], pub("error", "x", err("no value"))),
        step({"finished": 1}, [], pub("error", "x", err("no value"))),
    ],
})
cases.append({
    "name": "watch: stop cancels a live subscription and keeps its value; start subscribes again",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": 1}, [], pub("success", 1)),
        step("stop", ["cancel 1"], pub("success", 1)),
        step({"received": 1, "value": 9}, [], pub("success", 1)),
        step("start", ["fetch 2"], pub("loading", 1)),
        step({"received": 2, "value": 2}, [], pub("success", 2)),
        step("start", [], pub("success", 2)),
    ],
})
cases.append({
    "name": "watch: a manual source is not subscribed again on start",
    "source": {"load": "manual"},
    "initial": pub("idle"),
    "steps": [
        step("start", [], pub("idle")),
        step("reload", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": "a"}, [], pub("success", "a")),
        step("stop", ["cancel 1"], pub("success", "a")),
        step("start", [], pub("success", "a")),
        step("reload", ["fetch 2"], pub("loading", "a")),
    ],
})
cases.append({
    "name": "watch: stop after the subscription finished does not subscribe again",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": 1}, [], pub("success", 1)),
        step({"finished": 1}, [], pub("success", 1)),
        step("stop", [], pub("success", 1)),
        step("start", [], pub("success", 1)),
    ],
})
cases.append({
    "name": "watch: a reloadOn change replaces the live subscription; the old one's values are ignored",
    "source": {"load": "onAppear", "reloadOn": ["state.q"]},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": "old"}, [], pub("success", "old")),
        step("changed", ["cancel 1", "fetch 2"], pub("loading", "old")),
        step({"received": 1, "value": "stale"}, [], pub("loading", "old")),
        step({"finished": 1}, [], pub("loading", "old")),
        step({"received": 2, "value": "new"}, [], pub("success", "new")),
        step("reload", ["cancel 2", "fetch 3"], pub("loading", "new")),
    ],
})
cases.append({
    "name": "watch: a reload while not shown takes the first value and cancels; start subscribes again",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"succeeded": 1, "value": "a"}, [], pub("success", "a")),
        step("stop", [], pub("success", "a")),
        step("reload", ["fetch 2"], pub("loading", "a")),
        step({"received": 2, "value": "b"}, ["cancel 2"], pub("success", "b")),
        step({"received": 2, "value": "c"}, [], pub("success", "b")),
        step("start", ["fetch 3"], pub("loading", "b")),
        step({"received": 3, "value": "d"}, [], pub("success", "d")),
    ],
})
cases.append({
    "name": "watch: a one-shot success while not shown does not subscribe again on start",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("reload", ["fetch 1"], pub("loading")),
        step({"succeeded": 1, "value": "a"}, [], pub("success", "a")),
        step("start", [], pub("success", "a")),
    ],
})
cases.append({
    "name": "watch: stop and start while subscribed before any value fetches again",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step("stop", ["cancel 1"], pub("idle")),
        step({"finished": 1}, [], pub("idle")),
        step("start", ["fetch 2"], pub("loading")),
    ],
})
cases.append({
    "name": "watch: stop twice, then stale and never-issued results are ignored",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": "a"}, [], pub("success", "a")),
        step("stop", ["cancel 1"], pub("success", "a")),
        step("stop", [], pub("success", "a")),
        step({"failed": 1, "message": "late"}, [], pub("success", "a")),
        step({"received": 0, "value": "zero"}, [], pub("success", "a")),
        step({"finished": 2}, [], pub("success", "a")),
        step({"received": 2, "value": "future"}, [], pub("success", "a")),
        step("start", ["fetch 2"], pub("loading", "a")),
    ],
})
cases.append({
    "name": "watch: a subscription that ended with a failure is not subscribed again on start",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": 1}, [], pub("success", 1)),
        step({"failed": 1, "message": "切断"}, [], pub("error", 1, err("切断"))),
        step("stop", [], pub("error", 1, err("切断"))),
        step("start", [], pub("error", 1, err("切断"))),
        step("reload", ["fetch 2"], pub("loading", 1, err("切断"))),
    ],
})
cases.append({
    "name": "watch: reload while not shown then start does not fetch twice",
    "source": {"load": "onAppear"},
    "initial": pub("idle"),
    "steps": [
        step("start", ["fetch 1"], pub("loading")),
        step({"received": 1, "value": 1}, [], pub("success", 1)),
        step("stop", ["cancel 1"], pub("success", 1)),
        step("reload", ["fetch 2"], pub("loading", 1)),
        step("start", [], pub("loading", 1)),
        step({"received": 2, "value": 2}, [], pub("success", 2)),
    ],
})
cases.append({
    "name": "no events",
    "source": {},
    "initial": pub("idle"),
    "steps": [],
})

doc = {
    "description": (
        "データソース 1 つの状態の移り変わり。source は宣言（request は表では使わないので省く）。steps の event を順に与え、"
        "出る指示（fetch N・cancel N）と、そのあとに data.<名前> に出す値（published）を比べる。initial は何もしていないときの published。"
        "event は start（表示された）・stop（消えた）・reload・changed（reloadOn のどれかが変わった）・"
        "{succeeded: N, value} / {failed: N, message, data}（N 番目の取得の結果）・"
        "{received: N, value}（N 番目の取得が値を 1 つ流した。取得は続く）・{finished: N}（N 番目の取得が値を流し終えた）。"
        "succeeded は 1 回きりの取得、received・finished は購読型の取得の出来事。取得の番号は 1 から"
    ),
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "cases written")
