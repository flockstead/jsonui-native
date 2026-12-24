"""画面の状態をたどる検査の表（gen_screen_explore.py）の後ろの行。1 ファイル 1,000 行の決まりのために分けた。

gen_screen_explore.py が import して、自分の行の後ろに足す（順は変えない）。期待値の書き方は gen_screen_explore.py の行と同じ
（truncatedBy・notExplored・returns は gen_screen_explore.py が足す。テストの name はここの test_name で足す）。
"""


# テストの name（何を見つけたかと、テストが何を確かめるか）。報告は手の実行で出たもの（最後の expect に issues を書いた行）
# だけ確かめられる。実装の testName と同じ文。
def test_name(f):
    kind, code, loc = f["kind"], f["code"], f["location"]
    last = f["test"]["steps"][-1].get("expect", {})
    if kind == "issue" and "issues" in last:
        return f"報告 {code}（{loc}）が出ないこと"
    if kind == "issue":
        return f"報告 {code}（{loc}）は描くときの評価で出るので確かめない。直した後の表示を expect に足す"
    if kind == "undefinedRead":
        return f"{code} を読む（{loc}）のは確かめない。直した後の表示を expect に足す"
    if kind == "typeMismatch":
        return f"型の合わない {code}（{loc}）は確かめない。直した後の表示を expect に足す"
    if kind == "deadEnd":
        return "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す"
    if kind == "visibleOverlap":
        return f"{loc} の子 {code} が同時に出る。出ないはずの子を expect の hidden に足す"
    return f"{kind} {code}（{loc}）"


def col(*children, state=None, **root):
    doc = {"body": {"type": "column", "children": list(children)}, **root}
    if state is not None:
        doc["state"] = state
    return doc


def text(id, t, **kw):
    return {"type": "text", "id": id, "props": {"text": t}, **kw}


def button(id, on_tap, **kw):
    return {"type": "button", "id": id, "props": {"title": id}, "onTap": on_tap, **kw}


def step(node, location, event="onTap", outcomes=(), value=None):
    return {"node": node, "location": location, "event": event, "outcomes": list(outcomes), "value": value}


def nav(route, on_result=None):
    action = {"type": "navigate", "route": route}
    if on_result is not None:
        action["onResult"] = on_result
    return action


def set_state(path, value):
    return {"type": "setState", "path": path, "value": value}


