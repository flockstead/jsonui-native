"""schema/icons.json（組み込みのアイコンの名前）から、両方のレンダラの表を書き出す。

    python3 schema/tools/gen_icons.py --svg <dir>   # 書き出す（<dir> は @material-symbols/svg-400 の outlined）
    python3 schema/tools/gen_icons.py --check       # 書き出したものが icons.json と合うかを確かめる（SVG は要らない）

- iOS: swift/Sources/SduiNative/SduiBuiltInIcons.swift（名前 → SF Symbols の名前）。
- Android: kotlin/sdui-json-native-compose/.../SduiBuiltInIcons.kt（名前 → Material Symbols のパス）。
- Web エディタ: tools/editor/src/icons.generated.ts（Android と同じパス。エディタは iOS の見た目でも Material Symbols で描く）。

SVG は npm の @material-symbols/svg-400（Apache License 2.0）の outlined を使う。版は icons.json の
materialSymbols に書いた版にそろえる（取得: `npm pack @material-symbols/svg-400@<版>` を空のディレクトリで展開する）。
各 SVG は viewBox が "0 -960 960 960" で、パスが 1 つだけのものに限る（違えば止まる）。
"""
import json
import os
import re
import sys

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(TOOLS, "..", ".."))
SWIFT = os.path.join(ROOT, "swift", "Sources", "SduiNative", "SduiBuiltInIcons.swift")
KOTLIN = os.path.join(
    ROOT, "kotlin", "sdui-json-native-compose", "src", "main", "kotlin", "io", "github", "flockstead", "sdui", "compose", "SduiBuiltInIcons.kt"
)
EDITOR = os.path.join(ROOT, "tools", "editor", "src", "icons.generated.ts")
NAME = re.compile(r"^[a-z][A-Za-z0-9]*$")

with open(os.path.join(ROOT, "schema", "icons.json"), encoding="utf-8") as f:
    DATA = json.load(f)
ICONS = DATA["icons"]


def entries():
    """(名前, iOS の名前, Android の名前, 反転するか) を、塗りつぶし版（.fill）を含めて名前の順に返す。"""
    out = []
    for name, icon in ICONS.items():
        if not NAME.match(name):
            sys.exit(f"icons.json: {name}: names are lowerCamelCase ASCII")
        out.append((name, icon["ios"], icon["android"], icon["androidMirrored"]))
        out.append((name + ".fill", icon["iosFilled"] or icon["ios"], icon["android"] + "-fill", icon["androidMirrored"]))
    return sorted(out, key=lambda e: e[0])


def swift_text():
    lines = [
        "// 生成: python3 schema/tools/gen_icons.py（元は schema/icons.json）。手で直さない。",
        "",
        "/// 組み込みのアイコンの名前 → SF Symbols の名前（仕様 13 節の `icon`）。",
        "enum SduiBuiltInIcons {",
        "    static let symbols: [String: String] = [",
    ]
    for name, ios, _, _ in entries():
        lines.append(f'        "{name}": "{ios}",')
    lines += ["    ]", "}", ""]
    return "\n".join(lines)


def read_path(svg_dir, name):
    with open(os.path.join(svg_dir, name + ".svg"), encoding="utf-8") as f:
        svg = f.read()
    if 'viewBox="0 -960 960 960"' not in svg:
        sys.exit(f"{name}.svg: unexpected viewBox")
    paths = re.findall(r'<path d="([^"]+)"/>', svg)
    if len(paths) != 1 or svg.count("<path") != 1 or re.search(r"transform|<g", svg):
        sys.exit(f"{name}.svg: expected exactly one plain path")
    if not re.fullmatch(r"[MmLlHhVvCcSsQqTtAaZz0-9.,\- ]+", paths[0]):
        sys.exit(f"{name}.svg: unexpected characters in the path")
    return paths[0]


