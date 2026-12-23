"""画面の取得の状態の移り変わりのテスト表（schema/samples/screen/load.json）を作る。

期待値は仕様（docs/spec/screen-loading.md）から決めて手で書いている。

    python3 schema/tools/gen_screen.py schema/samples/screen/load.json
"""
import json
import sys

A = {"version": 1, "body": {"type": "text", "props": {"text": "取得した画面🍎"}}}
B = {"version": 1, "body": {"type": "text", "props": {"text": "新しい画面"}}}
C = {"version": 1, "body": {"type": "text", "props": {"text": "キャッシュの画面"}}}
F = {"version": 1, "body": {"type": "text", "props": {"text": "同梱の画面"}}}


def pub(phase, source=None, document=None, refreshing=False, error=None):
    return {"phase": phase, "source": source, "document": document, "refreshing": refreshing, "error": error}


def err(message, data=None):
    return {"message": message, "data": data}


def step(event, effects, published):
    return {"event": event, "effects": effects, "published": published}


def cache(document, age):
    return {"cacheLoaded": {"document": document, "age": age}}


NO_CACHE = {"cacheLoaded": None}
OFFLINE = {"message": "圏外です", "data": {"code": -1009}}
IDLE = pub("idle")
cases = []


def case(name, steps, maxAge=None, fallback=None):
    cases.append({"name": name, "maxAge": maxAge, "fallback": fallback, "initial": IDLE, "steps": steps})


