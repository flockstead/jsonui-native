"""schema/jsonui.schema.json から、サーバで JSON を組み立てるための TypeScript の型（schema/types/jsonui.d.ts）を作る。

    python3 schema/tools/gen_types.py           # 書き出す
    python3 schema/tools/gen_types.py --check   # 書き出したものが最新か、見本が型に合うかを確かめる（tsc が要る）

仕様 17 節・#20 の試作。スキーマで使っている形（$ref・型・列挙・anyOf / oneOf・properties・
additionalProperties・patternProperties・allOf の if/then による type ごとの分岐）だけを扱う。

- 型はスキーマより厳しい: 知らないキーを書くと TypeScript の余分なプロパティの検査で誤りになる
  （書き間違いを見つけるため）。アプリが登録したコンポーネント・アクションは JsonUIAppNodes /
  JsonUIAppActions に足して使う（declare module での宣言のマージ）。
- 値の範囲（minimum など）・正規表現の多くは型に出ない。${式} は JsonUIExpression（"${" を含む文字列）。
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(TOOLS, "..")
OUT = os.path.join(ROOT, "types", "jsonui.d.ts")

with open(os.path.join(ROOT, "jsonui.schema.json"), encoding="utf-8") as f:
    SCHEMA = json.load(f)
DEFS = SCHEMA["$defs"]

# 正規表現の形が決まっているものは、テンプレートリテラル型にする。
PATTERNS = {
    "\\$\\{": "JsonUIExpression",
    "^@color/[\\s\\S]+": "`@color/${string}`",
    "^@(?:space|radius)/[\\s\\S]+": "`@space/${string}` | `@radius/${string}`",
    "^@style/[\\s\\S]+": "`@style/${string}`",
    "^@typography/[\\s\\S]+": "`@typography/${string}`",
    "^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})(?![\\s\\S])": "`#${string}`",
}


def type_name(ref_name):
    return "JsonUI" + ref_name[0].upper() + ref_name[1:]


def ref(schema):
    return type_name(schema["$ref"].split("/")[-1])


def doc(schema, indent):
    d = schema.get("description")
    if not d:
        return ""
    return f"{indent}/** {d} */\n"


def key(k):
    return k if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", k) else json.dumps(k, ensure_ascii=False)


def union(parts):
    out = []
    for p in parts:
        if p not in out:
            out.append(p)
    if "unknown" in out:
        return "unknown"
    return " | ".join(out) if out else "never"


def ts(schema, indent=""):
    """スキーマ 1 つを型の式にする。"""
    if schema is True or schema == {}:
        return "unknown"
    if "$ref" in schema:
        return ref(schema)
    if set(schema) - {"description"} == {"not"} and schema["not"] == {"type": "null"}:
        # null でない何か。TypeScript の {} は null と undefined 以外の値。
        return "{}"
    if "const" in schema:
        return json.dumps(schema["const"], ensure_ascii=False)
    if "enum" in schema:
        return union([json.dumps(v, ensure_ascii=False) for v in schema["enum"]])
    for k in ("anyOf", "oneOf"):
        if k in schema and "type" not in schema:
            return union([wrap(ts(s, indent)) for s in schema[k]])
    types = schema.get("type")
    if types is None:
        # type が無くても properties などがあれば、オブジェクトの形を書いている（props の定義）。
        if any(k in schema for k in ("properties", "required", "patternProperties", "additionalProperties")):
            return object_type(schema, indent)
        return "unknown"
    if isinstance(types, str):
        types = [types]
    return union([primitive(t, schema, indent) for t in types])


def wrap(t):
    return f"({t})" if top_level_union(t) else t


def top_level_union(t):
    """括弧・波括弧の外に " | " があるか（オブジェクトの型の中の和は数えない）。"""
    depth = 0
    for i, c in enumerate(t):
        if c in "({[<":
            depth += 1
        elif c in ")}]>":
            depth -= 1
        elif depth == 0 and t.startswith(" | ", i):
            return True
    return False


def primitive(t, schema, indent):
    if t == "string":
        return PATTERNS.get(schema.get("pattern"), "string")
    if t in ("number", "integer"):
        return "number"
    if t == "boolean":
        return "boolean"
    if t == "null":
        return "null"
    if t == "array":
        items = schema.get("items")
        return f"{wrap(ts(items, indent)) if items is not None else 'unknown'}[]"
    if t == "object":
        alternatives = schema.get("anyOf", [])
        if alternatives and all(set(a) == {"required"} for a in alternatives):
            # anyOf の required（{ do, finally } のどちらかが要る）は、それぞれを必須にした形の和にする。
            return union([
                object_type({**schema, "required": [*schema.get("required", []), *a["required"]]}, indent)
                for a in alternatives
            ])
        return object_type(schema, indent)
    return "unknown"


def object_type(schema, indent, extra=(), closed=False):
    props = schema.get("properties", {})
    required = set(schema.get("required", []))
    inner = indent + "  "
    lines = list(extra)
    for k, v in props.items():
        lines.append(f"{doc(v, inner)}{inner}{key(k)}{'' if k in required else '?'}: {ts(v, inner)};")
    for k in sorted(required - set(props)):
        lines.append(f"{inner}{key(k)}: unknown;")
    for pattern, v in schema.get("patternProperties", {}).items():
        if pattern == "^on[A-Z]":
            lines.append(f"{inner}/** イベント（on + 大文字で始まるキー）。 */")
            lines.append(f"{inner}[event: `on${{JsonUIUpperLetter}}${{string}}`]: {ts(v, inner)} | undefined;")
    additional = schema.get("additionalProperties")
    if isinstance(additional, dict):
        lines.append(f"{inner}[key: string]: {ts(additional, inner)}{'' if not props else ' | undefined'};")
    elif additional is None and not props and not schema.get("patternProperties") and not closed:
        lines.append(f"{inner}[key: string]: unknown;")
    if not lines:
        return "{}"
    return "{\n" + "\n".join(lines) + f"\n{indent}}}"


def branches(schema):
    """allOf の分岐を並べる。$ref の分岐（node が nodeRules に分けて置く決まり）は、参照先の allOf を開いて並べる。"""
    for branch in schema.get("allOf", []):
        ref = branch.get("$ref", "")
        if ref.startswith("#/$defs/"):
            yield from branches(DEFS[ref.removeprefix("#/$defs/")])
        else:
            yield branch


# 型に出さない $defs（node の分岐を分けて置くだけのもの。node の型の和に開く）。
SPLIT_DEFS = ("nodeRules",)


def variants(name, schema, base_name, custom_name):
    """allOf の if/then（type ごとの分岐）を、type で見分ける型の和にする。"""
    out = []
    members = []
    for branch in branches(schema):
        cond = branch.get("if", {}).get("properties", {}).get("type", {})
        # type で見分けない分岐（menu を書ける type の制限など、キーどうしの制約）は型に出さない。
        if "enum" not in cond and "const" not in cond and "pattern" not in cond:
            continue
        then = branch["then"]
        if "pattern" in cond:
            # 部品を使うノード（"@component/名前"）。書けるキーが決まっているので、基底を継がずに閉じた形にする。
            prefix = cond["pattern"].lstrip("^")
            vname = type_name("componentUse" + name)
            base_props = schema.get("properties", {})
            props = {k: (base_props[k] if v == {} and k in base_props else v) for k, v in then.get("properties", {}).items()}
            shape = {"properties": {"type": {"const": None}, **props}, "required": []}
            out.append(doc(then, "") + f"export interface {vname} {object_type_with(shape, '`' + prefix + '${string}`')}\n")
            members.append(vname)
            continue
        literal = ts(cond)
        types = cond["enum"] if "enum" in cond else [cond["const"]]
        vname = type_name("".join(t[0].upper() + t[1:] for t in types) + name)
        props = dict(then.get("properties", {}))
        base_props = schema.get("properties", {})
        # base にも then にもあるキー（node の props）は、両方を満たす。
        merged = {}
        for k, v in props.items():
            if k in base_props and k != "type":
                merged[k] = {"__intersection__": [base_props[k], v]}
            else:
                merged[k] = v
        shape = {"properties": {"type": {"const": None}, **merged}, "required": then.get("required", [])}
        body = object_type_with(shape, literal)
        out.append(f"export interface {vname} extends {base_name} {body}\n")
        members.append(vname)
    members.append(custom_name)
    return out, members


def object_type_with(shape, literal):
    inner = "  "
    lines = [f"{inner}type: {literal};"]
    required = set(shape["required"])
    for k, v in shape["properties"].items():
        if k == "type":
            continue
        if isinstance(v, dict) and "__intersection__" in v:
            base, own = v["__intersection__"]
            # base が null も許すとき（props: null は指定なし）は、null を交わりの外に出す。
            nullable = {"type": "null"} in base.get("anyOf", [])
            if nullable:
                base = {"anyOf": [a for a in base["anyOf"] if a != {"type": "null"}]}
            t = " & ".join(wrap(ts(s, inner)) for s in (base, own))
            if nullable:
                t = f"({t}) | null"
        else:
            t = ts(v, inner)
        lines.append(f"{doc(v, inner) if isinstance(v, dict) else ''}{inner}{key(k)}{'' if k in required else '?'}: {t};")
    for k in sorted(required - set(shape["properties"])):
        lines.append(f"{inner}{key(k)}: unknown;")
    return "{\n" + "\n".join(lines) + "\n}"


def generate():
    out = [
        "// このファイルは schema/tools/gen_types.py が schema/jsonui.schema.json から作る。手で書き換えない。\n",
        "// サーバで画面の JSON を組み立てるときの型（仕様 17 節・#20 の試作）。\n\n",
        "/** 評価してから読む ${式} を含む文字列。 */\n",
        "export type JsonUIExpression = `${string}\\${${string}`;\n\n",
        "/** イベントのキー（on の後）の先頭に書ける文字。ASCII の大文字だけ（仕様 1.1 節）。 */\n",
        "export type JsonUIUpperLetter =\n  | " + "\n  | ".join(json.dumps(chr(c)) for c in range(ord("A"), ord("Z") + 1)) + ";\n\n",
        "/**\n * アプリが登録したカスタムコンポーネント。`declare module` で足す（キーは何でもよく、値がノードの型）。\n",
        " *\n * ```ts\n * declare module \"./jsonui\" {\n *   interface JsonUIAppNodes {\n",
        " *     productCard: JsonUINodeBase & { type: \"productCard\"; props?: { productId: string } };\n",
        " *   }\n * }\n * ```\n */\n",
        "// eslint-disable-next-line @typescript-eslint/no-empty-interface\n",
        "export interface JsonUIAppNodes {}\n",
        "export type JsonUIAppNode = JsonUIAppNodes[keyof JsonUIAppNodes];\n\n",
        "/** アプリが処理する、組み込みでないアクションの type（`custom` で書けないもの）。足し方は JsonUIAppNodes と同じ。 */\n",
        "// eslint-disable-next-line @typescript-eslint/no-empty-interface\n",
        "export interface JsonUIAppActions {}\n",
        "export type JsonUIAppAction = JsonUIAppActions[keyof JsonUIAppActions];\n\n",
    ]
    for name, schema in DEFS.items():
        if name in SPLIT_DEFS:
            continue
        tname = type_name(name)
        if name in ("node", "action"):
            base = dict(schema)
            base_props = {k: v for k, v in schema.get("properties", {}).items() if k not in ("type", "props")}
            base_shape = {"properties": base_props, "patternProperties": schema.get("patternProperties", {})}
            if name == "node":
                base_shape["properties"] = base_props
            out.append(doc(schema, ""))
            # 基底は閉じる（type ごとの形で知っているキーだけを書けるように。知らない type は JsonUIApp*）。
            out.append(f"export interface {tname}Base {object_type(base_shape, '', closed=True)}\n\n")
            vs, members = variants(name[0].upper() + name[1:], schema, f"{tname}Base", f"JsonUIApp{name[0].upper() + name[1:]}")
            out.extend(v + "\n" for v in vs)
            out.append(f"export type {tname} =\n  | " + "\n  | ".join(members) + ";\n\n")
            continue
        body = ts(schema)
        out.append(doc(schema, ""))
        if body.startswith("{") and body.endswith("}"):
            out.append(f"export interface {tname} {body}\n\n")
        else:
            out.append(f"export type {tname} = {body};\n\n")
    out.append(doc(SCHEMA, ""))
    out.append("export type JsonUIScreen = JsonUIDocument | JsonUINode;\n")
    return "".join(out)


MAX_TYPECHECK_DEPTH = 64


def json_depth(value):
    """JSON の値の入れ子の深さ（スカラーが 0）。"""
    if isinstance(value, dict):
        return 1 + max((json_depth(v) for v in value.values()), default=0)
    if isinstance(value, list):
        return 1 + max((json_depth(v) for v in value), default=0)
    return 0


def load_samples():
    """型にかける見本: 画面の見本・凍結した JSON・報告なしで読めるパースの表の行・報告なしで読めるアクションの表の列。

    (名前, 型, 値) の列。STRICTER の行（型がスキーマより厳しくて断るもの）は除く。
    """
    samples = os.path.join(ROOT, "samples")
    out = []
    dirs = [os.path.join(samples, "documents")]
    dirs += [os.path.join(samples, "compat", v) for v in sorted(os.listdir(os.path.join(samples, "compat")))]
    for d in dirs:
        for n in sorted(os.listdir(d)):
            if n.endswith(".json"):
                with open(os.path.join(d, n), encoding="utf-8") as f:
                    out.append((os.path.relpath(os.path.join(d, n), samples), "JsonUIScreen", json.load(f)))
    for table in ("documents.json", "components.json"):
        with open(os.path.join(samples, "parse", table), encoding="utf-8") as f:
            for c in json.load(f)["cases"]:
                # 入れ子が数百段の見本（部品の展開の深さの表）は、tsc の型の確かめが終わらないので除く（形は浅い見本で確かめる）。
                if "error" not in c and not c["expect"].get("issues") and json_depth(c["input"]) <= MAX_TYPECHECK_DEPTH:
                    out.append(("parse: " + c["name"], "JsonUIScreen", c["input"]))
    with open(os.path.join(samples, "actions", "run.json"), encoding="utf-8") as f:
        for c in json.load(f)["cases"]:
            # 読むときに報告が出る列（parseIssues）は、スキーマと同じく型でも断る。
            if c.get("parseIssues"):
                continue
            out.append(("actions: " + c["name"], "JsonUIActionList", c["run"]))
            for name, value in c.get("actions", {}).items():
                out.append((f"actions: {c['name']}: actions.{name}", "JsonUIActionList", value))
    names = {name for name, _, _ in out}
    missing = [n for n in STRICTER if n not in names]
    if missing:
        raise SystemExit(f"STRICTER: no sample named {missing}")
    return [s for s in out if s[0] not in STRICTER]


def typecheck(text):
    """見本が型に合うこと、誤りの例が型で断られることを tsc で確かめる。"""
    tsc = shutil.which("tsc")
    if tsc is None:
        print("tsc is not installed (npm install -g typescript@6.0.2)", file=sys.stderr)
        return False
    samples = load_samples()
    # 何も読まずに緑にならないこと（いまの件数より少し下）。
    if len(samples) < 80:
        print(f"too few samples: {len(samples)}", file=sys.stderr)
        return False
    with tempfile.TemporaryDirectory() as tmp:
        with open(os.path.join(tmp, "jsonui.d.ts"), "w", encoding="utf-8") as f:
            f.write(text)
        lines = CHECK_HEADER.count("\n")
        starts = []
        with open(os.path.join(tmp, "check.ts"), "w", encoding="utf-8") as f:
            f.write(CHECK_HEADER)
            for i, (name, type_, value) in enumerate(samples):
                block = f"// {name}\nexport const sample{i}: {type_} = {json.dumps(value, ensure_ascii=False, indent=2)};\n\n"
                starts.append((lines + 1, name))
                lines += block.count("\n")
                f.write(block)
            f.write(CHECK_ERRORS)
        result = subprocess.run(
            [tsc, "--noEmit", "--strict", "--target", "es2020", "--module", "es2022", "--moduleResolution", "bundler",
             os.path.join(tmp, "check.ts")],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            # 誤りの行から、どの見本かを添える。
            for line in (result.stdout + result.stderr).splitlines():
                m = re.search(r"check\.ts\((\d+),", line)
                if m:
                    at = int(m.group(1))
                    owner = [name for start, name in starts if start <= at]
                    if owner and at < lines:
                        line = f"[{owner[-1]}] {line}"
                print(line, file=sys.stderr)
            return False
    print(f"typecheck ok ({len(samples)} samples)")
    return True


# 型がスキーマより厳しくて断る見本（行の名前と理由）。ライブラリは読めるが、サーバで書くときは誤りとして知らせたいもの。
STRICTER = {
    "parse: 前方互換: 新しい版で足されたキー・type は、報告せずに読む（仕様 17 節）":
        "今の版に無いキー・type（新しい版の JSON）。古いアプリは読み飛ばすが、今の版の型で書くサーバには書き間違いと同じに見える",
    "actions: navigate: detents are ignored, without reports, unless presentation is sheet (spec 1.3)":
        "sheet でない navigate の detents はライブラリが読まないが、書くのは書き間違いなので型でも断る（スキーマと同じ）",
    "actions: focus: a number id fails": "focus の id に数を書くのは書き間違いなので型でも断る（スキーマと同じ）",
    "parse: openSettings・requestReview。キーは要らず、ほかのキーは読み飛ばす（大文字小文字の違いは actions/run.json の行で確かめる）":
        "キーの無いアクションに余分なキー・大文字小文字の違う type を書くのは書き間違い。ライブラリは読み飛ばすが、型では断る",
    "actions: openSettings・requestReview: handed to the app with no fields; other keys are not evaluated":
        "キーの無いアクションに書いた余分なキーは評価しないことを確かめる行。書くのは書き間違いなので型では断る",
    "actions: OpenSettings (case differs) is an unknown action: its keys go to the app as they are":
        "大文字小文字の違う type は未知のアクションとして読むことを確かめる行。書くのは書き間違いなので型では断る",
}


# 見本で使うカスタムコンポーネント（skeleton）とアプリのアクション（vibrate・shareSheet）を登録する。宣言のマージの使い方の例にもなる。
CHECK_HEADER = """import type { JsonUIScreen, JsonUINode, JsonUINodeBase, JsonUIActionBase, JsonUIActionList, JsonUITheme } from "./jsonui";

