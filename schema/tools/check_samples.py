"""共有の見本・テスト表の入力を、JSON Schema（schema/sdui.schema.json）にかけて確かめる。

スキーマと両実装の読み方がずれていないかを見る（仕様 6 節の「スキーマと報告の関係」）。

- 報告の無い入力は、スキーマに通る。
- 形の誤り（STRUCTURAL・invalidProp・invalidTheme）の報告は、報告の場所ごとに確かめる。スキーマが
  その場所かその下で断っていること（`required` と `additionalProperties` は、足りない・余計なキーの場所）。
  1 つの入力に誤りがいくつあっても、どれか 1 つで断られているだけでは通さない。
- 実行時の値で決まる報告（RUNTIME_ONLY）の場所は、スキーマが断らない。
- samples/compat/ の凍結した配信済みの JSON は、SHA256SUMS のとおり変わっておらず、スキーマに通る（仕様 17 節）。
  SHA256SUMS そのもののダイジェストは FROZEN に書く（JSON と SHA256SUMS を一緒に書き換えても赤になる）。
- samples/ のファイルは、どれも CHECKED か SKIPPED（理由つき）のどちらかに入っている。

    python3 schema/tools/check_samples.py        # jsonschema（pip install jsonschema）が要る
"""
import glob
import hashlib
import json
import os
import sys

import jsonschema

# 部品の展開の深さの表（components.json）は、JSON の入れ子が数百段ある。jsonschema は 1 段に何段も再帰する。
sys.setrecursionlimit(20000)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
with open(os.path.join(ROOT, "sdui.schema.json"), encoding="utf-8") as f:
    SCHEMA = json.load(f)
jsonschema.Draft202012Validator.check_schema(SCHEMA)


def validator(name):
    return jsonschema.Draft202012Validator({"$ref": "#/$defs/" + name, "$defs": SCHEMA["$defs"]})


ROOT_VALIDATOR = jsonschema.Draft202012Validator(SCHEMA)
PROPS = {
    "text": "textProps", "markdown": "markdownProps", "html": "htmlProps", "image": "imageProps", "video": "videoProps", "icon": "iconProps", "button": "buttonProps", "column": "linearProps",
    "row": "rowProps", "stack": "stackProps", "firstFit": "firstFitProps", "spacer": "spacerProps", "scroll": "scrollProps",
    "divider": "dividerProps", "progress": "progressProps", "skeleton": "skeletonProps", "marquee": "marqueeProps", "confetti": "confettiProps", "qrCode": "qrCodeProps", "barcode": "barcodeProps", "table": "tableProps", "chart": "chartProps", "list": "listProps", "grid": "gridProps", "textField": "textFieldProps",
    "toggle": "toggleProps", "panel": "panelProps", "picker": "pickerProps", "datePicker": "datePickerProps", "calendar": "calendarProps", "map": "mapProps", "slider": "sliderProps", "pager": "pagerProps", "swipeCards": "swipeCardsProps",
}
V = {name: validator(name) for name in set(PROPS.values()) | {"document", "node", "actionList", "props", "theme", "dataSource", "app", "links", "componentLibrary"}}
# スキーマで確かめる報告。式・評価・実行の報告は、スキーマでは決まらない。
CHECKED_CODES = {
    "invalidVersion", "invalidState", "invalidNode", "invalidAction", "invalidDataSource", "invalidProp", "invalidTheme",
    "invalidNavigation",
}

