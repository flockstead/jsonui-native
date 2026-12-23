"""ノードに書いたデータソースの見える範囲のテスト表（schema/samples/datascope/scope.json）を作る。

期待値は仕様（docs/spec/schema-v1.md の 11 節）から決めて手で書いている。published の形を毎回書かずに済むよう、
スクリプトにしている。

    python3 schema/tools/gen_data_scope.py schema/samples/datascope/scope.json
"""
import json
import sys

NFC = "が"          # が
NFD = "が"    # か + 濁点


def pub(value, status="success"):
    return {"status": status, "value": value, "error": None}


cases = []
cases.append({
    "name": "no layers: data is the screen's",
    "screen": {"user": pub("たろう")},
    "layers": [],
    "expressions": [{"expr": "${data.user.value}", "expected": "たろう"}],
    "lookups": [{"name": "user", "owner": None, "path": ["data", "user"]}],
    "dataKeys": ["user"],
})
cases.append({
    "name": "a node's data is visible inside; outer names stay visible",
    "screen": {"user": pub("たろう")},
    "layers": [{"owner": "root.children.0", "names": ["cart"], "values": {"cart": pub({"count": 3})}}],
    "expressions": [
        {"expr": "${data.cart.value.count}", "expected": 3},
        {"expr": "${data.user.value}", "expected": "たろう"},
    ],
    "lookups": [
        {"name": "cart", "owner": "root.children.0", "path": ["nodeData", "root.children.0", "cart"]},
        {"name": "user", "owner": None, "path": ["data", "user"]},
    ],
    "dataKeys": ["cart", "user"],
})
cases.append({
    "name": "the inner name wins over the outer one",
    "screen": {"items": pub(["画面"])},
    "layers": [
        {"owner": "a", "names": ["items"], "values": {"items": pub(["ブロック🧱"])}},
    ],
    "expressions": [{"expr": "${data.items.value[0]}", "expected": "ブロック🧱"}],
    "lookups": [{"name": "items", "owner": "a", "path": ["nodeData", "a", "items"]}],
    "dataKeys": ["items"],
})
cases.append({
    "name": "a declared inner name hides the outer one even before it is loaded",
    "screen": {"items": pub(["画面"])},
    "layers": [{"owner": "a", "names": ["items"], "values": {}}],
    "expressions": [
        {"expr": "${data.items}", "expected": None},
        {"expr": "${data.items.value}", "expected": None},
    ],
    "lookups": [{"name": "items", "owner": "a", "path": ["nodeData", "a", "items"]}],
    "dataKeys": ["items"],
})
cases.append({
    "name": "three layers: each name resolves to the innermost declaration",
    "screen": {"x": pub("s"), "y": pub("s"), "z": pub("s")},
    "layers": [
        {"owner": "outer", "names": ["x", "y"], "values": {"x": pub("o"), "y": pub("o")}},
        {"owner": "inner", "names": ["x"], "values": {"x": pub("i")}},
    ],
    "expressions": [
        {"expr": "${data.x.value}", "expected": "i"},
        {"expr": "${data.y.value}", "expected": "o"},
        {"expr": "${data.z.value}", "expected": "s"},
    ],
    "lookups": [
        {"name": "x", "owner": "inner", "path": ["nodeData", "inner", "x"]},
        {"name": "y", "owner": "outer", "path": ["nodeData", "outer", "y"]},
        {"name": "z", "owner": None, "path": ["data", "z"]},
    ],
    "dataKeys": ["x", "y", "z"],
})
cases.append({
    "name": "an unknown name is looked up in the screen's data",
    "screen": {},
    "layers": [{"owner": "a", "names": ["cart"], "values": {"cart": pub(1)}}],
    "expressions": [{"expr": "${data.missing}", "expected": None}],
    "lookups": [{"name": "missing", "owner": None, "path": ["data", "missing"]}],
    "dataKeys": ["cart"],
})
cases.append({
    "name": "a layer with no names changes nothing",
    "screen": {"user": pub("たろう")},
    "layers": [{"owner": "a", "names": [], "values": {}}],
    "expressions": [{"expr": "${data.user.value}", "expected": "たろう"}],
    "lookups": [{"name": "user", "owner": None, "path": ["data", "user"]}],
    "dataKeys": ["user"],
})
cases.append({
    "name": "the owner is one path segment even with dots and Japanese",
    "screen": {},
    "layers": [{"owner": "root.children.2.商品❤️", "names": ["おすすめ"], "values": {"おすすめ": pub(["🍎"])}}],
    "expressions": [{"expr": "${data['おすすめ'].value[0]}", "expected": "🍎"}],
    "lookups": [{"name": "おすすめ", "owner": "root.children.2.商品❤️", "path": ["nodeData", "root.children.2.商品❤️", "おすすめ"]}],
    "dataKeys": ["おすすめ"],
})
cases.append({
    "name": "a canonically-equivalent inner name hides the outer one and keeps the inner spelling",
    "screen": {NFD: pub("外")},
    "layers": [{"owner": "a", "names": [NFC], "values": {NFC: pub("内")}}],
    "expressions": [
        {"expr": "${data['" + NFC + "'].value}", "expected": "内"},
        {"expr": "${data['" + NFD + "']}", "expected": None},
    ],
    "lookups": [
        {"name": NFC, "owner": "a", "path": ["nodeData", "a", NFC]},
        {"name": NFD, "hidden": True},
    ],
    "dataKeys": [NFC],
})
cases.append({
    "name": "an NFD inner name hides an NFC outer one",
    "screen": {NFC: pub("外")},
    "layers": [{"owner": "a", "names": [NFD], "values": {NFD: pub("内")}}],
    "expressions": [
        {"expr": "${data['" + NFD + "'].value}", "expected": "内"},
        {"expr": "${data['" + NFC + "']}", "expected": None},
    ],
    "lookups": [
        {"name": NFD, "owner": "a", "path": ["nodeData", "a", NFD]},
        {"name": NFC, "hidden": True},
    ],
    "dataKeys": [NFD],
})
cases.append({
    "name": "KELVIN SIGN is canonically equivalent to K and hides it",
    "screen": {"K": pub("外")},
    "layers": [{"owner": "a", "names": ["\u212a"], "values": {"\u212a": pub("内")}}],
    "expressions": [{"expr": "${data['\u212a'].value}", "expected": "内"}],
    "lookups": [
        {"name": "\u212a", "owner": "a", "path": ["nodeData", "a", "\u212a"]},
        {"name": "K", "hidden": True},
    ],
    "dataKeys": ["\u212a"],
})
cases.append({
    "name": "variation selectors and full-width letters are different names",
    "screen": {"\u2764": pub("ハート"), "cart": pub("半角")},
    "layers": [{"owner": "a", "names": ["\u2764\ufe0f", "\uff43\uff41\uff52\uff54"],
                "values": {"\u2764\ufe0f": pub("❤️"), "\uff43\uff41\uff52\uff54": pub("全角")}}],
    "expressions": [
        {"expr": "${data['\u2764'].value}", "expected": "ハート"},
        {"expr": "${data['\u2764\ufe0f'].value}", "expected": "❤️"},
        {"expr": "${data.cart.value}", "expected": "半角"},
        {"expr": "${data['\uff43\uff41\uff52\uff54'].value}", "expected": "全角"},
    ],
    "lookups": [
        {"name": "\u2764", "owner": None, "path": ["data", "\u2764"]},
        {"name": "\u2764\ufe0f", "owner": "a", "path": ["nodeData", "a", "\u2764\ufe0f"]},
        {"name": "cart", "owner": None, "path": ["data", "cart"]},
    ],
    "dataKeys": ["\u2764", "\u2764\ufe0f", "cart", "\uff43\uff41\uff52\uff54"],
})
cases.append({
    "name": "names that only look alike under case folding are different",
    "screen": {"Cart": pub("screen")},
    "layers": [{"owner": "a", "names": ["cart"], "values": {"cart": pub("node")}}],
    "expressions": [
        {"expr": "${data.Cart.value}", "expected": "screen"},
        {"expr": "${data.cart.value}", "expected": "node"},
    ],
    "lookups": [
        {"name": "Cart", "owner": None, "path": ["data", "Cart"]},
        {"name": "cart", "owner": "a", "path": ["nodeData", "a", "cart"]},
    ],
    "dataKeys": ["Cart", "cart"],
})

