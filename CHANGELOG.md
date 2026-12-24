# CHANGELOG

sdui-json-native の変わったことです。版の付け方は [取り込み方と版](docs/guide/installation.md#版) を見てください。

## 0.3.0

足りなかった部品と書き方を足し、両 OS の動きの違いを直した版です（0.2.1 は出していません）。画面の JSON の書き換えは要りません。アプリのコードは、次の「移行の手順」に当たるときだけ直します。

上げると、JSON もコードも変えていなくても次の所が変わります。

- Android：`onAppear`・`onDisappear` の走る回数が iOS と同じになります。計測に使っているときは、数字が変わることを確かめてください。
- iOS：`textField` にテーマの書体・文字の間隔が効くので、入力欄の見た目が変わることがあります。
- 横の `scroll` の中の `width: fill` の子（縦の `scroll` の中の `height: fill` の子）は、両 OS とも中身の大きさで描きます。
- `env.locale` に中国語・韓国語を渡している画面は、日付がその言語で出ます（前は英語）。
- 公開前の検査（`check-screens`）：知らせる種類が増えたので、前は「問題なし」だった画面が止まることがあります。
- 画面のテスト：端末で動かない書き方を失敗にします。緑だったテストが赤になったら、その画面は端末でも動いていません。

足した書き方は、0.2.0 までのアプリでは効きません（ほとんどは読み飛ばし、`html` と `firstFit` は何も描きません）。古い版のアプリにも配る画面は、公開前の検査（`--library <版>`）で確かめてください。

文書には、画面を 1 つ完成させる例（[完成形の例](docs/guide/complete-example.md)）と、英語の[導入ガイド](docs/guide/getting-started.en.md)を足しました。

### 移行の手順

| 使っている所 | 直し方 |
| --- | --- |
| `html` という名前のカスタムコンポーネントを登録している | 組み込みの `html` が先に使われるので、登録の名前と画面の JSON の `type` を別の名前に変える |
| `SduiComponent` を `switch`・`when` で漏れなく分ける | `firstFit`（Kotlin は `SduiComponent.FirstFit`）を書くか、`default`・`else` でまとめる |
| `SduiMarkdownBlock` を `switch`・`when` で漏れなく分ける | `image`・`indented`・`table`（Kotlin は `Image`・`Indented`・`Table`）を書くか、`default`・`else` でまとめる |
| `SduiDateFormat.Language` を `switch`・`when` で漏れなく分ける | `zhHant`・`zhHans`・`ko`（Kotlin は `ZH_HANT`・`ZH_HANS`・`KO`）を書くか、`default`・`else` でまとめる |
| `SduiScrollTo.key`・`SduiScrollRequest.Position.key` を `switch` で分ける（Swift） | `case let .key(key, _)` のように受ける。`.key("…")` と組み立てるコードはそのまま動く |
| sdui-json-native を使う自作のライブラリ（Android の aar・jar） | 0.3.0 に対してビルドし直す（`SduiConfiguration`・`SduiStyle`・`SduiTextStyle` などの組み立てと、`SduiComponent.Row`・`Grid` などの `copy` の形が変わったため）。アプリのコードはふつうのビルドで済む |

### 直したこと

- ノードに書いた `data` を、子孫のイベント（`onTap`・`onAppear` など）のアクションの式から読むと、いつも `null` になっていたのを直しました（両 OS）。0.2.0 までは、`data` を書いたノードの中で部品（`@component/…`）を使い、値を `args` で渡して `args` から読むと避けられます。避けたままの JSON は、直した版でも同じに動きます。
- Android：`modal` を上に開いても、下の画面の `onDisappear` が走らず、`data` も動き続けます。別のタブを選ぶと、元のタブの `onDisappear` が走り、`refreshInterval`・`env.now`・画面の JSON の取得・動画が止まります（戻ると `onAppear` から続きます。どちらも iOS と同じ）。`onAppear`・`onDisappear` に置いた計測の回数が変わります。
- シートの下の動画（両 OS）と `modal` の下の動画（iOS）を止めます。閉じると再開します。
- 開いたパネルから別のタブへ移ると、パネルが新しいタブの上に残っていたのを直しました（両 OS）。
- Android：入力中に別のタブへ移ると、入力を終えます。応答を待つ間に別のタブへ移ったら、後から届いた `focus`・`scrollTo`・`swipeCard` は見えないタブを動かしません。
- iOS：待つ間に取り消された `scrollTo` は、並びを動かしません。
- Android：画面が別の Activity の下にいる間・アプリが裏にいる間は、`refreshInterval` で取得し直しません。戻ると続きから待ちます。自分で `SduiDataSources` を動かすアプリは `refreshPaused` で止められます（両 OS）。
- iOS：UIKit のアプリに `UIHostingController` で載せた画面で、`env.now`（カウントダウンなど）が進まず、動画の自動再生が始まらなかったのを直しました。
- Android：別の画面・別のタブ・一覧の外から戻ると、`bind` の無い `pager` のページ、`bind` の無い `swipeCards` の払ったカード、`chart` の選んだ項目、拡大した `image`、指で動かした `map` の位置（`sdui-json-native-compose-map`）が最初に戻っていたのを直しました。
- Android：スクロールした画面へ戻ると、縮んだ大きなタイトルが広がり、`barStyle: scrollEdge` のバーの背景が消えていたのを直しました（iOS と同じ）。
- iOS：別の画面から戻ると、`bind` の無い `pager` が最初のページに戻りうるのを直しました。
- iOS：`textField` の `fontFamily`・`italic`・`letterSpacing`・`textDecoration` が効かず、標準の書体で描いていたのを直しました（Android と同じ）。テーマで書体を付けている画面では、入力欄の見た目が変わります。
- iOS：`disabled` の、または `bind` の無い 1 行の `textField` に打ててしまい、`onSubmit` も走っていたのを直しました（Android と同じ）。
- Android：複数行の `textField` の長い `placeholder` を、`minRows` 行まで折り返します（iOS と同じ）。前は 1 行で切れていました。
- iOS：パネルやシートを閉じてから `share` すると、共有シートが一緒に消えることがあったのを直しました。閉じる動きが終わるのを待って出します。
- `picker`・`datePicker` の飾りの ▾ と ✓ を読み上げません（両 OS）。
- Android：押せるカードの中に `accessibilityLabel` を付けた押せるアイコン・ボタン（お気に入りなど）があると、TalkBack がカードと一緒に読み、そのボタンだけを選べなかったのを直しました（iOS と同じ）。中のボタンが `disabled` のとき、カードまで使えないと読んでいたのも直ります。
- iOS：画面の `body` が画面の `data` を待つ間に何も描かない（`visible` の式・項目の無い `list` など）と、取得が始まらず空のままになることがあったのを直しました。
- 画面の状態をたどる検査：`navigate` の `onResult` の式で、送ったノードの `data` が見えることにしていたのを、アプリと同じく見えないことにしました（読むと知らせます）。
- Android：横の `scroll` の中の `row` に置いた `width: fill` の子（縦の `scroll` の中の `height: fill` の子も）が、大きさ 0 で消えていたのを、中身の大きさで描くようにしました（iOS と同じ）。
- iOS：同じ所の `fill` の子が、中身の大きさでなく等分になり、長い子があると並びがはみ出していたのを、中身の大きさで描くようにしました（Android と同じ）。
- `firstFit` が選ばなかったほうの `scroll`・`list`・`grid` を指す `scrollTo` は、報告せずに何もしません（両 OS）。両方の `template` に同じ部品を使っても `actionNotHandled` が流れません。画面に無い `id` は、これまでどおり報告します。
- iOS：並べ替えのできる行・払える行・`swipeCards` のカードの中のリンク（`html`・`markdown`・`spans`）を、VoiceOver の操作の一覧から開けるようにしました。
- iOS：`setState` などの書き込みに失敗したときに報告する説明を、Android と同じ文にしました（前は Swift の型の名前が出ていました）。

### 足したもの

- `row`（`wrap: true`）と `grid` に `minColumnWidth`（1 列の最小の幅）を足しました。入るだけの同じ幅の列に並べ、画面が広がると列の数が増えます（CSS の `repeat(auto-fit, minmax(160px, 1fr))` と同じ）。前の版のライブラリは読み飛ばし、`row` は入るだけ並べて折り返し、`grid` は `columns` の数で並べます。
- `row`（`wrap: true`）に `lineAlignment`（`start`・`center`・`end`）を足しました。折り返した行を真ん中・終わりに寄せます。前の版のライブラリは読み飛ばし、書き始めの側に寄せます。
- どの部品にも書ける `minWidth`・`maxWidth`・`minHeight`・`maxHeight`（幅・高さの下限と上限）を足しました。前の版のライブラリは読み飛ばし、中身の大きさか親いっぱいで描きます。Kotlin で `SduiStyle` を組み立てているコードは、作り直し（再コンパイル）が要ります。
- どの部品にも書ける `textScaling` を足しました。利用者の文字の大きさの設定に従う範囲を、部品（とその中）ごとに、設定のとおり（`system`）・拡大しない（`fixed`）・標準の何倍まで（数）から選べます。前の版のライブラリは読み飛ばし、設定のとおりに拡大します。
- `text`・`button` に `textOverflow: "clip"` を足しました。入りきらない文字を、末尾の `…` を付けずに切ります。前の版のライブラリは読み飛ばし、`…` で切ります。
- `row`・`column` に `template` と `props.items`（`key`）を足しました。項目の数だけ `template` を並べます（色の丸・サイズ・タグなど、数の決まっていない小さな並び。100 個まで。スクロールはしません）。前の版のライブラリは読み飛ばし、何も並べません。
- 部品 `firstFit` を足しました。子を前から順に見て、中身の大きさのまま入る最初の 1 つだけを描きます（全部のタブが入れば等分、入らなければ横に流す、など）。前の版のライブラリは知らない部品として何も描きません。`SduiComponent` を `switch`（`when`）で漏れなく分けているコードは、場合が 1 つ増えます。
- 部品（`components`・部品の束）の定義に `argTypes` を足しました。引数ごとに、値の種類・選択肢・範囲・必須か・呼び名を書けます。公開前の検査が、渡した値を宣言と比べます。描画は変わりません。前の版のライブラリは、知らないキーとして報告し、そのまま描きます。
- 画面のバー（`navigation`）に、左のボタン `leadingActions`（`actions` と同じ形。戻るボタンの右に並びます）と、題の代わりの画像 `titleImage`（`url`・`aspectRatio`）を足しました。画像は `image` の部品と同じ画像ローダーで描き、`title` は読み上げと、`url` が空・画像ローダーが無いときに使います（取得に失敗したときの絵は、画像ローダーが決めます）。前の版のライブラリは読み飛ばし、左のボタンを出さず、題は `title` の文字で描きます。バーを自分で描くアプリは、`SduiNavigationBar` の `leadingItems`・`titleImage`・`centersTitle`（Android の画像は、`SduiNavigationBarState` の `showsTitleImage` が真のとき `TitleImage()`）を読んでください。
- アプリの骨格のタブに `iconImage`（`url`・`selectedUrl`）を足しました。下のタブのアイコンを画像で描きます（色はタブの色で塗ります）。画像の取得は、アプリが `.sduiTabIconLoader(_:)`（iOS）・`SduiConfiguration(tabIconLoader = …)`（Android）で渡します。前の版のライブラリは読み飛ばし、`icon` の絵で描きます。
- `scrollTo` に `align: "center"` を足しました。`key` の項目を並びの枠の真ん中に合わせます（横に流れるタブで、選んだタブを真ん中に寄せるなど）。前の版のライブラリは読み飛ばし、先頭に合わせます。自分でアクションを組み立てて `SduiScrollTo.key`・`SduiScrollRequest.Position.key` を `switch` しているコードは、値が 1 つ増えます。
- ガイドに、文字の大きさの設定（拡大を止める・上限を付ける）と、専用のキーが無いときの書き方（最小の幅・小さな並び・点の地・両 OS で同じ高さなど）を足しました。
- 部品 `html`：サーバから届いた HTML の文字列（商品の説明・お知らせなど）を、OS の文字と画像で描きます（両 OS）。段落・見出し・太字・斜体・箇条書き・引用・コード・リンク・画像を読み、高さは中身に合わせます。リンクは `markdown` と同じく `onLink` で受けます。スクリプト・フォーム・埋め込みは動かさず、知らないタグは中の文字だけを描きます。表（`table`）は、行と列のある表として描きます。見出しのマス（`th`）・題（`caption`）・`colspan`・`rowspan`・文字の寄せを読み、幅に入らない表は、表だけが横にスクロールします。マスの中に画像・表などがある表と 1 列だけの表は、中身を上から順に並べます。アプリが `html` という名前のカスタムコンポーネントを登録していると、組み込みのほうを使うようになるので、名前を変えてください（[仕様 13.7.1 節](docs/spec/schema-v1.md)）。
- 公開の型 `SduiMarkdownBlock` に、`html` が使う `image`・`indented`・`table`（Kotlin は `Image`・`Indented`・`Table`）を足しました。この型を自分のコードで `switch`・`when` している場合は、3 つの場合を足してください。
- 公開前の検査：ノードに書いた `data` を、そのノードの子孫でない所（自分の `props`・イベント、隣のノード、`navigation`、`navigate` の `onResult` など）から読む式を知らせます（いつも `null` になるため）。
- 公開前の検査：式の分かれ道に直接書いた、その場所に書けない値（`"alignment": "${state.wide ? 'top' : 'center'}"` の `top` など）を、使える値と一緒に知らせます。
- `SduiActionRunner` に、ノードの `data` の範囲が見える実行器を返す `scoped(to:)`（Android は `scoped(data)`）を足しました。`SduiView` を使うアプリは、何もしなくてかまいません。
- Android：遷移を自前で描くアプリ向けに `LocalSduiScreenCover`（モーダルに覆われただけの画面か）と `LocalSduiScreenVisibility`（見えているか）を足しました。ライブラリの遷移とタブを使うアプリは、何もしなくてかまいません。
- 縦の `list` の行を、長押しして指で並べ替えられます（両 OS）。`"reorder": {"bind": "blocks"}` を書くと、離したときに新しい並びの配列を `state` に書き、`onReorder` を実行します。読み上げでは、行の操作の一覧から「上へ」「下へ」を選べます（仕様 14.1 節）。
- 日付の言語に、中国語（繁体字 `zh-Hant`・簡体字 `zh-Hans`）と韓国語（`ko`）を足しました（`formatDate`・`relativeTime`・`datePicker`・`calendar`）。`zh-TW`・`zh-HK` は繁体字、`zh-CN` は簡体字で出します。前は英語で出ていたので、これらの言語の端末で `env.locale` を渡している画面は、日付がその言語に変わります。`SduiDateFormat.Language` に 3 つ増えたので、`switch`・`when` で全部を並べているアプリのコードは、枝を足すか、ほかをまとめる枝を付けてください。
- Android：バーを自分で描くアプリ向けに `SduiNavigationBarState.contentId`（今の画面の中身の印。中身を作り直すと替わる）を足しました。
- 公開前の検査（`check-screens`）：その部品では走らないイベント（`scroll` の `onTap`、`submitLabel` の無い複数行の `textField` の `onSubmit`、`bind` の無い `pager` の `onChange` など）を知らせます。
- 公開前の検査：一覧の外で読む `item`、`onSuccess` の外で読む `result` など、いつも `null` になる名前を知らせます。
- 公開前の検査：いつも動かせない `slider`（`max` が `min` 以下）や、`picker` の選択肢に無い `state` の初めの値など、入力の範囲と値の食い違いを知らせます。
- 画面のテストと状態をたどる検査：端末では走らないイベント（枠を押せない部品の `onTap` など）を起こさなくなりました。`tap`・`event` で起こすテストは手順の失敗になります。
- 画面のテスト：`input` で、端末の部品に入らない値（選択肢に無い値、`slider` の刻みから外れた数、`maxLength` を超える文字、無いページの番号など）を入れると手順の失敗になります。今の表示と同じ値を入れたときは、端末と同じく `onChange` を実行しません。
- 画面のテスト：`list` の行を並べ替える手順 `{"reorder": {"id": "…", "from": 0, "to": 2}}` を足しました。端末で動かしたときと同じく、`bind` に新しい並びを書いてから `onReorder` を実行します。状態をたどる検査も、行を動かす手を起こします。
- HTML の取り込み（`tools/mcp`）：CSS の `max-width`・`min-width`・`min-height` を `maxWidth`・`minWidth`・`minHeight` に、等分に伸びる子を `fill` に、折り返す並び（`flex-wrap`）を折り返す `row` と `firstFit` に写します。幅 390 で読んだページが、狭い・広い端末でもはみ出しにくくなります。
- HTML の取り込み：`auto-fit`・`auto-fill` の grid、伸びる flex のカード、メディアクエリで列の数が変わる grid を、`minColumnWidth` のある `row` にします。真ん中・終わりに寄せて折り返す並びは `lineAlignment` で書きます。取り込んだ JSON は 0.3.0 以上のライブラリが要ります。
- 公開前の検査：アプリの骨格で、いつも空になる式（`label`・`badge` で `env` でないものを読む）と、式にならず文字のまま渡る `${}`（`route`・`params` など）を知らせます。

### 既知の制限

- Android：端末の回転やダークへの切り替えで Activity が作り直されると、開いた画面の結果を待っていた `onResult` が走らない、動画が最初に戻って止まる、入力中の欄のキーボードが閉じる、`onEndReached` がもう一度走る、などがあります。次の版で直します。
- iOS：`UIHostingController` で UIKit のアプリに載せた画面で、アプリが終わらされた後に `restorationID` の `state` が戻るかは、まだ確かめていません。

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