# 報告のうち、スキーマでは断れないもの（実行時の値で決まるもの）: 行の名前 → (理由, 報告)。スキーマはその場所を断らない。
THEME_REASON = "トークンがテーマにあるかは、アプリが渡すテーマで決まる"
OPTION_REASON = "選択肢の value が前と等しいか（式の ==。1 と 1.0、-0 と 0 も等しい）は、スキーマでは要素の一部だけを比べられない"
DATE_REASON = "暦に無い日（2 月 30 日）と min・max の前後は、正規表現のスキーマでは断れない"
KEY_REASON = "key で引いた値が使えるか・重なるかは、items の要素（実行時のデータ）で決まる"
RUNTIME_USED = set()
TRANSITION_REASON = "スキーマは ${} の文字列をどこでも式として通すが、ノードの transition は式を評価しない（文字列のまま読んで報告する）"
COMPONENT_REASON = "部品の名前と引数の名前が components の定義にあるかは、JSON Schema で書けない（別の場所の値と比べる）"
EXPANSION_REASON = "部品の循環・入れ子の深さ・展開の回数・展開したあとの木の深さは、部品を展開してから決まる"
GRADIENT_REASON = "グラデーションの stops の数と色の数の一致・小さい順と、from と to が違うことは、JSON Schema で書けない"
QR_REASON = "QR の上限は UTF-8 のバイト数と誤り訂正の段階の組で決まる（スキーマの maxLength は文字数しか数えない）"
BARCODE_REASON = "value は式でも書けるので、符号にできる文字と長さは描くときに見る（スキーマは文字を見ない）"
TABLE_REASON = "行のセルの数と列の数の比べは、スキーマでは書けない（columns は式でも書ける）"
TABLE_KEY_REASON = "オブジェクトの行のセルは列の key のパスで引くので、どのキーがセルかはスキーマでは決まらない"
CHART_ITEM_REASON = "項目の名前と値は label・series の value のパスで引くので、どのキーが名前・値かはスキーマでは決まらない"
CHART_REASON = "円・ドーナツで 2 つ目からの系列を使わないこと・min と max の大小は、ほかの props との組み合わせで決まる（スキーマは組み合わせを見ない）"
RUNTIME_ONLY = {
    "chart.json: chart: bad values are reported and missing": (CHART_ITEM_REASON, [
        "invalidProp@props.items.0.l", "invalidProp@props.items.0.v", "invalidProp@props.items.1.l", "invalidProp@props.items.1.v",
        "invalidProp@props.items.2.v"]),
    "chart.json: chart: pie uses the first series and reports the rest and negative values": (
        CHART_REASON, ["invalidProp@props.series", "invalidProp@props.items.1.v"]),
    "chart.json: chart: min not below max is reported and both are dropped": (CHART_REASON, ["invalidProp@props.max"]),
    "text-format.json: markdown: spans wins and format is reported": (
        "spans と format の組み合わせは描くときに決める（仕様 13.6 節。スキーマは組み合わせを見ない）", ["invalidProp@props.format"]),
    "text-format.json: value: array value is reported": ("埋め込んだ値の型は state で決まる", ["invalidProp@props.text"]),
    "text-format.json: value: whole object is reported": ("埋め込んだ値の型は state で決まる", ["invalidProp@props.text"]),
    "text-format.json: value: marks are not counted for the length": ("埋め込んだ値の長さは state で決まる", ["invalidProp@props.text"]),
    "text-format.json: markdown: 20001 characters are cut and reported": (
        "format は式でも書けるので、text の長さの上限は描くときに見る（仕様 13.6 節）", ["invalidProp@props.text"]),
    "text-format.json: markdown: 1001 parts are capped and reported": (
        "部分の数は Markdown を読んでから決まる（仕様 13.6 節）", ["invalidProp@props.text"]),
    "qr-code.json: qrCode: 2332 bytes are too long at medium and reported": (QR_REASON, ["invalidProp@props.value"]),
    "qr-code.json: qrCode: 1274 bytes are too long at high": (QR_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: 81 characters are reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: Japanese is reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: an emoji is reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: NFD kana are reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: a tab is reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: an emoji with a variation selector is reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "barcode.json: barcode: full-width digits are reported": (BARCODE_REASON, ["invalidProp@props.value"]),
    "table.json: table: long array rows are cut and reported": (TABLE_REASON, ["invalidProp@props.rows.0"]),
    "table.json: table: 13 columns keep the first 12 and are reported": (TABLE_REASON, ["invalidProp@props.rows.0"]),
    "table.json: table: onRowTap rows keep the written row and its index (extra cells, a skipped row, object rows)": (TABLE_REASON, ["invalidProp@props.rows.0"]),
    "table.json: table: array cells are reported and empty, object cells are cell objects": (TABLE_KEY_REASON, ["invalidProp@props.rows.1.a"]),
    "table.json: table: frozenColumns at or over the column count is held to count - 1": (
        "frozenColumns の上限は columns の数で決まり、スキーマは 0〜11 しか見ない", ["invalidProp@props.frozenColumns"],
    ),
    "table.json: table: frozenColumns on a single column is reported and 0": (
        "frozenColumns の上限は columns の数で決まり、スキーマは 0〜11 しか見ない", ["invalidProp@props.frozenColumns"],
    ),
    "qr-code.json: qrCode: 778 kana (2334 bytes) are too long at medium": (QR_REASON, ["invalidProp@props.value"]),
    "qr-code.json: qrCode: an emoji that ends at 1274 bytes is too long at high": (QR_REASON, ["invalidProp@props.value"]),
    "markdown.json: markdown: cap+1 parts are joined into one plain part": (
        "部分の数は Markdown を読んでから決まる（仕様 13.7 節）", ["invalidProp@props.text"]),
    "html.json: html: cap+1 parts are joined into one plain part": (
        "部分の数は HTML を読んでから決まる（仕様 13.7.1 節）", ["invalidProp@props.text"]),
    "documents.json: transition: null の edge・duration・curve は既定値で報告しない。小数の長さはそのまま。transition は ${} を評価しない（仕様 1.1 節）": (TRANSITION_REASON, ["invalidNode@body.children.2.transition"]),
    "components.json: components に無い名前は報告して読み飛ばす。名前は正規化しない（NFD の「か + U+3099」と NFC の「が」は別）": (
        COMPONENT_REASON, ["invalidNode@body.children.0.type", "invalidNode@body.children.2.type", "invalidNode@body.children.4.type"]),
    "components.json: 宣言に無い引数・オブジェクトでない args・使う所に書けないキーは報告して除く（ノードは読む）": (
        COMPONENT_REASON, ["invalidNode@body.children.0.args.b", "invalidNode@body.children.0.args.ｂ"]),
    "components.json: 部品の中身の誤りは定義の場所に 1 回だけ報告する（使わない部品も確かめる）": (
        COMPONENT_REASON, ["invalidNode@components.nested.body.children.0.type", "invalidNode@components.nested.body.children.1.args.z"]),
    "components.json: 定義の形の誤り: body が無い・ノードでない部品は使う所で黙って読み飛ばす。中身のルートに visible・sticky は書けない。中身のルートを部品にはできない": (
        COMPONENT_REASON, ["invalidNode@body.children.6.type"]),
    "components.json: components がオブジェクトでなければ報告して、部品は無いものとする": (COMPONENT_REASON, ["invalidNode@body.children.0.type"]),
    "components.json: 循環する部品は、2 回目に出てきた所を報告して読み飛ばす": (
        EXPANSION_REASON, ["invalidNode@body.children.0.children.0.children.1.type", "invalidNode@body.children.1.children.0.type",
                           "invalidNode@body.children.2.template.type"]),
    "components.json: 展開して作るノードの数: cap+1 のノードから読み飛ばし、最初の 1 つだけを報告する": (EXPANSION_REASON, ["invalidNode@body.children.100"]),
    "components.json: 展開したあとの木の深さ: cap+1（513 段目）を報告して読み飛ばす": (EXPANSION_REASON, ["invalidNode@body" + ".children.0" * 512]),
    "components.json: 展開の回数は子 → スロット（キーの UTF-16 の順）で数える": (EXPANSION_REASON, ["invalidNode@body.children.26.\ufffd.type"]),
    "components.json: ノード単体（旧形式）のルートに書いた components は部品として読まない": (COMPONENT_REASON, ["invalidNode@body.children.0.type"]),
    "components.json: args は使う側のスコープで評価し、書かなかった引数だけを既定値にする（既定値の式は評価しない。null は null のまま）": (
        COMPONENT_REASON, ["invalidNode@body.children.5.args.\u304b\u3099"]),
    "components.json: 部品の入れ子: cap+1（9 段）は 9 段目を報告して読み飛ばす": (
        EXPANSION_REASON, ["invalidNode@body.children.0" + ".children.0" * 8 + ".type"]),
    "components.json: 展開の回数: cap+1（1001 回目）を報告して読み飛ばす": (EXPANSION_REASON, ["invalidNode@body.children.19.type"]),
    "components.json: 部品が無い画面の @component/ も、無い部品として報告する": (COMPONENT_REASON, ["invalidNode@body.children.0.type"]),
    "style.json: gradient: stops with a different count are reported and evenly spaced": (GRADIENT_REASON, ["invalidProp@props.background.linear.stops"]),
    "style.json: gradient: descending stops are reported": (GRADIENT_REASON, ["invalidProp@props.background.linear.stops"]),
    "style.json: gradient: the same from and to is reported and goes top to bottom": (GRADIENT_REASON, ["invalidProp@props.background.linear.to"]),
    "style.json: gradient: only center is the same point, reported and top to bottom": (GRADIENT_REASON, ["invalidProp@props.background.linear.to"]),
    "inputs.json: datePicker: max before min is reported and max is not used": (DATE_REASON, ["invalidProp@props.max"]),
    "inputs.json: datePicker: a bad min is reported": (DATE_REASON, ["invalidProp@props.min"]),
    "calendar.json: calendar: max before min is reported and max is not used": (DATE_REASON, ["invalidProp@props.max"]),
    "calendar.json: calendar: disabledDates: a day not in the calendar is reported and skipped": (DATE_REASON, ["invalidProp@props.disabledDates.0"]),
    "calendar.json: calendar: labels: a key not in the calendar is reported": (DATE_REASON, ["invalidProp@props.labels.2026-02-30"]),
    "slider.json: slider: max under min is reported and becomes min": ("max と min の大小は、スキーマでは比べられない", ["invalidProp@props.max"]),
    "slider.json: slider: min over the default max needs max": ("max と min の大小は、スキーマでは比べられない", ["invalidProp@props.max"]),
    "inputs.json: textField: maxRows less than minRows uses minRows": ("maxRows と minRows の大小は、スキーマでは比べられない", ["invalidProp@props.maxRows"]),
    "inputs.json: textField: a secure field has one line": ("secure と行数の組み合わせは、スキーマでは書かない（どちらかを書き忘れた形と見分けられない）", ["invalidProp@props.maxRows", "invalidProp@props.minRows"]),
    "inputs.json: picker: a value equal to an earlier one is reported and skipped (the first wins)": (OPTION_REASON, ["invalidProp@props.options.1.value", "invalidProp@props.options.3.value"]),
    "inputs.json: picker: -0 and 0 are the same value": (OPTION_REASON, ["invalidProp@props.options.1.value"]),
    "inputs.json: picker: the label of a skipped element is not checked": (OPTION_REASON, ["invalidProp@props.options.1.value"]),
    "basic.json: theme: an unknown token falls back to the default": (THEME_REASON, ["invalidProp@props.minLength"]),
    "inputs.json: toggle: tint token not in the theme": (THEME_REASON, ["invalidProp@props.tint"]),
    "map.json: map: a pin tint token not in the theme is reported": (THEME_REASON, ["invalidProp@props.pins.0.tint"]),
    "spans.json: spans: unknown tokens are reported": (THEME_REASON, ["invalidProp@props.spans.0.color"]),
    "style.json: theme: unknown names are reported and unset": (THEME_REASON, ["invalidProp@props.background", "invalidProp@props.cornerRadius", "invalidProp@props.padding"]),
    "style.json: cornerRadius: tokens in corners": (THEME_REASON, ["invalidProp@props.cornerRadius.bottomEnd"]),
    "style.json: theme: names are not normalized (NFD か + U+3099 is not NFC が)": (THEME_REASON, ["invalidProp@props.background"]),
    "style.json: theme: without a theme every token is reported": (THEME_REASON, ["invalidProp@props.background", "invalidProp@props.padding", "invalidProp@props.typography"]),
    "style.json: theme: unknown typography": (THEME_REASON, ["invalidProp@props.typography"]),
    "style.json: theme: an undefined shadow color token is reported and uses the default color": (THEME_REASON, ["invalidProp@props.shadow.color"]),
    "collections.json: list: a missing or unusable key falls back to the index and is reported once": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: duplicate keys fall back to the index and are reported once": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: a key starting with a combining mark is still checked for duplicates": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: the number 1 and the string \"1\" are the same key": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: -0 and 0 are the same key": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: 01 is an object key, not an index": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: row: duplicate and missing keys fall back to the index": (KEY_REASON, ["invalidProp@props.key"]),
    "collections.json: list: missing and duplicate keys are each reported once": (KEY_REASON, ["invalidProp@props.key"]),
    "style.json: theme: names and kinds are case-sensitive": (THEME_REASON, ["invalidProp@props.background"]),
    "styles.json: an unknown name is reported and skipped": (THEME_REASON, ["invalidProp@props.style.0"]),
    "styles.json: names are case sensitive": (THEME_REASON, ["invalidProp@props.style"]),
    "styles.json: names are not normalized (NFD is not NFC)": (THEME_REASON, ["invalidProp@props.style"]),
    "styles.json: an emoji name without the variation selector is another name": (THEME_REASON, ["invalidProp@props.style"]),
    "styles.json: 33 names: the 33rd is not used and it is reported once": ("配列の名前の数の上限は、スキーマに書いていない", ["invalidProp@props.style"]),
    "theme.json: defaults: names not in styles and wrong values are reported; a string or an array is kept even when no name is usable; null is skipped": ("defaults の名前が styles にあるかは、スキーマでは決まらない", ["invalidTheme@theme.defaults.a"]),
}

# スキーマにかけない表と、その理由。
SKIPPED = {
    "locale/tags.json": "言語タグの読み方と URL に ?locale= を付ける規則の表（文字列だけで、画面ドキュメントを持たない）",
    "locale/match.json": "配信が画面の言語の版を選ぶ規則の表（見出しとクエリの文字列だけで、画面ドキュメントを持たない）",
    "refresh/interval.json": "式で書いた refreshInterval を評価した値（実行時の値）から間隔を決める表（宣言の形は parse/documents.json）",
    "screen-test-ids/near.json": "画面のテストで無い id に添える近い id の表（id の文字列だけで、画面ドキュメントを持たない。#1405）",
    "inputs/picker-model-random.json": "picker の選んでいる選択肢と選んだときに書く値の、Lean の模型（formal/inputs の Picker.lean）が決めた表（実行時の値）",
    "inputs/pager-model-random.json": "pager の page・settle の、Lean の模型（formal/pages）が決めた表（実行時の値）",
    "swipe/deck-model-random.json": "swipeCards の top・current・decide の、Lean の模型（formal/pages）が決めた表（JSON の入力が無い）",
    "inputs/fields-model-random.json": "textField の受け付けと datePicker の日付の、Lean の模型（formal/inputs）が決めた表（実行時の値）",
    "inputs/slider-model-random.json": "slider の値の読み方と動かしたときに書く値の、Lean の模型（formal/slider）が決めた表（実行時の値）",
    "theme/styles-model-random.json": "名前付きのスタイルを重ねる規則の、Lean の模型（formal/styles）が決めた表（props の値はでたらめで、スキーマに合わない値もわざと入れる）",
    "layout/flow.json": "row の wrap の置き方の表（子の大きさからの計算。props の読み方は components/basic.json）",
    "layout/sizing.json": "column / row の中の大きさの判定の表（部品の種類と width・height の組み合わせ。Lean の模型 formal/layout が決めた）",
    "layout/keep-position.json": "前に項目が入っても見ている項目の位置を保つ判定の場面の表（出来事の列。Lean の模型 formal/layout が決めた）",
    "layout/flow-model-random.json": "Lean の模型（formal/layout）が決めた row の wrap の置き方の表（flow.json と同じ形）",
    "map/camera.json": "地図の縮尺とピンの置き方の表（実行時の計算。props の読み方は components/map.json）",
    "calendar/behavior.json": "calendar の升目・bind の値の読み方・押したときに書く値の表（実行時の値と日付の計算。props の読み方は components/calendar.json）",
    "calendar/model-random.json": "calendar の振る舞いの、Lean の模型（formal/calendar）が決めた表（behavior.json と同じ形）",
    "focus/registry.json": "focus が引く入力欄の表の操作の表（出来事の列。JSON の画面の外）",
    "app-types/actions.json": "custom の name と params をアプリのアクションの型に読む表（アプリの型の外の入力。画面ドキュメントの外）",
    "app-types/requests.json": "data・request の request をアプリのリクエストの型で取得する表（アプリの型の外の入力。画面ドキュメントの外）",
    "app-types/routes.json": "navigate の route と params をアプリの画面の型に当てる表（アプリの型の外の入力。画面ドキュメントの外）",
    "parse/components-model-random.json": "Lean の模型（formal/components）が決めた部品の展開の表（報告はどれも部品の名前と展開の上限で決まり、スキーマでは決まらない。入れ子が数百段ある）",
    "version/model-random.json": "Lean の模型（formal/version）が決めた version の読み方の表（JSON の書き方のまま文書に埋め込む値）",
    "stream/append.json": "mode が append のデータソースが届いた値を今の値に足す規則の表（実行時の値どうしの計算で、JSON の入力が無い）",
    "stream/append-model-random.json": "Lean の模型（formal/datasource）が決めた append の足し方の表（append.json と同じ形）",
    "async/async.json": "data.<source> の値（実行時のデータ）から描くスロットを決める表",
    "datascope/scope-model-random.json": "Lean の模型（formal/datasource の Scope.lean）が決めたノードの data の見える範囲の表（scope.json と同じ形）",
    "datascope/scope.json": "ノードに書いた data の名前の引き方の表（入力はスキーマの外の形）",
    "image/svg-sniff.json": "SVG かどうかを先頭のバイト列で見分ける表（画像のバイト列の入力。JSON の画面の外）",
    "image/svg-size.json": "SVG の描く大きさ（ピクセル）を決める表（SVG の寸法と倍率の入力。JSON の画面の外）",
    "image/zoom.json": "zoomable の image の拡大の遷移（ピンチ・ずらし・ダブルタップ）の表（JSON の入力が無い）",
    "video/playback.json": "画面の中で再生する動画の選び方の表（出来事の列で、JSON の入力が無い）",
    "video/visibility.json": "動画の枠と窓から見え方を出す表（座標の計算で、JSON の入力が無い）",
    "appear/visibility.json": "appear の見えたかの判定と動き始めの見た目の表（座標の計算で、JSON の入力が無い）",
    "marquee/offset.json": "marquee の中身の位置（時刻と幅の関数）の表（JSON の入力が無い）",
    "chart/layout.json": "chart の軸・積み上げ・円の割合・棒の位置の決め方（値の並びと描く幅の関数）の表（JSON の入力が無い。props の読み方は components/chart.json）",
    "table/cells.json": "table のセルの見た目（行・列・セルの塗りの重ね方と、色・太さのどれが勝つか）の表（入力の props の読み方は components/table.json で検査する）",
    "table/sort.json": "table の並べ替え（行の値の比べ方・bind の値の読み方・押したあとに書く値）の表（JSON の入力が無い。props の読み方は components/table.json）",
    "table/frozen.json": "table の止める列（frozenColumns）でスクロールするか・何列止めるか（列の幅と使える幅の関数）の表（JSON の入力が無い。props の読み方は components/table.json）",
    "table/words.json": "table のセルの文字を途中で折り返さないか（文字列の関数）の表（JSON の入力が無い。props の読み方は components/table.json）",
    "table/html-layout.json": "html の表の列の幅と行の高さ（測ったマスの大きさと使える幅の関数）の表（JSON の入力が無い。text の読み方は components/html.json）",
    "table/columns.json": "table の列の幅の決め方（測ったセルの幅と使える幅の関数）の表（JSON の入力が無い。props の読み方は components/table.json）",
    "barcode/code128.json": "barcode の value を符号化した線の表（文字列からの計算。props の読み方は components/barcode.json）",
    "qr/codes.json": "qrCode の value を符号化した升目の表（文字列からの計算。props の読み方は components/qr-code.json）",
    "corners/fit.json": "cornerRadius の角ごとの半径を枠に収める計算の表（枠の大きさの関数で、JSON の入力が無い）",
    "scroll-effect/transform.json": "scrollEffect の見た目の変化（スクロールの量と子の高さの関数）の表（JSON の入力が無い）",
    "scroll-effect/stretch.json": "引き伸ばす子の決め方の表（子が見えているかは実行時の値で、表に直接書く）",
    "confetti/frames.json": "confetti の片の位置・向き・色（時刻と枠の大きさの関数）の表（JSON の入力が無い）",
    "swipe/deck.json": "swipeCards の指の動きから決める値（払った向き・傾き・重ね方）の表（JSON の入力が無い）",
    "skeleton/pulse.json": "skeleton の明滅の不透明度（時刻の関数）と文字の行の幅の表（JSON の入力が無い）",
    "events/gate.json": "連打の扱いの表（時刻の列で、JSON の入力が無い）",
    "events/gate-model-random.json": "Lean の模型（formal/events）が決めた連打の扱いの表（gate.json と同じ形）",
    "events/activity.json": "列の出どころの見分けの表（出来事の列で、JSON の入力が無い）",
    "events/expire.json": "締め切りの判定の表（評価した値と時刻の列。watches のノードは、読めない onExpire を含み、報告を書かない）",
    "events/expire-model-random.json": "Lean の模型（formal/events の Expiry.lean）が決めた締め切りの判定の表（expire.json の decide と同じ形）",
    "inputs/slider.json": "slider の bind の値（state の中身）の読み方と、動かしたときに書く値の表（実行時の値。props の読み方は components/slider.json）",
    "inputs/values.json": "bind の値（state の中身）の表示と入力の受け付けの表（実行時の値）。display の行の format・locale だけは下でかける",
    "navigation-stack/stack.json": "画面の履歴の操作の表（出来事の列。画面ドキュメントの外）",
    "navigation-stack/results.json": "開いた画面から結果を返す操作の表（出来事の列。画面ドキュメントの外）",
    "navigation-stack/transitions.json": "画面の移り方（transition）を決める表（履歴の変化と開いたときの移り方。画面ドキュメントの外）",
    "navigation-stack/model-random.json": "Lean の模型（formal/navigation）が決めた画面の履歴の操作の表（出来事の列。画面ドキュメントの外）",
    "app/tabs.json": "タブごとの履歴の操作の表（出来事の列。アプリの骨格の外）",
    "app/tabs-model-random.json": "Lean の模型（formal/navigation）が決めたタブごとの履歴の操作の表（出来事の列。アプリの骨格の外）",
    "json/cases.json": "JSON そのもののパースの表（文字列の入力）",
    "paths/paths.json": "パスの分け方の表（文字列の入力）",
    "screen/load.json": "画面の取得の状態の移り変わりの表（出来事の列。document は中身を読まずに運ぶだけ）",
    "screen/load-model-random.json": "Lean の模型（formal/screen）が決めた画面の取得の状態の移り変わりの表（load.json と同じ形）",
    "points/points.json": "9 つの点の位置の表（名前と画面の向きの入力。JSON の画面の外）",
    "icons/lookup.json": "アイコンの名前の引き方の表（名前の集合の入力。JSON の画面の外）",
    "props/custom.json": "カスタムコンポーネントの props の読み方の表（props はアプリが決めるので、スキーマの外）",
    "state/snapshot.json": "state の保存と復元の表（保存した文字列と実行時の state）",
    "state/snapshot-model-random.json": "Lean の模型（formal/snapshot）が決めた state の保存と復元の表（snapshot.json と同じ形）",
    "expressions/*.json": "式の評価の表（式の文字列と評価のスコープ）",
    "layout/aspect-fit.json": "aspectRatio の枠の大きさの表（比と親の長さの入力。JSON の画面の外）",
    "layout/scroll-hidden.json": "scrollTo の target が firstFit の下にあるかの表（body と target の入力。JSON の画面の外）",
    "layout/scroll-spy-model-random.json": "Lean の模型（formal/scroll）が決めた scroll の section の表（scroll-spy.json と同じ形）",
    "layout/scroll-spy.json": "scroll の section を決める表（置かれた子の枠とスクロールの位置の入力。JSON の画面の外）",
    "lists/swipe.json": "一覧の行を横に払う操作の判定の表（指の動きと行の幅の入力。JSON の画面の外）",
    "lists/reorder.json": "一覧の行を指で並べ替える判定の表（指と行の枠の入力。JSON の画面の外。props は ListReorderTest が読む）",
    "lists/end-reached-model-random.json": "Lean の模型（formal/scroll）が決めた一覧の末尾の判定の表（end-reached.json の cases と同じ形）",
    "lists/end-reached.json": "一覧の末尾の判定の表（描かれた・消えた項目の添字の列。props.endThreshold の行は下でかける）",
    "lists/bottom-anchor.json": "下から並べる一覧の判定の表（スクロールの位置と大きさの入力。JSON の画面の外）",
}

failures = []
counts = {"accepted": 0, "located": 0}


def flatten(errors):
    for e in errors:
        yield e
        yield from flatten(e.context or [])


def rejected_locations(v, value, prefix):
    """スキーマが断った場所（`prefix` からのドット区切り）の集まり。"""
    out = set()
    for e in flatten(v.iter_errors(value)):
        path = ".".join([prefix] + [str(p) for p in e.absolute_path]) if prefix else ".".join(str(p) for p in e.absolute_path)
        out.add(path)
        if e.validator == "required" and isinstance(e.instance, dict):
            out.update(f"{path}.{k}" if path else k for k in e.validator_value if k not in e.instance)
        if e.validator == "additionalProperties" and isinstance(e.instance, dict):
            allowed = set((e.schema.get("properties") or {}).keys())
            out.update(f"{path}.{k}" if path else k for k in e.instance if k not in allowed)
    return out


def covered(location, rejected):
    return any(r == location or r.startswith(location + ".") for r in rejected)


def check(label, v, value, issues, prefix="", runtime=()):
    """報告（`code@location` の列）とスキーマの受け付けが合うかを確かめる。

    `runtime` の報告は実行時の値で決まるもので、スキーマはその場所を断らない。
    """
    located = [tuple(i.split("@", 1)) for i in issues if i not in runtime]
    located = [(code, loc) for code, loc in located if code in CHECKED_CODES]
    if not located:
        error = jsonschema.exceptions.best_match(v.iter_errors(value))
        if error is not None:
            failures.append(f"{label}: schema rejects ({error.json_path}: {error.message[:120]})")
        counts["accepted"] += 1
        return
    rejected = rejected_locations(v, value, prefix)
    for code, loc in located:
        counts["located"] += 1
        if not covered(loc, rejected):
            failures.append(f"{label}: {code}@{loc} is reported, but the schema accepts that place")
    for issue in runtime:
        loc = issue.split("@", 1)[1]
        if loc in rejected:
            failures.append(f"{label}: {issue} depends on runtime values, but the schema rejects that place")


def load(rel):
    with open(os.path.join(ROOT, "samples", rel), encoding="utf-8") as f:
        return json.load(f)


checked = set()


def checked_file(rel):
    checked.add(rel)
    return load(rel)


# 見本の画面: 報告なしで読める（SharedTableTests の testDocumentSamplesParseCleanly と同じ）。
for path in sorted(glob.glob(os.path.join(ROOT, "samples", "documents", "*.json"))):
    rel = "documents/" + os.path.basename(path)
    check(rel, ROOT_VALIDATOR, checked_file(rel), [])

# 式を評価する場所ごとに読める値の表の画面: 報告なしで読める。
check("scopes/render.json", ROOT_VALIDATOR, checked_file("scopes/render.json")["document"], [])

# レイアウトの表の画面: 報告なしで読める。
def node_ids(node):
    if not isinstance(node, dict):
        return []
    found = [node["id"]] if isinstance(node.get("id"), str) else []
    for child in node.get("children", []):
        found += node_ids(child)
    # list・grid・pager の項目（template）も測れる。項目を 1 つにして、id が 1 回だけ描かれるようにする。
    found += node_ids(node.get("template"))
    # 空のときの部品（swipeCards を払い終えたときなど）も測れる。描くのは template か empty のどちらか一方。
    found += node_ids(node.get("empty"))
    # async の状態のスロットも測れる。描くのは今の状態の 1 つだけだが、id は状態をまたいでも一意にする。
    for slot in ("loading", "error", "content"):
        found += node_ids(node.get(slot))
    return found


# env.now を読むかの表の画面: スキーマに通る（env・delay・watched の行は実行時の値なのでかけない）。
for c in checked_file("screen/now.json")["reads"]:
    check("now: " + c["name"], ROOT_VALIDATOR, c["document"], [])

# state を読む範囲の表の画面: スキーマに通る（issues の行はその場所を断る。changes の行は実行時の値なのでかけない）。
for c in checked_file("screen/state-reads.json")["nodes"]:
    check("state-reads: " + c["name"], ROOT_VALIDATOR, c["document"], c.get("issues", []))
for c in checked_file("screen/state-reads.json")["dataNodes"]:
    check("state-reads (data): " + c["name"], ROOT_VALIDATOR, c["document"], c.get("issues", []))
for key in ("nodes", "dataNodes"):
    for c in checked_file("screen/reads-model-random.json")[key]:
        check(f"reads-model-random ({key}): " + c["name"], ROOT_VALIDATOR, c["document"], c.get("issues", []))

# 画面のユニットテストの表（docs/spec/screen-tests.md）の画面: スキーマに通る（issues の行はその場所を断る。テストの手順は実行時の値なのでかけない）。
for c in checked_file("screen-tests/basic.json")["cases"]:
    check("screen-tests: " + c["name"], ROOT_VALIDATOR, c["screen"], c.get("issues", []))

# 画面の状態をたどる検査の表（docs/spec/screen-explore.md）の画面: スキーマに通る。
for c in checked_file("screen-explore/basic.json")["cases"]:
    check("screen-explore: " + c["name"], ROOT_VALIDATOR, c["screen"], [])

# 貼り付く子の区切りの表の画面: 報告なしで読める。body は scroll。
for c in checked_file("layout/sticky.json")["cases"]:
    check("sticky: " + c["name"], ROOT_VALIDATOR, c["document"], [])
    if c["document"]["body"].get("type") != "scroll":
        failures.append(f"sticky: {c['name']}: body needs to be a scroll")

# scrollTo の key が指す先の表: 画面は報告なしで読める。body は scroll。
for c in checked_file("layout/scroll-to.json")["cases"]:
    if "document" in c:
        check("scroll-to: " + c["name"], ROOT_VALIDATOR, c["document"], [])
        if c["document"]["body"].get("type") != "scroll":
            failures.append(f"scroll-to: {c['name']}: body needs to be a scroll")
    elif not isinstance(c.get("entries"), list):
        failures.append(f"scroll-to: {c['name']}: needs a document or entries")

# scrollState の読み方の表: body の scroll の props として、報告とスキーマが合う（list・grid も同じ定義を使う）。
for c in checked_file("layout/scroll-state.json")["parse"]:
    document = {"version": 1, "body": {"type": "scroll", "props": c["props"]}}
    check("scroll-state: " + c["name"], ROOT_VALIDATOR, document, c["issues"])

for c in checked_file("layout/frames.json")["cases"] + checked_file("layout/linear-model-random.json")["cases"]:
    label = "layout: " + c["name"]
    check(label, ROOT_VALIDATOR, c["document"], [])
    # 同じ id が 2 つあると、測った枠がどちらのものか分からない。比べる id は画面にあること。
    ids = node_ids(c["document"]["body"])
    if len(ids) != len(set(ids)):
        failures.append(f"{label}: ids are not unique")
    # 画面の部品（@component/…）の本体の id も、展開されて描かれるので測れる。
    for component in c["document"].get("components", {}).values():
        ids += node_ids(component.get("body"))
    if c["document"]["body"].get("id") != "root":
        failures.append(f"{label}: body needs the id 'root'")
    for name in list(c["frames"]) + c.get("absent", []):
        if name not in ids:
            failures.append(f"{label}: {name} is not in the document")

# 凍結した配信済みの JSON: 消さない・書き換えない（仕様 17 節）。新しい版を凍結するときは、ディレクトリ
# （JSON・outlines.expect・SHA256SUMS）を足し、その SHA256SUMS のダイジェストをここに足す。既にある行は変えない。
FROZEN = {
    "v1": "0ea73315d75b226c6d5bec70fbaab3afe414c1d528225f9b65d249be452e0bda",
}
compat_root = os.path.join(ROOT, "samples", "compat")
on_disk = sorted(d for d in os.listdir(compat_root) if os.path.isdir(os.path.join(compat_root, d)))
for version in sorted(set(FROZEN) | set(on_disk)):
    folder = os.path.join(compat_root, version)
    if version not in on_disk:
        failures.append(f"compat/{version}: frozen version was removed")
        continue
    if version not in FROZEN:
        failures.append(f"compat/{version}: add the digest of its SHA256SUMS to FROZEN")
        continue
    with open(os.path.join(folder, "SHA256SUMS"), "rb") as f:
        sums = f.read()
    if hashlib.sha256(sums).hexdigest() != FROZEN[version]:
        failures.append(f"compat/{version}/SHA256SUMS: was changed")
        continue
    listed = {}
    for line in sums.decode("utf-8").splitlines():
        digest, name = line.split(None, 1)
        listed[name.lstrip("*")] = digest
    present = {n for n in os.listdir(folder) if n != "SHA256SUMS"}
    for name in sorted(set(listed) | present):
        rel = f"compat/{version}/{name}"
        if name not in present:
            failures.append(f"{rel}: frozen file was removed")
            continue
        if name not in listed:
            failures.append(f"{rel}: not listed in SHA256SUMS")
            continue
        with open(os.path.join(folder, name), "rb") as f:
            if hashlib.sha256(f.read()).hexdigest() != listed[name]:
                failures.append(f"{rel}: frozen file was changed")
                continue
        if name.endswith(".json"):
            check(rel, ROOT_VALIDATOR, checked_file(rel), [])
if not FROZEN:
    failures.append("compat: no frozen versions")

for c, table in [(c, t) for t in ("documents.json", "components.json") for c in checked_file("parse/" + t)["cases"]]:
    label = "parse: " + c["name"]
    if "error" in c:
        if next(iter(ROOT_VALIDATOR.iter_errors(c["input"])), None) is None:
            failures.append(f"{label}: cannot be read, but the schema accepts it")
        continue
    value = c["input"]
    # ノード単体（旧形式）は body として読む。報告の場所も body から数える。
    is_document = isinstance(value, dict) and "type" not in value
    issues = c["expect"].get("issues", [])
    key = table + ": " + c["name"]
    runtime = RUNTIME_ONLY.get(key, ("", []))[1]
    if key in RUNTIME_ONLY:
        RUNTIME_USED.add(key)
        missing = [i for i in runtime if i not in issues]
        if missing:
            failures.append(f"RUNTIME_ONLY: {key} has no report {missing}")
    check(label, V["document"] if is_document else V["node"], value, issues,
          prefix="" if is_document else "body", runtime=runtime)

# 部品の束の表（component-library.json。仕様 1.6 節「部品の束」）。画面の報告は、どれも束と画面の部品の名前で決まる
# （スキーマでは決まらない）。束の報告のうち、名前で決まるもの・式の構文・新しい版は LIBRARY_RUNTIME に書く。
LIBRARY_RUNTIME = {
    "束の部品の中から画面だけの部品は使えない（束をパースしたときに報告し、画面では黙って読み飛ばす）": [
        "invalidNode@components.outer.body.children.0.type",
    ],
    "束の誤りは束の issues に 1 回だけ出し、使う画面では報告しない。中身の無い部品を使う所は黙って読み飛ばす": [
        "expressionSyntax@components.bad.body.props.text",
    ],
}
for c in checked_file("parse/component-library.json")["cases"]:
    label = "component-library: " + c["name"]
    if "libraryError" in c:
        if V["componentLibrary"].is_valid(c["library"]):
            failures.append(f"{label}: the library cannot be read, but the schema accepts it")
        continue
    value = c["input"]
    is_document = isinstance(value, dict) and "type" not in value
    issues = c["expect"].get("issues", [])
    check(label, V["document"] if is_document else V["node"], value, issues, prefix="" if is_document else "body", runtime=issues)
    check(label + " (library)", V["componentLibrary"], c["library"], c["expect"].get("libraryIssues", []),
          runtime=LIBRARY_RUNTIME.get(c["name"], []))

# navigation の表（仕様 1.4 節）。resolve の報告のうち、式の値で決まるものは NAVIGATION_RUNTIME に書く。
NAVIGATION_RUNTIME = {
    "式の値が配列なら報告してタイトル無し": ["invalidNavigation@navigation.title"],
    "アイコンの式が名前の形でなければ報告してアイコン無し": ["invalidNavigation@navigation.actions.0.icon"],
    "ボタンのバッジが配列・オブジェクトなら報告してバッジ無し（ボタンは出す）。式の値が配列・オブジェクトでも同じ": ["invalidNavigation@navigation.actions.2.badge"],
    "文字の式がオブジェクトなら報告して空文字": ["invalidNavigation@navigation.actions.0.label"],
    # id が重なるかは、配列の要素の一部（id）だけを比べることになり、スキーマでは断れない。
    "読めないボタンは読み飛ばし、元の添字で報告する（同じ id は先のものを使う）": ["invalidNavigation@navigation.actions.8.id"],
    "アイコンが読めずに残ったボタンも id を取り、後の同じ id は読み飛ばす": ["invalidNavigation@navigation.actions.1.id"],
    "絵文字の id の重なり（異体字セレクタの有無は別の id）": ["invalidNavigation@navigation.actions.1.id"],
    # ${ を含む文字列は式として通し（スキーマの unset）、名前の形かは評価した値で決まる。
    "閉じていない ${ のアイコンは構文エラーを報告し、文字のまま評価して名前の形でないので報告する": ["invalidNavigation@navigation.actions.0.icon"],
    # bind・placeholder の式の値は実行のときに決まる。
    "左のボタン: id は左右を合わせて一意で、重なったら右（actions）を使う（正規化はしない）": [
        "invalidNavigation@navigation.leadingActions.0.id", "invalidNavigation@navigation.leadingActions.3.id",
    ],
    "左のボタン: 文字の式がオブジェクトなら報告して空文字": ["invalidNavigation@navigation.leadingActions.0.label"],
    "題の画像: url の式の値が文字列でなければ報告して画像無し": ["invalidNavigation@navigation.titleImage.url"],
    "検索欄: bind の値がオブジェクトなら報告して空": ["invalidNavigation@navigation.search.bind"],
    "検索欄: placeholder の式の値が配列なら報告して空": ["invalidNavigation@navigation.search.placeholder"],
    "検索欄: bind の値が配列なら報告して空": ["invalidNavigation@navigation.search.bind"],
    "${ を含むアイコンは式として扱い、評価してから名前の形を確かめる（$${ の文字そのもの・数値）": [
        "invalidNavigation@navigation.actions.0.icon", "invalidNavigation@navigation.actions.1.icon",
    ],
}
navigation_rows = set()
for c in checked_file("navigation/navigation.json")["cases"]:
    navigation_rows.add(c["name"])
    value = c["document"]
    is_document = "type" not in value
    check("navigation: " + c["name"], V["document"] if is_document else V["node"], value, c["issues"],
          prefix="" if is_document else "body", runtime=NAVIGATION_RUNTIME.get(c["name"], []))
failures += [f"NAVIGATION_RUNTIME: no row named '{n}'" for n in NAVIGATION_RUNTIME if n not in navigation_rows]

# ライブラリは報告なしで読むが、スキーマ（と型）は書き間違いとして断る行。スキーマが断ることを確かめる。
SCHEMA_STRICTER = {
    "navigate: detents are ignored, without reports, unless presentation is sheet (spec 1.3)":
        "sheet でない navigate の detents はライブラリが読まないが、書くのは書き間違いなので、サーバの検査では断る",
    "focus: an empty id fails without asking the renderer": "focus の id は実行のときに確かめる（式で作れるため）が、空の文字列を書くのは書き間違いなので断る",
    "focus: a number id fails": "focus の id は実行のときに確かめる（式で作れるため）が、数を書くのは書き間違いなので断る",
}

for c in checked_file("actions/run.json")["cases"] + checked_file("actions/run-model-random.json")["cases"]:
    if c["name"] in SCHEMA_STRICTER:
        if V["actionList"].is_valid(c["run"]):
            failures.append(f"SCHEMA_STRICTER: {c['name']}: the schema accepts it")
        continue
    check("actions: " + c["name"], V["actionList"], c["run"], c.get("parseIssues", []), prefix="run")
    for name, value in c.get("actions", {}).items():
        check(f"actions: {c['name']}: actions.{name}", V["actionList"], value, [])

# Lean の模型（formal/state）が決めた setState の書き込みの表。
for c in checked_file("actions/setstate-model-random.json")["cases"]:
    check("actions: setstate " + c["name"], V["actionList"], c["run"], [], prefix="run")

for rel in ("data/state.json", "data/paging.json", "data/refresh.json", "data/stream.json", "data/model-random.json"):
    for c in checked_file(rel)["cases"]:
        # 表は request を省いている（使わないので）。宣言の形として確かめるために足す。
        check("data: " + c["name"], V["dataSource"], {"request": "r", **c["source"]}, [])

# 一覧の末尾の判定の表（lists/end-reached.json）の endThreshold の読み方。list と grid の props で同じ。
for row in load("lists/end-reached.json")["thresholds"]:
    for kind in ("listProps", "gridProps"):
        check(f"end-reached: {kind} {row['props']}", V[kind], row["props"], row["issues"], prefix="props")

# 一覧の見出しの区切りの表（lists/sections.json）。props を list の props としてかける。
for c in checked_file("lists/sections.json")["cases"]:
    check("sections: " + c["name"], V["listProps"], c["props"], c["issues"], prefix="props")


def option_duplicates(options):
    """picker の options のうち、value が前の要素と式の == で等しい要素の添字（文字列はそのまま、数値は -0 と 0 を同じに、bool は数値と別）。"""
    seen, dups = set(), []
    for i, item in enumerate((options or [])[:1000]):
        v = item.get("value") if isinstance(item, dict) else None
        if isinstance(v, bool):
            key = ("bool", v)
        elif isinstance(v, (int, float)):
            key = ("num", float(v) + 0.0)
        elif isinstance(v, str):
            key = ("str", v)
        else:
            continue
        if key in seen:
            dups.append(i)
        seen.add(key)
    return dups


def table_rows(rel, validator_of, value_of, prefix="props"):
    label = os.path.basename(rel)
    for c in checked_file(rel)["cases"]:
        v = validator_of(c)
        if v is None:
            continue
        name = f"{label}: {c['name']}"
        issues = c.get("issues") or []
        runtime = RUNTIME_ONLY.get(name, ("", []))[1]
        # Lean の模型が決めた list のキーの表は、どの行もキーの重なり・引けない値の報告だけ（スキーマでは断れない）。
        if label == "list-keys-model-random.json":
            runtime = [i for i in issues if i == "invalidProp@props.key"]
        # Lean の模型が決めた picker の表は、value が前の要素と等しい要素の報告だけがスキーマで断れない（OPTION_REASON）。
        if label == "picker-model-random.json":
            dups = option_duplicates(c["props"].get("options"))
            # 除いた要素の label は確かめない（13.1 節）ので、重なる要素の label が配列・オブジェクトの行はスキーマだけが断る。
            if any(isinstance(c["props"]["options"][i].get("label"), (list, dict)) for i in dups):
                continue
            runtime = [f"invalidProp@props.options.{i}.value" for i in dups]
        if name in RUNTIME_ONLY:
            RUNTIME_USED.add(name)
            missing = [i for i in runtime if i not in issues]
            if missing:
                failures.append(f"RUNTIME_ONLY: {name} has no report {missing}")
        check(name, v, value_of(c), issues, prefix=prefix, runtime=runtime)
        if "theme" in c and prefix != "theme":
            check(name + " (theme)", V["theme"], c["theme"], [])




def props_of(c):
    props = dict(c["props"])
    # itemCount の行は、items を 0 から itemCount-1 までの数の配列として読む（collections.json の説明）。
    if "itemCount" in c:
        props["items"] = list(range(c["itemCount"]))
    # spanCount の行は、spans の前に {"text": "あ"} を spanCount 個足して読む（spans.json の説明）。
    if "spanCount" in c:
        props["spans"] = [{"text": "あ"}] * c["spanCount"] + list(props.get("spans", []))
    # textRepeat の行は、text を [文字, 数, 後ろに足す文字] の繰り返しにして読む（markdown.json の説明）。
    # rowCount の行は、rows をセル "x" の 1 列の行の rowCount 個の並びとして読む（table.json の説明）。
    if "rowCount" in c:
        props["rows"] = [["x"]] * c["rowCount"]
    # pointCount の行は、items を {"v": 1} の pointCount 個の並びとして読む（chart.json の説明）。
    if "pointCount" in c:
        props["items"] = [{"v": 1}] * c["pointCount"]
    if "textRepeat" in c:
        unit, count = c["textRepeat"][:2]
        props["text"] = unit * count + "".join(c["textRepeat"][2:])
    return props


for path in sorted(glob.glob(os.path.join(ROOT, "samples", "components", "*.json"))):
    table_rows("components/" + os.path.basename(path), lambda c: V.get(PROPS.get(c["type"], "")), props_of)
table_rows("style/style.json", lambda c: V["props"], lambda c: c["props"])
table_rows("accessibility/accessibility.json", lambda c: V["props"], lambda c: c["props"])
table_rows("accessibility/applied.json", lambda c: V["props"], lambda c: c["props"])
table_rows("theme/theme.json", lambda c: V["theme"], lambda c: c["theme"], prefix="theme")
# 組み込みの type の行だけ。アプリのコンポーネント（badge など）の props はスキーマの外。
table_rows("theme/styles.json", lambda c: V["props"] if c["type"] in PROPS else None, lambda c: c["props"])

# アプリの骨格（app/app.json）。報告（実行時の値で決まるものを除く）か失敗のある行はスキーマが断り、無い行は通ること。
APP_RUNTIME = {
    "badge expressions: missing env, negative, large, emoji string, array": ["invalidApp@tabs.4.badge"],
    "labels: Japanese only, emoji, NFD, numbers, bool and expressions": ["invalidApp@tabs.4.label"],
    # 同じ id・initialTab がタブに無いことは、スキーマでは決まらない。
    "duplicate ids keep the first; the same route twice is allowed": ["invalidApp@tabs.1.id"],
    # テーマにその色があるかは、描くときのテーマで決まる（スキーマは @color/ の形だけを見る）。
    "tabBar: a token missing from the theme is the OS default and reported, the other color stays"
    " (NFD か+U+3099 is not the NFC が key)": ["invalidApp@tabBar.background"],
    "navigationBar: a token without a theme is the OS default and reported": ["invalidApp@navigationBar.background"],
    "navigationBar: a token missing from the theme is the OS default and reported"
    " (NFD か+U+3099 is not the NFC が key)": ["invalidApp@navigationBar.background"],
    "navigationBar: a missing tint token is the OS default and reported, the title stays"
    " (NFD か+U+3099 is not the NFC が key)": ["invalidApp@navigationBar.tint"],
}
APP_CODES = {"invalidApp", "invalidVersion"}
for c in checked_file("app/app.json")["cases"]:
    name = f"app.json: {c['name']}"
    runtime = APP_RUNTIME.get(name.removeprefix("app.json: "), [])
    located = [i for i in c.get("issues") or [] if i.split("@", 1)[0] in APP_CODES and i not in runtime]
    rejected = any(True for _ in V["app"].iter_errors(c["app"]))
    if (bool(located) or "error" in c) != rejected:
        failures.append(f"{name}: schema {'rejects' if rejected else 'accepts'} it, but the table reports {located or c.get('error') or 'nothing'}")
    counts["located" if rejected else "accepted"] += 1

# URL から開く画面の対応表（app/links.json）。報告のある行はスキーマが断り、無い行は通ること
# （同じ名前を 2 回取るパターン・読めない UTF-8 は、ほかの報告と同じ行にあり、行ごとに断られる）。
for c in checked_file("app/links.json")["cases"] + checked_file("app/links-model-random.json")["cases"]:
    name = f"links.json: {c['name']}"
    rejected = any(True for _ in V["links"].iter_errors(c["links"]))
    if bool(c.get("issues")) != rejected:
        failures.append(f"{name}: schema {'rejects' if rejected else 'accepts'} it, but the table reports {c.get('issues') or 'nothing'}")
    counts["located" if rejected else "accepted"] += 1

# datePicker の format・locale の書式（inputs/values.json の display の行）。表は全体ではスキーマにかけないが、
# この 2 つは書いた文字列だけで読めるかが決まるので、行ごとに prop のスキーマにかける。
# 報告（invalidProp@props.format・locale）がある行は断られ、無い行は通ること。
DATE_PROP_V = {
    key: jsonschema.Draft202012Validator({**SCHEMA["$defs"]["datePickerProps"]["properties"][key], "$defs": SCHEMA["$defs"]})
    for key in ("format", "locale")
}
display_rows = [c for c in load("inputs/values.json")["cases"] if c.get("fn") == "display"]
for c in display_rows:
    for key, v in DATE_PROP_V.items():
        if not isinstance(c.get(key), str):
            continue
        reported = f"invalidProp@props.{key}" in c.get("issues", [])
        accepted = v.is_valid(c[key])
        if reported == accepted:
            failures.append(f"inputs/values.json: {c['name']}: {key} {c[key]!r} is {'reported' if reported else 'not reported'}, but the schema {'accepts' if accepted else 'rejects'} it")
        counts["accepted" if accepted else "located"] += 1
if len(display_rows) < 50:
    failures.append(f"inputs/values.json: too few display rows ({len(display_rows)})")

# 能力表 schema/capabilities.json の部品・アクションがスキーマと同じで、アクションの見本がスキーマを通ること。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gen_capabilities  # noqa: E402

_capabilities_text = open(os.path.join(ROOT, "capabilities.json"), encoding="utf-8").read()
_capabilities = json.loads(_capabilities_text)
if gen_capabilities.dump(gen_capabilities.build(SCHEMA, _capabilities)) != _capabilities_text:
    failures.append("capabilities.json: スキーマとずれている（python3 schema/tools/gen_capabilities.py で作り直す）")
for _action in _capabilities.get("actions", []):
    _doc = {"body": {"type": "button", "props": {"title": "x"}, "onTap": [_action["example"]]}}
    if list(ROOT_VALIDATOR.iter_errors(_doc)):
        failures.append(f"capabilities.json: actions.{_action['type']} の example がスキーマを通らない")
    counts["accepted"] += 1
# 追加（type より細かい能力の since）が表を指していて、見本がスキーマを通り、見本が自分の能力を使っていること。
failures += [f"capabilities.json: {w}" for w in gen_capabilities.check_additions(SCHEMA, _capabilities)]
_SHAPES = {"object": dict, "array": list, "string": str, "number": (int, float)}
for _i, _item in enumerate(_capabilities.get("additions", [])):
    _example = _item.get("example")
    _key = _item.get("navigation") or (_item.get("param") if "action" in _item else _item.get("prop"))
    if not isinstance(_example, dict) or _key is None:
        failures.append(f"capabilities.json: additions[{_i}] に example（オブジェクト）と prop か param か navigation が要る")
        continue
    if "navigation" in _item:
        _doc = {"navigation": _example, "body": {"type": "column"}}
        _owner_ok = True
        _holder = _example
    elif "action" in _item:
        _doc = {"body": {"type": "button", "props": {"title": "x"}, "onTap": [_example]}}
        _owner_ok = _example.get("type") == _item["action"]
        _holder = _example
    else:
        _doc = {"body": _example}
        _owner_ok = _item.get("component") == "*" or _example.get("type") == _item.get("component")
        _holder = _example.get("props", {}) if isinstance(_example.get("props"), dict) else {}
    _value = _holder.get(_key)
    # 見本が自分の能力（キー・値・形）を使っていること。
    _used = _owner_ok and _key in _holder
    _used = _used and ("value" not in _item or _value == _item["value"])
    _used = _used and ("shape" not in _item or isinstance(_value, _SHAPES.get(_item["shape"], ())) and not isinstance(_value, bool))
    if not _used:
        failures.append(f"capabilities.json: additions[{_i}] の example が自分の能力を使っていない")
    if list(ROOT_VALIDATOR.iter_errors(_doc)):
        failures.append(f"capabilities.json: additions[{_i}] の example がスキーマを通らない")
    counts["accepted"] += 1

# アプリの能力宣言のスキーマ。見本のアプリの宣言が通り、壊した宣言は通らないこと。
_app_caps_schema = json.load(open(os.path.join(ROOT, "app-capabilities.schema.json"), encoding="utf-8"))
jsonschema.Draft202012Validator.check_schema(_app_caps_schema)
_app_caps = jsonschema.Draft202012Validator(_app_caps_schema)
_example_caps = json.load(open(os.path.join(ROOT, "..", "examples", "shared", "capabilities.json"), encoding="utf-8"))
if list(_app_caps.iter_errors(_example_caps)):
    failures.append("examples/shared/capabilities.json: app-capabilities.schema.json に通らない")
for _bad in (
    {"library": "1.2"},
    {"custom": {"x": {"params": {"a": {"type": "str"}}}}},
    {"functions": {"f": {"maxArgs": 1}}},
    {"env": ["a", "a"]},
    {"unknown": 1},
):
    if not list(_app_caps.iter_errors(_bad)):
        failures.append(f"app-capabilities.schema.json: 壊した宣言 {_bad} が通る")
counts["accepted"] += 1

# データの契約のスキーマ。見本の契約が通り、壊した契約は通らないこと。
_contract_schema = json.load(open(os.path.join(ROOT, "data-contract.schema.json"), encoding="utf-8"))
jsonschema.Draft202012Validator.check_schema(_contract_schema)
_contract = jsonschema.Draft202012Validator(_contract_schema)
_example_contract = json.load(open(os.path.join(ROOT, "..", "examples", "shared", "data-contract.json"), encoding="utf-8"))
if list(_contract.iter_errors(_example_contract)):
    failures.append("examples/shared/data-contract.json: data-contract.schema.json に通らない")
for _bad in (
    {},
    {"responses": [{"match": {}, "sample": 1}]},
    {"responses": [{"match": {"endpoint": "a"}}]},
    {"responses": [{"match": {"endpoint": "a"}, "sample": 1, "extra": 1}]},
    {"responses": [], "unknown": 1},
):
    if not list(_contract.iter_errors(_bad)):
        failures.append(f"data-contract.schema.json: 壊した契約 {_bad} が通る")
counts["accepted"] += 1

# 表の行の名前が変わって、使われなくなった例外を残さない。
failures += [f"RUNTIME_ONLY: no row named '{n}'" for n in RUNTIME_ONLY if n not in RUNTIME_USED]

# 読み漏らした表が無いこと。
for path in sorted(glob.glob(os.path.join(ROOT, "samples", "**", "*.json"), recursive=True)):
    rel = os.path.relpath(path, os.path.join(ROOT, "samples")).replace(os.sep, "/")
    skipped = rel in SKIPPED or (os.path.dirname(rel) + "/*.json") in SKIPPED
    if rel not in checked and not skipped:
        failures.append(f"{rel}: neither checked nor listed in SKIPPED")

# 何も読まずに緑にならないこと（いまの件数より少し下）。
if counts["accepted"] < 300 or counts["located"] < 150:
    failures.append(f"too few checks: {counts}")

if failures:
    print("\n".join(failures))
    print(f"{len(failures)} mismatches")
    sys.exit(1)
print(f"ok ({counts['accepted']} accepted, {counts['located']} reports located)")
