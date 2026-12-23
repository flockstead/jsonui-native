# 既存のアプリから移す

ネイティブで作った画面を、1 画面ずつ JsonUI に移す手順です。アプリ全体を作り直さず、移した画面を旧い実装と切り替えながら広げていきます。部品の置き方・ナビゲーションのつなぎ方は [既存のアプリとの共存](coexistence.md)、アプリが受け持つことの全体は [アプリが受け持つこと](app-responsibilities.md) にあります。このページは、その順番と判断の目安をまとめます。

## 1. 移す画面を選ぶ

最初の 1 画面は、次を満たすものから選びます。

- **中身がよく変わる。** キャンペーン・特集・ホームの区画・お知らせなど、リリースを待たずに差し替えたい画面ほど、移す得が大きくなります。
- **壊れたときの影響が小さい。** 決済・ログインなど、止まると困る画面は後にします。
- **アプリの状態に深く結び付いていない。** 画面をまたぐ値は JSON から書けません（[仕様 1.5 節](../spec/schema-v1.md)。結果は `back` の `result` で返す）。アプリの状態を多く読み書きする画面は、`env`・`custom` アクションの口が増えます。
- **入口が少ない。** 開く場所が 1〜2 か所なら、切り替え（4 節）が簡単です。

## 2. 画面を棚卸しする

移す前に、画面の中身を 4 つに分けて書き出します。

| 分け方 | 何に移すか |
| --- | --- |
| 見た目（文字・画像・並べ方・ボタン） | 基本コンポーネント（[仕様 13 節](../spec/schema-v1.md)）。対応は下の表 |
| 画面の中だけの状態（選んでいるタブ・開いている区画・入力中の値） | `state` と `setState`・`bind` |
| 取ってくるデータ（一覧・詳細） | データソース（[仕様 11 節](../spec/schema-v1.md)）と、アプリの fetcher |
| アプリの処理（カートに入れる・ログイン・共有・決済） | `custom` アクション（[アプリが受け持つこと 7 節](app-responsibilities.md)） |

ネイティブの部品と JsonUI の対応の目安です。

| ネイティブ（SwiftUI・UIKit／Compose・View） | JsonUI |
| --- | --- |
| `VStack`・`HStack`・`ZStack`／`Column`・`Row`・`Box` | `linear`・`row`・`stack` |
| `ScrollView`／`verticalScroll`・`NestedScrollView` | `scroll` |
| `List`・`UICollectionView`／`LazyColumn`・`RecyclerView` | `list`（格子なら `grid`） |
| `TabView(.page)`・`UIPageViewController`／`HorizontalPager`・`ViewPager2` | `pager` |
| `Text`・`UILabel`／`Text`・`TextView` | `text`（部分ごとの装飾は `spans`、記事は `markdown`） |
| `AsyncImage`・`UIImageView`／`AsyncImage`・`ImageView` | `image`（取得はアプリの画像ライブラリ） |
| `TextField`・`Toggle`・`Slider`・`Picker`・`DatePicker` | `textField`・`toggle`・`slider`・`picker`・`datePicker` |
| `.sheet`・`.alert`・`.confirmationDialog`／`ModalBottomSheet`・`AlertDialog` | `navigate`（`presentation: "sheet"`・`"modal"`）・`alert` アクション（`style: "actionSheet"`） |
| `NavigationLink`・`pushViewController`／`navigate()`・Fragment の遷移 | `navigate`・`back` アクション |
| セグメント・タブ・アコーディオン・バッジ・ステッパー | 組み込みにせず、`state` と基本コンポーネントで書く（[仕様 13.4 節](../spec/schema-v1.md)） |
| 地図・動画・SVG | 追加のモジュール（[取り込み方と版](installation.md)） |
| 上のどれでもないもの（アプリ独自のグラフ・外部 SDK の部品） | カスタムコンポーネント（[カスタムコンポーネント](custom-components.md)） |

カスタムコンポーネントは、配信した JSON がアプリの版に縛られる所です。増やすほどサーバから変えられる所が減るので、まず基本コンポーネントで書けないかを確かめます。