declare module "./jsonui" {
  interface JsonUIAppNodes {
    skeleton: JsonUINodeBase & { type: "skeleton"; props?: { lines?: number } };
  }
  interface JsonUIAppActions {
    vibrate: JsonUIActionBase & { type: "vibrate"; level?: unknown; strength?: unknown };
    shareSheet: JsonUIActionBase & { type: "shareSheet"; text: unknown };
  }
}

"""

# 型で断られるべき誤り。どれかが通ってしまうと、@ts-expect-error が使われずに tsc が失敗する。
CHECK_ERRORS = """// 型で断る誤り
// @ts-expect-error text の props.text に配列は書けない
export const bad0: JsonUINode = { type: "text", props: { text: ["a"] } };
// @ts-expect-error image には props.url が要る
export const bad1: JsonUINode = { type: "image" };
// @ts-expect-error navigate には route が要る
export const bad2: JsonUIActionList = { type: "navigate" };
// @ts-expect-error alert の role は default・cancel・destructive だけ
export const bad3: JsonUIActionList = { type: "alert", title: "x", buttons: [{ label: "OK", role: "primary" }] };
// @ts-expect-error 登録していないカスタムコンポーネント
export const bad4: JsonUINode = { type: "carousel" };
// @ts-expect-error props の書き間違い（prop）
export const bad5: JsonUINode = { type: "text", prop: { text: "a" } };
// @ts-expect-error textField には bind が要る
export const bad6: JsonUINode = { type: "textField", props: {} };
// @ts-expect-error list には template が要る
export const bad7: JsonUINode = { type: "list", props: { items: [] } };
// @ts-expect-error アクションのキーの書き間違い（presentaton）
export const bad8: JsonUIActionList = { type: "navigate", route: "x", presentaton: "modal" };
// @ts-expect-error 列の中のアクションのキーの書き間違い（valeu）
export const bad9: JsonUIActionList = [{ type: "setState", path: "a", valeu: 1 }];
// @ts-expect-error alert の title に null は書けない
export const bad10: JsonUIActionList = { type: "alert", title: null };
// @ts-expect-error toast の message に null は書けない
export const bad11: JsonUIActionList = { type: "toast", message: null };
// @ts-expect-error navigate の route に null は書けない
export const bad12: JsonUIActionList = { type: "navigate", route: null };
// @ts-expect-error { do, finally } の形には do か finally が要る
export const bad13: JsonUIActionList = { concurrency: "drop" };
// @ts-expect-error 空のオブジェクトはアクション列でない
export const bad14: JsonUIActionList = {};
// @ts-expect-error 色は #RRGGBB などか @color/名前（色の名前は書けない）
export const bad15: JsonUINode = { type: "text", props: { color: "red" } };
// @ts-expect-error イベントは on の後が ASCII の大文字（on1 はイベントでなく、知らないキー）
export const bad16: JsonUINode = { type: "button", on1: { type: "back" } };
export const ok0: JsonUINode = { type: "text", props: { text: "${state.name}", color: "@color/primary", padding: "@space/m" } };
export const ok1: JsonUINode = { type: "button", onTap: [{ type: "back" }, { type: "custom", name: "share", params: { id: 1 } }] };
// @ts-expect-error 名前付きのスタイルに書けるのはスタイルのキーだけ（bind は書けない）
export const bad17: JsonUITheme = { styles: { primary: { bind: "state.x" } } };
// @ts-expect-error props.style は @style/名前
export const bad18: JsonUINode = { type: "button", props: { style: "primary" } };
export const ok2: JsonUITheme = { styles: { primary: { background: "#fff", padding: 8, color: "@color/brand" } }, defaults: { button: "@style/primary" } };
export const ok3: JsonUINode = { type: "button", props: { style: ["@style/primary", null, "${state.x}"] } };
"""


def main():
    text = generate()
    if "--check" in sys.argv:
        try:
            with open(OUT, encoding="utf-8") as f:
                current = f.read()
        except FileNotFoundError:
            current = None
        if current != text:
            print("schema/types/jsonui.d.ts is out of date: run python3 schema/tools/gen_types.py", file=sys.stderr)
            sys.exit(1)
        sys.exit(0 if typecheck(text) else 1)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(text)
    print("written", os.path.relpath(OUT, os.getcwd()))


if __name__ == "__main__":
    main()
