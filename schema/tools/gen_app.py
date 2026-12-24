"""アプリの骨格（SduiAppDocument・SduiTabNavigation。仕様 18 節）のテスト表を作る。

- schema/samples/app/app.json: 読み方と、ラベル・バッジの評価（env で評価した結果）
- schema/samples/app/tabs.json: タブごとの履歴の操作（出来事の列）
- schema/samples/app/links.json: URL から開く画面の対応表（SduiDeepLinks。仕様 18.2 節）の読み方と当て方（期待値は仕様から手で書く）

期待値はこのスクリプトの小さな参照実装で出す（仕様 18 節をそのまま書いたもの）。
python3 schema/tools/gen_app.py で書き直す。--check なら差分だけを確かめる。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "samples" / "app"

# ---- app.json ----------------------------------------------------------------

def tab(i, **kw):
    base = {"id": f"t{i}", "label": f"タブ{i}", "route": f"r{i}"}
    base.update(kw)
    return base

def resolved(id, label, route, icon=None, selectedIcon=None, params=None, badge=None, iconImage=None):
    return {"id": id, "label": label, "icon": icon, "selectedIcon": selectedIcon, "iconImage": iconImage, "route": route, "params": params, "badge": badge}

def badges_case(name, values, env=None):
    tabs = [tab(i, badge=v) for i, v in enumerate(values)]
    return tabs, env

app_cases = []

def case(name, app, expect=None, issues=(), env=None, error=None, theme=None, scheme=None):
    c = {"name": name, "app": app}
    if env is not None:
        c["env"] = env
    if theme is not None:
        c["theme"] = theme
    if scheme is not None:
        c["scheme"] = scheme
    if error:
        c["error"] = error
    else:
        c["expect"] = expect
    c["issues"] = list(issues)
    app_cases.append(c)

case(
    "two tabs with icons, params and an env badge",
    {"version": 1, "initialTab": "inbox", "tabs": [
        {"id": "home", "label": "ホーム", "icon": "house", "route": "home"},
        {"id": "inbox", "label": "通知", "icon": "bell", "selectedIcon": "bell.fill", "route": "inbox", "params": {"filter": "all"}, "badge": "${env.unread}"},
    ]},
    {"version": 1, "initialTab": 1, "tabs": [
        resolved("home", "ホーム", "home", icon="house"),
        resolved("inbox", "通知", "inbox", icon="bell", selectedIcon="bell.fill", params={"filter": "all"}, badge="3"),
    ]},
    env={"unread": 3},
)

# バッジ: 出さない値（null・false・空文字・1 未満・整数でない）
case(
    "badges that are not shown",
    {"tabs": [tab(0, badge=None), tab(1, badge=False), tab(2, badge=""), tab(3, badge=0), tab(4, badge=0.5)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved(f"t{i}", f"タブ{i}", f"r{i}") for i in range(5)]},
)
case(
    "badges that are shown: dot, numbers around 99 and strings",
    {"tabs": [tab(0, badge=True), tab(1, badge=1), tab(2, badge=99), tab(3, badge=100), tab(4, badge="新")]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("t0", "タブ0", "r0", badge=""),
        resolved("t1", "タブ1", "r1", badge="1"),
        resolved("t2", "タブ2", "r2", badge="99"),
        resolved("t3", "タブ3", "r3", badge="99+"),
        resolved("t4", "タブ4", "r4", badge="新"),
    ]},
)
case(
    "badge expressions: missing env, negative, large, emoji string, array",
    {"tabs": [tab(0, badge="${env.missing}"), tab(1, badge="${env.n - 10}"), tab(2, badge="${env.n * 100}"), tab(3, badge="${env.mark}"), tab(4, badge="${env.list}")]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("t0", "タブ0", "r0"),
        resolved("t1", "タブ1", "r1"),
        resolved("t2", "タブ2", "r2", badge="99+"),
        resolved("t3", "タブ3", "r3", badge="❤️"),
        resolved("t4", "タブ4", "r4"),
    ]},
    issues=["invalidApp@tabs.4.badge"],
    env={"n": 5, "mark": "❤️", "list": [1]},
)
case(
    "labels: Japanese only, emoji, NFD, numbers, bool and expressions",
    {"tabs": [
        {"id": "a", "label": "がぞく", "route": "a"},
        {"id": "b", "label": 1.5, "route": "b"},
        {"id": "c", "label": True, "route": "c"},
        {"id": "d", "label": "${env.name}さん", "route": "d"},
        {"id": "e", "label": "${env.obj}", "route": "e"},
    ]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("a", "がぞく", "a"),
        resolved("b", "1.5", "b"),
        resolved("c", "true", "c"),
        resolved("d", "👩‍💻さん", "d"),
        resolved("e", "", "e"),
    ]},
    issues=["invalidApp@tabs.4.label"],
    env={"name": "👩‍💻", "obj": {"x": 1}},
)
case(
    "four tabs (cap - 1)",
    {"tabs": [tab(i) for i in range(4)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved(f"t{i}", f"タブ{i}", f"r{i}") for i in range(4)]},
)
case(
    "five tabs (cap)",
    {"tabs": [tab(i) for i in range(5)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved(f"t{i}", f"タブ{i}", f"r{i}") for i in range(5)]},
)
case(
    "six tabs (cap + 1): the sixth is dropped and initialTab can't reach it",
    {"initialTab": "t5", "tabs": [tab(i) for i in range(6)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved(f"t{i}", f"タブ{i}", f"r{i}") for i in range(5)]},
    issues=["invalidApp@tabs.5", "invalidApp@initialTab"],
)
case(
    "broken tabs are skipped but do not count toward the cap",
    {"tabs": ["home", {"label": "x", "route": "x"}, {"id": "", "label": "x", "route": "x"}, {"id": "a", "route": "a"},
              {"id": "b", "label": None, "route": "b"}, {"id": "c", "label": "c"}, {"id": "d", "label": "d", "route": ""},
              {"id": "e", "label": ["e"], "route": "e"}, tab(0), tab(1), tab(2), tab(3), tab(4)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved(f"t{i}", f"タブ{i}", f"r{i}") for i in range(5)]},
    issues=["invalidApp@tabs.0", "invalidApp@tabs.1.id", "invalidApp@tabs.2.id", "invalidApp@tabs.3.label", "invalidApp@tabs.4.label",
            "invalidApp@tabs.5.route", "invalidApp@tabs.6.route", "invalidApp@tabs.7.label"],
)
case(
    "duplicate ids keep the first; the same route twice is allowed",
    {"tabs": [{"id": "a", "label": "A", "route": "home"}, {"id": "a", "label": "A2", "route": "x"}, {"id": "b", "label": "B", "route": "home"}]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("a", "A", "home"), resolved("b", "B", "home")]},
    issues=["invalidApp@tabs.1.id"],
)
case(
    "icons: names only (no expressions, no capitals first)",
    {"tabs": [
        {"id": "a", "label": "A", "route": "a", "icon": "Home"},
        {"id": "b", "label": "B", "route": "b", "icon": "${env.icon}"},
        {"id": "c", "label": "C", "route": "c", "icon": 1, "selectedIcon": "star.fill"},
        {"id": "d", "label": "D", "route": "d", "icon": None, "selectedIcon": "ホーム"},
    ]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("a", "A", "a"), resolved("b", "B", "b"), resolved("c", "C", "c", selectedIcon="star.fill"), resolved("d", "D", "d"),
    ]},
    issues=["invalidApp@tabs.0.icon", "invalidApp@tabs.1.icon", "invalidApp@tabs.2.icon", "invalidApp@tabs.3.selectedIcon"],
)
case(
    "icon images: url is required, selectedUrl is optional, broken parts are reported and ignored",
    {"tabs": [
        {"id": "a", "label": "A", "route": "a", "icon": "house", "iconImage": {"url": "https://example.com/a.png", "selectedUrl": "https://example.com/a-on.png"}},
        {"id": "b", "label": "B", "route": "b", "iconImage": {"url": "https://example.com/b.png", "selectedUrl": None, "tint": "#fff"}},
        {"id": "c", "label": "C", "route": "c", "icon": "star", "iconImage": {"url": "", "selectedUrl": "https://example.com/c.png"}},
        {"id": "d", "label": "D", "route": "d", "iconImage": {"url": "https://example.com/絵❤️.png", "selectedUrl": ""}},
        {"id": "e", "label": "E", "route": "e", "iconImage": "https://example.com/e.png"},
    ]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("a", "A", "a", icon="house", iconImage={"url": "https://example.com/a.png", "selectedUrl": "https://example.com/a-on.png"}),
        resolved("b", "B", "b", iconImage={"url": "https://example.com/b.png", "selectedUrl": None}),
        resolved("c", "C", "c", icon="star"),
        resolved("d", "D", "d", iconImage={"url": "https://example.com/絵❤️.png", "selectedUrl": None}),
        resolved("e", "E", "e"),
    ]},
    issues=["invalidApp@tabs.1.iconImage.tint", "invalidApp@tabs.2.iconImage.url", "invalidApp@tabs.3.iconImage.selectedUrl", "invalidApp@tabs.4.iconImage"],
)
case(
    "icon image: null and missing are the same; url must be a string",
    {"tabs": [
        {"id": "a", "label": "A", "route": "a", "iconImage": None},
        {"id": "b", "label": "B", "route": "b", "iconImage": {}},
        {"id": "c", "label": "C", "route": "c", "iconImage": {"url": 1}},
    ]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("a", "A", "a"), resolved("b", "B", "b"), resolved("c", "C", "c")]},
    issues=["invalidApp@tabs.1.iconImage.url", "invalidApp@tabs.2.iconImage.url"],
)
case(
    "unknown keys are reported and ignored",
    {"version": 1, "brand": {}, "tabs": [{"id": "a", "label": "A", "route": "a", "color": "#fff"}]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("a", "A", "a")]},
    issues=["invalidApp@brand", "invalidApp@tabs.0.color"],
)
case(
    "initialTab that is not a string",
    {"initialTab": 1, "tabs": [tab(0), tab(1)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0"), resolved("t1", "タブ1", "r1")]},
    issues=["invalidApp@initialTab"],
)
case(
    "newer version is read as far as possible",
    {"version": 2, "tabs": [tab(0)]},
    {"version": 2, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["unsupportedVersion@version"],
)
case(
    "invalid version falls back to 1",
    {"version": "1", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidVersion@version"],
)
case(
    "badge numbers: 1e2, 99.0, 99.5 and -0; arrays and objects are rejected when read",
    {"tabs": [tab(0, badge=1e2), tab(1, badge=99.0), tab(2, badge=99.5), tab(3, badge=-0.0), tab(4, badge={"b": "${1+}", "a": "${1+}"})]},
    {"version": 1, "initialTab": 0, "tabs": [
        resolved("t0", "タブ0", "r0", badge="99+"),
        resolved("t1", "タブ1", "r1", badge="99"),
        resolved("t2", "タブ2", "r2"),
        resolved("t3", "タブ3", "r3"),
        resolved("t4", "タブ4", "r4"),
    ]},
    issues=["invalidApp@tabs.4.badge"],
)
case(
    "ids are not normalized: NFD and NFC are different tabs, initialTab picks the exact one",
    {"initialTab": "が", "tabs": [{"id": "か\u3099", "label": "A", "route": "a"}, {"id": "が", "label": "B", "route": "b"}]},
    {"version": 1, "initialTab": 1, "tabs": [resolved("か\u3099", "A", "a"), resolved("が", "B", "b")]},
)
case(
    "appearance fixes the whole app to dark",
    {"appearance": "dark", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "appearance": "dark", "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "theme names the delivered theme the app uses",
    {"theme": "shop", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "theme": "shop", "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "theme null uses the host's default theme",
    {"theme": None, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "an empty or non-string theme is reported and uses the default theme",
    {"theme": "", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@theme"],
)
case(
    "a numeric theme is reported",
    {"theme": 3, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@theme"],
)
case(
    "unknown appearance is reported and follows the theme",
    {"appearance": "Dark", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@appearance"],
)
case(
    "tabTransition none switches tabs without motion",
    {"tabTransition": "none", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabTransition": "none", "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabTransition standard is the OS standard",
    {"tabTransition": "standard", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabTransition": "standard", "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabTransition null is the OS standard",
    {"tabTransition": None, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "unknown tabTransition is reported and uses the OS standard",
    {"tabTransition": "fade", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabTransition"],
)
case(
    "tabTransition is case-sensitive",
    {"tabTransition": "None", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabTransition"],
)
case(
    "tabTransition must be a string",
    {"tabTransition": False, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabTransition"],
)
case(
    "tabBar colors",
    {"tabBar": {"tint": "#10a37f", "background": "#fff"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": "#10A37FFF", "background": "#FFFFFFFF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabBar with only a tint",
    {"tabBar": {"tint": "#E0457B80", "background": None}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": "#E0457B80", "background": None}, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabBar: color names and unknown keys are reported, a token without a theme is the OS default",
    {"tabBar": {"tint": "@color/brand", "background": "紺", "shadow": True}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": None, "background": None}, "tabs": [resolved("t0", "タブ0", "r0")]},
    # 読むときの報告（知らないキー・読めない色）の後に、描く色を引くときの報告（テーマに無いトークン）。
    issues=["invalidApp@tabBar.shadow", "invalidApp@tabBar.background", "invalidApp@tabBar.tint"],
)
# テーマの色（`{light, dark}` に分けたものと 1 つのもの）。名前に日本語・絵文字を入れる（正規化せず、そのまま引く）。
BAR_THEME = {"colors": {"バーの背景": {"light": "#FAF7F2", "dark": "#1C1814"}, "accent🎨": "#C8873A", "\u304c": "#336699"}}
case(
    "tabBar: @color/ tokens are looked up in the theme (light)",
    {"tabBar": {"tint": "@color/accent🎨", "background": "@color/バーの背景"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": "#C8873AFF", "background": "#FAF7F2FF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
    theme=BAR_THEME,
)
case(
    "tabBar: @color/ tokens use the dark colors in dark",
    {"tabBar": {"tint": "@color/accent🎨", "background": "@color/バーの背景"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": "#C8873AFF", "background": "#1C1814FF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
    theme=BAR_THEME,
    scheme="dark",
)
case(
    "tabBar: a token missing from the theme is the OS default and reported, the other color stays (NFD か+U+3099 is not the NFC が key)",
    {"tabBar": {"tint": "#10a37f", "background": "@color/\u304b\u3099"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabBar": {"tint": "#10A37FFF", "background": None}, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabBar.background"],
    theme=BAR_THEME,
)
case(
    "tabBar: other token kinds and an empty name are not colors",
    {"tabBar": {"tint": "@space/m", "background": "@color/"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabBar.tint", "invalidApp@tabBar.background"],
    theme=BAR_THEME,
)
case(
    "tabBar: an empty object is no colors",
    {"tabBar": {}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabBar: null is no colors",
    {"tabBar": None, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "tabBar: colors must be strings",
    {"tabBar": {"tint": 1, "background": {}}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabBar.tint", "invalidApp@tabBar.background"],
)
case(
    "tabBar must be an object",
    {"tabBar": "#fff", "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@tabBar"],
)
case(
    "navigationBar background",
    {"navigationBar": {"background": "#fff"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"background": "#FFFFFFFF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "navigationBar: an @color/ token is looked up in the theme (light)",
    {"navigationBar": {"background": "@color/バーの背景"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"background": "#FAF7F2FF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
    theme=BAR_THEME,
)
case(
    "navigationBar: an @color/ token uses the dark color in dark, separately from tabBar",
    {"navigationBar": {"background": "@color/バーの背景"}, "tabBar": {"tint": "@color/accent🎨"}, "tabs": [tab(0)]},
    {
        "version": 1,
        "initialTab": 0,
        "tabBar": {"tint": "#C8873AFF", "background": None},
        "navigationBar": {"background": "#1C1814FF"},
        "tabs": [resolved("t0", "タブ0", "r0")],
    },
    theme=BAR_THEME,
    scheme="dark",
)
case(
    "navigationBar: a token missing from the theme is the OS default and reported (NFD か+U+3099 is not the NFC が key)",
    {"navigationBar": {"background": "@color/\u304b\u3099"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"background": None}, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.background"],
    theme=BAR_THEME,
)
case(
    "navigationBar: a token without a theme is the OS default and reported",
    {"navigationBar": {"background": "@color/x"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"background": None}, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.background"],
)
case(
    "navigationBar: unknown keys and non-colors are reported, the readable color stays",
    {"navigationBar": {"subtitle": "#000", "tint": "#fff", "background": "@space/m"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"tint": "#FFFFFFFF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.subtitle", "invalidApp@navigationBar.background"],
)
case(
    "navigationBar tint and title",
    {"navigationBar": {"tint": "#123", "title": "#ffffff80"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"tint": "#112233FF", "title": "#FFFFFF80"}, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "navigationBar: tint and title tokens use the dark colors in dark, with the background",
    {"navigationBar": {"background": "@color/バーの背景", "tint": "@color/accent🎨", "title": "@color/バーの背景"}, "tabs": [tab(0)]},
    {
        "version": 1,
        "initialTab": 0,
        "navigationBar": {"background": "#1C1814FF", "tint": "#C8873AFF", "title": "#1C1814FF"},
        "tabs": [resolved("t0", "タブ0", "r0")],
    },
    theme=BAR_THEME,
    scheme="dark",
)
case(
    "navigationBar: a missing tint token is the OS default and reported, the title stays (NFD か+U+3099 is not the NFC が key)",
    {"navigationBar": {"tint": "@color/\u304b\u3099", "title": "@color/\u304c"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "navigationBar": {"tint": None, "title": "#336699FF"}, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.tint"],
    theme=BAR_THEME,
)
case(
    "navigationBar: tint and title must be colors",
    {"navigationBar": {"tint": 1, "title": "紺"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.tint", "invalidApp@navigationBar.title"],
)
case(
    "navigationBar: a null background is no colors",
    {"navigationBar": {"background": None}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "navigationBar: a number is not a color",
    {"navigationBar": {"background": 1}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.background"],
)
case(
    "navigationBar: a color name is not a color",
    {"navigationBar": {"background": "紺"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.background"],
)
case(
    "navigationBar: an empty token name is not a color",
    {"navigationBar": {"background": "@color/"}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar.background"],
)
case(
    "navigationBar: an empty object is no colors",
    {"navigationBar": {}, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "navigationBar: null is no colors",
    {"navigationBar": None, "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
)
case(
    "navigationBar must be an object",
    {"navigationBar": ["#fff"], "tabs": [tab(0)]},
    {"version": 1, "initialTab": 0, "tabs": [resolved("t0", "タブ0", "r0")]},
    issues=["invalidApp@navigationBar"],
)
case(
    "links are read with the app; an unreadable link is reported and skipped",
    {
        "tabs": [{"id": "home", "label": "ホーム", "route": "home"}],
        "links": [
            {"pattern": "/items/{id}", "route": "item", "params": {"id": "{id}"}},
            {"pattern": "/news"},
            {"pattern": "/", "route": "home", "presentation": "root"},
        ],
    },
    {"version": 1, "initialTab": 0, "links": ["/items/{id}", "/"], "tabs": [resolved("home", "ホーム", "home")]},
    issues=["invalidApp@links.1.route"],
)
case("root is not an object", [tab(0)], error="rootIsNotAnObject")
case("no tabs key", {"version": 1}, error="noTabs", issues=["invalidApp@tabs"])
case("tabs is not an array", {"tabs": {"home": tab(0)}}, error="noTabs", issues=["invalidApp@tabs"])
case("empty tabs", {"tabs": []}, error="noTabs")
case("no usable tab", {"tabs": [{"id": "a"}]}, error="noTabs", issues=["invalidApp@tabs.0.label"])

app_table = {
    "description": "アプリの骨格のドキュメント（SduiAppDocument。仕様 18 節）の読み方と、ラベル・バッジの評価。app を parse し、appearance（無ければ null。テーマに従う）・theme（無ければ null。ホストの既定のテーマ）・tabTransition（無ければ standard）・tabBar（無ければ null。色は #RRGGBBAA。@color/ のトークンは theme（無ければテーマなし）を SduiTheme.parse で読み、scheme（light・dark。無ければ light）の見た目の色で引いた結果）・navigationBar（無ければ null。background・tint・title を tabBar と同じ読み方で読む。書いていない色は null）と、env（無ければ {}）を式の env に入れて resolve した結果が expect（initialTab は添字、tabs は SduiAppTab。badge の null は出さない・空文字は印だけ。links（あれば）は読めた対応の pattern を書いた順に並べたもの。当て方は links.json）。error は parse の失敗（rootIsNotAnObject・noTabs）。issues は parse と resolve の報告（code@場所。noTabs なら失敗に付いた報告）",
    "cases": app_cases,
}

# ---- tabs.json ---------------------------------------------------------------

class Stack:
    def __init__(self, route, params=None):
        self.entries = [(0, route, params, False, None)]
        self.next = 1

    def push(self, route, params=None, modal=False, sheet=None):
        if len(self.entries) >= 100:
            return False
        self.entries.append((self.next, route, params, modal, sheet))
        self.next += 1
        return True

    def reset(self, route, params=None):
        self.entries = [(self.next, route, params, False, None)]
        self.next += 1
        return True

    def navigate(self, route, params, presentation, detents=None):
        if presentation == "modal":
            return self.push(route, params, True)
        if presentation == "sheet":
            # 高さは低い順・重なりなし。読めるものが無ければ既定（medium・large。仕様 1.3 節）
            sheet = [d for d in ("medium", "large") if d in (detents or [])] or ["medium", "large"]
            return self.push(route, params, True, sheet)
        if presentation == "root":
            return self.reset(route, params)
        return self.push(route, params)

    def back(self):
        if len(self.entries) <= 1:
            return False
        self.entries.pop()
        return True

    def dismiss(self):
        idx = [i for i, e in enumerate(self.entries) if e[3]]
        if not idx:
            return False
        self.entries = self.entries[: idx[-1]]
        return True

    def pop_to_first(self):
        if len(self.entries) == 1:
            return False
        self.entries = self.entries[:1]
        return True

    def describe(self):
        out = []
        for id, route, params, modal, sheet in self.entries:
            s = f"{id} {'+' if modal else ''}{route}"
            if params is not None:
                s += " " + json.dumps(params, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
            if sheet is not None:
                s += " sheet:" + ",".join(sheet)
            out.append(s)
        return out


class Tabs:
    def __init__(self, roots, selected=0):
        self.roots = roots
        self.stacks = [Stack(r["route"], r.get("params")) for r in roots]
        self.selected = selected if 0 <= selected < len(roots) else 0

    def return_to_root(self, i, params):
        root = self.roots[i]
        st = self.stacks[i]
        first = st.entries[0]
        if params is None and first[1] == root["route"] and first[2] == root.get("params"):
            return st.pop_to_first()
        return st.reset(root["route"], root.get("params") if params is None else params)

    def select(self, i):
        if not (0 <= i < len(self.roots)):
            return False
        if i == self.selected:
            return self.return_to_root(i, None)
        self.selected = i
        return True

    def back_to_start(self, start):
        # OS の戻る操作を選んでいるタブの最初の画面で受けた。最初の画面だけ（積んだ画面・モーダル・シートが無い）で、
        # 最初に選ぶタブでなければ、そのタブに移る（履歴はそのまま。範囲の外は最初のタブ。仕様 18.1 節）
        target = start if 0 <= start < len(self.roots) else 0
        if len(self.stacks[self.selected].entries) != 1 or self.selected == target:
            return False
        self.selected = target
        return True

    def navigate(self, route, params, presentation, detents=None):
        if presentation == "root":
            target = None
            if self.roots[self.selected]["route"] == route:
                target = self.selected
            else:
                for i, r in enumerate(self.roots):
                    if r["route"] == route:
                        target = i
                        break
            if target is not None:
                # JSON で params を書かなかった navigate は {} で届く。書かなかったのと同じく、作り直さずに最初の画面へ戻る。
                if params == {}:
                    params = None
                left = self.return_to_root(self.selected, None)
                moved = target != self.selected
                self.selected = target
                arrived = self.return_to_root(target, params)
                return left or moved or arrived
        return self.stacks[self.selected].navigate(route, params, presentation, detents)

    def apply(self, event):
        kind = event[0]
        if kind == "select":
            return self.select(event[1])
        if kind == "navigate":
            params = event[2] if len(event) > 2 else None
            presentation = event[3] if len(event) > 3 else "push"
            detents = event[4] if len(event) > 4 else None
            return self.navigate(event[1], params, presentation, detents)
        if kind == "back":
            return self.stacks[self.selected].back()
        if kind == "dismiss":
            return self.stacks[self.selected].dismiss()
        if kind == "backToStart":
            return self.back_to_start(event[1])
        raise ValueError(event)

    def snapshot(self):
        return {"selected": self.selected, "stacks": [s.describe() for s in self.stacks]}


ROOTS3 = [{"route": "home"}, {"route": "search", "params": {"q": ""}}, {"route": "me"}]

tab_specs = [
    ("start on initial tab; out of range falls back to the first", ROOTS3, 5, [["select", 1], ["select", 3], ["select", -1]]),
    ("switching tabs keeps each tab's history", ROOTS3, 0, [
        ["navigate", "post", {"id": "p1"}], ["select", 2], ["navigate", "settings"], ["select", 0], ["back"], ["select", 2]]),
    ("reselecting the tab returns to its first screen (keeps the root id)", ROOTS3, 0, [
        ["navigate", "a"], ["navigate", "b"], ["navigate", "m", None, "modal"], ["select", 0], ["select", 0]]),
    ("root to another tab's root switches tab and clears both", ROOTS3, 0, [
        ["navigate", "cart"], ["navigate", "done", None, "modal"], ["select", 2], ["navigate", "edit"], ["select", 0],
        ["navigate", "me", None, "root"], ["navigate", "me", None, "root"]]),
    ("root with params rebuilds the target tab's first screen", ROOTS3, 0, [
        ["navigate", "search", {"q": "猫🐈"}, "root"], ["navigate", "result"], ["select", 1], ["navigate", "home", None, "root"], ["select", 1]]),
    ("root to a route that is not a tab root replaces the current tab only", ROOTS3, 1, [
        ["navigate", "login", None, "root"], ["navigate", "next"], ["select", 1], ["select", 0], ["navigate", "search", None, "root"]]),
    ("root to the current tab's own root (NFD route) pops it", [{"route": "が"}, {"route": "が"}], 0, [
        ["navigate", "x"], ["navigate", "が", None, "root"], ["navigate", "が", None, "root"]]),
    ("push, modal, back and dismiss act on the selected tab", ROOTS3, 0, [
        ["navigate", "a"], ["navigate", "m", None, "modal"], ["navigate", "n"], ["dismiss"], ["back"], ["back"], ["dismiss"]]),
    ("params are compared without normalization when returning to the root", [{"route": "s", "params": {"q": "が"}}, {"route": "t"}], 0, [
        ["navigate", "s", {"q": "か\u3099"}, "root"], ["select", 0], ["select", 0]]),
    ("root while another tab has a modal open leaves that tab as it is", ROOTS3, 2, [
        ["navigate", "m", None, "modal"], ["select", 0], ["navigate", "a"], ["navigate", "search", None, "root"], ["select", 2]]),
    ("a single tab app", [{"route": "only"}], 0, [["select", 0], ["navigate", "a"], ["select", 0], ["navigate", "only", None, "root"]]),
    ("sheet opens on the selected tab with its detents", [{"route": "home"}, {"route": "me"}], 1, [
        ["navigate", "絞り込み", None, "sheet", ["large"]], ["dismiss"]]),
    ("root with empty params (params not written in JSON) returns to the tab's first screen without rebuilding (#521)", ROOTS3, 0, [
        ["navigate", "cart"], ["navigate", "search", {}, "root"], ["navigate", "search", {}, "root"], ["select", 1],
        ["navigate", "home", {}, "root"]]),
    ("OS back on another tab's first screen moves to the start tab; stacked screens and the start tab itself do not",
     [{"route": "home"}, {"route": "search"}, {"route": "me"}], 1, [
        ["navigate", "detail"], ["backToStart", 1], ["backToStart", 0], ["navigate", "filter", None, "modal"], ["backToStart", 0],
        ["select", 2], ["backToStart", 0], ["backToStart", 0], ["select", 2], ["backToStart", 7], ["select", 2], ["backToStart", -1],
        ["select", 2], ["navigate", "絞り込み", None, "sheet", ["medium"]], ["backToStart", 0], ["dismiss"], ["backToStart", 0]]),
]

tab_cases = []
for name, roots, selected, events in tab_specs:
    t = Tabs(roots, selected)
    steps = []
    for e in events:
        changed = t.apply(e)
        steps.append({"event": e, "changed": changed, **t.snapshot()})
    t0 = Tabs(roots, selected)
    tab_cases.append({"name": name, "roots": roots, "selected": selected, "initial": t0.snapshot(), "steps": steps})

tabs_table = {
    "description": "タブごとの画面の履歴（SduiTabNavigation。仕様 18.1 節）。roots（タブの最初の画面の route・params）と selected で作り、steps の event を順に当てる。event は [select, 添字]・[navigate, route, params?, presentation?, detents?]（params の {} は JSON で params を書かなかった navigate がパーサーから届く形）・[back]・[dismiss]（back・dismiss は選んでいるタブの履歴に当てる）・[backToStart, 添字]（OS の戻る操作を選んでいるタブの最初の画面で受けた。最初の画面だけなら添字のタブに移る）。changed は選択か履歴が変わったか。stacks はタブごとの履歴を navigation-stack と同じ形（\"id route\"、モーダルは route の前に +、params があれば後ろに正規化した JSON、シートの始まりはさらに後ろに sheet:高さ）で書いたもの",
    "cases": tab_cases,
}


# ---- links.json --------------------------------------------------------------
# 期待値は仕様 18.2 節から手で書く（参照実装は持たない）。


def target(route, params=None, presentation="push"):
    return {"route": route, "params": params, "presentation": presentation}


def item(i):
    return target("item", {"id": i})


SHOP_PARAMS = {
    "name": "{name}", "label": "店: {name}", "q": "{q}", "flag": "{flag}", "missing": "{nope}", "both": "{name}-{q}",
    "literal": "{not a name}", "brace": "{", "nested": [{"n": "{name}"}], "count": 3, "on": True,
}


def shop(name, q=None, flag=None):
    return target("shop", {
        "name": name, "label": "店: " + name, "q": q, "flag": flag, "missing": None, "both": name + "-" + (q or ""),
        "literal": "{not a name}", "brace": "{", "nested": [{"n": name}], "count": 3, "on": True,
    })


def many_links(n):
    return [{"pattern": f"/p/{i}", "route": f"p{i}"} for i in range(n)]


links_cases = [
    {
        "name": "path patterns from web, custom-scheme and bare-path URLs",
        "links": [
            {"pattern": "/items/{id}", "route": "item", "params": {"id": "{id}"}},
            {"pattern": "/news", "route": "news", "presentation": "modal"},
        ],
        "issues": [],
        "matches": [
            {"url": "https://example.com/items/42", "expect": item("42")},
            {"url": "https://example.com/items/42/", "expect": item("42")},
            {"url": "https://example.com//items//42", "expect": item("42")},
            {"url": "HTTPS://Example.COM:8443/items/42", "expect": item("42")},
            {"url": "http://example.com/items/42#reviews", "expect": item("42")},
            {"url": "/items/42", "expect": item("42")},
            {"url": "myapp://items/42", "expect": item("42")},
            {"url": "myapp:///items/42", "expect": item("42")},
            {"url": "my-app.v2+x://items/42", "expect": item("42")},
            {"url": "https://example.com/Items/42", "expect": None},
            {"url": "https://example.com/items", "expect": None},
            {"url": "https://example.com/items/42/reviews", "expect": None},
            {"url": "https://example.com/news?from=push#top", "expect": target("news", None, "modal")},
            {"url": "items/42", "expect": None},
            {"url": "", "expect": None},
            {"url": "1app://items/42", "expect": None},
            {"url": "mailto:items/42", "expect": None},
            {"url": "https://example.com?x=/items/42", "expect": None},
            {"url": "//example.com/items/42", "expect": None},
            {"url": "MYAPP://items/42", "expect": item("42")},
            {"url": "?q=1", "expect": None},
            {"url": "#x", "expect": None},
        ],
    },
    {
        "name": "percent-encoding, query values and params templates",
        "links": [{"pattern": "/shop/{name}", "route": "shop", "params": SHOP_PARAMS}],
        "issues": [],
        "matches": [
            {"url": "/shop/%E3%82%AB%E3%83%95%E3%82%A7?q=a+b%26c", "expect": shop("カフェ", "a b&c")},
            {"url": "/shop/カフェ", "expect": shop("カフェ")},
            {"url": "/shop/a%2Fb", "expect": shop("a/b")},
            {"url": "/shop/a+b", "expect": shop("a+b")},
            {"url": "/shop/%e3%82%ab", "expect": shop("カ")},
            {"url": "/shop/%zz", "expect": None},
            {"url": "/shop/%E3%82", "expect": None},
            {"url": "/shop/%ED%A0%80", "expect": None},
            {"url": "/shop/100%", "expect": None},
            {"url": "/shop/x?q=%zz&q=second", "expect": shop("x", "second")},
            {"url": "/shop/x?q=1&q=2", "expect": shop("x", "1")},
            {"url": "/shop/x?name=evil&flag", "expect": shop("x", None, "")},
            {"url": "/shop/x?=v&&q=", "expect": shop("x", "")},
            {"url": "/shop/%E3%81%8B%E3%82%99", "expect": shop("\u304b\u3099")},
            {"url": "/shop/%E2%9D%A4%EF%B8%8F", "expect": shop("\u2764\ufe0f")},
            {"url": "/shop/%F0%9F%91%8D%F0%9F%8F%BD", "expect": shop("👍🏽")},
            {"url": "/shop/%C0%80", "expect": None},
            {"url": "/shop/%F4%90%80%80", "expect": None},
            {"url": "/shop/%ED%BF%BF", "expect": None},
            {"url": "/shop/a%4", "expect": None},
            {"url": "/shop/%EF%BB%BF", "expect": shop("\ufeff")},
            {"url": "/shop/%00", "expect": shop("\u0000")},
            {"url": "/shop/x?q=%2B", "expect": shop("x", "+")},
            {"url": "/shop/x?%zz=1&q=ok", "expect": shop("x", "ok")},
            {"url": "/shop/x?q=%FF&q=ok", "expect": shop("x", "ok")},
        ],
    },
    {
        "name": "literal segments compare code points without normalizing",
        "links": [{"pattern": "/が/%E3%83%9A%E3%83%BC%E3%82%B8", "route": "ga"}],
        "issues": [],
        "matches": [
            {"url": "/%E3%81%8C/ページ", "expect": target("ga")},
            {"url": "/が/ページ", "expect": target("ga")},
            {"url": "/か%E3%82%99/ページ", "expect": None},
        ],
    },
    {
        "name": "the first matching link decides, and canOpen can refuse it",
        "links": [
            {"pattern": "/a/{x}", "route": "first", "params": "{x}"},
            {"pattern": "/a/b", "route": "second"},
            {"pattern": "/", "route": "home", "presentation": "root"},
        ],
        "issues": [],
        "matches": [
            {"url": "/a/b", "expect": target("first", "b")},
            {"url": "/a/b", "canOpen": ["second", "home"], "expect": None},
            {"url": "/a/b", "canOpen": ["first"], "expect": target("first", "b")},
            {"url": "https://example.com", "expect": target("home", None, "root")},
            {"url": "https://example.com/", "expect": target("home", None, "root")},
            {"url": "https://example.com:8443", "expect": target("home", None, "root")},
            {"url": "myapp://", "expect": target("home", None, "root")},
            {"url": "/", "expect": target("home", None, "root")},
            {"url": "/?tab=x", "expect": target("home", None, "root")},
        ],
    },
    {
        "name": "links that are not an array",
        "links": {"pattern": "/a", "route": "a"},
        "issues": ["invalidApp@links"],
        "matches": [{"url": "/a", "expect": None}],
    },
    {"name": "null links", "links": None, "issues": [], "matches": [{"url": "/", "expect": None}]},
    {
        "name": "unreadable links are skipped and reported",
        "links": [
            "items",
            {"pattern": "items/{id}", "route": "a"},
            {"pattern": "/a?b", "route": "a"},
            {"pattern": "/a#b", "route": "a"},
            {"pattern": "/a/{1x}", "route": "a"},
            {"pattern": "/{a}/{a}", "route": "a"},
            {"pattern": "/x{a}", "route": "a"},
            {"pattern": "/{}", "route": "a"},
            {"pattern": "/%zz", "route": "a"},
            {"pattern": 3, "route": "a"},
            {"route": "a"},
            {"pattern": "/ok"},
            {"pattern": "/ok", "route": ""},
            {"pattern": "/ok", "route": 1},
            {"pattern": "/ok", "route": "ok", "presentation": "fade", "extra": 1},
            {"pattern": "/{id}", "route": "id", "params": None, "presentation": None},
            {"pattern": "/s/t", "route": "s", "presentation": "sheet"},
        ],
        "issues": [
            "invalidApp@links.0", "invalidApp@links.1.pattern", "invalidApp@links.2.pattern", "invalidApp@links.3.pattern",
            "invalidApp@links.4.pattern", "invalidApp@links.5.pattern", "invalidApp@links.6.pattern", "invalidApp@links.7.pattern",
            "invalidApp@links.8.pattern", "invalidApp@links.9.pattern", "invalidApp@links.10.pattern", "invalidApp@links.11.route",
            "invalidApp@links.12.route", "invalidApp@links.13.route", "invalidApp@links.14.extra", "invalidApp@links.14.presentation",
        ],
        "matches": [
            {"url": "/ok", "expect": target("ok")},
            {"url": "/z", "expect": target("id")},
            {"url": "/s/t", "expect": target("s", None, "sheet")},
        ],
    },
    {"name": "99 links (one under the cap)", "links": many_links(99), "issues": [], "matches": [{"url": "/p/98", "expect": target("p98")}]},
    {"name": "100 links (the cap)", "links": many_links(100), "issues": [], "matches": [{"url": "/p/99", "expect": target("p99")}]},
    {
        "name": "101 links (one over the cap): the last is skipped",
        "links": [{"pattern": 1}] + many_links(101),
        "issues": ["invalidApp@links.0.pattern", "invalidApp@links.0.route", "invalidApp@links.101"],
        "matches": [{"url": "/p/99", "expect": target("p99")}, {"url": "/p/100", "expect": None}],
    },
]

links_table = {
    "description": "URL から開く画面の対応表（SduiDeepLinks。仕様 18.2 節）。links（アプリの骨格の links の値）を SduiDeepLinks.parse で読んだ報告が issues（code@場所）。matches の url を match に渡した結果が expect（route・params・presentation。当たらなければ null）。canOpen があれば、その route だけを開けるとする（無ければどれも開ける）。",
    "cases": links_cases,
}


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def main():
    check = "--check" in sys.argv
    ok = True
    for name, table in (("app.json", app_table), ("tabs.json", tabs_table), ("links.json", links_table)):
        path = ROOT / name
        text = dump(table)
        if check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                print(f"{path} is out of date; run python3 schema/tools/gen_app.py")
                ok = False
        else:
            path.write_text(text, encoding="utf-8")
    sys.exit(0 if ok else 1)


main()