## 3. JSON を作る

- **Figma から始める。** デザインが Figma にあれば、[Figma プラグイン](../../tools/figma-plugin/README.md) でたたき台を書き出し、[Web エディタ](../../tools/editor/README.md) で仕上げます。既存の Web のページなら、エディタの「HTML から取り込む」も使えます。
- **デザインシステムはテーマで持ち込む。** 色・文字・余白・ボタンの形は、画面ごとに書かずにテーマ（[仕様 15 節](../spec/schema-v1.md)）と名前付きのスタイル（`@style/…`）にします。いくつもの画面で使う区画は、部品の束（[アプリが受け持つこと 4 節](app-responsibilities.md)）に置きます。
- **今の画面と並べて見比べる。** 見本アプリの「既存のアプリに入れる」と同じ形で、開発用のビルドに移した画面を出し、旧い画面と両 OS で並べます。スタイルを書いていない部品は、OS の標準の見た目になります。
- **出す前に検査する。** エディタは公開の前にスキーマで検査します。画面のフォルダには `pnpm check-screens`（`tools/editor`）を回し、書かれていない `state` を読む式・`setState` で書くだけでどの式も読まない `state`（`cuont` のような綴り違い）・無い画面への遷移・開いた画面のどの `back` も `result` に返さないキーを読む `onResult`（`result.nmae` のような綴り違い）・`reload`・`loadMore`・`async` の `source` に無いデータソース・`focus`・`scrollTo`・`swipeCard` の先に無い部品・組み込みの部品の `props`・ノード直下・組み込みのアクションの知らないキー（`button` の `title` を `label` と書く、`children` を `chidren` と書く、`onTap` を `onTapp` と書く、`navigate` の `parms` など。両 OS で黙って読み飛ばす）・書いても効かない所のキー（`text` に書いた `menu`、項目のある `menu` と一緒の `onTap`、`grid` の行の `swipeActions`、横の `list` の `onRefresh`、`column` の子の `sticky`、縦の `scroll` の中の `list` の `scrollState`、`sheet` でない `navigate` の `detents`、`sheet`・`root` の `navigate` の `transition`、文字の色のつもりで `column` に書いた `color`、`onExpire` の無い `expiresAt`、部品を使うノードの `props` など）・開いた画面が `env.route.id` を読むのに開く `navigate`・タブ・リンクのどれも `params` に `id` を渡さない所（`--app` で骨格を渡したときだけ）・部品が宣言していない引数を読む・渡す所（`args.subtitel` の綴り違いなど）や `call` で呼ぶ名前が `actions` に無い所・テーマに無い名前を指す `@color/brnd` のようなトークンと、すぐ後ろの地とほとんど同じ色で見えない文字・アイコン（`--theme` でアプリのテーマを渡したときだけ。トークンはライブラリが指定なしとして描く）・読み上げの名前の無い押せる部品（アイコンだけの `button` など）・JSON Schema に通らない画面（`padding` に `leading` と書くような知らないキー。渡した骨格・部品の束・テーマも見る）・読み込み中や空の表示の書き忘れ、両 OS で必ず `null` になる式（構文の誤り・知らない関数・組み込みの関数の引数の数の違い）、型が合わずに黙って `null`・`false` になる式（`'¥' + state.price` のような数と文字の `+`、`state.qty > '3'` のような数と文字の比べ、`state.qty == '1'` のような型の違う `==`、`formatNumber` に文字を渡す、`visible: "${state.count}"` や `${length(state.items) ? … : …}` のように数・文字・配列を条件に書く（`null` と `false` だけが偽で、`0`・`''`・空の配列は真）など。`state` の型は初めの値と `setState`・`bind` が書く値（`textField` は文字、`toggle` は真偽、`slider` は数など）から推し、入力の `bind` の先に部品が読めない型の初めの値（`toggle` に `"true"` など）を入れている所も知らせる。`data` の型は `--data` の見本の応答から推す。`env` は見ない）、綴り違いなどで何も描かれない部品・何もしないアクションの `type` を洗い出します。アプリが式の関数・カスタムコンポーネント・アクションを登録しているなら `--functions formatPrice,shortDate`・`--components rating`・`--actions openCart` のように名前を渡します（渡さないと、組み込みでないものを全部知らせます）。古いライブラリのアプリにも届くなら、`--library 0.1.0` のように届く一番古いライブラリの版を渡すと、それより新しい部品・props・列挙の値を使う所を知らせます（古いアプリでは読み飛ばされて黙って崩れるため）。画面ごとに要る版は `--min-library` で出ます。アプリが受ける `custom` の名前・`params`、カスタムコンポーネントの `props`、関数の引数の数、アプリの画面の行き先、`env` に入れるキー、アプリが登録したアイコンの名前（`icons`。組み込みにも宣言にも無い名前は、宣言を渡さなくても知らせます。端末では何も描かないため）は、能力宣言の JSON（書式は `schema/app-capabilities.schema.json`、見本は `examples/shared/capabilities.json`）に書いて `--capabilities` で渡すと、宣言に無い名前・キーの書き忘れ・型の違いを知らせます（`--functions` などと `--library` は宣言から決まります）。宣言の `custom`・`routes` は手で書かず、Android なら `JsonUIAppCapabilities.declaration(actions = serializer<AppAction>(), routes = serializer<AppRoute>(), …)` で型から作り、アプリのユニットテストで `JsonUIAppCapabilities.differences(置いた宣言, serializer<AppAction>())` が空なことを確かめます（型に足して宣言を直し忘れると落ちる。見本は `examples/android` の `CapabilitiesContractTest`）。iOS は enum の case を列挙できないので宣言は手で書き、テストで `JsonUIAppCapabilities.differences(置いた宣言, actions: AppAction.self, names: [case の名前の全部])` が空なことを確かめます（宣言の名前ごとに型へ読ませて、キー・型・必須を比べる。`names` を渡すと宣言に足し忘れた名前も分かる。見本は `examples/ios` の `CapabilitiesContractTests`）。API の応答の形は、データの契約の JSON（書式は `schema/data-contract.schema.json`、見本は `examples/shared/data-contract.json`）にデータソースの `request` ごとの見本の応答を書いて `--data` で渡すと、見本に無いパスを読む式（`data.cart.value.total` の綴り違い、`list` の項目の `item.…`、部品に渡した `args.…`）を知らせます。部品の束を使うなら `--component-library` で束も渡します。見本の応答のキーは返しうるキー、`null` は「返さないことがある」を表します。見本が本番の API と同じ形かは、アプリの CI で本番（かステージング）の応答を `{"request": {…}, "response": <応答>}` の JSON に保存し、`java -jar jsonui-test.jar contract <データの契約> <応答のファイルかフォルダ>` で比べます。見本にあるキーが本番に無い・型が違う（数のはずが文字など）・見本が `null` でない所に本番が `null` を返す・当たる見本が無い request を知らせ、あれば 1 で終わります（本番にだけあるキーは見ません。配列は、本番の項目がどれも見本の項目のどれか 1 つの形を満たせばよい）。アプリのテストでも、同梱する JSON を `JsonUIDocument.parse` で読み、`issues` が空なことを確かめます。