case("no cache: fetch, show the result and write it to the cache", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step({"succeeded": 1, "document": A}, ["writeCache"], pub("ready", "network", A)),
    step("start", [], pub("ready", "network", A)),
])
case("a fresh cache is shown without fetching", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 59), [], pub("ready", "cache", C)),
    step("refresh", ["fetch 1"], pub("ready", "cache", C, True)),
    step({"succeeded": 1, "document": B}, ["writeCache"], pub("ready", "network", B)),
], maxAge=60)
case("age equal to maxAge is stale: show the cache and fetch", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 60), ["fetch 1"], pub("ready", "cache", C, True)),
    step({"succeeded": 1, "document": A}, ["writeCache"], pub("ready", "network", A)),
], maxAge=60)
case("age over maxAge is stale", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 61), ["fetch 1"], pub("ready", "cache", C, True)),
], maxAge=60)
case("no maxAge: the cache is always revalidated (stale-while-revalidate)", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), ["fetch 1"], pub("ready", "cache", C, True)),
])
case("maxAge 0 never treats the cache as fresh", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), ["fetch 1"], pub("ready", "cache", C, True)),
], maxAge=0)
case("negative maxAge never treats the cache as fresh", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), ["fetch 1"], pub("ready", "cache", C, True)),
], maxAge=-1)
case("a negative age (the clock went back) is stale", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, -1), ["fetch 1"], pub("ready", "cache", C, True)),
], maxAge=60)
case("a failed revalidation keeps the cache and records the error", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 120), ["fetch 1"], pub("ready", "cache", C, True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("ready", "cache", C, error=err(**OFFLINE))),
    step("refresh", ["fetch 2"], pub("ready", "cache", C, True, err(**OFFLINE))),
    step({"succeeded": 2, "document": A}, ["writeCache"], pub("ready", "network", A)),
], maxAge=60, fallback=F)
case("no cache and a failure: the bundled fallback is shown", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("ready", "fallback", F, error=err(**OFFLINE))),
    step("refresh", ["fetch 2"], pub("ready", "fallback", F, True, err(**OFFLINE))),
    step({"succeeded": 2, "document": A}, ["writeCache"], pub("ready", "network", A)),
], fallback=F)
case("no cache, no fallback and a failure: failed, refresh loads again", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step({"failed": 1, "message": "サーバの誤り", "data": None}, [], pub("failed", error=err("サーバの誤り"))),
    step("refresh", ["fetch 2"], pub("loading", refreshing=True, error=err("サーバの誤り"))),
    step({"succeeded": 2, "document": A}, ["writeCache"], pub("ready", "network", A)),
])
case("refresh while fetching cancels the old fetch; its late result is ignored", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step("refresh", ["cancel 1", "fetch 2"], pub("loading", refreshing=True)),
    step({"succeeded": 1, "document": A}, [], pub("loading", refreshing=True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("loading", refreshing=True)),
    step({"succeeded": 2, "document": B}, ["writeCache"], pub("ready", "network", B)),
])
case("refresh before start and while reading the cache does nothing", [
    step("refresh", [], IDLE),
    step("start", ["readCache"], pub("loading")),
    step("refresh", [], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
])
case("a second cacheLoaded and results before any fetch are ignored", [
    step({"succeeded": 1, "document": A}, [], IDLE),
    step(cache(C, 0), [], IDLE),
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), [], pub("ready", "cache", C)),
    step(NO_CACHE, [], pub("ready", "cache", C)),
], maxAge=60)
case("stop cancels the fetch; the next start fetches again", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 120), ["fetch 1"], pub("ready", "cache", C, True)),
    step("stop", ["cancel 1"], pub("ready", "cache", C)),
    step({"succeeded": 1, "document": A}, [], pub("ready", "cache", C)),
    step("start", ["fetch 2"], pub("ready", "cache", C, True)),
    step({"succeeded": 2, "document": A}, ["writeCache"], pub("ready", "network", A)),
    step("stop", [], pub("ready", "network", A)),
    step("start", [], pub("ready", "network", A)),
], maxAge=60)
case("stop while reading the cache goes back to idle; a late cacheLoaded is ignored and start reads again", [
    step("start", ["readCache"], pub("loading")),
    step("stop", [], IDLE),
    step(cache(C, 0), [], IDLE),
    step("refresh", [], IDLE),
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step({"succeeded": 1, "document": A}, ["writeCache"], pub("ready", "network", A)),
], maxAge=60)
case("refresh after stop waits for the next start", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), [], pub("ready", "cache", C)),
    step("stop", [], pub("ready", "cache", C)),
    step("refresh", [], pub("ready", "cache", C)),
    step("start", ["fetch 1"], pub("ready", "cache", C, True)),
    step("stop", ["cancel 1"], pub("ready", "cache", C)),
    step("start", ["fetch 2"], pub("ready", "cache", C, True)),
], maxAge=60)
case("start then stop without a fetch returns no effects", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 0), [], pub("ready", "cache", C)),
    step("stop", [], pub("ready", "cache", C)),
    step("start", [], pub("ready", "cache", C)),
    step("stop", [], pub("ready", "cache", C)),
], maxAge=60)
case("stop and failed before start do nothing", [
    step("stop", [], IDLE),
    step(dict({"failed": 1}, **OFFLINE), [], IDLE),
    step("start", ["readCache"], pub("loading")),
])
case("failed: showing again fetches again; a new failure replaces the error", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("failed", error=err(**OFFLINE))),
    step("stop", [], pub("failed", error=err(**OFFLINE))),
    step("start", ["fetch 2"], pub("loading", refreshing=True, error=err(**OFFLINE))),
    step({"failed": 2, "message": "サーバの誤り", "data": {"code": 500}}, [], pub("failed", error=err("サーバの誤り", {"code": 500}))),
    step("refresh", ["fetch 3"], pub("loading", refreshing=True, error=err("サーバの誤り", {"code": 500}))),
    step({"failed": 3, "message": "サーバの誤り", "data": None}, [], pub("failed", error=err("サーバの誤り"))),
])
case("after a failed revalidation, showing again does not fetch until refresh", [
    step("start", ["readCache"], pub("loading")),
    step(cache(C, 120), ["fetch 1"], pub("ready", "cache", C, True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("ready", "cache", C, error=err(**OFFLINE))),
    step("stop", [], pub("ready", "cache", C, error=err(**OFFLINE))),
    step("start", [], pub("ready", "cache", C, error=err(**OFFLINE))),
], maxAge=60)
case("the fallback stays when the next fetch fails too; only the error changes", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("ready", "fallback", F, error=err(**OFFLINE))),
    step("stop", [], pub("ready", "fallback", F, error=err(**OFFLINE))),
    step("start", [], pub("ready", "fallback", F, error=err(**OFFLINE))),
    step("refresh", ["fetch 2"], pub("ready", "fallback", F, True, err(**OFFLINE))),
    step({"failed": 2, "message": "サーバの誤り", "data": None}, [], pub("ready", "fallback", F, error=err("サーバの誤り"))),
], fallback=F)
case("a cancelled fetch that succeeds late does not clear the error", [
    step("start", ["readCache"], pub("loading")),
    step(NO_CACHE, ["fetch 1"], pub("loading", refreshing=True)),
    step(dict({"failed": 1}, **OFFLINE), [], pub("failed", error=err(**OFFLINE))),
    step("refresh", ["fetch 2"], pub("loading", refreshing=True, error=err(**OFFLINE))),
    step("refresh", ["cancel 2", "fetch 3"], pub("loading", refreshing=True, error=err(**OFFLINE))),
    step({"succeeded": 2, "document": A}, [], pub("loading", refreshing=True, error=err(**OFFLINE))),
    step({"succeeded": 1, "document": A}, [], pub("loading", refreshing=True, error=err(**OFFLINE))),
])
case("the state carries the document without looking into it", [
    step("start", ["readCache"], pub("loading")),
    step(cache({"version": 1, "壊れ": "か\u3099❤️"}, 0), [], pub("ready", "cache", {"version": 1, "壊れ": "か\u3099❤️"})),
], maxAge=1)

if len(sys.argv) != 2:
    sys.exit("usage: python3 schema/tools/gen_screen.py <load.json>")
doc = {
    "description": "画面のドキュメントの取得の状態の移り変わり（JsonUIScreenLoadState。docs/spec/screen-loading.md）。"
                   "maxAge・fallback は作るときの設定。steps の event を順に与え、出る指示（readCache・fetch N・cancel N・writeCache。writeCache が書くのは直前の succeeded の document）と、"
                   "そのあとの状態（published: phase・source・document・refreshing・error）を比べる。event は start・stop・refresh・"
                   "{cacheLoaded: {document, age} か null}・{succeeded: N, document}・{failed: N, message, data}。取得の番号は 1 から",
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    f.write(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
print(f"{len(cases)} screen load cases written")