def kotlin_text(svg_dir):
    lines = [
        "// 生成: python3 schema/tools/gen_icons.py --svg <dir>（元は schema/icons.json）。手で直さない。",
        f"// 絵: Material Symbols（{DATA['materialSymbols']} の outlined）。Copyright Google LLC。Apache License 2.0",
        "// （https://www.apache.org/licenses/LICENSE-2.0）。",
        "package io.github.flockstead.sdui.compose",
        "",
        "/** 組み込みのアイコンの絵。[path] は 960 × 960 の枠（y は -960〜0）の SVG のパス。[mirrored] は右から左の画面で反転する。 */",
        "internal class SduiBuiltInIconPath(val path: String, val mirrored: Boolean)",
        "",
        "/** 組み込みのアイコンの名前 → 絵（仕様 13 節の `icon`）。 */",
        "internal val SDUI_BUILT_IN_ICONS: Map<String, SduiBuiltInIconPath> = mapOf(",
    ]
    for name, _, android, mirrored in entries():
        path = read_path(svg_dir, android)
        lines.append(f'    "{name}" to SduiBuiltInIconPath("{path}", {"true" if mirrored else "false"}), // {android}')
    lines += [")", ""]
    return "\n".join(lines)


def editor_text(svg_dir):
    lines = [
        "// 生成: python3 schema/tools/gen_icons.py --svg <dir>（元は schema/icons.json）。手で直さない。",
        f"// 絵: Material Symbols（{DATA['materialSymbols']} の outlined）。Copyright Google LLC。Apache License 2.0",
        "// （https://www.apache.org/licenses/LICENSE-2.0）。",
        "",
        "/** 組み込みのアイコンの名前 → 絵（960 × 960 の枠。y は -960〜0 の SVG のパス）。mirrored は右から左の画面で反転する。 */",
        "export const ICON_PATHS: Readonly<Record<string, { path: string; mirrored: boolean }>> = {",
    ]
    for name, _, android, mirrored in entries():
        path = read_path(svg_dir, android)
        lines.append(f'  "{name}": {{ path: "{path}", mirrored: {"true" if mirrored else "false"} }}, // {android}')
    lines += ["};", ""]
    return "\n".join(lines)


def kotlin_rows(text):
    """Kotlin の表の (名前, 反転するか, Material の名前) と、パスの並び。"""
    found = list(re.finditer(r'^    "([^"]+)" to SduiBuiltInIconPath\("([^"]+)", (true|false)\), // (\S+)$', text, re.M))
    return [(m.group(1), m.group(3) == "true", m.group(4)) for m in found], [m.group(2) for m in found]


def editor_rows(text):
    """エディタの表の (名前, 反転するか, Material の名前) と、パスの並び。"""
    found = list(re.finditer(r'^  "([^"]+)": \{ path: "([^"]+)", mirrored: (true|false) \}, // (\S+)$', text, re.M))
    return [(m.group(1), m.group(3) == "true", m.group(4)) for m in found], [m.group(2) for m in found]


def main():
    args = sys.argv[1:]
    if args == ["--check"]:
        ok = True
        with open(SWIFT, encoding="utf-8") as f:
            if f.read() != swift_text():
                print(f"{SWIFT} is out of date (run gen_icons.py)")
                ok = False
        # 名前・反転・Material の名前が icons.json と合い、Kotlin とエディタのパスが同じかを見る
        # （パスそのものが Material Symbols と同じかは、SVG を持っているときに書き出し直して確かめる）。
        expected = [(e[0], e[3], e[2]) for e in entries()]
        with open(KOTLIN, encoding="utf-8") as f:
            kotlin, kotlin_paths = kotlin_rows(f.read())
        with open(EDITOR, encoding="utf-8") as f:
            editor, editor_paths = editor_rows(f.read())
        if kotlin != expected:
            print(f"{KOTLIN} does not match icons.json (run gen_icons.py --svg <dir>)")
            ok = False
        if editor != expected:
            print(f"{EDITOR} does not match icons.json (run gen_icons.py --svg <dir>)")
            ok = False
        if kotlin_paths != editor_paths:
            print("the Kotlin and editor tables draw different paths (run gen_icons.py --svg <dir>)")
            ok = False
        if not ok:
            sys.exit(1)
        print(f"icons ok ({len(entries())} names)")
        return
    if len(args) != 2 or args[0] != "--svg":
        sys.exit(__doc__)
    with open(SWIFT, "w", encoding="utf-8") as f:
        f.write(swift_text())
    with open(KOTLIN, "w", encoding="utf-8") as f:
        f.write(kotlin_text(args[1]))
    with open(EDITOR, "w", encoding="utf-8") as f:
        f.write(editor_text(args[1]))
    print(f"written {len(entries())} names")


main()