## 4. 旧い実装と切り替えられるようにする

移した画面は、しばらく旧い実装を残し、アプリの側の切り替え（フィーチャーフラグ）で出し分けます。入口で分けるのがいちばん簡単です。

```swift
func makeCampaignScreen() -> UIViewController {
    guard featureFlags.isOn("jsonui.campaign") else { return CampaignViewController() } // 旧い実装
    let screen = JsonUIScreenView(request: ["screen": "campaign"], fallback: BundledScreens.load("campaign"))
        .jsonUIConfiguration(jsonUI)
    return UIHostingController(rootView: screen)
}
```

```kotlin
fun campaignDestination(): Fragment =
    if (featureFlags.isOn("jsonui.campaign")) CampaignJsonUIFragment() else CampaignFragment() // 後ろが旧い実装
```

- 切り替えはアプリのものです。ライブラリは旗を持ちません。リモートの設定で切り替えられるようにしておくと、問題が出たときにアプリを出し直さずに旧い実装へ戻せます。
- 一部の人にだけ新しい画面を出すときは、アプリの旗で割り振るか、配信の段階的な公開（[配信の README](../../tools/hosting/README.md) の「段階的な公開」）で JSON の版を出し分けます。前者は「JsonUI か旧い実装か」、後者は「JsonUI の画面のどの版か」を決めます。
- 同梱のフォールバック（[アプリが受け持つこと 2 節](app-responsibilities.md)）を入れておくと、初めての起動でオフラインのときも空の画面になりません。
- 旧い実装を消すのは、報告（6 節）と解析の数字が落ち着いてからにします。

