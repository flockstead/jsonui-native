import json, sys

from gen_screen_tests_inputs import INPUT_CASES, REORDER

HIT = [{"type": "toast", "message": "x"}]

def EV(id, name):
    return {"event": {"id": id, "name": name}}

def SILENT(name, rows):
    """(イベント, ノード, 走るか) の並びから、全部を順に起こし、走らないものだけが手順の失敗になる表を作る。"""
    nodes = [{**node, "id": f"n{i}", event: HIT} for i, (event, node, _) in enumerate(rows)]
    ran = sum(1 for row in rows if row[2])
    return {
        "name": name,
        "screen": {"state": {"a": 0, "open": True, "sort": None}, "body": {"type": "column", "children": nodes}},
        "test": {"steps": [EV(f"n{i}", row[0]) for i, row in enumerate(rows)] + [{"expect": {"actions": HIT * ran}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": f"n{i}"} for i, row in enumerate(rows) if not row[2]]},
    }

def FIELD(props, runs=False):
    return ("onSubmit", {"type": "textField", "props": {"bind": "a", **props}}, runs)

def TABLE(columns, bind, runs):
    return ("onChange", {"type": "table", "props": {"columns": columns, "rows": [], "bind": bind}}, runs)

product = {
    "state": {"qty": 1, "notified": False},
    "body": {"type": "column", "children": [
        {"type": "text", "id": "title", "props": {"text": "${data.product.value.name}（${state.qty} 点）"}},
        {"type": "button", "id": "add-to-cart", "visible": "${data.product.value.stock != 'sold_out'}",
         "props": {"title": "カートに入れる"},
         "onTap": [{"type": "custom", "name": "addToCart", "params": {"id": "${data.product.value.id}", "qty": "${state.qty}"}},
                   {"type": "navigate", "route": "cart"}]},
        {"type": "column", "id": "sold-out-box", "visible": "${data.product.value.stock == 'sold_out'}", "children": [
            {"type": "text", "id": "status-label", "props": {"text": "${state.notified ? '入荷したらお知らせします' : '売り切れ'}"}},
            {"type": "button", "id": "notify-button", "visible": "${!state.notified}", "props": {"title": "入荷を知らせる"},
             "onTap": [{"type": "custom", "name": "subscribeRestock", "params": {"id": "${data.product.value.id}"},
                        "onSuccess": [{"type": "setState", "path": "notified", "value": True}],
                        "onFailure": [{"type": "toast", "message": "登録できませんでした"}]}]}
        ]},
        {"type": "textField", "id": "qty-field", "props": {"bind": "qtyText"},
         "onChange": [{"type": "setState", "path": "qty", "value": "${toNumber(state.qtyText) ?? 1}"}]},
        {"type": "button", "id": "plus", "props": {"title": "＋"}, "onTap": [{"type": "setState", "path": "qty", "value": "${state.qty + 1}"}]},
    ]},
}

def data(stock, name="ワンピース"):
    return {"product": {"status": "success", "value": {"id": "p-1", "name": name, "stock": stock}}}

PICKER = {'state': {'picked': None, 'n': 0}, 'body': {'type': 'column', 'children': [{'type': 'button', 'id': 'pick', 'props': {'title': '日時'}, 'onTap': {'type': 'navigate', 'route': 'slot', 'onResult': [{'type': 'setState', 'path': 'picked', 'value': '${result.label}'}]}}, {'type': 'text', 'id': 'label', 'props': {'text': "${state.picked ?? '未選択'}"}}, {'type': 'button', 'id': 'loop', 'props': {'title': 'くり返し'}, 'onTap': {'type': 'call', 'name': 'loop'}}]}, 'actions': {'loop': [{'type': 'setState', 'path': 'n', 'value': '${state.n + 1}'}, {'type': 'navigate', 'route': 'slot', 'onResult': [{'type': 'call', 'name': 'loop'}]}]}}

cases = [
    {
        "name": "在庫ありならカートのボタンが出て、押すとアプリのアクションと遷移が出る",
        "screen": product,
        "test": {"given": {"data": data("in_stock")}, "steps": [
            {"expect": {"visible": ["add-to-cart"], "hidden": ["sold-out-box", "notify-button"], "text": {"title": "ワンピース（1 点）"}}},
            {"tap": "plus"},
            {"tap": "add-to-cart"},
            {"expect": {"state": {"qty": 2}, "actions": [
                {"type": "custom", "name": "addToCart", "params": {"id": "p-1", "qty": 2}},
                {"type": "navigate", "route": "cart"}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "売り切れなら通知のボタン。成功の返事で状態と文字が変わる（ボタンは消える）",
        "screen": product,
        "test": {"given": {"data": data("sold_out"), "actions": {"custom:subscribeRestock": {"handled": None}}}, "steps": [
            {"expect": {"visible": ["notify-button", "status-label"], "hidden": ["add-to-cart"], "text": {"status-label": "売り切れ"}}},
            {"tap": "notify-button"},
            {"expect": {"state": {"notified": True}, "hidden": ["notify-button"], "text": {"status-label": "入荷したらお知らせします"},
                        "actions": [{"type": "custom", "name": "subscribeRestock"}], "issues": []}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "失敗の返事なら onFailure が走る（状態は変わらない）",
        "screen": product,
        "test": {"given": {"data": data("sold_out"), "actions": {"custom:subscribeRestock": {"failed": "network"}}}, "steps": [
            {"tap": "notify-button"},
            {"expect": {"state": {"notified": False}, "visible": ["notify-button"],
                        "actions": [{"type": "custom", "name": "subscribeRestock"}, {"type": "toast", "message": "登録できませんでした"}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "入力は bind に書いて onChange を走らせる（全角・絵文字の文字も入る）",
        "screen": product,
        "test": {"given": {"data": data("in_stock", "❤️が")}, "steps": [
            {"input": {"id": "qty-field", "value": "3"}},
            {"expect": {"state": {"qtyText": "3", "qty": 3}, "text": {"title": "❤️が（3 点）"}}},
            {"input": {"id": "qty-field", "value": "３"}},
            {"expect": {"state": {"qty": 1}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "データを途中で差し替える（応答が変わった）と出し分けが変わる",
        "screen": product,
        "test": {"given": {"data": data("in_stock")}, "steps": [
            {"data": data("sold_out")},
            {"expect": {"visible": ["notify-button"], "hidden": ["add-to-cart"]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "食い違いは手順の番号・確かめ・先で返す（state・visible・text・actions）",
        "screen": product,
        "test": {"given": {"data": data("in_stock")}, "steps": [
            {"tap": "plus"},
            {"expect": {"state": {"qty": 3}, "visible": ["notify-button"], "hidden": ["add-to-cart"], "text": {"title": "ワンピース（1 点）"},
                        "actions": [{"type": "navigate"}]}},
        ]},
        "expect": {"failures": [
            {"step": 1, "check": "state", "target": "state.qty"},
            {"step": 1, "check": "visible", "target": "notify-button"},
            {"step": 1, "check": "hidden", "target": "add-to-cart"},
            {"step": 1, "check": "text", "target": "title"},
            {"step": 1, "check": "actions", "target": ""},
        ]},
    },
    {
        "name": "無いノード・イベントの無いノード・bind の無いノード・知らない手順は手順の失敗",
        "screen": product,
        "test": {"given": {"data": data("in_stock")}, "steps": [
            {"tap": "nothing"},
            {"tap": "title"},
            {"input": {"id": "plus", "value": 1}},
            {"swipe": "plus"},
            {"expect": {"visible": ["nothing"]}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": "nothing"},
            {"step": 1, "check": "step", "target": "title"},
            {"step": 2, "check": "step", "target": "plus"},
            {"step": 3, "check": "step", "target": ""},
            {"step": 4, "check": "visible", "target": "nothing"},
        ]},
    },
    {
        "name": "アクションは前の expect から後に出たものだけを比べる。報告も比べられる",
        "screen": {"body": {"type": "button", "id": "b", "props": {"title": "x"},
                            "onTap": [{"type": "track", "name": "tap", "params": {"n": "${unknownFn(1)}"}}]}},
        "test": {"steps": [
            {"tap": "b"},
            {"expect": {"actions": [{"type": "track", "name": "tap", "params": {"n": None}}], "issues": ["unknownFunction"]}},
            {"expect": {"actions": []}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "given.state は画面の state に重ねる（入れ子は部分ごと）",
        "screen": {"state": {"a": {"x": 1, "y": 2}, "b": 1}, "body": {"type": "text", "id": "t", "props": {"text": "${state.a.x}-${state.a.y}-${state.b}"}}},
        "test": {"given": {"state": {"a": {"x": 9}}}, "steps": [
            {"expect": {"text": {"t": "9-2-1"}, "state": {"a": {"x": 9, "y": 2}}}},
        ]},
        "expect": {"failures": []},
    },
    *INPUT_CASES,
    {
        "name": "navigate の handled（null でない値）は開いた画面が返した結果: 手順の後に onResult を result で走らせる。配列なら来るたびに順に（#1483）",
        "screen": PICKER,
        "test": {"given": {"actions": {"navigate": [{"handled": {"label": "12/19 午前"}}, {"handled": None}, {}]}}, "steps": [
            {"tap": "pick"},
            {"expect": {"state": {"picked": "12/19 午前"}, "text": {"label": "12/19 午前"}, "actions": [{"type": "navigate", "route": "slot"}]}},
            {"tap": "pick"},
            {"tap": "pick"},
            {"expect": {"state": {"picked": "12/19 午前"}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "onResult の中の navigate が結果を返し続けるなら、1 つの手順で 16 回走らせて手順の失敗にする",
        "screen": PICKER,
        "test": {"given": {"actions": {"navigate": {"handled": 1}}}, "steps": [
            {"tap": "loop"},
            {"expect": {"state": {"n": 17}}},
        ]},
        "expect": {"failures": [{"step": 0, "check": "step", "target": ""}]},
    },
    {
        "name": "steps が無いテストは失敗（手順 -1）",
        "screen": {"body": {"type": "text", "props": {"text": "x"}}},
        "test": {"name": "空"},
        "expect": {"failures": [{"step": -1, "check": "step", "target": ""}]},
    },
]

card = {"type": "column", "children": [
    {"type": "text", "id": "card-title", "props": {"text": "${args.title}"}},
    {"type": "button", "id": "card-button", "visible": "${args.price > 0}", "props": {"title": "${args.price} 円で買う"},
     "onTap": [{"type": "custom", "name": "buy", "params": {"title": "${args.title}", "price": "${args.price}"}}]},
]}
extra = [
    {
        "name": "部品（components）の中は args で評価する（text・visible・onTap）",
        "screen": {"state": {"price": 0}, "components": {"card": {"args": {"title": "無題", "price": 0}, "body": card}},
                   "body": {"type": "column", "children": [
                       {"type": "@component/card", "id": "card", "args": {"title": "がばん", "price": "${state.price}"}},
                       {"type": "button", "id": "set-price", "props": {"title": "値を付ける"}, "onTap": [{"type": "setState", "path": "price", "value": 1200}]}]}},
        "test": {"steps": [
            {"expect": {"visible": ["card", "card-title"], "hidden": ["card-button"], "text": {"card-title": "がばん"}}},
            {"tap": "card-button"},
            {"tap": "set-price"},
            {"expect": {"visible": ["card-button"], "text": {"card-button": "1200 円で買う"}}},
            {"tap": "card-button"},
            {"expect": {"actions": [{"type": "custom", "name": "buy", "params": {"title": "がばん", "price": 1200}}]}},
        ]},
        "expect": {"failures": [{"step": 1, "check": "step", "target": "card-button"}]},
    },
    {
        "name": "同じ部品を 2 回使う画面: 中のノードは使う側の id を / でつないで指す（入れ子の部品は外側から、id の無い使う側は飛ばす、項目の番号は後ろ）。そのままの id は重複で指せない、つないだ名前とそのままの id がぶつかれば重複",
        "screen": {"components": {
                       "card": {"args": {"title": "無題", "price": 0}, "body": card},
                       "shelf": {"args": {"title": ""}, "body": {"type": "column", "children": [
                           {"type": "@component/card", "id": "first", "args": {"title": "${args.title}", "price": 100}},
                           {"type": "@component/card", "args": {"title": "名なし"}}]}},
                       "tags": {"args": {"items": []}, "body": {"type": "list", "props": {"items": "${args.items}"},
                                                              "template": {"type": "text", "id": "tag", "props": {"text": "${item}"}}}}},
                   "body": {"type": "column", "children": [
                       {"type": "@component/card", "id": "card-a", "args": {"title": "かばん", "price": 1200}},
                       {"type": "@component/card", "id": "card-b", "args": {"title": "くつ"}},
                       {"type": "@component/shelf", "id": "shelf", "args": {"title": "棚"}},
                       {"type": "@component/tags", "id": "tags", "args": {"items": ["あ", "い"]}},
                       {"type": "text", "id": "card-b/card-title", "props": {"text": "そのまま"}}]}},
        "test": {"steps": [
            {"expect": {"visible": ["card-a/card-button", "shelf/first/card-button"], "hidden": ["card-b/card-button", "shelf/card-button"],
                        "text": {"card-a/card-title": "かばん", "shelf/first/card-title": "棚", "shelf/card-title": "名なし", "tags/tag[1]": "い"}}},
            {"tap": "card-a/card-button"},
            {"expect": {"actions": [{"type": "custom", "name": "buy", "params": {"title": "かばん", "price": 1200}}]}},
            {"tap": "card-button"},
            {"expect": {"text": {"card-b/card-title": "くつ"}}},
            {"expect": {"visible": ["card-a/nope"]}},
            {"expect": {"visible": ["tags/tag"]}},
        ]},
        "expect": {"failures": [
            {"step": 3, "check": "step", "target": "card-button"},
            {"step": 4, "check": "text", "target": "card-b/card-title"},
            {"step": 5, "check": "visible", "target": "card-a/nope"},
            {"step": 6, "check": "visible", "target": "tags/tag"},
        ]},
    },
    {
        "name": "部品の使う側が項目（template）の中: 使う側の id/中の id の後ろに項目の番号。使う側に id が無ければ部品の中身のルートの id でつなぐ。id はコードポイントで比べる（NFD は別）",
        "screen": {"state": {"goods": ["かばん", "くつ"]},
                   "components": {
                       "card": {"args": {"title": ""}, "body": {"type": "column", "children": [
                           {"type": "text", "id": "\u304c", "props": {"text": "${args.title}"}}]}},
                       "badge": {"args": {"label": ""}, "body": {"type": "row", "id": "badge-root", "children": [
                           {"type": "text", "id": "label", "props": {"text": "${args.label}"}}]}}},
                   "body": {"type": "column", "children": [
                       {"type": "list", "props": {"items": "${state.goods}"},
                        "template": {"type": "@component/card", "id": "c", "args": {"title": "${item}"}}},
                       {"type": "@component/badge", "args": {"label": "新作"}}]}},
        "test": {"steps": [
            {"expect": {"visible": ["c[1]", "c/\u304c[1]", "badge-root/label"], "hidden": ["c/\u304c[2]"],
                        "text": {"c/\u304c[0]": "かばん", "c/\u304c[1]": "くつ", "badge-root/label": "新作"}}},
            {"expect": {"visible": ["c/\u304c"]}},
            {"expect": {"visible": ["c/\u304b\u3099[0]"]}},
        ]},
        "expect": {"failures": [
            {"step": 1, "check": "visible", "target": "c/\u304c"},
            {"step": 2, "check": "visible", "target": "c/\u304b\u3099[0]"},
        ]},
    },
    {
        "name": "swipe: swipeCards のいちばん上のカードを払う。番号を bind に書いてから、払ったカードの item・index で onSwipeLeft / onSwipeRight。残りが無い・向きが違う・swipeCards でないは手順の失敗。整数でない bind は invalidProp で 0 から",
        "screen": {"state": {"top": None, "liked": [], "cards": ["りんご", "🍌"]},
                   "body": {"type": "column", "children": [
                       {"type": "swipeCards", "id": "deck", "props": {"items": "${state.cards}", "bind": "top"},
                        "template": {"type": "text", "props": {"text": "${item}"}},
                        "onSwipeRight": [{"type": "setState", "path": "liked", "value": "${append(state.liked, item)}"}],
                        "onSwipeLeft": [{"type": "setState", "path": "skipped", "value": "${index}:${state.top}"}]},
                       {"type": "text", "id": "label", "props": {"text": "カード"}},
                       {"type": "button", "id": "broken", "props": {"title": "壊す"}, "onTap": [{"type": "setState", "path": "top", "value": "x"}]}]}},
        "test": {"steps": [
            {"swipe": {"id": "deck", "direction": "right"}},
            {"expect": {"state": {"top": 1, "liked": ["りんご"]}}},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"expect": {"state": {"top": 2, "skipped": "1:2"}}},
            {"swipe": {"id": "deck", "direction": "right"}},
            {"swipe": {"id": "deck", "direction": "up"}},
            {"swipe": {"id": "label", "direction": "left"}},
            {"tap": "broken"},
            {"swipe": {"id": "deck", "direction": "right"}},
            {"expect": {"state": {"top": 1, "liked": ["りんご", "りんご"]}, "issues": ["invalidProp"]}},
        ]},
        "expect": {"failures": [
            {"step": 4, "check": "step", "target": "deck"},
            {"step": 5, "check": "step", "target": ""},
            {"step": 6, "check": "step", "target": "label"},
        ]},
    },
    {
        "name": "swipe: bind の無い swipeCards は実行器の中で番号を持つ（項目の中の山は項目ごと）。イベントが無くても払える",
        "screen": {"state": {"groups": [["a", "b"], ["c"]], "got": []},
                   "body": {"type": "list", "props": {"items": "${state.groups}"},
                            "template": {"type": "swipeCards", "id": "deck", "props": {"items": "${item}"},
                                         "template": {"type": "text", "props": {"text": "${item}"}},
                                         "onSwipeLeft": [{"type": "setState", "path": "got", "value": "${append(state.got, item)}"}]}}},
        "test": {"steps": [
            {"swipe": {"id": "deck[0]", "direction": "left"}},
            {"swipe": {"id": "deck[1]", "direction": "left"}},
            {"swipe": {"id": "deck[0]", "direction": "right"}},
            {"swipe": {"id": "deck[1]", "direction": "left"}},
            {"expect": {"state": {"got": ["a", "c"]}}},
        ]},
        "expect": {"failures": [{"step": 3, "check": "step", "target": "deck[1]"}]},
    },
    {
        "name": "swipe の端: bind の値が小数・bool は invalidProp で 0、負・-0 は 0、枚数を超えれば残りが無い。読めない bind は報告して実行器の中の番号で払う。書けない bind はアクションを走らせない。items が配列でない・出ていない・disabled・番号を付けない項目の中の山は払えない。item は NFD・異体字セレクタのまま",
        "screen": {"state": {"top": 1.5, "s": "文字", "log": [], "cards": ["か\u3099", "❤️"], "groups": [["x"]]},
                   "body": {"type": "column", "children": [
                       {"type": "swipeCards", "id": "deck", "props": {"items": "${state.cards}", "bind": "top"},
                        "template": {"type": "text", "props": {"text": "${item}"}},
                        "onSwipeLeft": [{"type": "setState", "path": "log", "value": "${append(state.log, item)}"}]},
                       {"type": "swipeCards", "id": "unreadable", "props": {"items": "${state.cards}", "bind": "${5}"},
                        "template": {"type": "text", "props": {"text": "${item}"}},
                        "onSwipeLeft": [{"type": "setState", "path": "log", "value": "${append(state.log, index)}"}]},
                       {"type": "swipeCards", "id": "unwritable", "props": {"items": "${state.cards}", "bind": "s.top"},
                        "template": {"type": "text", "props": {"text": "${item}"}},
                        "onSwipeLeft": [{"type": "setState", "path": "log", "value": "${append(state.log, 'ng')}"}]},
                       {"type": "swipeCards", "id": "notArray", "props": {"items": "${state.s}"}, "template": {"type": "text", "props": {"text": "${item}"}}},
                       {"type": "swipeCards", "id": "hiddenDeck", "visible": "${false}", "props": {"items": "${state.cards}"}, "template": {"type": "text", "props": {"text": "${item}"}}},
                       {"type": "swipeCards", "id": "offDeck", "props": {"items": "${state.cards}", "disabled": True}, "template": {"type": "text", "props": {"text": "${item}"}}},
                       {"type": "list", "props": {"items": "${state.groups}"},
                        "template": {"type": "swipeCards", "id": "inner", "props": {"items": "${item}"}, "template": {"type": "text", "props": {"text": "${item}"}}}},
                       {"type": "button", "id": "set-bool", "props": {"title": "b"}, "onTap": [{"type": "setState", "path": "top", "value": True}]},
                       {"type": "button", "id": "set-neg", "props": {"title": "n"}, "onTap": [{"type": "setState", "path": "top", "value": -1}]},
                       {"type": "button", "id": "set-negzero", "props": {"title": "z"}, "onTap": [{"type": "setState", "path": "top", "value": "${0 * -1}"}]},
                       {"type": "button", "id": "set-over", "props": {"title": "o"}, "onTap": [{"type": "setState", "path": "top", "value": 3}]}]}},
        "test": {"steps": [
            {"swipe": {"id": "deck", "direction": "left"}},
            {"expect": {"state": {"top": 1, "log": ["か\u3099"]}, "issues": ["invalidProp"]}},
            {"tap": "set-bool"},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"tap": "set-neg"},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"tap": "set-negzero"},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"expect": {"state": {"top": 2, "log": ["か\u3099", "か\u3099", "か\u3099", "か\u3099", "❤️"]}, "issues": ["invalidProp", "invalidProp"]}},
            {"tap": "set-over"},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"swipe": {"id": "unreadable", "direction": "left"}},
            {"swipe": {"id": "unreadable", "direction": "left"}},
            {"swipe": {"id": "unwritable", "direction": "left"}},
            {"expect": {"state": {"top": 3, "s": "文字", "log": ["か\u3099", "か\u3099", "か\u3099", "か\u3099", "❤️", 0, 1]},
                        "issues": ["invalidProp", "invalidProp", "invalidProp", "invalidProp", "invalidProp"]}},
            {"swipe": {"id": "notArray", "direction": "left"}},
            {"swipe": {"id": "hiddenDeck", "direction": "left"}},
            {"swipe": {"id": "offDeck", "direction": "left"}},
            {"swipe": {"id": "inner", "direction": "left"}},
            {"swipe": {"id": "inner[0]", "direction": "right"}},
        ]},
        "expect": {"failures": [
            {"step": 11, "check": "step", "target": "deck"},
            {"step": 16, "check": "step", "target": "notArray"},
            {"step": 17, "check": "step", "target": "hiddenDeck"},
            {"step": 18, "check": "step", "target": "offDeck"},
            {"step": 19, "check": "step", "target": "inner"},
        ]},
    },
    {'name': 'menu: 項目を選ぶ（番号は読めない項目を飛ばして詰めた順）。項目の中のボタンは item で評価する。番号が無い・menu が無い・出ていない・番号が数でないは手順の失敗。menu を持つボタンは tap できない。disabled のボタン・button と icon '
             'でないノードの menu は開けない',
     'screen': {'state': {'n': 2, 'rows': ['a', 'b']},
                'body': {'type': 'column',
                         'children': [{'type': 'button',
                                       'id': 'more',
                                       'props': {'title': '…'},
                                       'menu': [{'label': '編集', 'onTap': [{'type': 'setState', 'path': 'last', 'value': 'edit'}]},
                                                {'label': '${state.n} 件を削除',
                                                 'role': 'destructive',
                                                 'onTap': [{'type': 'setState', 'path': 'last', 'value': 'delete'}]}]},
                                      {'type': 'button',
                                       'id': 'hidden-more',
                                       'visible': '${false}',
                                       'props': {'title': '…'},
                                       'menu': [{'label': 'x', 'onTap': [{'type': 'setState', 'path': 'last', 'value': 'hidden'}]}]},
                                      {'type': 'text', 'id': 'plain', 'props': {'text': 'x'}},
                                      {'type': 'list',
                                       'props': {'items': '${state.rows}'},
                                       'template': {'type': 'icon',
                                                    'id': 'row-more',
                                                    'props': {'name': 'more'},
                                                    'menu': [{'label': '${item}',
                                                              'onTap': [{'type': 'setState', 'path': 'picked', 'value': '${item}:${index}'}]}]}},
                                      {'type': 'button',
                                       'id': 'off-more',
                                       'props': {'title': '…', 'disabled': True},
                                       'menu': [{'label': 'x', 'onTap': [{'type': 'setState', 'path': 'last', 'value': 'off'}]}]}]}},
     'test': {'steps': [{'menu': {'id': 'more', 'item': 1}},
                        {'expect': {'state': {'last': 'delete'}}},
                        {'menu': {'id': 'more', 'item': 0}},
                        {'menu': {'id': 'more', 'item': 2}},
                        {'menu': {'id': 'plain', 'item': 0}},
                        {'menu': {'id': 'more', 'item': -1}},
                        {'menu': {'id': 'row-more[1]', 'item': 0}},
                        {'expect': {'state': {'last': 'edit', 'picked': 'b:1'}}},
                        {'tap': 'more'},
                        {'menu': {'id': 'hidden-more', 'item': 0}},
                        {'menu': {'id': 'more', 'item': 0.5}},
                        {'menu': {'id': 'off-more', 'item': 0}},
                        {'menu': {'id': 'more', 'item': '0'}},
                        {'menu': {'id': 'more', 'item': 2147483648}},
                        {'expect': {'state': {'last': 'edit'}}}]},
     'expect': {'failures': [{'step': 3, 'check': 'step', 'target': 'more'},
                             {'step': 4, 'check': 'step', 'target': 'plain'},
                             {'step': 5, 'check': 'step', 'target': ''},
                             {'step': 8, 'check': 'step', 'target': 'more'},
                             {'step': 9, 'check': 'step', 'target': 'hidden-more'},
                             {'step': 10, 'check': 'step', 'target': ''},
                             {'step': 11, 'check': 'step', 'target': 'off-more'},
                             {'step': 12, 'check': 'step', 'target': ''},
                             {'step': 13, 'check': 'step', 'target': ''}]}},
    {'name': 'swipeAction: 縦の list の行の swipeActions のボタンを押す（行の item・index で評価）。部品の行は使う側に書いたものだけ。横の list・行でないノード・番号が無い・side が違うは手順の失敗。list の axis は list '
             '自身のスコープで評価する（外の item で横になる入れ子の list は払えない）。disabled の行も払える',
     'screen': {'state': {'items': [{'id': 1, 'name': 'が'}, {'id': 2, 'name': '❤️'}],
                          'removed': [],
                          'groups': [{'dir': 'horizontal', 'xs': ['q']}, {'dir': 'vertical', 'xs': ['r']}]},
                'components': {'rowc': {'body': {'type': 'text',
                                                 'props': {'text': "${'行'}"}}}},
                'body': {'type': 'column',
                         'children': [{'type': 'list',
                                       'props': {'items': '${state.items}'},
                                       'template': {'type': 'column',
                                                    'id': 'row',
                                                    'children': [{'type': 'text', 'props': {'text': '${item.name}'}}],
                                                    'swipeActions': {'leading': [{'label': '既読',
                                                                                  'onTap': [{'type': 'setState',
                                                                                             'path': 'read',
                                                                                             'value': '${item.id}'}]}],
                                                                     'trailing': [{'label': '削除',
                                                                                   'role': 'destructive',
                                                                                   'onTap': [{'type': 'setState',
                                                                                              'path': 'removed',
                                                                                              'value': '${append(state.removed, item.name)}'}]},
                                                                                  {'label': '保留',
                                                                                   'onTap': [{'type': 'setState',
                                                                                              'path': 'held',
                                                                                              'value': '${index}'}]}]}}},
                                      {'type': 'list',
                                       'props': {'items': '${state.items}', 'axis': 'horizontal'},
                                       'template': {'type': 'text',
                                                    'id': 'h',
                                                    'props': {'text': '${item.name}'},
                                                    'swipeActions': {'trailing': [{'label': 'x',
                                                                                   'onTap': [{'type': 'setState', 'path': 'bad', 'value': True}]}]}}},
                                      {'type': 'text',
                                       'id': 'solo',
                                       'props': {'text': 'x'},
                                       'swipeActions': {'trailing': [{'label': 'x', 'onTap': [{'type': 'setState', 'path': 'bad', 'value': True}]}]}},
                                      {'type': 'list',
                                       'props': {'items': ['p']},
                                       'template': {'type': '@component/rowc',
                                                    'id': 'crow',
                                                    'swipeActions': {'trailing': [{'label': '${item}',
                                                                                   'onTap': [{'type': 'setState',
                                                                                              'path': 'comp',
                                                                                              'value': '${item}'}]}]}}},
                                      {'type': 'list',
                                       'props': {'items': '${state.groups}'},
                                       'template': {'type': 'list',
                                                    'props': {'items': '${item.xs}', 'axis': '${item.dir}'},
                                                    'template': {'type': 'button',
                                                                 'id': 'g',
                                                                 'props': {'title': '${item}', 'disabled': True},
                                                                 'swipeActions': {'trailing': [{'label': 'x',
                                                                                                'onTap': [{'type': 'setState',
                                                                                                           'path': 'g',
                                                                                                           'value': '${item}'}]}]}}}}]}},
     'test': {'steps': [{'swipeAction': {'id': 'row[1]', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'row[0]', 'side': 'trailing', 'item': 1}},
                        {'swipeAction': {'id': 'row[0]', 'side': 'leading', 'item': 0}},
                        {'expect': {'state': {'removed': ['❤️'], 'held': 0, 'read': 1}}},
                        {'swipeAction': {'id': 'row[0]', 'side': 'trailing', 'item': 2}},
                        {'swipeAction': {'id': 'h[0]', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'solo', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'crow[0]', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'crow[0]', 'side': 'leading', 'item': 0}},
                        {'swipeAction': {'id': 'row[0]', 'side': 'left', 'item': 0}},
                        {'swipeAction': {'id': 'g[0][0]', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'g[1][0]', 'side': 'trailing', 'item': 0}},
                        {'swipeAction': {'id': 'row[0]', 'side': 'trailing', 'item': -1}},
                        {'swipeAction': {'id': 'row[0]', 'item': 0}},
                        {'expect': {'state': {'comp': 'p', 'bad': None, 'g': 'r'}}}]},
     'expect': {'failures': [{'step': 4, 'check': 'step', 'target': 'row[0]'},
                             {'step': 5, 'check': 'step', 'target': 'h[0]'},
                             {'step': 6, 'check': 'step', 'target': 'solo'},
                             {'step': 8, 'check': 'step', 'target': 'crow[0]'},
                             {'step': 9, 'check': 'step', 'target': ''},
                             {'step': 10, 'check': 'step', 'target': 'g[0][0]'},
                             {'step': 12, 'check': 'step', 'target': ''},
                             {'step': 13, 'check': 'step', 'target': ''}]}},
    {
        "name": "出ていないノード・disabled のボタン・menu を持つボタンは押せない（手順の失敗）",
        "screen": {"body": {"type": "column", "children": [
            {"type": "button", "id": "hidden-button", "visible": "${false}", "props": {"title": "x"}, "onTap": [{"type": "toast", "message": "x"}]},
            {"type": "column", "visible": "${false}", "children": [
                {"type": "button", "id": "inner-button", "props": {"title": "x"}, "onTap": [{"type": "toast", "message": "x"}]}]},
            {"type": "button", "id": "off", "props": {"title": "x", "disabled": True}, "onTap": [{"type": "toast", "message": "x"}]},
            {"type": "button", "id": "more", "props": {"title": "…"}, "menu": [{"label": "削除", "onTap": [{"type": "toast", "message": "x"}]}]},
        ]}},
        "test": {"steps": [
            {"tap": "hidden-button"},
            {"tap": "inner-button"},
            {"tap": "off"},
            {"tap": "more"},
            {"expect": {"actions": [], "hidden": ["inner-button"], "text": {"inner-button": "x"}}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": "hidden-button"},
            {"step": 1, "check": "step", "target": "inner-button"},
            {"step": 2, "check": "step", "target": "off"},
            {"step": 3, "check": "step", "target": "more"},
        ]},
    },
    {
        "name": "描画で走らないイベントは起こさない（枠を押せない部品の onTap、改行する入力欄の onSubmit、bind の無い pager の onChange、拡大できる絵の onTap、横の list の onRefresh。手順の失敗）",
        "screen": {"state": {"memo": "", "page": 0, "hide": True, "zoom": True}, "body": {"type": "column", "children": [
            {"type": "scroll", "id": "area", "children": [], "onTap": HIT, "onRefresh": HIT, "onAppear": HIT},
            {"type": "row", "id": "row", "children": [], "onTap": HIT, "onSubmit": HIT},
            {"type": "textField", "id": "memo", "props": {"bind": "memo", "minRows": 2}, "onSubmit": HIT, "onBlur": HIT},
            {"type": "textField", "id": "grow", "props": {"bind": "memo", "maxRows": 4, "submitLabel": "other"}, "onSubmit": HIT},
            {"type": "textField", "id": "send", "props": {"bind": "memo", "maxRows": 4, "submitLabel": "send"}, "onSubmit": HIT},
            {"type": "textField", "id": "pass", "props": {"bind": "memo", "maxRows": 4, "secure": "${state.hide}"}, "onSubmit": HIT},
            {"type": "textField", "id": "one", "props": {"bind": "memo", "maxRows": 101}, "onSubmit": HIT},
            {"type": "pager", "id": "free", "children": [], "onChange": HIT},
            {"type": "pager", "id": "bound", "props": {"bind": "page"}, "children": [], "onChange": HIT},
            {"type": "image", "id": "photo", "props": {"url": "a.png", "zoomable": "${state.zoom}"}, "onTap": HIT, "onLongPress": HIT},
            {"type": "list", "id": "side", "props": {"items": [], "axis": "horizontal"}, "template": {"type": "spacer"}, "onRefresh": HIT, "onEndReached": HIT},
            {"type": "ratingStars", "id": "custom", "onTap": HIT, "onSubmit": HIT},
        ]}},
        "test": {"steps": [
            {"tap": "area"}, EV("area", "onRefresh"), EV("area", "onAppear"),
            {"tap": "row"}, EV("row", "onSubmit"),
            EV("memo", "onSubmit"), EV("memo", "onBlur"), EV("grow", "onSubmit"), EV("send", "onSubmit"), EV("pass", "onSubmit"), EV("one", "onSubmit"),
            EV("free", "onChange"), EV("bound", "onChange"),
            {"tap": "photo"}, EV("photo", "onLongPress"),
            EV("side", "onRefresh"), EV("side", "onEndReached"),
            {"tap": "custom"}, EV("custom", "onSubmit"),
            {"expect": {"actions": [{"type": "toast", "message": "x"}] * 11}},
        ]},
        "expect": {"failures": [{"step": i, "check": "step", "target": t} for i, t in
                                [(0, "area"), (4, "row"), (5, "memo"), (7, "grow"), (11, "free"), (13, "photo"), (14, "photo"), (15, "side")]]},
    },
    SILENT("描画で走らないイベントの境目：行数の上限・小数・型違い・大小の逆転、文字の \"true\"、submitLabel の null", [
        FIELD({"maxRows": 100}), FIELD({"maxRows": 2.5}, True), FIELD({"maxRows": "4"}, True), FIELD({"minRows": 5, "maxRows": 2}), FIELD({"maxRows": 1}, True),
        FIELD({"maxRows": 2, "secure": "true"}), FIELD({"maxRows": 2, "submitLabel": None}),
        ("onTap", {"type": "image", "props": {"url": "a.png", "zoomable": "true"}}, True)]),
    SILENT("描画で走らないイベントの境目：書く先（bind）の読めない部品は使えない・開かない。sortable の列の無い table", [
        ("onSubmit", {"type": "textField", "props": {}}, False), ("onBlur", {"type": "textField", "props": {"bind": 1}}, False),
        ("onChange", {"type": "textField", "props": {"bind": ""}}, False), ("onChange", {"type": "toggle", "props": {"bind": "a..b"}}, False),
        ("onChange", {"type": "slider", "props": {"bind": "a"}}, True), ("onChange", {"type": "pager", "props": {"bind": None}, "children": []}, False),
        ("onDismiss", {"type": "panel", "children": []}, False), ("onDismiss", {"type": "panel", "props": {"bind": "open"}, "children": []}, True),
        ("onChange", {"type": "panel", "props": {"bind": "open"}, "children": []}, True),
        TABLE([{"title": "x", "sortable": True}], None, False), TABLE([{"title": "x", "sortable": True}], "sort", True),
        TABLE(["x", {"title": "y", "sortable": "true"}], "sort", False)]),
    SILENT("描画で走らないイベント：並べ替えられない list の onReorder（reorder が無い・読めない、横、見出しで区切る）", REORDER),
    SILENT("描画で走らないイベント：部品が違うもの、横の scroll の onRefresh", [
        (e, {"type": t, "props": {"bind": "a"}, "children": []}, t == right)
        for e, right in [("onDismiss", "panel"), ("onLink", "text"), ("onLink", "markdown"), ("onLink", "html"), ("onPinTap", "map"), ("onRowTap", "table"),
                         ("onEndReached", "grid"), ("onStartReached", "list"), ("onBlur", "textField"), ("onLongPress", "column"),
                         ("onDisappear", "row"), ("onTap", "stack")]
        for t in ["row" if e == "onDisappear" else right] + (["video"] if e != "onDisappear" else [])
    ] + [("onRefresh", {"type": "scroll", "props": {"axis": "horizontal"}, "children": []}, False),
         ("onRefresh", {"type": "scroll", "children": []}, True), ("onTap", {"type": "row", "children": [{"type": "spacer"}]}, True)]),
    {
        "name": "項目（template）の中の id は番号を付けずには指せない。2 つある id は指せない",
        "screen": {"state": {"items": [1, 2]}, "body": {"type": "column", "children": [
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "text", "id": "row", "props": {"text": "${item}"}}},
            {"type": "text", "id": "twice", "props": {"text": "a"}},
            {"type": "text", "id": "twice", "props": {"text": "b"}},
        ]}},
        "test": {"steps": [
            {"tap": "row"},
            {"expect": {"visible": ["twice"], "text": {"row": "1"}}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": "row"},
            {"step": 1, "check": "visible", "target": "twice"},
            {"step": 1, "check": "text", "target": "row"},
        ]},
    },
    {
        "name": "項目の中のノードは id[番号] で指し、その項目の item・index で評価する。入れ子は外側から [i][j]",
        "screen": {"state": {"items": [{"name": "シャツ", "qty": 1, "tags": ["新着"]}, {"name": "❤️ニット", "qty": 2, "tags": ["セール", "残りわずか"]}]},
                   "body": {"type": "column", "children": [
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "row", "children": [
                {"type": "text", "id": "name", "props": {"text": "${item.name}（${index}）"}},
                {"type": "text", "id": "many", "visible": "${item.qty > 1}", "props": {"text": "${item.qty} 点"}},
                {"type": "button", "id": "plus", "props": {"title": "＋"},
                 "onTap": [{"type": "track", "name": "plus", "params": {"name": "${item.name}", "index": "${index}"}}]},
                {"type": "list", "props": {"items": "${item.tags}", "direction": "horizontal"},
                 "template": {"type": "text", "id": "tag", "props": {"text": "${index}:${item}"}}},
            ]}},
        ]}},
        "test": {"steps": [
            {"expect": {"text": {"name[0]": "シャツ（0）", "name[1]": "❤️ニット（1）", "many[1]": "2 点", "tag[1][1]": "1:残りわずか"},
                        "visible": ["many[1]", "tag[0][0]"], "hidden": ["many[0]", "name[2]", "tag[0][1]"]}},
            {"tap": "plus[1]"},
            {"expect": {"actions": [{"type": "track", "name": "plus", "params": {"name": "❤️ニット", "index": 1}}], "issues": []}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "項目の番号の誤り（無い項目・段の数の違い・項目の外のノードに番号）は失敗",
        "screen": {"state": {"items": ["a"]}, "body": {"type": "column", "children": [
            {"type": "text", "id": "title", "props": {"text": "t"}},
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "button", "id": "row", "props": {"title": "${item}"},
                                                                            "onTap": [{"type": "track", "name": "row"}]}},
        ]}},
        "test": {"steps": [
            {"tap": "row[1]"},
            {"tap": "row[0][0]"},
            {"tap": "title[0]"},
            {"expect": {"text": {"row[1]": "a", "row[0]": "a"}, "actions": []}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": "row[1]"},
            {"step": 1, "check": "step", "target": "row[0][0]"},
            {"step": 2, "check": "step", "target": "title[0]"},
            {"step": 3, "check": "text", "target": "row[1]"},
        ]},
    },
    {
        "name": "項目の番号の読み方の端: そのままの id が先、0 で始まる・空・数でない番号は読まない、Int に収まらない番号・配列でない items は項目が無い（出ていない）、grid・部品の中も番号で指す、id はコードポイントで比べる",
        "screen": {"state": {"items": ["a", "b"], "notArray": "x", "cells": [{"n": 1}]},
                   "components": {"chip": {"args": {"label": ""}, "body": {"type": "row", "children": [{"type": "text", "id": "chip-text", "props": {"text": "${args.label}"}}]}}},
                   "body": {"type": "column", "children": [
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "column", "children": [
                {"type": "text", "id": "row", "props": {"text": "${item}"}},
                {"type": "text", "id": "\u304c", "props": {"text": "${index}"}},
                {"type": "@component/chip", "id": "chip", "args": {"label": "${item}!"}}]}},
            {"type": "text", "id": "a[0]", "props": {"text": "そのまま"}},
            {"type": "text", "id": "x]", "props": {"text": "x"}},
            {"type": "list", "props": {"items": "${state.notArray}"}, "template": {"type": "button", "id": "na", "props": {"title": "${item}"},
                                                                               "onTap": [{"type": "track", "name": "na"}]}},
            {"type": "grid", "props": {"items": "${state.cells}", "columns": 2}, "template": {"type": "text", "id": "cell", "props": {"text": "${item.n}"}}},
        ]}},
        "test": {"steps": [
            {"expect": {"visible": ["row[1]", "a[0]", "x]", "cell[0]", "\u304c[1]", "chip[0]", "chip-text[1]"],
                        "hidden": ["row[2]", "row[2147483647]", "row[2147483648]", "row[99999999999999999999]", "na[0]"],
                        "text": {"a[0]": "そのまま", "cell[0]": "1", "\u304c[1]": "1", "chip-text[1]": "b!"}}},
            {"expect": {"visible": ["row[01]"]}},
            {"expect": {"visible": ["row[x][0]"]}},
            {"expect": {"visible": ["row[]"]}},
            {"expect": {"visible": ["\u304b\u3099[0]"]}},
            {"tap": "row[2147483648]"},
            {"tap": "na[0]"},
            {"expect": {"text": {"na[0]": None}, "actions": []}},
            {"expect": {"visible": ["y]"]}},
        ]},
        "expect": {"failures": [
            {"step": 1, "check": "visible", "target": "row[01]"},
            {"step": 2, "check": "visible", "target": "row[x][0]"},
            {"step": 3, "check": "visible", "target": "row[]"},
            {"step": 4, "check": "visible", "target": "\u304b\u3099[0]"},
            {"step": 5, "check": "step", "target": "row[2147483648]"},
            {"step": 6, "check": "step", "target": "na[0]"},
            {"step": 7, "check": "text", "target": "na[0]"},
            {"step": 8, "check": "visible", "target": "y]"},
        ]},
    },
    {
        "name": "bar: hidden の画面ではバーのボタン・検索欄は出ていない。本文とバーで同じ id は 2 つある",
        "screen": {"state": {"q": ""},
                   "navigation": {"bar": "hidden",
                                  "actions": [{"id": "save", "label": "保存", "onTap": [{"type": "track", "name": "save"}]},
                                              {"id": "dup", "label": "重なり", "onTap": [{"type": "track", "name": "dup"}]}],
                                  "search": {"bind": "q"}},
                   "body": {"type": "text", "id": "dup", "props": {"text": "本文"}}},
        "test": {"steps": [
            {"tap": "save"},
            {"input": {"id": "navigation.search", "value": "x"}},
            {"expect": {"hidden": ["save", "navigation.search"], "visible": ["dup"], "state": {"q": ""}, "actions": []}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": "save"},
            {"step": 1, "check": "step", "target": "navigation.search"},
            {"step": 2, "check": "visible", "target": "dup"},
        ]},
    },
    {
        "name": "expect.requests は前の確かめから後に取得へ渡した中身（評価した request）を部分一致で比べる。返事が尽きても渡した中身は残る",
        "screen": {"state": {"count": 0}, "body": {"type": "button", "id": "add", "props": {"title": "足す"}, "onTap": [
            {"type": "request", "request": {"endpoint": "cart.add", "params": {"qty": "${state.count + 1}", "note": "❤️ ${state.count}"}},
             "onSuccess": [{"type": "setState", "path": "count", "value": "${state.count + 1}"}]}]}},
        "test": {"given": {"fetch": [{"ok": {}}]}, "steps": [
            {"expect": {"requests": []}},
            {"tap": "add"},
            {"expect": {"requests": [{"endpoint": "cart.add", "params": {"qty": 1, "note": "❤️ 0"}}], "state": {"count": 1}}},
            {"tap": "add"},
            {"tap": "add"},
            {"expect": {"requests": [{"params": {"qty": 2}}, {"params": {"qty": 2}}], "state": {"count": 1}}},
            {"expect": {"requests": [{"endpoint": "cart.add"}]}},
            {"tap": "add"},
            {"expect": {"requests": [{"endpoint": "cart.remove"}]}},
        ]},
        "expect": {"failures": [
            {"step": 6, "check": "requests", "target": ""},
            {"step": 8, "check": "requests", "target": ""},
        ]},
    },
    {
        "name": "expect.enabled・disabled は評価した props.disabled が true かを見る（出ていないノード・項目の中も、バーは disabled を持たない）",
        "screen": {"state": {"count": 0, "items": [{"soldOut": True}, {"soldOut": False}]},
                   "navigation": {"actions": [{"id": "save", "label": "保存", "onTap": []}]},
                   "body": {"type": "column", "children": [
            {"type": "button", "id": "order", "props": {"title": "注文", "disabled": "${state.count == 0}"}},
            {"type": "button", "id": "plus", "props": {"title": "＋"}, "onTap": [{"type": "setState", "path": "count", "value": "${state.count + 1}"}]},
            {"type": "button", "id": "hidden-off", "visible": False, "props": {"title": "x", "disabled": True}},
            {"type": "button", "id": "truthy", "props": {"title": "x", "disabled": "${'yes'}"}},
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "button", "id": "row", "props": {"title": "買う", "disabled": "${item.soldOut}"}}},
        ]}},
        "test": {"steps": [
            {"expect": {"disabled": ["order", "hidden-off", "row[0]"], "enabled": ["plus", "truthy", "row[1]", "save"]}},
            {"tap": "plus"},
            {"expect": {"enabled": ["order"], "disabled": ["plus", "save", "row[1]", "row[2]"]}},
            {"expect": {"enabled": "order"}},
        ]},
        "expect": {"failures": [
            {"step": 2, "check": "disabled", "target": "plus"},
            {"step": 2, "check": "disabled", "target": "save"},
            {"step": 2, "check": "disabled", "target": "row[1]"},
            {"step": 2, "check": "disabled", "target": "row[2]"},
            {"step": 3, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "ナビゲーションのバーのボタンは id で、検索欄は navigation.search で指す（いつも出ていて押せる）",
        "screen": {"state": {"q": "", "n": 0},
                   "navigation": {"title": "さがす",
                                  "actions": [{"id": "save", "label": "保存 ${state.n}", "onTap": [{"type": "track", "name": "save"}]}],
                                  "search": {"bind": "q", "onChange": [{"type": "setState", "path": "n", "value": "${length(state.q)}"}],
                                             "onSubmit": [{"type": "track", "name": "search", "params": {"q": "${state.q}"}}],
                                             "onCancel": [{"type": "setState", "path": "q", "value": ""}]}},
                   "body": {"type": "text", "id": "t", "props": {"text": "${state.q}"}}},
        "test": {"steps": [
            {"expect": {"visible": ["save", "navigation.search"], "text": {"save": "保存 0", "navigation.search": ""}}},
            {"input": {"id": "navigation.search", "value": "ねこ🐈"}},
            {"event": {"id": "navigation.search", "name": "onSubmit"}},
            {"tap": "save"},
            {"expect": {"state": {"q": "ねこ🐈", "n": 3}, "text": {"save": "保存 3", "navigation.search": "ねこ🐈", "t": "ねこ🐈"},
                        "actions": [{"type": "track", "name": "search", "params": {"q": "ねこ🐈"}}, {"type": "track", "name": "save"}]}},
            {"event": {"id": "navigation.search", "name": "onCancel"}},
            {"input": {"id": "save", "value": "x"}},
            {"expect": {"state": {"q": ""}, "hidden": ["save"]}},
        ]},
        "expect": {"failures": [
            {"step": 6, "check": "step", "target": "save"},
            {"step": 7, "check": "hidden", "target": "save"},
        ]},
    },
    {
        "name": "ナビゲーションのバーのボタンは id で、左（leadingActions）も指す。左右で重なった id は右（actions）のもの",
        "screen": {"state": {"n": 0},
                   "navigation": {"actions": [{"id": "dup", "label": "右", "onTap": [{"type": "track", "name": "right"}]}],
                                  "leadingActions": [{"id": "menu", "label": "メニュー ${state.n}", "onTap": [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]},
                                                     {"id": "dup", "label": "左", "onTap": [{"type": "track", "name": "left"}]}]},
                   "body": {"type": "text", "id": "t", "props": {"text": "${state.n}"}}},
        "test": {"steps": [
            {"tap": "menu"},
            {"tap": "dup"},
            {"expect": {"visible": ["menu", "dup"], "enabled": ["menu"], "text": {"menu": "メニュー 1", "dup": "右", "t": "1"},
                        "actions": [{"type": "track", "name": "right"}]}},
            {"tap": "left"},
        ]},
        "expect": {"failures": [
            {"step": 3, "check": "step", "target": "left"},
        ]},
    },
    {
        "name": "given.state の入れ子の null は置き換える。expect.state の無いキーは null と比べる",
        "screen": {"state": {"a": {"x": 1}, "b": {"y": 2}}, "body": {"type": "text", "id": "t", "props": {"text": "a=${state.a == null}"}}},
        "test": {"given": {"state": {"a": None, "b": {"y": None}}}, "steps": [
            {"expect": {"state": {"a": None, "b": {"y": None}, "missing": None}, "text": {"t": "a=true"}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "書き方の誤り（知らない expect のキー・2 つのキーの手順・given の型）は失敗",
        "screen": {"body": {"type": "text", "id": "t", "props": {"text": "x"}}},
        "test": {"steps": [
            {"expect": {"txt": {"t": "x"}}},
            {"tap": "t", "expect": {}},
            {"expect": {"visible": "t"}},
        ]},
        "expect": {"failures": [
            {"step": 0, "check": "step", "target": ""},
            {"step": 1, "check": "step", "target": ""},
            {"step": 2, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "given が読めなければ手順を走らせない（手順 -1）",
        "screen": {"body": {"type": "text", "id": "t", "props": {"text": "x"}}},
        "test": {"given": {"state": [1], "stat": {}}, "steps": [{"expect": {"text": {"t": "y"}}}]},
        "expect": {"failures": [
            {"step": -1, "check": "step", "target": ""},
            {"step": -1, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "event と env の手順。画面の data は読み込む前（idle）から始まる",
        "screen": {"data": {"feed": {"request": {"path": "/feed"}}},
                   "body": {"type": "column", "children": [
                       {"type": "text", "id": "status", "props": {"text": "${data.feed.status}"}},
                       {"type": "text", "id": "hello", "props": {"text": "${env.locale == 'ja' ? 'こんにちは' : 'hello'}"},
                        "onLongPress": [{"type": "track", "name": "long"}]}]}},
        "test": {"steps": [
            {"expect": {"text": {"status": "idle", "hello": "hello"}}},
            {"env": {"locale": "ja"}},
            {"event": {"id": "hello", "name": "onLongPress"}},
            {"expect": {"text": {"hello": "こんにちは"}, "actions": [{"type": "track", "name": "long"}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "request は given.fetch の返事を順に返す（成功・失敗）",
        "screen": {"state": {"log": []}, "body": {"type": "button", "id": "load", "props": {"title": "読む"}, "onTap": [
            {"type": "request", "request": {"path": "/x"},
             "onSuccess": [{"type": "setState", "path": "log", "value": "${append(state.log, result.n)}"}],
             "onFailure": [{"type": "setState", "path": "log", "value": "${append(state.log, result.error.message)}"}]}]}},
        "test": {"given": {"fetch": [{"ok": {"n": 1}}, {"fail": "offline"}]}, "steps": [
            {"tap": "load"}, {"tap": "load"},
            {"expect": {"state": {"log": [1, "offline"]}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "alert はアプリが受けなければ actionNotHandled、given.actions で受けられる",
        "screen": {"body": {"type": "column", "children": [
            {"type": "button", "id": "a", "props": {"title": "a"}, "onTap": [{"type": "alert", "title": "確認", "buttons": [{"label": "OK"}]}]}]}},
        "test": {"steps": [
            {"tap": "a"},
            {"expect": {"actions": [{"type": "alert", "title": "確認"}], "issues": ["actionNotHandled"]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "given.actions の返事を配列で書くと、同じキーのアクションが来るたびに順に使う（確認の窓で送る → 失敗の窓を閉じる）",
        "screen": {"state": {"log": []}, "body": {"type": "button", "id": "send", "props": {"title": "送る"}, "onTap": [
            {"type": "alert", "title": "送りますか？", "buttons": [
                {"label": "やめる", "role": "cancel"},
                {"label": "送る", "onTap": [{"type": "request", "request": {"path": "/send"},
                    "onFailure": [{"type": "alert", "title": "送れませんでした", "buttons": [
                        {"label": "閉じる", "onTap": [{"type": "setState", "path": "log", "value": "${append(state.log, 'closed')}"}]}]}]}]}]}]}},
        "test": {"given": {"actions": {"alert": [{"handled": 1}, {"handled": 0}]}, "fetch": [{"fail": "offline"}]}, "steps": [
            {"tap": "send"},
            {"expect": {"state": {"log": ["closed"]}, "issues": [],
                        "actions": [{"type": "alert", "title": "送りますか？"}, {"type": "alert", "title": "送れませんでした"}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "配列の返事が尽きたら、書かなかったときと同じ（custom は handled: null の成功、alert は actionNotHandled）",
        "screen": {"state": {"log": []}, "body": {"type": "column", "children": [
            {"type": "button", "id": "save", "props": {"title": "保存"}, "onTap": [{"type": "custom", "name": "save",
                "onSuccess": [{"type": "setState", "path": "log", "value": "${append(state.log, 'ok')}"}],
                "onFailure": [{"type": "setState", "path": "log", "value": "${append(state.log, 'ng')}"}]}]},
            {"type": "button", "id": "ask", "props": {"title": "聞く"}, "onTap": [{"type": "alert", "title": "確認", "buttons": [{"label": "OK"}]}]}]}},
        "test": {"given": {"actions": {"custom:save": [{"failed": "busy"}], "alert": []}}, "steps": [
            {"tap": "save"}, {"tap": "save"},
            {"expect": {"state": {"log": ["ng", "ok"]}}},
            {"tap": "ask"},
            {"expect": {"issues": ["actionNotHandled"]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "id と state のキーはコードポイントで比べる（NFC の「が」と NFD の「か + U+3099」は別の id）。given.state は正規等価なキーに重ねる",
        "screen": {"state": {"\u304c": {"x": 1, "y": 2}}, "body": {"type": "column", "children": [
            {"type": "button", "id": "\u304c", "props": {"title": "NFC"}, "onTap": [{"type": "track", "name": "nfc"}]},
            {"type": "button", "id": "\u304b\u3099", "props": {"title": "NFD"}, "onTap": [{"type": "track", "name": "nfd"}]}]}},
        "test": {"given": {"state": {"\u304b\u3099": {"x": 9}}}, "steps": [
            {"tap": "\u304b\u3099"},
            {"expect": {"actions": [{"type": "track", "name": "nfd"}], "text": {"\u304b\u3099": "NFD"},
                        "state": {"\u304c": {"x": 9, "y": 2}}}},
            {"tap": "\u304c"},
            {"expect": {"actions": [{"type": "track", "name": "nfc"}], "visible": ["\u304c", "\u304b\u3099"]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "text は描くときと同じく、数値・bool を埋め込みの文字にして比べる（数値のままでは比べない）。配列・null はそのまま",
        "screen": {"state": {"n": 1, "f": 0.5, "b": True, "a": [1], "z": -0.0, "one": 1.0, "big": 1e21}, "body": {"type": "column", "children": [
            {"type": "text", "id": "z", "props": {"text": "${state.z}"}},
            {"type": "text", "id": "one", "props": {"text": "${state.one}"}},
            {"type": "text", "id": "big", "props": {"text": "${state.big}"}},
            {"type": "text", "id": "n", "props": {"text": "${state.n}"}},
            {"type": "text", "id": "f", "props": {"text": "${state.f}"}},
            {"type": "toggle", "id": "b", "props": {"label": "${state.b}", "bind": "b"}},
            {"type": "text", "id": "a", "props": {"text": "${state.a}"}},
            {"type": "text", "id": "none", "props": {"text": "${state.missing}"}}]}},
        "test": {"steps": [
            {"expect": {"text": {"n": "1", "f": "0.5", "b": "true", "a": [1], "none": None, "z": "0", "one": "1", "big": "1e+21"}}},
            {"expect": {"text": {"n": 1}}},
        ]},
        "expect": {"failures": [{"step": 1, "check": "text", "target": "n"}]},
    },
    {
        "name": "props は評価した props の部分一致（値は評価したまま、入れ子のオブジェクトも部分一致、無いキーは null）。項目の中・出ていないノードも評価する",
        "screen": {"state": {"items": [{"p": 45}, {"p": -300}], "off": False}, "body": {"type": "column", "children": [
            {"type": "list", "props": {"items": "${state.items}"}, "template": {"type": "text", "id": "pt", "props": {
                "text": "${item.p}", "color": "${item.p >= 0 ? '#2F7A52' : '#C8302B'}", "font": {"size": 15, "weight": "${item.p >= 0 ? 'bold' : 'regular'}"}}}},
            {"type": "text", "id": "hid", "visible": "${state.off}", "props": {"text": "x", "maxLines": "${1 + 1}"}}]}},
        "test": {"steps": [
            {"expect": {"props": {"pt[0]": {"color": "#2F7A52", "font": {"weight": "bold"}}, "pt[1]": {"color": "#C8302B", "font": {"size": 15}}, "hid": {"maxLines": 2, "lineHeight": None}}}},
            {"expect": {"props": {"pt[1]": {"color": "#2F7A52", "font": {"weight": "bold"}}, "hid": {"maxLines": "2"}, "pt[2]": {"color": "#2F7A52"}}}},
            {"expect": {"props": {"pt[0]": "#2F7A52"}}},
            {"expect": {"props": ["pt[0]"]}},
        ]},
        "expect": {"failures": [
            {"step": 1, "check": "props", "target": "hid.maxLines"},
            {"step": 1, "check": "props", "target": "pt[1].color"},
            {"step": 1, "check": "props", "target": "pt[1].font.weight"},
            {"step": 1, "check": "props", "target": "pt[2]"},
            {"step": 2, "check": "step", "target": ""},
            {"step": 3, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "reload・loadMore は取得をせず、actions に {type, source} で記録する。given.actions の同じ type の返事を返す（書かなければ成功）",
        "screen": {"state": {"after": False}, "data": {"items": {"request": {"endpoint": "items"}}}, "body": {"type": "column", "children": [
            {"type": "button", "id": "retry", "props": {"title": "もう一度"}, "onTap": [{"type": "reload", "source": "items"}]},
            {"type": "button", "id": "more", "props": {"title": "もっと"}, "onTap": [{"type": "loadMore", "source": "items"}, {"type": "setState", "path": "after", "value": True}]}]}},
        "test": {"given": {"actions": {"loadMore": {"failed": "続きが無い"}}}, "steps": [
            {"tap": "retry"},
            {"expect": {"actions": [{"type": "reload", "source": "items"}], "issues": [], "requests": []}},
            {"tap": "more"},
            {"expect": {"actions": [{"type": "loadMore", "source": "items"}], "state": {"after": False}}},
            {"tap": "retry"},
            {"expect": {"actions": []}},
        ]},
        "expect": {"failures": [{"step": 5, "check": "actions", "target": ""}]},
    },
    {
        "name": "visible・hidden と押せるかは、async のスロットを data.<source> で選んだものだけ、list の empty を項目が無いときだけ出ているとみなす（描画と同じ）",
        "screen": {"data": {"feed": {"request": {"endpoint": "feed"}}}, "body": {"type": "async", "id": "box", "source": "feed",
            "content": {"type": "list", "id": "items", "props": {"items": "${data.feed.value}"},
                "template": {"type": "text", "id": "row", "props": {"text": "${item}"}},
                "empty": {"type": "text", "id": "none", "props": {"text": "まだ無い"}}},
            "loading": {"type": "progress", "id": "spinner"},
            "error": {"type": "button", "id": "retry", "props": {"title": "もう一度"}, "onTap": [{"type": "track", "name": "retry"}]}}},
        "test": {"steps": [
            {"expect": {"visible": ["box", "spinner"], "hidden": ["items", "none", "retry"]}},
            {"tap": "retry"},
            {"data": {"feed": {"status": "error", "value": None, "error": {"message": "x"}}}},
            {"expect": {"visible": ["retry"], "hidden": ["spinner", "items"]}},
            {"tap": "retry"},
            {"expect": {"actions": [{"type": "track", "name": "retry"}]}},
            {"data": {"feed": {"status": "success", "value": []}}},
            {"expect": {"visible": ["items", "none"], "hidden": ["spinner", "retry", "row[0]"]}},
            {"data": {"feed": {"status": "loading", "value": ["a"]}}},
            {"expect": {"visible": ["items", "row[0]"], "hidden": ["none", "spinner"], "text": {"row[0]": "a"}}},
            {"expect": {"visible": ["spinner"]}},
        ]},
        "expect": {"failures": [{"step": 1, "check": "step", "target": "retry"}, {"step": 10, "check": "visible", "target": "spinner"}]},
    },
    {
        "name": "swipeCards の empty は、項目が無いときと bind の番号が項目の数に届いたとき出ている。pager の empty も項目が無いときだけ",
        "screen": {"state": {"top": 0, "pages": ["p"]}, "body": {"type": "column", "children": [
            {"type": "swipeCards", "id": "deck", "props": {"items": ["a"], "bind": "top"},
                "template": {"type": "text", "props": {"text": "${item}"}},
                "empty": {"type": "button", "id": "again", "props": {"title": "最初から"}, "onTap": [{"type": "setState", "path": "top", "value": 0}]}},
            {"type": "pager", "id": "pages", "props": {"items": "${state.pages}"},
                "template": {"type": "text", "props": {"text": "${item}"}},
                "empty": {"type": "text", "id": "no-pages", "props": {"text": "無し"}}}]}},
        "test": {"steps": [
            {"expect": {"hidden": ["again", "no-pages"]}},
            {"swipe": {"id": "deck", "direction": "left"}},
            {"expect": {"visible": ["again"], "state": {"top": 1}}},
            {"tap": "again"},
            {"expect": {"hidden": ["again"], "state": {"top": 0}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "panel の中身は bind が true の間だけ出ていて押せる（閉じている・null・bool でないときは出ていない）",
        "screen": {"state": {"open": None}, "body": {"type": "column", "children": [
            {"type": "button", "id": "menu", "props": {"title": "メニュー"}, "onTap": [{"type": "setState", "path": "open", "value": True}]},
            {"type": "panel", "id": "drawer", "props": {"bind": "open", "edge": "start"}, "children": [
                {"type": "button", "id": "close", "props": {"title": "閉じる"}, "onTap": [{"type": "setState", "path": "open", "value": False}]}]}]}},
        "test": {"steps": [
            {"expect": {"visible": ["drawer"], "hidden": ["close"]}},
            {"tap": "close"},
            {"tap": "menu"},
            {"expect": {"visible": ["close"]}},
            {"tap": "close"},
            {"expect": {"hidden": ["close"], "state": {"open": False}}},
        ]},
        "expect": {"failures": [{"step": 1, "check": "step", "target": "close"}]},
    },
    # 100 個が、描いて比べるテストの窓（幅 900）に入る文字の大きさにする。
    {
        "name": "row の template の項目は 100 個まで出る（101 個目は描かないので出ていない）",
        "screen": {"state": {"xs": list(range(101))}, "body": {"type": "row", "props": {"items": "${state.xs}"},
                   "template": {"type": "text", "id": "t", "props": {"text": "${item}", "fontSize": 5}, "onTap": [{"type": "setState", "path": "last", "value": "${index}"}]}}},
        "test": {"steps": [
            {"expect": {"visible": ["t[0]", "t[98]", "t[99]"], "hidden": ["t[100]"], "text": {"t[99]": "99"}}},
            {"tap": "t[99]"},
            {"expect": {"state": {"last": 99}, "visible": ["t[100]"]}},
        ]},
        "expect": {"failures": [{"step": 2, "check": "visible", "target": "t[100]"}]},
    },
]
cases.extend(extra)

# 読めない props を渡して描画の側の決まりを確かめる事例。スキーマが断る場所を issues に書く（check_samples.py が見る）。題の始まり → 場所。
# 行を指で並べ替える手順（schema-v1 14.1 節の reorder。描画と同じ判定 SduiListReorder を通す）
ROW = {"type": "text", "props": {"text": "${item}"}}
LOG = [{"type": "setState", "path": "log", "value": "${append(append(state.log, item), index)}"}]


def rows(id, **extra):
    props = {"items": "${state.rows}", "reorder": {"bind": "rows"}, **extra}
    return {"type": "list", "id": id, "props": props, "template": ROW, "onReorder": LOG}


cases += [
    {
        "name": "reorder: 縦の list の行を動かした配列を bind に 1 回書いてから、動かした項目の item・新しい番号の index で onReorder。元の場所なら何もしない。番号が無い・型が違うは手順の失敗",
        "screen": {"state": {"rows": ["りんご", "か\u3099", "❤️", "🍌"], "log": []},
                   "body": {"type": "column", "children": [
                       rows("rows"),
                       {"type": "list", "id": "quiet", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": ROW}]}},
        "test": {"steps": [
            {"reorder": {"id": "rows", "from": 0, "to": 2}},
            {"expect": {"state": {"rows": ["か\u3099", "❤️", "りんご", "🍌"], "log": ["りんご", 2]}}},
            {"reorder": {"id": "rows", "from": 3, "to": 0}},
            {"expect": {"state": {"rows": ["🍌", "か\u3099", "❤️", "りんご"], "log": ["りんご", 2, "🍌", 0]}}},
            {"reorder": {"id": "rows", "from": 1, "to": 1}},
            {"reorder": {"id": "quiet", "from": 2, "to": 3}},
            {"expect": {"state": {"rows": ["🍌", "か\u3099", "りんご", "❤️"], "log": ["りんご", 2, "🍌", 0]}, "issues": []}},
            {"reorder": {"id": "rows", "from": 0, "to": 4}},
            {"reorder": {"id": "rows", "from": 4, "to": 4}},
            {"reorder": {"id": "rows", "from": -1, "to": 0}},
            {"reorder": {"id": "rows", "from": 0, "to": 1.5}},
            {"reorder": {"id": "rows", "from": 0}},
            {"reorder": "rows"},
        ]},
        "expect": {"failures": [
            {"step": 7, "check": "step", "target": "rows"},
            {"step": 8, "check": "step", "target": "rows"},
            {"step": 9, "check": "step", "target": ""},
            {"step": 10, "check": "step", "target": ""},
            {"step": 11, "check": "step", "target": ""},
            {"step": 12, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "reorder: 並べ替えられない list は手順の失敗（reorder が無い・横・見出しで区切る・items が bind と別の並び・disabled・出ていない・list でない）",
        "screen": {"state": {"rows": ["a", "b"], "log": []},
                   "body": {"type": "column", "children": [
                       {"type": "list", "id": "plain", "props": {"items": "${state.rows}"}, "template": ROW},
                       rows("side", axis="horizontal"),
                       rows("grouped", section="kind"),
                       rows("filtered", items="${append(state.rows, 'z')}"),
                       rows("off", disabled=True),
                       {**rows("hidden"), "visible": False},
                       {"type": "grid", "id": "grid", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": ROW}]}},
        "test": {"steps": [*({"reorder": {"id": id, "from": 0, "to": 1}} for id in ("plain", "side", "grouped", "filtered", "off", "hidden", "grid")),
                           {"expect": {"state": {"rows": ["a", "b"], "log": []}, "issues": []}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": id} for i, id in enumerate(("plain", "side", "grouped", "filtered", "off", "hidden", "grid"))]},
    },
    {
        "name": "reorder: 項目の中の list は項目の番号で指す。onReorder の item・index は動かした行のもの（外の項目を隠す）",
        "screen": {"state": {"groups": [["a"], ["b", "c"]], "rows": ["x", "y", "z"], "log": []},
                   "body": {"type": "list", "props": {"items": "${state.groups}"}, "template": {"type": "column", "children": [
                       rows("inner"),
                       {"type": "text", "id": "outer", "props": {"text": "${index}"}}]}}},
        "test": {"steps": [
            {"reorder": {"id": "inner[1]", "from": 2, "to": 1}},
            {"expect": {"state": {"rows": ["x", "z", "y"], "log": ["z", 1]}, "text": {"outer[1]": "1"}}},
            {"reorder": {"id": "inner", "from": 0, "to": 1}},
        ]},
        "expect": {"failures": [{"step": 2, "check": "step", "target": "inner"}]},
    },
    {
        "name": "reorder: 比べは厳密（正規等価の綴り・-0 と 0 が違えば手順の失敗）。読めない section・axis は無いのと同じ、読めない bind・reorder は並べ替えられない。配列の中の bind にも書く",
        "screen": {"state": {"rows": ["a", "b"], "nfd": ["か\u3099", "x"], "zero": [-0.0, 1], "groups": [["p", "q"]], "log": []},
                   "body": {"type": "column", "children": [
                       {**rows("spelling", items=["が", "x"], reorder={"bind": "nfd"})},
                       {**rows("zero", items=[0, 1], reorder={"bind": "zero"})},
                       rows("deep", section=".".join(["a"] * 600)),
                       rows("noBind", reorder={"bind": 3}),
                       rows("badBind", reorder={"bind": "rows."}),
                       rows("notObject", reorder="rows"),
                       rows("emptySection", section=""),
                       rows("badSection", section="a..b"),
                       rows("numberSection", section=3),
                       rows("badAxis", axis="diagonal"),
                       {**rows("nested", items="${state.groups[0]}", reorder={"bind": "groups.0"})}]}},
        "test": {"steps": [*({"reorder": {"id": id, "from": 0, "to": 1}} for id in (
            "spelling", "zero", "deep", "noBind", "badBind", "notObject", "emptySection", "badSection", "numberSection", "badAxis", "nested")),
            {"expect": {"state": {"rows": ["a", "b"], "groups": [["q", "p"]], "log": ["a", 1, "b", 1, "a", 1, "b", 1, "p", 1]}, "issues": []}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": id} for i, id in enumerate(("spelling", "zero", "deep", "noBind", "badBind", "notObject"))]},
    },
]

OFF_SCHEMA = {
    "picker に入らない値": ["props.options.3.value@0", "props.options.4@0"],
    "描画で走らないイベントは起こさない": ["props.submitLabel@3", "props.maxRows@6", "template@7", "template@8"],
    "描画で走らないイベントの境目：行数": ["props.maxRows@1", "props.maxRows@2", "props.secure@5", "props.zoomable@7"],
    "描画で走らないイベントの境目：書く先": ["props.bind@0", "props.bind@1", "props.bind@2", "props.bind@3", "template@5", "props@6", "props.bind@9", "props.columns.1.sortable@11"],
    "描画で走らないイベント：並べ替えられない": ["props.reorder@2", "props.reorder@3", "props.reorder@4", "props.section@7"],
    "描画で走らないイベント：部品が違うもの": [*(f"props.url@{i}" for i in (1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 22)), "props.columns@10", "template@12", "template@14"],
    "reorder: 比べは厳密": ["props.reorder.bind@3", "props.reorder.bind@4", "props.reorder@5", "props.section@6", "props.section@7", "props.section@8", "props.axis@9"],
}
for prefix, places in OFF_SCHEMA.items():
    [case] = [c for c in cases if c["name"].startswith(prefix)]
    case["issues"] = [f"{'invalidNode' if place == 'template' else 'invalidProp'}@body.children.{n}.{place}" for place, n in (x.split("@") for x in places)]

doc = {
    "description": "画面ドキュメントのユニットテスト（docs/spec/screen-tests.md）の実行器の表。screen を読み、test を実行し、失敗を {step, check, target} で比べる（message は比べない）。issues は、わざと読めない props を渡す事例で、スキーマが断る場所（実行器は読まない）。生成は schema/tools/gen_screen_tests.py",
    "cases": cases,
}
json.dump(doc, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("written", len(cases))
