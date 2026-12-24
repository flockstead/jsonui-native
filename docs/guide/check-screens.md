# 公開の前に画面を検査する

画面の JSON の誤りの多くは、アプリを落とさずに黙って崩れます（知らないキーは読み飛ばし、読めない式は `null` になる）。`check-screens` は、画面のフォルダを読んで、そうした所を公開の前に知らせます。配信（[`tools/hosting`](../../tools/hosting/README.md)）が置くときに見るのは JSON の形（JSON Schema）と大きさだけなので、公開の前に回してください。

## 回し方

Node 22.18 以上。リポジトリの直下で依存を入れます。

```sh
pnpm install --frozen-lockfile
cd tools/editor
pnpm check-screens <画面のフォルダ>
pnpm check-screens samples/catalog --app samples/catalog.app.json --theme samples/catalog.theme.json
```

ファイル名（`<画面名>.json`）が画面名です。見つけたものがあれば、場所と一緒に出して 1 で終わります。

## 見つけるもの

| 種類 | 例 |
| --- | --- |
| スキーマに合わない | `padding` に `leading` と書く。`row` の `alignment` に `${state.wide ? 'top' : 'center'}` と書く（式の中でも、分かれ道の先に直接書いた文字は見る）。渡した骨格・部品の束・テーマも見る |
| 知らない名前・キー | `button` の `title` を `label` と書く、`children` を `chidren`、`onTap` を `onTapp`、`navigate` の `params` を `parms`、綴りの違う部品・アクションの `type` |
| `state` の書き忘れ・使い忘れ | 書かれていない `state` を読む式、`setState` で書くだけで誰も読まない `state`（`cuont` のような綴り違い） |
| 行き先・指す先が無い | 無い画面への遷移、`reload`・`loadMore`・`async` の `source` に無いデータソース、`focus`・`scrollTo`・`swipeCard` の先に無い部品、`actions` に無い `call` の名前 |
| 結果・引数の食い違い | 開いた画面が返さないキーを読む `onResult`（`result.nmae`）、部品が宣言していない引数（`args.subtitel`）、`argTypes` の宣言に合わない引数、開いた画面が読む `env.route.id` を誰も渡さない（`--app` を渡したとき） |
| 必ず `null` になる式 | 構文の誤り、知らない関数、引数の数の違い、ノードに書いた `data` をそのノードの子孫でない所（自分の `props`・`onTap` など）から読む式 |
| 型の合わない式 | `'¥' + state.price`（数と文字の `+`）、`state.qty > '3'`、`state.qty == '1'`、`visible: "${state.count}"`（偽は `null` と `false` だけで、`0`・`''`・空の配列は真） |
| 見えない所の `item`・`result` | 一覧の外や部品の中で読む `${item.name}`、`onSuccess` の外で読む `${result}`（いつも `null`）。JSON を文字として見せるなら `$${item.name}` と書く |
| 走らないイベント | `scroll`・`list`・入力など枠を押せない部品の `onTap`、複数行の `textField` の `onSubmit`（`submitLabel` を書けば走る）、`bind` の無い `pager`・`table` の `onChange` と `table` の `sortable` |
| 入力の範囲と値 | `max` が `min` 以下の `slider`（いつも動かせない）、選択肢の無い `picker`、`min` より前の `max`、`picker` の選択肢に無い `state` の初めの値や `setState` の値（何も選ばれていない表示になる） |
| 書いても効かない所のキー | 項目のある `menu` と一緒の `onTap`、横の `list` の `onRefresh`、`sheet` でない `navigate` の `detents`、`column` に書いた文字の色、`onExpire` の無い `expiresAt` |
| 表示の書き忘れ | 読み込み中・失敗・空の表示が無い |
| 色とトークン | テーマに無い `@color/brnd`、すぐ後ろの地とほとんど同じ色の文字・アイコン（`--theme` を渡したとき） |
| 読み上げ | 名前の無い押せる部品（アイコンだけの `button` など） |

`state` の型は、初めの値と、`setState`・`bind` が書く値から推します。`data` の型は `--data` の見本の応答から推します。`env` の型は見ません。

## アプリに合わせる

渡すほど、見つけられるものが増えます。

| 選択肢 | 渡すもの |
| --- | --- |
| `--app` | アプリの骨格（タブ・リンク） |
| `--theme` | アプリのテーマ |
| `--component-library` | 部品の束 |
| `--functions`・`--components`・`--actions` | アプリが登録した式の関数・カスタムコンポーネント・アクションの名前（`--components rating,badge`）。渡さないと、組み込みでないものを全部知らせる |
| `--library` | 届く一番古いアプリのライブラリの版（`0.1.0`）。それより新しい部品・props・値を使う所を知らせる。画面ごとに要る版は `--min-library` で出る |
| `--capabilities` | アプリの能力宣言（下） |
| `--data` | データの契約（下） |
| `--tests`・`--explore` | [画面のテスト](../spec/screen-tests.md) と [状態をたどる検査](../spec/screen-explore.md) も 1 回で回す |

### 能力宣言（`--capabilities`）

アプリが受ける `custom` の名前と `params`、カスタムコンポーネントの `props`、関数の引数の数、画面の行き先、`env` のキー、登録したアイコンの名前を 1 つの JSON に書きます（書式は [`schema/app-capabilities.schema.json`](../../schema/app-capabilities.schema.json)、見本は [`examples/shared/capabilities.json`](../../examples/shared/capabilities.json)）。宣言に無い名前・キーの書き忘れ・型の違いを知らせます。`--functions` などと `--library` は宣言から決まります。

宣言がアプリのコードとずれないように、アプリのユニットテストで比べます。

- **Android**: `SduiAppCapabilities.declaration(actions = serializer<AppAction>(), routes = serializer<AppRoute>(), …)` で `custom`・`routes` を型から作り、`SduiAppCapabilities.differences(置いた宣言, serializer<AppAction>())` が空なことを確かめます（見本は `examples/android` の `CapabilitiesContractTest`）。
- **iOS**: enum の case は列挙できないので宣言は手で書き、`SduiAppCapabilities.differences(置いた宣言, actions: AppAction.self, names: [case の名前の全部])` が空なことを確かめます（見本は `examples/ios` の `CapabilitiesContractTests`）。

### データの契約（`--data`）

データソースの `request` ごとに、見本の応答を書いた JSON です（書式は [`schema/data-contract.schema.json`](../../schema/data-contract.schema.json)、見本は [`examples/shared/data-contract.json`](../../examples/shared/data-contract.json)）。見本に無いパスを読む式（`data.cart.value.total` の綴り違い、`list` の項目の `item.…`、部品に渡した `args.…`）を知らせます。見本の `null` は「返さないことがある」を表します。

見本が本番の API と同じ形かは、本番（かステージング）の応答を `{"request": {…}, "response": <応答>}` の JSON に保存して比べます。

```sh
(cd kotlin && ./gradlew :sdui-json-native-test-cli:cliJar)
java -jar kotlin/sdui-json-native-test-cli/build/libs/sdui-test.jar contract <データの契約> <応答のファイルかフォルダ>
```

見本のキーが本番に無い・型が違う・見本が `null` でない所に本番が `null` を返す・当たる見本が無い、を知らせ、あれば 1 で終わります。本番にだけあるキーは見ません。

## アプリのテストでも読む

アプリに同梱する JSON は、アプリのユニットテストで `SduiDocument.parse` に通し、`issues` が空なことを確かめてください。