## 5. 配信の運用を決める

JSON をサーバから配るようになると、画面の変更はアプリのリリースではなく、配信の公開で届きます。次を決めておきます。

- **正本の置き場所。** エディタで仕上げた後の正本はエディタ（配信の D1）に置き、Figma へは戻しません。D1 の中身は 6 時間ごとに Git へ書き出されます（[配信の README](../../tools/hosting/README.md) の「書き出し」）。
- **下書き・プレビュー・公開。** 下書きは配信に出ません。開発用のビルドに「下書きを見る」切り替えを作り、端末で確かめてから公開します（[アプリが受け持つこと 11 節](app-responsibilities.md)）。
- **まとめて公開する。** 一覧と詳細、タブと画面のように互いを指す画面は、リリース（[配信の README](../../tools/hosting/README.md) の「リリース」）でまとめて公開・巻き戻しします。片方だけ新しい組み合わせを端末に見せないためです。
- **古いアプリへの配慮。** 新しい部品・`custom` アクションを使う JSON は、`minAppVersion` か `env.appVersion` で古いアプリに出さないようにします（[アプリが受け持つこと 10 節](app-responsibilities.md)、[仕様 17 節](../spec/schema-v1.md)）。
- **巻き戻しの速さ。** 届くまでの時間は、配信のキャッシュ（30 秒）とアプリの `maxAge` の合計です。早く戻したい画面は `maxAge` を短くします。

ほかの配信元を使う場合も、アプリから見て「`GET` で画面の JSON を返す」形なら、ライブラリの側は変わりません。上の決めごとを、その配信元の仕組みで満たしてください。

## 6. 比べて確かめる

旗を広げる前に、旧い実装と次を比べます。

- **見た目。** 両 OS で、ライト・ダーク、いちばん大きい文字、横向き（使うなら）を見ます。
- **振る舞い。** 戻る操作、キーボード、読み上げ（`accessibilityLabel` など。[仕様 12.1 節](../spec/schema-v1.md)）、引っ張って更新、読み込み中・エラー・空の表示（[アプリが受け持つこと 9 節](app-responsibilities.md)）。
- **性能。** 開く時間とスクロールを測ります。ライブラリの目標と測り方は [性能](performance.md) にあります。開く時間の大半はネットワークの待ちなので、保存した版を先に出す（[アプリが受け持つこと 1 節](app-responsibilities.md)）と、2 回目から旧い実装に近づきます。
- **報告。** 報告（[解析イベントと報告](analytics.md)）を集計につなぎ、`invalidNode`・`actionNotHandled`・`screenLoadFailed` が出ていないかを見ます。旗を広げた後も同じ数字を見続けます。

最後に、[アプリが受け持つこと 12 節](app-responsibilities.md) の確認のチェックリストを通してから、旗を全員に広げます。

## 7. 次の画面へ

2 画面目からは、1 画面目で作った fetcher・アクションのハンドラ・テーマ・部品の束をそのまま使えます。移すたびに足りないもの（基本コンポーネントで書けなかった見た目、`custom` で逃がした処理）を書き留め、いくつもの画面で同じものが要るなら、ライブラリへの要望にしてください。カスタムコンポーネントのまま残すより、組み込みになったほうが、サーバから変えられる所が増えます。
