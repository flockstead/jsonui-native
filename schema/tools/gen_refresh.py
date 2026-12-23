"""データソースの refreshInterval のテスト表（schema/samples/data/refresh.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 11.3 節）から決めて手で書いている。published の形を毎回書かずに済むよう、
スクリプトにしている。

    python3 schema/tools/gen_refresh.py schema/samples/data/refresh.json
"""
import json
import sys


def pub(status, value=None, error=None):
    return {"status": status, "value": value, "error": error}


def paged(status, value=None, error=None, loading_more=False, has_more=False, more_error=None):
    return {**pub(status, value, error), "loadingMore": loading_more, "hasMore": has_more, "moreError": more_error}


def err(message, data=None):
    return {"message": message, "data": data}


def step(event, effects, published, delay, **extra):
    return {"event": event, "effects": effects, "published": published, "refreshDelay": delay, **extra}


def failed(n):
    return {"failed": n, "message": "offline", "data": None}


V1 = {"items": ["りんご🍎"]}
V2 = {"items": ["みかん🍊"]}
OFF = err("offline")

P1 = {"edges": [{"id": "一"}], "next": "c1"}
P2 = {"edges": [{"id": "二"}], "next": "c2"}
P12 = {"edges": [{"id": "一"}, {"id": "二"}], "next": "c2"}
P3 = {"edges": [{"id": "三"}], "next": "c3"}