# navigate の onResult。results は行き先 → 開いた画面が back で返しうる値（その画面の探索の returns）。
cases = [
    {
        "name": "開いた画面が返しうる値（results）で onResult を走らせ、その中の無いキーの読みを出す。テストは given.actions.navigate に返した値を書く",
        "screen": col(button("open", [nav("pick", [set_state("picked", "${result.label}"), set_state("note", "${result.lable}")])]),
                      text("picked", "${state.picked ?? '未選択'}"), state={"picked": None, "note": None}),
        "results": {"pick": [{"label": "午前"}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "result.lable", "location": "onResult.1.value",
             "steps": [step("open", "body.children.0", outcomes=["result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": {"label": "午前"}}]}},
                      "steps": [{"tap": "open"}, {"expect": {"state": {"picked": "午前", "note": None}}}]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "results に無い行き先の onResult は走らせない（手順に選び方も出さない）",
        "screen": col(button("open", [nav("other", [set_state("note", "${result.lable}")])]), state={"note": None}),
        "results": {"pick": [{"label": "午前"}]},
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "値が 2 つ以上なら result:番号。前に押した navigate の返事（結果なし）もテストの列に呼ばれた順で書く",
        "screen": col(button("go", [nav("info"), set_state("ready", True)]),
                      button("open", [nav("pick", [set_state("n", "${result.n}")])], visible="${state.ready}"),
                      text("two", "${state.n == 2 ? state.nokey : ''}"), state={"ready": False, "n": 0}),
        "results": {"pick": [{"n": 1}, {"n": 2}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nokey", "location": "body.children.2.props.text",
             "steps": [step("go", "body.children.0"), step("open", "body.children.1", outcomes=["result:1"])],
             "test": {"given": {"actions": {"navigate": [{"handled": None}, {"handled": {"n": 2}}]}},
                      "steps": [{"tap": "go"}, {"tap": "open"}, {"expect": {"state": {"ready": True, "n": 2}}}]}},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "onResult の実行で出た報告は、テストの expect.issues で確かめる（手順の後に走らせる）",
        "screen": col(button("open", [nav("pick", [{"type": "call", "name": "nope"}])])),
        "results": {"pick": [True]},
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownAction", "location": "onResult.0",
             "steps": [step("open", "body.children.0", outcomes=["result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": True}]}},
                      "steps": [{"tap": "open"}, {"expect": {"state": {}, "issues": []}}]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "結果なし（戻るだけ）の枝で見つけたものは noResult。テストは navigate の返事を書かない",
        "screen": col(button("open", [nav("pick", [set_state("picked", "${result}")]), set_state("opened", True)]),
                      text("hint", "${state.opened && state.picked == null ? state.nokey : ''}"),
                      state={"opened": False, "picked": None}),
        "results": {"pick": ["午前"]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nokey", "location": "body.children.1.props.text",
             "steps": [step("open", "body.children.0", outcomes=["noResult"])],
             "test": {"steps": [{"tap": "open"}, {"expect": {"state": {"opened": True, "picked": None}}}]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "results の列が空の行き先は走らせない。finally だけの onResult も走らせる",
        "screen": col(button("none", [nav("empty", [set_state("a", "${result.lable}")])]),
                      button("fin", [nav("pick", {"finally": [set_state("b", "${result.lable}")]})]), state={"a": None, "b": None}),
        "results": {"empty": [], "pick": [{"label": "午前"}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "result.lable", "location": "onResult.finally.0.value",
             "steps": [step("fin", "body.children.1", outcomes=["result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": {"label": "午前"}}]}},
                      "steps": [{"tap": "fin"}, {"expect": {"state": {"a": None, "b": None}}}]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "onResult の中の navigate も選ぶ。返事の列は呼ばれた順（外 → 中）",
        "screen": col(button("open", [nav("pick", [set_state("n", "${result}"),
                                                   nav("pick", [set_state("m", "${result + 'a'}")])])]),
                      state={"n": 0, "m": None}),
        "results": {"pick": [1]},
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "+", "location": "onResult.0.value",
             "steps": [step("open", "body.children.0", outcomes=["result", "result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": 1}, {"handled": 1}]}},
                      "steps": [{"tap": "open"}, {"expect": {"state": {"n": 1, "m": None}}}]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "returns は 8 個まで（9・10 個目は捨てる）。同じ値は 1 つ。結合文字の文字もそのまま返す",
        "screen": col(button("inc", [set_state("n", "${state.n + 1}")], visible="${state.n < 9}"),
                      button("done", [{"type": "back", "result": {"v": "か\u3099${state.n}"}}]),
                      button("same", [{"type": "back", "result": {"v": "か\u3099${state.n}"}}]), state={"n": 0}),
        "limits": {"maxDepth": 10},
        "expect": {"findings": [], "states": 10, "truncated": False,
                   "returns": [{"v": f"か\u3099{i}"} for i in range(8)]},
    },
    {
        "name": "back が返した値（null でないもの）を returns に見つけた順で出す。result の無い back・result: null は数えない",
        "screen": col(button("am", [set_state("slot", "午前")]),
                      button("done", [{"type": "back", "result": {"label": "${state.slot}"}}]),
                      button("cancel", [{"type": "back"}]),
                      button("clear", [{"type": "back", "result": None}]), state={"slot": None}),
        "expect": {"findings": [], "states": 2, "truncated": False, "returns": [{"label": None}, {"label": "午前"}]},
    },
    {
        "name": "ノードの data は取得しないので、子孫からは読み込む前の値に見える（読んでも undefinedRead にしない。#1754）。それで出し分けるボタンは neverOperable にしない。宣言したノード自身と兄弟からは見えないので、読めば undefinedRead",
        "screen": col(
            {"type": "column", "props": {"id": "${data.n.value.own}"}, "data": {"n": {"request": {"endpoint": "n"}}}, "children": [
                {"type": "async", "source": "n", "content": text("name", "${data.n.value.name}")},
                button("buy", [set_state("name", "${data.n.value.name}")], visible="${data.n.status == 'success'}"),
                button("again", [{"type": "call", "name": "copy"}]),
                {"type": "@component/label", "id": "label"}]},
            text("sibling", "${data.n.value.name}"),
            state={"name": None, "copied": None},
            actions={"copy": [set_state("copied", "${data.n.error.message}")]},
            components={"label": {"body": text("inner", "${data.n.value.title}")}}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "data.n", "location": "body.children.0.props.id",
             "steps": [], "test": {"steps": [{"expect": {"state": {"name": None, "copied": None}}}]}},
            {"kind": "undefinedRead", "code": "data.n", "location": "body.children.1.props.text",
             "steps": [], "test": {"steps": [{"expect": {"state": {"name": None, "copied": None}}}]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "ノードの data は同じ名前の画面の data を隠す。中は画面に届いた値を読まない（initial の値は見える）",
        "screen": col(
            {"type": "column", "data": {"d": {"request": {"endpoint": "n"}, "initial": {"a": 1}}}, "children": [
                text("in", "${data.d.value.a}"), text("inMissing", "${data.d.value.b}")]},
            text("out", "${data.d.value.b}"), text("outMissing", "${data.d.value.a}"),
            data={"d": {"request": {"endpoint": "d"}}}),
        "responses": {"d": [{"b": 1}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "data.d.value.b", "location": "body.children.0.children.1.props.text",
             "steps": [], "test": {"steps": [{"expect": {"state": {}}}]}},
            {"kind": "undefinedRead", "code": "data.d.value.a", "location": "body.children.2.props.text",
             "steps": [step(None, "data.d", "data", value={"status": "success", "value": {"b": 1}, "error": None})],
             "test": {"steps": [{"data": {"d": {"status": "success", "value": {"b": 1}, "error": None}}}, {"expect": {"state": {}}}]}},
        ], "states": 6, "truncated": False},
    },
    {
        "name": "出し分けている兄弟の visible からは、親に書いた data が読み込む前の値に見える（0 番目は出ないので visibleOverlap にしない）",
        "screen": col(
            {"type": "column", "data": {"n": {"request": {"endpoint": "n"}}}, "children": [
                text("a", "A", visible="${(state.t == 'a' || state.t == 'c') && data.n.status != 'idle'}"),
                text("b", "B", visible="${state.t == 'a' && data.n.status != 'success'}"),
                text("c", "C", visible="${state.t == 'b' && data.n.status != 'success'}")]},
            *[button(f"to{t}", [set_state("t", t)]) for t in "abc"],
            state={"t": "a"}),
        "expect": {"findings": [], "states": 3, "truncated": False},
    },
    {
        "name": "given.data で値を渡したノードの data はその値で決まるので、それで押せないボタンは neverOperable にする",
        "screen": col({"type": "column", "data": {"n": {"request": {"endpoint": "n"}}}, "children": [
            button("buy", [set_state("done", True)], visible="${data.n.status == 'error'}")]}, state={"done": False}),
        "given": {"data": {"n": {"status": "success", "value": {"a": 1}, "error": None}}},
        "expect": {"findings": [
            {"kind": "neverOperable", "code": "buy", "location": "body.children.0.children.0", "steps": [], "test": None},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "画面の data に無いノードの data の名前に given.data で値を渡せば、その値で描く",
        "screen": col({"type": "column", "data": {"n": {"request": {"endpoint": "n"}}}, "children": [
            {"type": "async", "source": "n", "loading": text("l", "${state.nokey}"), "content": text("c", "${data.n.value.b}")}]}),
        "given": {"data": {"n": {"status": "success", "value": {"a": 1}, "error": None}}},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "data.n.value.b", "location": "body.children.0.children.0.content.props.text",
             "steps": [], "test": {"given": {"data": {"n": {"status": "success", "value": {"a": 1}, "error": None}}}, "steps": [{"expect": {"state": {}}}]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "navigate の onResult は画面の data で走る。送ったノードの data は、onResult の列にも call の先にも見えない",
        "screen": col(
            {"type": "column", "data": {"n": {"request": {"endpoint": "n"}, "initial": {"a": 1}}}, "children": [
                button("open", [nav("pick", [set_state("after", "${data.n.value.a}"), {"type": "call", "name": "save"}])])]},
            state={"after": None, "saved": None},
            actions={"save": [set_state("saved", "${data.n.value.a}")]}),
        "results": {"pick": [1]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "data.n", "location": "actions.save.0.value",
             "steps": [step("open", "body.children.0.children.0", outcomes=["result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": 1}]}},
                      "steps": [{"tap": "open"}, {"expect": {"state": {"after": None, "saved": None}}}]}},
            {"kind": "undefinedRead", "code": "data.n", "location": "onResult.0.value",
             "steps": [step("open", "body.children.0.children.0", outcomes=["result"])],
             "test": {"given": {"actions": {"navigate": [{"handled": 1}]}},
                      "steps": [{"tap": "open"}, {"expect": {"state": {"after": None, "saved": None}}}]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "バーの左のボタン（leadingActions）は、右（actions）の後にたどる。同じ誤りに届くのが両方なら、右の手順を出す",
        "screen": col(text("r", "${state.result.n}", visible="${state.done}"), text("s", "${state.menu.n}", visible="${state.open}"),
                      navigation={"leadingActions": [{"id": "menu", "label": "メニュー", "onTap": [
                                      {"type": "setState", "path": "done", "value": True}, {"type": "setState", "path": "open", "value": True}]}],
                                  "actions": [{"id": "save", "label": "保存", "onTap": [{"type": "setState", "path": "done", "value": True}]}]},
                      state={"done": False, "open": False}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.result", "location": "body.children.0.props.text",
             "steps": [step("save", "navigation.actions.0")], "test": None},
            {"kind": "undefinedRead", "code": "state.menu", "location": "body.children.1.props.text",
             "steps": [step("menu", "navigation.leadingActions.0")], "test": None},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "並べ替えられる list は、1 行目を 2 行目の後ろへ動かす手を起こす（bind に書いてから、動かした項目の item・index で onReorder）。テストでは reorder の手順に書く",
        "screen": col(
            {"type": "list", "id": "rows", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": text("row", "${item.n}"),
             "onReorder": [set_state("moved", "${item}")]},
            text("who", "${state.moved.name}"),
            state={"rows": [{"n": "a"}, {"n": "b"}], "moved": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.moved.name", "location": "body.children.1.props.text",
             "steps": [step("rows", "body.children.0", "onReorder")],
             "test": {"steps": [{"reorder": {"id": "rows", "from": 0, "to": 1}},
                                {"expect": {"state": {"rows": [{"n": "b"}, {"n": "a"}], "moved": {"n": "a"}}}}]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "並べ替えの手は onReorder が無くても起こし（並びが変わる）、押せるものに数える。1 行・items が bind と別の並び・横の list では起こさない",
        "screen": col(
            {"type": "list", "id": "rows", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": text("row", "${item}")},
            *[{"type": "list", "id": id, "props": props, "template": text(f"{id}-row", "${item}"), "onReorder": [set_state("bad", True)]} for id, props in (
                ("one", {"items": "${state.one}", "reorder": {"bind": "one"}}),
                ("filtered", {"items": "${append(state.rows, 'z')}", "reorder": {"bind": "rows"}}),
                ("side", {"items": "${state.rows}", "axis": "horizontal", "reorder": {"bind": "rows"}}))],
            button("go", [set_state("gone", True)], visible="${state.gone != true}"),
            state={"rows": ["a", "b", "c"], "one": ["x"]}),
        "expect": {"findings": [], "states": 4, "truncated": False},
    },
    {
        "name": "項目の中の list の並べ替えは、テストで 1 件目の項目の番号を付けて指す。並びを見て押せなくなるボタンは neverOperable にしない（たどるのは 1 通りの並びだけ）",
        "screen": col(
            {"type": "list", "id": "outer", "props": {"items": "${state.groups}"}, "template": {
                "type": "list", "id": "in", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": text("row", "${item}"),
                "onReorder": [set_state("last", "${state.missing.name}")]}},
            button("last", [], disabled="${state.rows[0] != 'c'}"),
            state={"groups": [1, 2], "rows": ["a", "b", "c"], "last": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.missing", "location": "body.children.0.template.onReorder.0.value",
             "steps": [step("in", "body.children.0.template", "onReorder")],
             "test": {"steps": [{"reorder": {"id": "in[0]", "from": 0, "to": 1}},
                                {"expect": {"state": {"groups": [1, 2], "rows": ["b", "a", "c"], "last": None}}}]}},
        ], "states": 2, "truncated": False},
    },
]
