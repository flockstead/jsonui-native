"""gen_screen_tests.py の事例のうち、`input` で入れる値が描画の部品に入るかを見るもの（ファイルの行数の上限のために分けた）。"""


def fail(step, target):
    return {"step": step, "check": "step", "target": target}


def _input(target, value):
    return {"input": {"id": target, "value": value}}


def _node(type_, id_, **props):
    """onChange が走った数を n に数える入力部品。"""
    return {"type": type_, "id": id_, "props": {"bind": id_, **props},
            "onChange": [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]}


def _sized(type_, id_, event, props=None, **fields):
    """event が走った数を n に数える、幅 200・高さ 80 のノード。"""
    return {"type": type_, "id": id_, "props": {"width": 200, "height": 80, **(props or {})}, **fields,
            event: [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]}


def _case(name, nodes, steps, state=None):
    """steps は (手順, 失敗する手順なら失敗する id か None) の並び。"""
    return {
        "name": name,
        "screen": {"state": {"n": 0, **(state or {})}, "body": {"type": "column", "children": nodes}},
        "test": {"steps": [s for s, _ in steps]},
        "expect": {"failures": [fail(i, target) for i, (_, target) in enumerate(steps) if target is not None]},
    }


def _enter(target, value, n, refused=False):
    """値を入れ、入った値と onChange の数を確かめる 2 つの手順。refused なら値は変わらない（確かめは n だけ）。"""
    check = {"n": n} if refused else {target: value, "n": n}
    return [(_input(target, value), target if refused else None), ({"expect": {"state": check}}, None)]


# 並べ替えられない list の onReorder（gen_screen_tests.py の SILENT に渡す。(イベント, ノード, 走るか) の並び）。
REORDER = [
    ("onReorder", {"type": "list", "props": {"items": [], **props}, "template": {"type": "spacer"}}, runs) for props, runs in [
        ({}, False), ({"reorder": {"bind": "a"}}, True), ({"reorder": {}}, False), ({"reorder": {"bind": "a..b"}}, False), ({"reorder": True}, False),
        ({"reorder": {"bind": "a"}, "axis": "horizontal"}, False), ({"reorder": {"bind": "a"}, "section": "d"}, False),
        ({"reorder": {"bind": "a"}, "section": "d..e"}, True)]
] + [("onReorder", {"type": "grid", "props": {"items": []}, "template": {"type": "spacer"}}, False)]

DATES = {
    "name": "calendar・datePicker の input は、描画で選べない日（範囲の外・disabledDates、範囲の間の選べない日）なら手順の失敗。日付でない値はそのまま書く（#1479）",
    "screen": {"state": {"d": None, "r": None, "p": None, "n": 0},
               "body": {"type": "column", "children": [
                   {"type": "calendar", "id": "d", "props": {"bind": "d", "min": "2026-12-17", "max": "2026-12-30", "disabledDates": ["2026-12-24"]},
                    "onChange": [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]},
                   {"type": "calendar", "id": "r", "props": {"bind": "r", "range": True, "min": "2026-12-17", "max": "2026-12-30", "disabledDates": ["2026-12-24"]}},
                   {"type": "datePicker", "id": "p", "props": {"bind": "p", "min": "2026-12-17", "max": "2026-12-30"}},
               ]}},
    "test": {"steps": [
        _input("d", "2026-12-24"),
        _input("d", "2026-12-16"),
        _input("d", "2026-12-31"),
        _input("d", "2026-12-17"),
        _input("d", "2026-12-30"),
        {"expect": {"state": {"d": "2026-12-30", "n": 2}}},
        _input("d", "あした"),
        _input("r", {"start": "2026-12-20", "end": "2026-12-26"}),
        _input("r", {"start": "2026-12-26", "end": "2026-12-20"}),
        _input("r", {"start": "2026-12-24", "end": None}),
        _input("r", {"start": "2026-12-25", "end": "2026-12-30"}),
        _input("p", "2026-12-31"),
        _input("p", "2026-12-24"),
        {"expect": {"state": {"d": "あした", "r": {"start": "2026-12-25", "end": "2026-12-30"}, "p": "2026-12-24", "n": 3}}},
    ]},
    "expect": {"failures": [fail(0, "d"), fail(1, "d"), fail(2, "d"), fail(7, "r"), fail(8, "r"), fail(9, "r"), fail(11, "p")]},
}

