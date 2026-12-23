# エディタの見本

エディタを試すための、それらしいアプリの画面一式です。`samples/<アプリ>/<画面名>.json` に 1 画面 1 ファイルで置きます（ファイル名がそのまま画面名で、`navigate` の `route` も画面名）。

## エディタに入れる

- 1 画面ずつなら、エディタで画面を足し、上の帯の「JSON・HTML を読み込む」でファイルを選びます。
- 配信への公開は自動です。main に入ると、デプロイ（Workers Builds）が、このフォルダの画面・テーマ・アプリの骨格のうち公開中から変わったものを公開します（決まりは `tools/hosting/README.md` の「見本の自動の公開」）。見本はリポジトリが正なので、公開していないエディタの下書きがあっても、リポジトリの見本が変わればそれで上書きします（下書きは履歴に残る）。

## 画面のユニットテスト

見本の画面の振る舞い（押す・入れる → state・アプリに渡るアクション・表示）を、描かずに確かめるテストが `tools/editor/screen-tests/<アプリ>/<画面名>.json` にあります（書式は `docs/spec/screen-tests.md`）。いまは部品カタログ（`catalog-data`・`catalog-list`・`catalog-state`・`catalog-text-field`）にあります。

- テストはノードを `id` で指すので、テストで押す・見るノードには見本の画面に `id` を付けます。`list` などの項目の中のノードは `"line-plus[1]"` のように項目の番号を付けて、ナビゲーションのバーのボタンは `id` で、検索欄は `navigation.search` で指します。
- `request` のデータソースは、データの契約 `examples/shared/data-contract.json` の見本の応答から始まります（契約に無いものは `given.data` に書きます）。部品の束（`samples/<アプリ>.components.json`）を使う画面は束と読みます（コマンドでは `--component-library`）。
- Kotlin は `jsonui-test.jar` のコマンドで（`kotlin/jsonui-test-cli` の `SampleScreenTestsTest`）、Swift はコアの実行器で（`SampleScreenTestTests`）同じファイルを回します。手で回すなら:

  ```sh
  java -jar kotlin/jsonui-test-cli/build/libs/jsonui-test.jar tools/editor/samples/catalog tools/editor/screen-tests/catalog \
    --data examples/shared/data-contract.json
  ```

- 見本の画面の振る舞いを変えたら、同じ PR でテストも直します。

## 部品カタログ

組み込みの部品とアクションを、部品ごとに 1 画面ずつ並べた見本のアプリです（`samples/catalog/`・骨格 `samples/catalog.app.json`）。「何ができるか」を部品ごとに全部見せます。サンプルアプリの最初の画面の「部品カタログ」から開きます。

- 下のタブで 4 つに分けます。タブの最初の画面（`catalog-display`・`catalog-layout`・`catalog-input`・`catalog-actions`）は部品の一覧で、押すとその部品の画面を開きます。
- 部品の画面は、見出し・見本（板）・JSON の要点（等幅の文字）・説明を 1 区切りにして、種類・大きさ・押せない状態・実際の使い方を並べます。見本はその場で動きます（押す・入れる・切り替える）。
- 色はテーマ（`samples/catalog.theme.json`。色ごとに `{light, dark}`。エディタでは何も選んでいないときの右の欄「テーマ」、配信では既定のテーマ `/v1/theme` に置く）のトークンで書きます。文字は `@color/text`・`@color/textSecondary`、画面の地は `@color/background`、見本の板は `@color/surface`、入れ子の地・コードの地は `@color/surfaceVariant`、強調は `@color/brand`（上の文字は `@color/onBrand`）、線は `@color/separator`。端末のライト・ダークで色が変わります（骨格は `appearance` を書かず、テーマに従う）。見本の箱は半透明の色（`#C8873A33` など）にして、どちらの見た目でも上の文字が読めるようにします。直書きの色を見せる見本（グラデーション・升目の色）だけは色を直書きし、上の文字も色を固定します。
- 部品の画面はスクショのテスト（`examples/android` の `SampleScreenshotTest`、`examples/ios` の `SampleScreenshotTests`）が 1 画面ずつ描き、部品の大きさ・塗り・角丸・余白・文字の見た目の記録（`examples/android/src/test/paint`・`examples/ios/paint`）と比べます。OS 標準の部品・絵・影・ぼかし・グラデーションなど記録が書けない見た目を見せる画面は、`examples/shared/catalog-pictures.json` に足すと絵（期待画像）も撮ります。描くときに報告が出たら落ちるので、見本は報告なしで描ける値で書きます。わざと失敗を見せるもの（`catalog-data` の `broken`）は `load: "manual"` にして、押したときだけ失敗させます。
- モーダルで開く画面（`catalog-modal`）は、スクショのテストの `PRESENTATIONS`（iOS は `presentations`）にも足します。

### 部品を足したら

新しい部品・アクション・見た目の指定を足す PR では、同じ PR でカタログにも足します。

1. 合うタブの一覧（`catalog-display` など）に行を 1 つ足し、`catalog-<部品>.json` を作る（既存の画面の区切りの形に合わせる。今ある画面に区切りを足すだけで済むなら、それでもよい）。
2. 種類・大きさ・押せない状態・空のとき・日本語と絵文字の入った値・実際の使い方を、その場で動く見本で見せ、JSON の要点を添える。
3. スクショを撮り直して（PR にラベル `record-screenshots` を付けると CI が撮って commit する。手で撮るなら CLAUDE.md の 2 つのコマンド）、増えた画像を PR で見せる。
4. マージしたら、配信に公開する（下書きに入れて公開。サンプルアプリはそこから読む）。
