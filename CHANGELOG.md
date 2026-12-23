# CHANGELOG

JsonUI の変わったことです。版の付け方は [取り込み方と版](docs/guide/installation.md#版) を見てください。

## 0.1.0

最初の版です。Git のタグ（SwiftPM）と Maven Central（`io.github.ryusei1026`）で取り込みます（[取り込み方](docs/guide/installation.md)）。ライセンスは Apache License 2.0 です。v1.0 の API の約束はまだ入りません。

### 画面ドキュメントと描画

- 画面ドキュメント v1（[仕様](docs/spec/schema-v1.md)）のパースと、SwiftUI（iOS 16 以上）・Jetpack Compose のレンダラ。同じ JSON と同じ状態なら、両 OS で同じ結果になります。壊れた値・知らない `type` ではクラッシュせず、既定値で描いて報告（issue）に流します。
- 部品：`text`（`spans`・`markdown`）・`image`・`icon`・`button`・`column`・`row`（折り返し）・`stack`・`scroll`・`list`・`grid`・`pager`・`swipeCards`・`async`・`panel`・`divider`・`spacer`・`progress`・`skeleton`・`marquee`・`confetti`・`qrCode`・`barcode`・`table`（表）・`chart`（グラフ）・`video`・`map`。
- 入力の部品：`textField`・`toggle`・`slider`・`picker`・`datePicker`・`calendar`。
- 画面の中で使い回す部品（`components`）・配信の部品の束（`--component-library`）、アプリのネイティブの部品を `type` で登録する仕組み（[カスタムコンポーネント](docs/guide/custom-components.md)）。
- スタイル・テーマ（デザイントークン `@color/`・`@space/` など、名前付きのスタイル、ライト・ダークの `appearance`）・読み上げの指定・多言語。
- スクロールに合わせた見た目（`sticky`・`scrollState`・`scrollEffect`）、引っ張って更新、端に届いたときの読み足し。

### 状態・式・アクション・データ

- Store・`${}` の式言語（関数 28 個）・`state` の保存と復元。
- アクション：`setState`・`if`・`call`・`navigate`（`push`・`modal`・`sheet`・`root`、移り方 `transition`）・`back`（結果を返す `onResult`）・`request`・`reload`・`loadMore`・`alert`・`toast`・`focus`・`scrollTo`・`swipeCard`・`openURL`・`share`・`copy`・`haptic`・`openSettings`・`requestReview`・`track`・`custom`。連打の扱いと締め切り（`expiresAt`）。
- データソース：読み込みの状態（読み込み中・失敗・空）、ページ送り（`paging`）、一定の間隔の取得（`refreshInterval`）、足していく取得（`mode: append`）、戻ったときの取り直し（`reloadOn`）。HTTP はアプリが受け持ちます（[アプリの受け持ち](docs/guide/app-responsibilities.md)）。
- アプリの骨格（下のタブ・タブごとの画面の履歴・URL から開く画面 `links`）と、ナビゲーションバー（大きなタイトル・検索欄・ボタン）。

### 確かめる道具

- 画面のユニットテスト（[仕様](docs/spec/screen-tests.md)、`jsonui-test.jar`）と、状態をたどる検査（`explore`、[仕様](docs/spec/screen-explore.md)）。本番の応答がデータの契約に合うかの検査（`contract`）。
- 公開前の検査（`check-screens`）：書かれていない `state`・無い画面への遷移・型の食い違う式・知らない部品やキー・効かない所のキー・テーマに無いトークン・見えにくい色・読み上げの名前の無いボタン・データの契約に無いパスなど。
- 式の評価やデータソースの状態など、仕様の一部を Lean 4 で書いた模型と、両実装が読む共有のテスト表（`formal/`・`schema/samples`）。

### 取り込みと道具

- 既存のアプリに 1 画面ずつ入れる（[共存](docs/guide/coexistence.md)・[移行](docs/guide/migration.md)・[はじめ方](docs/guide/getting-started.md)・[解析イベント](docs/guide/analytics.md)・[性能](docs/guide/performance.md)）。
- Kotlin のモジュール：`jsonui-core`・`jsonui-serialization`・`jsonui-compose` と、`-navigation`・`-video`・`-map`・`-svg`。Swift のプロダクト：`JsonUICore`・`JsonUI`・`JsonUISVG`・`MiniSVG`。
- 道具：Figma プラグイン、Web エディタ（HTML の取り込み・画面のテスト・公開の前の検査）、配信の Worker、AI が画面を組むための MCP サーバ（[AI で組む](docs/guide/ai-compose.md)）。