doc = {
    "description": (
        "ノードに書いた data の見える範囲。screen は画面の data（data.<名前> に入る値）、layers は外側から順のノードの data"
        "（owner はノードを区別する文字列、names は宣言した名前、values は Store の nodeData.<owner>.<名前> に入っている値。"
        "無い名前はまだ読んでいない）。expressions は、一番内側のノードの子孫で式を評価した結果。lookups は名前から引いた"
        "データソースの持ち主（画面なら null）と、値が置かれる Store のパス（hidden は、内側の正規等価な名前に隠されて見えない名前）。"
        "dataKeys は式から見える data のキー（綴りまで比べる。順は問わない）。owners は、ノードの場所と、囲む list・grid の項目のキー（外側から順）から作る owner"
    ),
    "cases": cases,
    "owners": [
        {"location": "root", "itemKeys": [], "expected": "root"},
        {"location": "root.children.0.template", "itemKeys": ["k:1"], "expected": "root.children.0.template/6b-3a-31"},
        {"location": "a.template", "itemKeys": ["k:" + NFC], "expected": "a.template/6b-3a-304c"},
        {"location": "a.template", "itemKeys": ["k:" + NFD], "expected": "a.template/6b-3a-304b-3099"},
        {"location": "a.template.children.0.template", "itemKeys": ["k:🍎", "i:0"],
         "expected": "a.template.children.0.template/6b-3a-1f34e/69-3a-30"},
        {"location": "a", "itemKeys": [""], "expected": "a/"},
    ],
}
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(cases), "cases written")
