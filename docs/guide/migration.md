# 既存のアプリから移す

ネイティブで作った画面を、1 画面ずつ sdui-json-native に移す手順です。アプリ全体を作り直さず、移した画面を旧い実装と切り替えながら広げていきます。部品の置き方・ナビゲーションのつなぎ方は [既存のアプリとの共存](coexistence.md)、アプリが受け持つことの全体は [アプリが受け持つこと](app-responsibilities.md) にあります。このページは、その順番と判断の目安をまとめます。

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

ネイティブの部品と sdui-json-native の対応の目安です。

| ネイティブ（SwiftUI・UIKit／Compose・View） | sdui-json-native |
| --- | --- |
| `VStack`・`HStack`・`ZStack`／`Column`・`Row`・`Box` | `linear`・`row`・`stack` |
| `ScrollView`／`verticalScroll`・`NestedScrollView` | `scroll` |
| `List`・`UICollectionView`／`LazyColumn`・`RecyclerView` | `list`（格子なら `grid`） |
| `TabView(.page)`・`UIPageViewController`／`HorizontalPager`・`ViewPager2` | `pager` |
| `Text`・`UILabel`／`Text`・`TextView` | `text`（部分ごとの装飾は `spans`、記事は `markdown`、サーバの HTML の文は `html`） |
| `AsyncImage`・`UIImageView`／`AsyncImage`・`ImageView` | `image`（取得はアプリの画像ライブラリ） |
| `TextField`・`Toggle`・`Slider`・`Picker`・`DatePicker` | `textField`・`toggle`・`slider`・`picker`・`datePicker` |
| `.sheet`・`.alert`・`.confirmationDialog`／`ModalBottomSheet`・`AlertDialog` | `navigate`（`presentation: "sheet"`・`"modal"`）・`alert` アクション（`style: "actionSheet"`） |
| `NavigationLink`・`pushViewController`／`navigate()`・Fragment の遷移 | `navigate`・`back` アクション |
| セグメント・タブ・アコーディオン・バッジ・ステッパー | 組み込みにせず、`state` と基本コンポーネントで書く（[仕様 13.4 節](../spec/schema-v1.md)） |
| 地図・動画・SVG | 追加のモジュール（[取り込み方と版](installation.md)） |
| 上のどれでもないもの（アプリ独自のグラフ・外部 SDK の部品） | カスタムコンポーネント（[カスタムコンポーネント](custom-components.md)） |

カスタムコンポーネントは、配信した JSON がアプリの版に縛られる所です。増やすほどサーバから変えられる所が減るので、まず基本コンポーネントで書けないかを確かめます。

## 3. JSON を作る

- **Web のページから始める。** 既存の Web のページがあれば、[MCP サーバ](../../tools/mcp/README.md) の HTML の取り込みでたたき台を作り、JSON を仕上げます。
- **デザインシステムはテーマで持ち込む。** 色・文字・余白・ボタンの形は、画面ごとに書かずにテーマ（[仕様 15 節](../spec/schema-v1.md)）と名前付きのスタイル（`@style/…`）にします。いくつもの画面で使う区画は、部品の束（[アプリが受け持つこと 4 節](app-responsibilities.md)）に置きます。
- **今の画面と並べて見比べる。** 見本アプリの「既存のアプリに入れる」と同じ形で、開発用のビルドに移した画面を出し、旧い画面と両 OS で並べます。スタイルを書いていない部品は、OS の標準の見た目になります。
- **出す前に検査する。** 画面の JSON の誤りの多くは、アプリを落とさずに黙って崩れます。`check-screens` で、綴り違い・無い画面への遷移・型の合わない式・表示の書き忘れなどを公開の前に見つけます（[公開の前に画面を検査する](check-screens.md)）。

## 4. 旧い実装と切り替えられるようにする

移した画面は、しばらく旧い実装を残し、アプリの側の切り替え（フィーチャーフラグ）で出し分けます。入口で分けるのがいちばん簡単です。

```swift
func makeCampaignScreen() -> UIViewController {
    guard featureFlags.isOn("sdui.campaign") else { return CampaignViewController() } // 旧い実装
    let screen = SduiScreenView(request: ["screen": "campaign"], fallback: BundledScreens.load("campaign"))
        .sduiConfiguration(sdui)
    return UIHostingController(rootView: screen)
}
```

```kotlin
fun campaignDestination(): Fragment =
    if (featureFlags.isOn("sdui.campaign")) CampaignSduiFragment() else CampaignFragment() // 後ろが旧い実装
```

- 切り替えはアプリのものです。ライブラリは旗を持ちません。リモートの設定で切り替えられるようにしておくと、問題が出たときにアプリを出し直さずに旧い実装へ戻せます。
- 一部の人にだけ新しい画面を出すときは、アプリの旗で割り振るか、配信の段階的な公開（[配信の README](../../tools/hosting/README.md) の「段階的な公開」）で JSON の版を出し分けます。前者は「sdui-json-native か旧い実装か」、後者は「sdui-json-native の画面のどの版か」を決めます。
- 同梱のフォールバック（[アプリが受け持つこと 2 節](app-responsibilities.md)）を入れておくと、初めての起動でオフラインのときも空の画面になりません。
- 旧い実装を消すのは、報告（6 節）と解析の数字が落ち着いてからにします。

## 5. 配信の運用を決める

JSON をサーバから配るようになると、画面の変更はアプリのリリースではなく、配信の公開で届きます。次を決めておきます。

- **正本の置き場所。** 仕上げた後の正本は、配信の D1（[配信の README](../../tools/hosting/README.md)）か Git のどちらか 1 つに決めます。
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