INPUT_CASES = [
    DATES,
    _case("textField に入らない値：maxLength を超える文字（コードポイントで数える）・文字列でない値は手順の失敗。今の表示と同じ文字は何も起こさない（#1845）",
          [_node("textField", "q", maxLength=3), _node("textField", "long", maxLength=3), _node("textField", "num"), _node("textField", "free")], [
              *_enter("q", None, 0, refused=True),
              *_enter("q", 12, 0, refused=True),
              (_input("q", ""), None), ({"expect": {"state": {"q": None, "n": 0}}}, None),
              *_enter("q", "あい", 1),
              *_enter("q", "あいう", 2),
              *_enter("q", "あいうえ", 2, refused=True),
              *_enter("q", "あいう", 2),
              # 「か + U+3099」は 2、❤️ は 2 コードポイント。
              *_enter("q", "か\u3099き", 3),
              *_enter("q", "が", 4),
              *_enter("q", "か\u3099", 5),
              *_enter("q", "❤️❤️", 5, refused=True),
              # すでに超えている値は、短くする入力だけ受け付ける。
              *_enter("long", "あいうえおか", 5, refused=True),
              *_enter("long", "かきくけこ", 5, refused=True),
              *_enter("long", "あいうえ", 6),
              # 数・bool の値は埋め込みの文字で出ているので、同じ文字を入れても変わらない。
              (_input("num", "7"), None), ({"expect": {"state": {"num": 7, "n": 6}}}, None),
              *_enter("num", "07", 7),
              *_enter("free", "改行も\n入る文字", 8),
          ], {"q": None, "long": "あいうえお", "num": 7}),
    _case("toggle に入らない値：bool でない値は手順の失敗。null はオフなので false は何も起こさない（#1845）",
          [_node("toggle", "on"), _node("toggle", "odd")], [
              *_enter("on", "true", 0, refused=True),
              *_enter("on", 1, 0, refused=True),
              *_enter("on", None, 0, refused=True),
              (_input("on", False), None), ({"expect": {"state": {"on": None, "n": 0}}}, None),
              *_enter("on", True, 1),
              *_enter("on", True, 1),
              *_enter("on", False, 2),
              # bool でない値はオフで出ている。
              (_input("odd", False), None), ({"expect": {"state": {"odd": "はい", "n": 2}}}, None),
              *_enter("odd", True, 3),
          ], {"on": None, "odd": "はい"}),
    _case("picker に入らない値：選択肢に無い値（文字の \"1\" と数の 1 は別、読めない選択肢は無い）は手順の失敗。選んでいる値は何も起こさない（#1845）",
          [_node("picker", "size", options=[{"value": "s", "label": "S"}, {"value": 1}, {"value": "が"}, {"value": None}, "m", {"value": True}]), _node("picker", "none")], [
              *_enter("size", "m", 0, refused=True),
              *_enter("size", "1", 0, refused=True),
              *_enter("size", None, 0, refused=True),
              *_enter("size", "か\u3099", 0, refused=True),
              *_enter("size", "s", 0),
              *_enter("size", 1, 1),
              *_enter("size", "が", 2),
              *_enter("size", True, 3),
              *_enter("none", "s", 3, refused=True),
          ], {"size": "s"}),
    _case("slider に入らない値：min〜max の外・刻みから外れた数・数でない値は手順の失敗（割り切れない max は入る）。今のつまみの位置と同じ数は何も起こさない（#1845）",
          [_node("slider", "v", min=0, max=1, step=0.1), _node("slider", "odd", min=0, max=10, step=4), _node("slider", "raw", min=-1, max=1)], [
              *_enter("v", 0.35, 0, refused=True),
              *_enter("v", 1.1, 0, refused=True),
              *_enter("v", -0.1, 0, refused=True),
              *_enter("v", "0.3", 0, refused=True),
              *_enter("v", [0, 1], 0, refused=True),
              (_input("v", 0), None), ({"expect": {"state": {"v": None, "n": 0}}}, None),
              *_enter("v", 0.3, 1),
              *_enter("v", 1, 2),
              # 刻みから外れた今の値（5）は、いちばん近い位置（4）に出ている。
              (_input("odd", 4), None), ({"expect": {"state": {"odd": 5, "n": 2}}}, None),
              *_enter("odd", 8, 3),
              *_enter("odd", 10, 4),
              *_enter("odd", 9, 4, refused=True),
              *_enter("raw", 0.123, 5),
          ], {"v": None, "odd": 5}),
    _case("範囲の slider に入らない値：[下限, 上限] でない値・逆の順・刻みから外れた数は手順の失敗。今のつまみの位置と同じ値は何も起こさない（#1845）",
          [_node("slider", "price", min=0, max=1000, step=50, range=True)], [
              *_enter("price", 500, 0, refused=True),
              *_enter("price", [500], 0, refused=True),
              *_enter("price", [500, 600, 700], 0, refused=True),
              *_enter("price", [600, 500], 0, refused=True),
              *_enter("price", [500, 625], 0, refused=True),
              *_enter("price", [0, 1050], 0, refused=True),
              *_enter("price", {"lower": 0, "upper": 500}, 0, refused=True),
              (_input("price", [0, 1000]), None), ({"expect": {"state": {"price": None, "n": 0}}}, None),
              *_enter("price", [500, 600], 1),
              *_enter("price", [550, 550], 2),
              *_enter("price", [550, 550], 2),
          ], {"price": None}),
    _case("pager に入らない値：ページの番号（0〜ページの数 - 1 の整数）でない値は手順の失敗。今のページと同じ番号は何も起こさない（#1845）", [
        {**_node("pager", "p", items=["a", "b", "c"]), "template": {"type": "spacer"}},
        {**_node("pager", "none", items=[]), "template": {"type": "spacer"}},
    ], [
        (_input("p", 0), None), ({"expect": {"state": {"p": None, "n": 0}}}, None),
        *_enter("p", 2, 1),
        *_enter("p", 2, 1),
        *_enter("p", 3, 1, refused=True),
        *_enter("p", -1, 1, refused=True),
        *_enter("p", 0.5, 1, refused=True),
        *_enter("p", "1", 1, refused=True),
        *_enter("none", 0, 1, refused=True),
    ], {"p": None, "none": None}),
    _case("submitLabel のある複数行の欄に、改行 1 文字を足す値は入らない（確定キーになる）。2 文字以上の貼り付けと、submitLabel の無い欄の改行は入る（#1845）", [
        _node("textField", "send", maxRows=3, submitLabel="send"),
        _node("textField", "memo", maxRows=3),
    ], [
        *_enter("send", "\n", 0, refused=True),
        *_enter("send", "が🐈", 1),
        *_enter("send", "が🐈\n", 1, refused=True),
        *_enter("send", "が\n🐈", 1, refused=True),
        *_enter("send", "が🐈\n\n", 2),
        *_enter("send", "が🐈\n", 3),
        *_enter("memo", "あ", 4),
        *_enter("memo", "あ\n", 5),
    ], {"send": "", "memo": ""}),
    {
        "name": "検索欄（navigation.search）に入らない値：文字列でない値は手順の失敗。今の表示と同じ文字は何も起こさない（#1845）",
        "screen": {"state": {"q": None, "n": 0},
                   "navigation": {"title": "x", "search": {"bind": "q", "onChange": [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]}},
                   "body": {"type": "spacer"}},
        "test": {"steps": [
            _input("navigation.search", ""), _input("navigation.search", 12), {"expect": {"state": {"q": None, "n": 0}}},
            _input("navigation.search", "か\u3099"), _input("navigation.search", "か\u3099"), {"expect": {"state": {"q": "か\u3099", "n": 1}}},
            _input("navigation.search", "が"), {"expect": {"state": {"q": "が", "n": 2}}},
        ]},
        "expect": {"failures": [fail(1, "navigation.search")]},
    },
    _case("datePicker は、日付を選ぶ部品で選べる範囲（1582-10-15 から）の外の日も入らない。max がそれより前なら max の 1 日だけ（#1845）", [
        _node("datePicker", "p"),
        _node("datePicker", "old", max="1500-01-02"),
    ], [
        *_enter("p", "1582-10-14", 0, refused=True),
        *_enter("p", "1582-10-15", 1),
        *_enter("p", "9999-12-31", 2),
        *_enter("old", "1500-01-01", 2, refused=True),
        *_enter("old", "1500-01-02", 3),
        *_enter("old", "1582-10-15", 3, refused=True),
    ], {"p": None, "old": None}),
    # 大きさのある部品だけで組む。Android の描画のテスト（SduiScreenTestRenderTest）が、本当に押しても何も起きないかを比べる。
    _case("大きさのある部品でも、走らないイベントは起こさない（scroll・progress・video の onTap、改行する入力欄の onSubmit、拡大できる絵の onTap）。押せる部品と 1 行の入力欄は走る（#1829）", [
        _sized("scroll", "area", "onTap", children=[]),
        _sized("progress", "bar", "onTap"),
        _sized("video", "movie", "onTap", props={"url": "a.mp4"}),
        _sized("image", "photo", "onTap", props={"url": "a.png", "zoomable": True}),
        _sized("textField", "memo", "onSubmit", props={"bind": "memo", "minRows": 2}),
        _sized("textField", "one", "onSubmit", props={"bind": "memo"}),
        _sized("column", "card", "onTap", children=[{"type": "text", "props": {"text": "札"}}]),
        _sized("image", "plain", "onTap", props={"url": "a.png", "alt": "写真"}),
    ], [
        ({"tap": "area"}, "area"), ({"tap": "bar"}, "bar"), ({"tap": "movie"}, "movie"), ({"tap": "photo"}, "photo"),
        ({"event": {"id": "memo", "name": "onSubmit"}}, "memo"),
        ({"expect": {"state": {"n": 0}}}, None),
        ({"event": {"id": "one", "name": "onSubmit"}}, None), ({"tap": "card"}, None), ({"tap": "plain"}, None),
        ({"expect": {"state": {"n": 3}}}, None),
    ], {"memo": ""}),
]
