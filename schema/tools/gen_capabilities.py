"""能力表 schema/capabilities.json の部品（components）とアクション（actions）を、スキーマ sdui.schema.json から作り直す（#1068）。

使い方: python3 schema/tools/gen_capabilities.py        # 書き直す
        python3 schema/tools/gen_capabilities.py --check  # 作り直した表と同じか確かめるだけ（check_samples.py も回す）

- 部品は nodeRules の `type` ごとの決まりから、type と、その type だけの props のキー（共通の見た目のキーは除く）。
- アクションは action の `type` ごとの決まりから、type とパラメータのキーと、検査を通る最小の見本（example）。
- 列挙（enums）は、部品の props（共通の見た目は component "*"）とアクションのパラメータのうち、値を列挙で決めるもの。
- `since`（その能力が入ったライブラリの版）は、今の表の値を残す。無ければ BASE_VERSION（最初の公開の版）。
- 関数（functions）・exampleScope・追加（additions。type より細かい能力の since。props のキー・値の形・パラメータ・列挙の値・navigation のキー）は手で書くので、
  そのまま残す。追加が指す部品・props・アクション・パラメータ・列挙の値がスキーマに無ければ落とす（--check も同じ）。
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA_PATH = os.path.join(HERE, "..", "sdui.schema.json")
TABLE_PATH = os.path.join(HERE, "..", "capabilities.json")
BASE_VERSION = "0.1.0"
# ライブラリの版の形（エディタの release-library.ts の parseLibraryVersion と同じ）。
VERSION = re.compile(r"\d{1,9}\.\d{1,9}\.\d{1,9}")

# アクションの見本で、必須のキーに入れる値（キーの名前で決める。無いものは "x"）。
EXAMPLE_VALUES = {
    "request": {"path": "/example"},
    "condition": True,
    "route": "home",
    "url": "https://example.com",
    "direction": "left",
}
# 必須でないが、無いと読めないキー（scrollTo は to か key、share は text か url のどちらかが要る）。
EXAMPLE_EXTRA = {"scrollTo": {"to": "top"}, "share": {"text": "x"}}


def _resolve(defs, value):
    while isinstance(value, dict) and "$ref" in value:
        value = defs[value["$ref"].split("/")[-1]]
    return value


def _type_rules(rules):
    for rule in rules:
        t = rule.get("if", {}).get("properties", {}).get("type", {})
        if "const" in t:
            yield t["const"], rule.get("then", {})


def _enum_values(defs, value, depth=0):
    """値の決まりから、列挙の文字の値を取り出す（anyOf の中の enum も見る。unset の null は除く）。列挙でなければ None。"""
    value = _resolve(defs, value)
    if not isinstance(value, dict) or depth > 3:
        return None
    if "enum" in value:
        return [v for v in value["enum"] if isinstance(v, str)] or None
    out = []
    for key in ("anyOf", "oneOf"):
        for item in value.get(key, []):
            out += _enum_values(defs, item, depth + 1) or []
    return out or None


def _enums(defs):
    out = []
    for key, value in defs["props"]["properties"].items():
        values = _enum_values(defs, value)
        if values:
            out.append({"component": "*", "prop": key, "values": values})
    for name, then in _type_rules(defs["nodeRules"]["allOf"]):
        props = then.get("properties", {}).get("props")
        for key, value in (_resolve(defs, props).get("properties", {}) if props else {}).items():
            values = _enum_values(defs, value)
            if values:
                out.append({"component": name, "prop": key, "values": values})
    for name, then in _type_rules(defs["action"]["allOf"]):
        for key, value in then.get("properties", {}).items():
            values = _enum_values(defs, value) if key != "type" else None
            if values:
                out.append({"action": name, "param": key, "values": values})
    return sorted(out, key=lambda e: (e.get("component", "~"), e.get("action", ""), e.get("prop", e.get("param", ""))))


def check_additions(schema, table):
    """追加（additions）が、表の部品・props・アクション・パラメータ・列挙の値を指しているか。ずれの説明の一覧を返す。"""
    defs = schema["$defs"]
    common = set(defs["props"]["properties"].keys())
    props = {c["type"]: set(c["props"]) | common for c in table["components"]}
    props["*"] = common
    params = {a["type"]: set(a["params"]) for a in table["actions"]}
    enums = {}
    for e in table["enums"]:
        kind = "component" if "component" in e else "action"
        enums[(kind, e[kind], e.get("prop") or e.get("param"))] = e["values"]
    navigation = set(defs["navigation"]["properties"].keys())
    out = []
    for i, item in enumerate(table.get("additions", [])):
        where = f"additions[{i}]"
        if not isinstance(item.get("since"), str) or not VERSION.fullmatch(item["since"]):
            out.append(f"{where}: since が x.y.z の版でない")
        if "navigation" in item:
            if item["navigation"] not in navigation:
                out.append(f"{where}: navigation.{item['navigation']} がスキーマに無い")
            continue
        if "component" in item:
            owner, key, known = item["component"], item.get("prop"), props
        elif "action" in item:
            owner, key, known = item["action"], item.get("param"), params
        else:
            out.append(f"{where}: component か action か navigation が要る")
            continue
        if owner not in known or key not in known[owner]:
            out.append(f"{where}: {owner}.{key} がスキーマに無い")
            continue
        kind = "component" if "component" in item else "action"
        if "value" in item and item["value"] not in enums.get((kind, owner, key), []):
            out.append(f"{where}: {owner}.{key} の列挙に {item['value']} が無い")
        if "shape" in item and item["shape"] not in ("object", "array", "string", "number"):
            out.append(f"{where}: shape は object・array・string・number のどれか")
        langs = item.get("languages")
        if langs is not None and not (isinstance(langs, list) and langs and all(isinstance(x, str) and re.fullmatch("[a-z]{2,3}", x) for x in langs)):
            out.append(f"{where}: languages は小文字の言語の並び（zh・ko など）")
    return out


def build(schema, current):
    defs = schema["$defs"]
    since = {}
    for kind, key in (("components", "type"), ("actions", "type")):
        for item in current.get(kind, []):
            since[(kind, item[key])] = item.get("since", BASE_VERSION)

    components = []
    for name, then in _type_rules(defs["nodeRules"]["allOf"]):
        props = then.get("properties", {}).get("props")
        keys = sorted(_resolve(defs, props).get("properties", {}).keys()) if props else []
        components.append({"type": name, "props": keys, "since": since.get(("components", name), BASE_VERSION)})

    actions = []
    for name, then in _type_rules(defs["action"]["allOf"]):
        params = sorted(k for k in then.get("properties", {}).keys())
        example = {"type": name}
        for key in then.get("required", []):
            example[key] = EXAMPLE_VALUES.get(key, "x")
        example.update(EXAMPLE_EXTRA.get(name, {}))
        actions.append({"type": name, "params": params, "example": example, "since": since.get(("actions", name), BASE_VERSION)})

    out = {}
    for key, value in current.items():
        if key not in ("components", "actions", "enums", "additions"):
            out[key] = value
    out["components"] = sorted(components, key=lambda c: c["type"])
    out["actions"] = sorted(actions, key=lambda a: a["type"])
    out["enums"] = _enums(defs)
    out["additions"] = current.get("additions", [])
    return out


def dump(table):
    """関数・部品・アクション・列挙・追加は 1 つを 1 行に書く（差分を読みやすく）。ほかは字下げ 2 の JSON。"""
    lists = ("functions", "components", "actions", "enums", "additions")
    head = {k: v for k, v in table.items() if k not in lists}
    text = json.dumps(head, ensure_ascii=False, indent=2)[:-2]
    for key in lists:
        lines = ",\n".join("    " + json.dumps(item, ensure_ascii=False) for item in table[key])
        text += f',\n  "{key}": [\n{lines}\n  ]'
    return text + "\n}\n"


def main():
    schema = json.load(open(SCHEMA_PATH, encoding="utf-8"))
    text = open(TABLE_PATH, encoding="utf-8").read()
    table = build(schema, json.loads(text))
    wrong = check_additions(schema, table)
    if wrong:
        print("capabilities.json の additions がスキーマとずれている:\n  " + "\n  ".join(wrong), file=sys.stderr)
        sys.exit(1)
    if "--check" in sys.argv:
        if dump(table) != text:
            print("capabilities.json がスキーマとずれている。python3 schema/tools/gen_capabilities.py で作り直す", file=sys.stderr)
            sys.exit(1)
        print("capabilities.json ok")
        return
    open(TABLE_PATH, "w", encoding="utf-8").write(dump(table))
    print("written", len(table["components"]), "components,", len(table["actions"]), "actions,", len(table["enums"]), "enums")


if __name__ == "__main__":
    main()
