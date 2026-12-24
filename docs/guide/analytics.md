# 解析イベントと報告

画面の表示・タップを解析 SDK に送る方法と、配信した JSON の誤りを集める方法です。どちらもライブラリは送り先を持たず、アプリが渡したハンドラ・報告の関数に流します（ライブラリは HTTP を叩きません）。

## 1. 解析イベントを JSON に書く

解析イベントは `track` アクションで書きます（仕様 9 節）。`name` は必須、`params` は任意で、どちらにも `${}` を書けます。

### 表示（impression）

ノードの `onAppear` に `track` を置きます。`onAppear` はノードが出たときに実行され、`visible` が偽から真に戻ったときにもう一度実行されます。タブの中身のように切り替えて出すものは、出すたびに送られます。

```json
{
  "type": "column",
  "onAppear": [
    { "type": "track", "name": "product_viewed", "params": { "id": "${env.route.productId}", "price": "${data.product.value.price}" } }
  ],
  "children": [ ... ]
}
```

- 登録の無い未知の `type` のノードは描かれず、`onAppear` も実行されません（仕様 13.3 節）。
- 画面の `data` の取得は、同じ表示の `onAppear` より先に始まります。結果がまだ無いときは `data.<名前>.value` が `null` なので、値を必ず送りたいときは `async` の `content` の中のノードに置きます。

### 消えたとき（表示の時間など）

ノードの `onDisappear` に `track` を置くと、ノードが消えたとき（`visible` が偽になった・一覧の項目が描かれなくなった・上に画面を積んだ・タブを替えた・画面を閉じた）に送れます（仕様 1.1 節）。`onDisappear` の列は画面を閉じても取り消されないので、閉じる操作の直後でも最後まで送られます。JSON は時刻を持たないので、表示していた時間は、`onAppear` と `onDisappear` の 2 つのイベントの間を解析 SDK の側で数えます。

```json
{
  "type": "column",
  "onAppear": { "type": "track", "name": "article_shown", "params": { "id": "${env.route.articleId}" } },
  "onDisappear": { "type": "track", "name": "article_hidden", "params": { "id": "${env.route.articleId}" } },
  "children": [ ... ]
}
```

- 回転などで画面を作り直すだけのときは、両 OS とも `onAppear`・`onDisappear` は走りません（Android で作り直した後に出直さなかった一覧の項目だけ、`onDisappear` が走ります）。
- `presentation` が `"sheet"`・`"modal"` の画面を上に開いても、下の画面の `onDisappear` は両 OS とも走りません（閉じて戻っても `onAppear` は走りません）。Android で画面の遷移を自前で描くアプリは、`LocalSduiScreenCover` で覆われていることを伝えてください。
- `onDisappear` には計測（`track`）だけを置き、遷移（`navigate`・`back`）は置かないでください。閉じた後にも走るので、思わぬ画面で遷移します。アプリのハンドラは必ず返してください（返らないと、閉じた画面の列が残り続けます）。

### タップ

`onTap` のアクション列に、本来の処理と並べて置きます。列は前から順に実行されるので、送ってから遷移するなら `track` を先に書きます。

```json
{
  "type": "button",
  "props": { "title": "カートに入れる" },
  "onTap": [
    { "type": "track", "name": "add_to_cart", "params": { "id": "${item.id}", "quantity": "${state.quantity}" } },
    { "type": "request", "request": { "endpoint": "cart.add", "params": { "id": "${item.id}" } } }
  ]
}
```

`list` の行では、`${item.…}` でその行の値を送れます。

## 2. アプリの解析 SDK につなぐ

`track` はライブラリが処理しないアクションなので、`${}` を評価し終えた値で、アプリのアクションのハンドラに渡ります（[導入ガイド](getting-started.md) の「アクションのハンドラ」）。

