# schema

SwiftUI / Jetpack Compose の両実装で共有する JSON Schema・サンプル・テスト表です。仕様は [`docs/spec/schema-v1.md`](../docs/spec/schema-v1.md)。

- `sdui.schema.json`: 画面ドキュメント v1 の JSON Schema
- `samples/documents/`: 画面ドキュメントの見本。両方のテストが「問題（issue）なしで読める」ことを確かめる
- `samples/expressions/`: 式言語のテスト表（`scope` と、`template`・`expect`・`issues` の行。`strings` があれば `t()` の文言の表）
- `samples/actions/`: アクション列の実行のテスト表（実行後の `state`・アプリへの呼び出し・報告。行の `strings` は `t()` の文言の表）
- `samples/data/`: データソース 1 つの状態の移り変わりのテスト表（出来事・指示・`data.<名前>` に出す値）
- `samples/scopes/`: 式を評価する場所（表示・各イベント・`call` の先・部品の中・一覧の行など）ごとに読める値を、端末で画面を描いて比べる表（両 OS のレンダラのテストが読む）
- `samples/datascope/`: ノードに書いた `data` の見える範囲のテスト表（内側が優先・名前から引く持ち主と置き場所）
- `samples/inputs/`: 入力系コンポーネントの値の読み方（表示する文字列・オンか）と、入力の受け付け（`maxLength`）・打たれた入力の扱い（`accept`: 変換中かで表示を戻すか）・pager の今のページ（`page`・`settle`）のテスト表。`slider.json` はスライダーの値の位置・動かしたときに書く値・`onChange` を実行するか
- `samples/events/`: 連打の扱い（`concurrency`・`debounceMs`）のテスト表（イベントの列と、各イベントで出る指示）
- `samples/lists/`: 一覧の末尾に近づいたとき（`onEndReached`）に実行するかの判定（`SduiEndReachedGate`）と、`endThreshold` の読み方のテスト表
- `samples/components/`: コンポーネントの `props`（スタイル以外）の解釈のテスト表（`type`・評価済みの `props` と、解釈した結果・報告。`list` / `grid` の項目とキーも）
- `samples/async/`: `async` ノードが描くスロットのテスト表（`data.<source>` の値と、`content` / `loading` / `error`）
- `samples/state/`: `state` の保存と復元のテスト表（保存する文字列・戻す値・報告）
- `samples/style/`: `props` に書くスタイル（余白・大きさ・色・枠線・文字）の解釈のテスト表（評価済みの `props` と、解釈した結果・報告）
- `samples/json/`: JSON そのもののパースのテスト表（`ok` は値が一致、`error` は失敗）
- `samples/parse/`: パースのテスト表（入力と、`outline()` の行・issue の集合、またはパースの失敗）
- `samples/theme/`: テーマの JSON（`{colors, spaces, radii, typography, styles, defaults}`）の読み方と、名前付きのスタイル（`defaults`・`props.style`）を `props` に重ねた結果のテスト表
- `samples/compat/v1/`: 配信済みの JSON と、そのときの `outline()`（`outlines.expect`）の凍結（仕様 17 節）。消さず、書き換えない（`SHA256SUMS` と `tools/check_samples.py` の `FROZEN` で確かめる）。両実装のテストが「報告なしで読め、`outline()` が変わらない」ことを確かめる
- `samples/paths/`: パスの分け方のテスト表（`path` と `segments`。読めないものは `null`）
- `types/sdui.d.ts`: サーバで画面の JSON を組み立てるための TypeScript の型。`python3 schema/tools/gen_types.py` がスキーマから作る（手で書き換えない）。`--check` で最新か・見本と表の入力が型に合うかを `tsc` で確かめる（型がスキーマより厳しくて断る行は `STRICTER` に理由を書いて除く）。アプリのカスタムコンポーネント・アクションは `declare module` で `SduiAppNodes` / `SduiAppActions` に足す
- `tools/`: 機械的に作るテスト表（上限の境界・Unicode・アクション・データソース・スタイル・コンポーネント）の生成スクリプト。`python3 schema/tools/gen_limits.py schema/samples/expressions/limits.json` のように使う

`python3 schema/tools/check_samples.py`（`pip install jsonschema` が要る）は、見本とテスト表の入力をスキーマにかけ、スキーマと両実装の読み方がずれていないかを確かめます。報告の無い入力はスキーマに通り、形の誤り（`invalidNode`・`invalidAction` など）や `invalidProp` を報告する入力はスキーマに通らないこと。報告は場所ごとに突き合わせます。実行時の値で決まる報告（テーマに無いトークン・`items` の中身で決まるキー）だけは、スクリプトの `RUNTIME_ONLY` に理由を書いて除きます（スキーマはその場所を断らないこと）。新しい表は、スクリプトで読むか `SKIPPED` に理由を書きます。

表に行を足すと、Swift (`swift/Tests/SduiNativeCoreTests`) と Kotlin (`kotlin/sdui-json-native-core/src/test`) の両方のテストで自動的に対象になります。期待値は仕様から決め、どちらかの実装の出力を貼り付けないでください。