cases = [
    {
        "name": "refreshInterval: waits interval after success; consecutive failures double it up to 8 times; success resets",
        "source": {"load": "onAppear", "refreshInterval": 30},
        "initial": pub("idle"),
        "steps": [
            step("start", ["fetch 1"], pub("loading"), None),
            step({"succeeded": 1, "value": V1}, [], pub("success", V1), 30),
            step("refresh", ["fetch 2"], pub("loading", V1), None),
            step(failed(2), [], pub("error", V1, OFF), 60),
            step("refresh", ["fetch 3"], pub("loading", V1, OFF), None),
            step(failed(3), [], pub("error", V1, OFF), 120),
            # reload でも続けて失敗した数は数え続ける（成功するまで戻さない）。
            step("reload", ["fetch 4"], pub("loading", V1, OFF), None),
            step(failed(4), [], pub("error", V1, OFF), 240),
            step("refresh", ["fetch 5"], pub("loading", V1, OFF), None),
            step(failed(5), [], pub("error", V1, OFF), 240),
            step("refresh", ["fetch 6"], pub("loading", V1, OFF), None),
            step({"succeeded": 6, "value": V2}, [], pub("success", V2), 30),
        ],
    },
    {
        "name": "refreshInterval: not while hidden; showing again only resumes the wait (the runner fires at once when it is already due)",
        "source": {"refreshInterval": 5},
        "initial": pub("idle"),
        "steps": [
            step("refresh", [], pub("idle"), None),
            step("start", ["fetch 1"], pub("loading"), None),
            step("refresh", [], pub("loading"), None),
            step({"succeeded": 1, "value": V1}, [], pub("success", V1), 5),
            step("stop", [], pub("success", V1), None),
            step("refresh", [], pub("success", V1), None),
            step("start", [], pub("success", V1), 5),
            step("refresh", ["fetch 2"], pub("loading", V1), None),
            # 取得し直す途中で消えたら idle に戻る（11 節の stop）。onAppear は次の start ですぐ読む。
            step("stop", ["cancel 2"], pub("idle", V1), None),
            step("start", ["fetch 3"], pub("loading", V1), None),
        ],
    },
    {
        "name": "refreshInterval: none means refresh does nothing",
        "source": {"load": "onAppear"},
        "initial": pub("idle"),
        "steps": [
            step("start", ["fetch 1"], pub("loading"), None),
            step({"succeeded": 1, "value": V1}, [], pub("success", V1), None),
            step("refresh", [], pub("success", V1), None),
        ],
    },
    {
        "name": "refreshInterval: manual waits for the first reload",
        "source": {"load": "manual", "refreshInterval": 60},
        "initial": pub("idle"),
        "steps": [
            step("start", [], pub("idle"), None),
            step("refresh", [], pub("idle"), None),
            step("reload", ["fetch 1"], pub("loading"), None),
            step({"succeeded": 1, "value": V1}, [], pub("success", V1), 60),
            step("refresh", ["fetch 2"], pub("loading", V1), None),
            # 取得し直す途中で消えたら idle に戻り、manual は次の reload まで待たない。
            step("stop", ["cancel 2"], pub("idle", V1), None),
            step("start", [], pub("idle", V1), None),
            step("refresh", [], pub("idle", V1), None),
            step("reload", ["fetch 3"], pub("loading", V1), None),
        ],
    },
    {
        "name": "refreshInterval: changed and reload restart the fetch but keep counting failures",
        "source": {"refreshInterval": 30, "reloadOn": ["state.q"]},
        "initial": pub("idle"),
        "steps": [
            step("start", ["fetch 1"], pub("loading"), None),
            step(failed(1), [], pub("error", None, OFF), 60),
            step("changed", ["fetch 2"], pub("loading", None, OFF), None),
            step("refresh", [], pub("loading", None, OFF), None),
            step("reload", ["cancel 2", "fetch 3"], pub("loading", None, OFF), None),
            step(failed(2), [], pub("loading", None, OFF), None),
            step(failed(3), [], pub("error", None, OFF), 120),
        ],
    },
    {
        "name": "refreshInterval: a value received while hidden resets failures; the resubscription on start does not wait",
        "source": {"refreshInterval": 10},
        "initial": pub("idle"),
        "steps": [
            step("start", ["fetch 1"], pub("loading"), None),
            step(failed(1), [], pub("error", None, OFF), 20),
            step("stop", [], pub("error", None, OFF), None),
            step("reload", ["fetch 2"], pub("loading", None, OFF), None),
            step({"received": 2, "value": V1}, ["cancel 2"], pub("success", V1), None),
            step("start", ["fetch 3"], pub("loading", V1), None),
            step({"received": 3, "value": V2}, [], pub("success", V2), None),
            step({"finished": 3}, [], pub("success", V2), 10),
        ],
    },
    {
        "name": "refreshInterval: not while a subscription streams; the wait starts when it finishes; finishing without a value counts as a failure",
        "source": {"refreshInterval": 10},
        "initial": pub("idle"),
        "steps": [
            step("start", ["fetch 1"], pub("loading"), None),
            step({"received": 1, "value": V1}, [], pub("success", V1), None),
            step("refresh", [], pub("success", V1), None),
            step({"finished": 1}, [], pub("success", V1), 10),
            step("refresh", ["fetch 2"], pub("loading", V1), None),
            step({"finished": 2}, [], pub("error", V1, err("no value")), 20),
        ],
    },
    {
        "name": "refreshInterval with paging: not while a page loads; refresh reads page 1 again",
        "source": {"refreshInterval": 30, "paging": {"items": "edges", "cursor": "next"}},
        "initial": paged("idle"),
        "steps": [
            step("start", ["fetch 1"], paged("loading"), None),
            step({"succeeded": 1, "value": P1}, [], paged("success", P1, has_more=True), 30),
            step("loadMore", ["fetch 2"], paged("success", P1, loading_more=True, has_more=True), None, page={"index": 1, "cursor": "c1"}),
            step("refresh", [], paged("success", P1, loading_more=True, has_more=True), None),
            step({"succeeded": 2, "value": P2}, [], paged("success", P12, has_more=True), 30),
            step("refresh", ["fetch 3"], paged("loading", P12, has_more=True), None, page={"index": 0, "cursor": None}),
            # 1 ページ目に戻る。
            step({"succeeded": 3, "value": P3}, [], paged("success", P3, has_more=True), 30),
            # 続きのページの失敗は、続けて失敗した数に入れない。
            step("loadMore", ["fetch 4"], paged("success", P3, loading_more=True, has_more=True), None, page={"index": 1, "cursor": "c3"}),
            step(failed(4), [], paged("success", P3, has_more=True, more_error=OFF), 30),
        ],
    },
]

doc = {
    "description": "データソースの refreshInterval（仕様 11.3 節）。形は state.json と同じで、event に refresh（間隔の時が来た）が加わり、"
    "各段のあとの refreshDelay（取得し直すまで待つ秒数。待っていなければ null）も比べる。時を測って refresh を送るのは "
    "JsonUIDataSources で、前の取得が終わった時から refreshDelay 秒たったら送る（表示し直したとき、もう時が来ていればすぐ）",
    "cases": cases,
}

with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
