# CHANGELOG

sdui-json-native の変わったことです。版の付け方は [取り込み方と版](docs/guide/installation.md#版) を見てください。

## 0.2.0

ライブラリの名前を JsonUI から **sdui-json-native** に変えました。画面の JSON の書き方・`version` と、配信の API は変わりません。振る舞いは、下の「直したこと」だけが変わります。`jsonui-native` と `io.github.ryusei1026:jsonui-…` は 0.1.0 のまま更新しません。

### 移行の手順

| 0.1.0 | 0.2.0 |
| --- | --- |
| Swift のパッケージ `https://github.com/flockstead/jsonui-native.git` | `https://github.com/flockstead/sdui-json-native.git` |
| Swift の product・`import`：`JsonUI`・`JsonUICore`・`JsonUISVG` | `SduiNative`・`SduiNativeCore`・`SduiNativeSVG` |
| Maven の `io.github.ryusei1026:jsonui-<名前>` | `io.github.ryusei1026:sdui-json-native-<名前>`（`minisvg`・`minisvg-android` はそのまま） |
| Kotlin のパッケージ `io.github.flockstead.jsonui.…` | `io.github.flockstead.sdui.…` |
| 型 `JsonUI…`（`JsonUIView`・`JsonUIStore` など） | `Sdui…`（`SduiView`・`SduiStore` など） |
| 関数・モディファイア `jsonUI…`・`rememberJsonUI…` | `sdui…`・`rememberSdui…` |
| 版の定数 `JsonUI.version`・`JsonUI.VERSION` | `SduiNative.version`・`SduiNative.VERSION` |
| `jsonui-test.jar`・`schema/jsonui.schema.json`・`schema/types/jsonui.d.ts` | `sdui-test.jar`・`schema/sdui.schema.json`・`schema/types/sdui.d.ts` |
| MCP の道具 `html_to_jsonui`・`check_jsonui` など、環境変数 `JSONUI_…` | `html_to_sdui`・`check_sdui` など、`SDUI_…` |

`JsonValue`・`JsonPath`・`MiniSVG` の名前は変わりません。iOS の `restorationID` で保存した画面の状態は、鍵の頭が変わるので、更新した最初の 1 回だけ初めの値に戻ります。

### 直したこと

- Android：高さの決まった `pager`・`stack` の中の `list`・`scroll` が、枠を使い切って下の子を押し出していたのを直しました。`list`・`grid` の項目の中の `scroll` の高さが 0 になるのも直しました（どちらも iOS と同じ結果）。
- `calendar`：`labels` の文字が、iOS でも端末の文字の大きさに合います。大きな文字のとき、Android で日の丸と重なっていたのを直しました。
- 状態をたどる検査（`explore`）：ノードに書いた `data` を読み込む前の値で子孫に見せます。誤った `undefinedRead`・`neverOperable`・`visibleOverlap` が出なくなります。
- 描画の報告（issue）の重複よけに上限を付けました。長く動かしても、覚える数が増え続けません。
- HTML の取り込み：左右の余白に次の札を覗かせたカルーセルが、余白の手前で切れなくなりました。

### 変えたもの・外したもの

- Web エディタと Figma プラグインを外しました。画面の検査（`pnpm check-screens`）・HTML の取り込み・MCP サーバ・配信の Worker は、今までどおり使えます。
- 見本のアプリは、アプリに同梱した部品カタログを開きます。自分の配信から読むときは住所を渡します（[見本のアプリ](examples/README.md)）。
- 配信の Worker（`tools/hosting`）は、自分の Cloudflare に置くひな形にしました。**0.1.0 の `scripts/deploy.mjs` で置いた Worker は、開発元の GitHub リポジトリに D1 の書き出し（`GET /v1/export`）を許す設定が入っています。0.2.0 で置き直してください。** 書き出しを使うときだけ、読んでよいリポジトリを `deploy.settings.json` に書きます。
- 配信用の Worker に、大量アクセスへの守り（キャッシュ・使わないクエリの拒否・連打の上限）を足しました（[配信](tools/hosting/README.md)）。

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