```swift
struct Analytics: SduiActionHandler {
    let sdk: AnalyticsSDK
    let next: any SduiActionHandler   // track 以外を受け持つハンドラ

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, params) = action else { return await next.handle(action) }
        guard let name = name.stringValue else { return .failed(SduiError("track name must be a string")) }
        sdk.log(name, params: params)   // params は JsonValue（オブジェクトでないこともある）
        return .handled()
    }
}
```

```kotlin
class Analytics(private val sdk: AnalyticsSdk, private val next: SduiActionHandler) : SduiActionHandler {
    override suspend fun handle(action: SduiAction): SduiActionResult {
        if (action !is SduiAction.Track) return next.handle(action)
        val name = action.name.stringValue ?: return SduiActionResult.Failed(SduiError("track name must be a string"))
        sdk.log(name, action.params)   // params は JsonValue（オブジェクトでないこともある）
        return SduiActionResult.Handled()
    }
}
```

- `params` はサーバの JSON から来た値です。キーや値の形をアプリの側で確かめてから SDK に渡してください（SDK が受け付けない形・大きすぎる値を送らない）。
- 送るのに失敗しても画面の操作を止めたくないときは、`handled` を返します。`failed` を返すと、そのアクション列は止まり、残り（上の例なら `request`）は実行されません（仕様 9 節）。
- `track` を受け持つハンドラが無いと、`actionNotHandled` を報告して次のアクションに進みます。

## 3. JSON の誤りを集める（報告）

ライブラリは、壊れた JSON・式のエラー・読めない値・アクションの失敗でクラッシュせず、既定値で描き続けて報告します。報告は `code`（種類）・`location`（ドキュメントの中のパス。例: `body.children.0.onTap.2`）・`message`（英語の説明）を持ちます。種類の一覧は仕様 6 節です。

```swift
SduiView(document: document).sduiIssueReporter { issue in
    logger.warning("\(issue.code.rawValue) at \(issue.location): \(issue.message)")
}
```

```kotlin
SduiConfiguration(issueReporter = { issue ->
    Log.w("SduiNative", "${issue.code.rawValue} at ${issue.location}: ${issue.message}")
}) { SduiView(document) }
```

- 本番では、`code` と `location`（`issue.key` が `code@location` の形）で集計すると、どの画面のどの場所が壊れているかが分かります。画面の識別子（配信した JSON の名前・版）はアプリが一緒に送ってください。
- `message` やドキュメントの中の値には、サーバから来た文字列が入りえます。ログ・集計に送る前に、アプリの決まりで長さを切り、個人の情報を落としてください。
- 未知の `type`（登録の無いもの）は `invalidNode` として、その `type` の場所に報告されます。新しいコンポーネントを古いアプリに配信してしまったことに気づけます。

### 開発中に報告を手元で見る

`SduiIssueLog` は報告を溜めて、同じ報告（`code`・`location`・`message` が同じ）を 1 行にまとめ、来た回数を数えます。描き直しのたびに同じ報告が来ても行は増えません。行は初めて来た順で、上限（既定は 200 行）を超えたら古い行から捨てます。`forwardingTo`（Kotlin は `next`）を渡すと、報告をそのまま渡し続けます。

```swift
// 画面より長く持つ所（アプリの状態など）に置く
let issueLog = SduiIssueLog(forwardingTo: { issue in logger.warning("\(issue)") })

SduiView(document: document).sduiIssueReporter(issueLog.reporter)

// 例: デバッグ用の画面で行を出す
for await entries in issueLog.updates() {
    print(entries.map(\.line).joined(separator: "\n"))   // invalidProp@body.props.color: … (×3)
}
```

```kotlin
// 画面より長く持つ所（ViewModel・Application など。Composable の中なら remember）に置く
val issueLog = SduiIssueLog(next = { issue -> Log.w("SduiNative", issue.toString()) })

SduiConfiguration(issueReporter = issueLog.reporter) { SduiView(document) }

// 例: デバッグ用の画面で行を出す
val entries by issueLog.entries.collectAsState()
```
