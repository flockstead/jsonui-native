# 導入ガイド

JsonUI で、サーバから受け取った画面の JSON を SwiftUI / Jetpack Compose で描くまでの手順です。
JSON の書き方は [画面ドキュメント v1 の仕様](../spec/schema-v1.md)、サンプルは [`schema/samples/documents/`](../../schema/samples/documents/) にあります。

## 1. 依存に足す

### iOS（Swift Package Manager）

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/jsonui-native.git", from: "0.1.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "JsonUI", package: "jsonui-native")]),
]
```

版の決まりは [取り込み方と版](installation.md) にあります。iOS 16 / macOS 13 以上（自動のテストは iOS 27 で回しています。iOS 16・17 はビルドは通りますが、その OS での動作は未確認です。古い端末に出すアプリは、実機で確かめてください）。`JsonUI`（SwiftUI のレンダラ）は `JsonUICore`（UI に依存しないコア）を再公開しているので、`import JsonUI` だけで使えます。

### Android（Gradle）

Maven Central の `io.github.ryusei1026:jsonui-compose` を足します（最初の版 `0.1.0` から）。まだ出していない変更は、このリポジトリの `kotlin/` を composite build で取り込むか、ローカルに公開して使えます（手順は [取り込み方と版](installation.md)）。minSdk は 24 です。

## 2. 画面を描く

ドキュメントは一度だけパースし、描くビューに渡します。パースは、JSON として不正なときとルートがオブジェクトでないときだけ失敗します。そのほかの問題（知らない `type`・読めない値など）は `issues` に入り、描画は既定値で続きます。

```swift
import JsonUI

struct ProductScreen: View {
    let document: JsonUIDocument   // try JsonUIDocument.parse(data)

    var body: some View {
        JsonUIView(document: document, env: ["route": ["productId": "p-1"], "locale": "ja"])
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) // 画面として左上から置く
    }
}
```

```kotlin
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument

@Composable
fun ProductScreen(json: String) {
    val document = remember(json) { JsonUIDocument.parse(json) }
    JsonUIView(document, env = JsonValue.Object(mapOf("route" to JsonValue.Object(mapOf("productId" to JsonValue.Str("p-1"))))))
}
```

- `JsonUIView` の大きさは中身で決まります。画面いっぱいに使うときは、iOS では上の `frame` で左上に寄せてください（SwiftUI は、枠より小さい中身を真ん中に置きます。Compose は左上に置くので、何も要りません）。`JsonUIScreenView` も同じです。
- `env` は式から `${env.…}` で読める、アプリが決める読み取り専用の値です（ルートの引数・ロケール・ログイン状態など）。変われば描き直します。
- `state`（画面の中で変わる値）はビューが持ちます。iOS では画面が消えるまで、Android では画面の履歴（`NavBackStackEntry` など）にある間残ります。プロセスが作り直されたときの戻し方は仕様 2.1 節を見てください。
- 別のドキュメントを出すときは、iOS では `.id(...)` を変えて作り直します。Android では別の内容のドキュメントを渡すと初めから作り直します。

### サーバから画面を取得して描く

ドキュメント自体もサーバから取るなら、`JsonUIScreenView` にリクエストを渡します。取得はデータと同じ fetcher（3 節）で行い、キャッシュ・同梱のフォールバックと合わせて出すものを決めます（決まりは [画面の取得](../spec/screen-loading.md)）。

```swift
JsonUIScreenView(request: ["screen": "home"], cache: JsonUIMemoryScreenCache(), maxAge: 300, fallback: bundledHome)
    .jsonUIDataFetcher(MyFetcher(api: apiClient))
```

```kotlin
JsonUIConfiguration(dataFetcher = remember(apiClient) { MyFetcher(apiClient) }) {
    JsonUIScreenView(JsonValue.parse("""{"screen": "home"}"""), cache = screenCache, maxAge = 300.0, fallback = bundledHome)
}
```

- 取得の結果は画面の JSON（`{"version": 1, "body": …}`）を返します。パースできない応答は失敗として扱い、キャッシュに書きません。
- 出すものが無い間は `jsonUIAsyncPlaceholder` / `asyncPlaceholder` の `loading`、何も出せずに失敗したら `error` を描きます。
- キャッシュはアプリが `JsonUIScreenCache`（`read` / `write`）で実装します。`JsonUIMemoryScreenCache` はメモリだけのものです。
- キャッシュの後に新しいドキュメントが届くと、中のビューを作り直します（`state` は初めから）。

## 3. アプリが渡すもの

ライブラリは HTTP を叩かず、画面遷移もしません。取得・遷移・画像の読み込みは、アプリが実装を渡します。iOS はビューの修飾子で、Android は `JsonUIConfiguration` で渡します（入れ子にすると、渡さなかったものは外側から引き継ぎます）。

| 役割 | iOS | Android |
| --- | --- | --- |
| `data` のデータソースと `request` アクションの取得 | `.jsonUIDataFetcher(_:)` | `dataFetcher =` |
| `navigate`・`openURL`・`back`・`track`・`alert`・`toast`・`custom` | `.jsonUIActionHandler(_:)` | `actionHandler =` |
| `share`・`copy`・`haptic`・`openSettings`（処理しなければ画面が OS の標準で共有シート・クリップボード・触覚・設定画面を使う） | `.jsonUIActionHandler(_:)` | `actionHandler =` |
| `requestReview`（iOS は処理しなければ画面が OS の標準で頼む。Android はストアのレビュー依頼をアプリが出す） | `.jsonUIActionHandler(_:)` | `actionHandler =` |
| `t(key, 値…)` の文言の表（仕様 16 節） | `.jsonUIStrings(_:)` | `strings =` |
| 報告（パースの問題・式のエラー・読めない値・アクションの失敗） | `.jsonUIIssueReporter(_:)` | `issueReporter =` |
| デザイントークン（`@color/…` など。仕様 15 節） | `.jsonUITheme(_:)` | `theme =` |
| `image` を描く | `.jsonUIImageProvider(_:)` | `imageProvider =` |
| `async` の既定の読み込み中・エラーの表示 | `.jsonUIAsyncPlaceholder(_:)` | `asyncPlaceholder =` |
| 式から呼べるアプリの関数 | `.jsonUIFunctions(_:)` | `functions =` |
| 組み込みでない `type` | `.jsonUIComponents(_:)` | `components =`（[カスタムコンポーネント](custom-components.md)） |

iOS で設定をまとめて 1 つの値にしたいときは `JsonUIConfiguration` を作り、`.jsonUIConfiguration(_:)` で渡します（Android の `JsonUIConfiguration` と同じ項目。`nil` の項目は外側のものを使い、`components`・`fonts`・`icons` は外側に足します）。既存のアプリに画面を 1 つずつ入れるときに便利です（[既存のアプリとの共存](coexistence.md)）。

`setState`・`reload`・`request`・`if`・`call`・`scrollTo`（画面の中の `scroll`・`list`・`grid` のスクロールの位置を動かす）は、ライブラリが実行します。ハンドラには届きません。

### データの取得（fetcher）

画面の `data` と `request` アクションの `request` は、JSON のまま fetcher に渡ります。どの API をどう呼ぶかは、アプリが `request` の中身を見て決めます。

```json
"data": {
  "product": { "request": { "endpoint": "product", "params": { "id": "${env.route.productId}" } } }
}
```

```swift
struct APIFetcher: JsonUIDataFetcher {
    let api: APIClient

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        guard let endpoint = request["endpoint"]?.stringValue else { throw JsonUIError("unknown request") }
        return try await api.get(endpoint, params: request["params"] ?? .null)   // 結果を JsonValue にして返す
    }
}

JsonUIView(document: document).jsonUIDataFetcher(APIFetcher(api: api))
```

```kotlin
class ApiFetcher(private val api: ApiClient) : JsonUIDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue {
        val endpoint = request["endpoint"]?.stringValue ?: throw JsonUIError("unknown request")
        return api.get(endpoint, request["params"] ?: JsonValue.Null)
    }
}

JsonUIConfiguration(dataFetcher = remember(api) { ApiFetcher(api) }) { JsonUIView(document) }
```

- 失敗は例外で伝えます。`JsonUIError(message, data)` を投げると、`onFailure` で `${result.error.message}`・`${result.error.data}` として読めます。
- アプリのキャッシュを購読できるなら `values(_:)` も書くと、キャッシュが変わるたびに `data.<名前>.value` が変わります。
- 結果は `data.<名前>` に `{status, value, error}` として入り、`async` ノードや式から読みます（仕様 11 節）。

### アクションのハンドラ

`navigate` などライブラリが処理しないアクションは、`${}` を評価し終えた値でハンドラに渡ります。関心のないものには「処理しなかった」を返してください（報告して次へ進みます）。

```swift
struct Router: JsonUIActionHandler {
    let navigate: @MainActor (String) -> Void

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        switch action {
        case let .navigate(route, _, _, _):
            guard let route = route.stringValue else { return .failed(JsonUIError("bad route")) }
            navigate(route)
            return .handled()
        default:
            return .notHandled
        }
    }
}
```

```kotlin
val handler = JsonUIActionHandler { action ->
    when (action) {
        is JsonUIAction.Navigate -> {
            navController.navigate(action.route.stringValue ?: return@JsonUIActionHandler JsonUIActionResult.Failed(JsonUIError("bad route")))
            JsonUIActionResult.Handled()
        }
        else -> JsonUIActionResult.NotHandled
    }
}
```

`alert` はダイアログを出して、選ばれたボタンの番号（0 から）を `handled` の値で返します。ボタンの `onTap` はライブラリが実行します。`style` が `actionSheet`（Swift は `.actionSheet`、Kotlin は `JsonUIAlertStyle.ACTION_SHEET`）なら、アプリのハンドラで下から出る選択肢として出し分けます（iOS なら `confirmationDialog`、Android なら下から出るシートの一覧）。

### 画像

`image` の取得と描画は、アプリの画像ライブラリに任せます。渡さなければ、灰色の枠だけを描きます。`url` は評価済みの文字列で、`contentMode`（`fit`・`fill`）と `alt`（読み上げ）もアプリの側で当てます。

```swift
struct AppImage: View {
    let image: JsonUIComponent.Image

    var body: some View {
        // 大きさは JSON の width・height・aspectRatio で決まる枠に合わせ、はみ出した所は切る。
        Color.clear
            .overlay {
                AsyncImage(url: image.url.flatMap { URL(string: $0) }) { loaded in
                    loaded.resizable().aspectRatio(contentMode: image.contentMode == .fill ? .fill : .fit)
                } placeholder: {
                    Color.gray.opacity(0.15)
                }
            }
            .clipped()
            .accessibilityElement()
            .accessibilityAddTraits(.isImage)
            .accessibilityLabel(image.alt ?? "")
            .accessibilityHidden(image.alt == nil)
    }
}

JsonUIView(document: document).jsonUIImageProvider { image in AnyView(AppImage(image: image)) }
```

```kotlin
// 例は画像ライブラリ Coil の AsyncImage。アプリで使っているものに読み替えてください。
JsonUIConfiguration(
    imageProvider = { image ->
        AsyncImage(
            model = image.url,
            contentDescription = image.alt,
            contentScale = if (image.contentMode == JsonUIContentMode.FILL) ContentScale.Crop else ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
    },
) { JsonUIView(document) }
```

動く画像・SVG・画面に埋めた画像の扱いは [アプリが受け持つこと](app-responsibilities.md) の「画像とフォント」にあります。

### 報告

壊れた JSON や式のエラーでクラッシュさせず、既定値で描き続けて報告に流します。報告先を渡さなければ、開発のビルド（iOS は `DEBUG`、Android は `debuggable`）ではログに出し、本番のビルドでは捨てます。本番では集計に送ると、配信した JSON の誤りに気づけます。

```swift
JsonUIView(document: document).jsonUIIssueReporter { issue in print(issue) }
```

```kotlin
JsonUIConfiguration(issueReporter = { issue -> Log.w("JsonUI", issue.toString()) }) { JsonUIView(document) }
```

### テーマ

アプリのデザインシステムの値を名前で渡すと、JSON から `@color/primary`・`@space/m`・`@typography/body`・`@style/card` で参照できます。サーバから配るときは `JsonUITheme.parse` で JSON から作れます（仕様 15 節）。

スタイルを付けていない `button` は、プラットフォームの標準の塗りのボタン（iOS は青地・白い文字の角丸、Android は Material の塗りのボタン）で描きます。アプリのデザインのボタンにするときは、テーマの `defaults` の `button` に自分のスタイルを指定します（空の配列なら文字だけ。仕様 15.2 節）。

```swift
let theme = JsonUITheme(
    colors: ["brand": JsonUIColor(red: 0xE9, green: 0x1E, blue: 0x63)],
    styles: ["primaryButton": ["background": "@color/brand", "color": "#FFFFFF", "cornerRadius": 12, "padding": ["horizontal": 20, "vertical": 12]]],
    defaults: ["button": ["primaryButton"]]
)
```

```kotlin
val theme = JsonUITheme(
    colors = mapOf("brand" to JsonUIColor(0xE9, 0x1E, 0x63)),
    styles = mapOf(
        "primaryButton" to mapOf(
            "background" to JsonValue.Str("@color/brand"),
            "color" to JsonValue.Str("#FFFFFF"),
            "cornerRadius" to JsonValue.Number(12.0),
            "padding" to JsonValue.Object(mapOf("horizontal" to JsonValue.Number(20.0), "vertical" to JsonValue.Number(12.0))),
        ),
    ),
    defaults = mapOf("button" to listOf("primaryButton")),
)
```

#### 色を書かない部品の色

色（`color`・`tint`）を書かない `progress`・`slider`・`calendar`・`toggle`（iOS は `checkbox` だけ。`switch` は OS の緑）は、アプリの強調の色で描きます。iOS はアプリの Asset の `AccentColor`（無ければシステムの青）です。Android はライブラリが Material に依存しないため、アプリのテーマの色を `LocalJsonUIAccentColor` で渡します。渡さなければ Material 3 の既定の紫です。渡すのは 1 色なので、テーマの `appearance` を固定した画面では、その見た目に合う色を渡してください。Android では、引っ張って更新の印と読み込み中の既定のくるくる（渡さなければ灰色）もこの色になります（iOS の 2 つは OS の灰色のまま）。

```kotlin
CompositionLocalProvider(LocalJsonUIAccentColor provides MaterialTheme.colorScheme.primary) {
    JsonUIView(document)
}
```

#### ライトとダーク

テーマの `appearance` で、端末のライト・ダークに合わせるか（`"system"`。既定）、世界観を 1 つの見た目で出すか（`"light"`・`"dark"`。端末の設定によらない）を選びます。色は `{"light": …, "dark": …}` と書くと見た目で切り替わり、1 つだけ書けば両方で同じ色です（仕様 15.3 節）。

```json
{
  "appearance": "system",
  "colors": {
    "background": { "light": "#FFFFFF", "dark": "#1C1B1A" },
    "text": { "light": "#2B2118", "dark": "#F2ECE4" },
    "brand": "#6B4A2F"
  }
}
```

JSON では `"background": "@color/background"` のように参照します。`JsonUINavigationHost` を使い、テーマをホストの外側に渡す（`JsonUINavigationHost(…).jsonUITheme(theme)`、Android はホストを囲む `JsonUIConfiguration(theme = theme)`）と、固定した見た目はバー・背景を含めた画面全体に効きます（iOS ではウィンドウ全体に効きます）。使わないときは、アプリの画面の背景も同じ見た目にしてください（iOS は `.preferredColorScheme(.dark)`、Android は `JsonUIFixedAppearance(currentJsonUITheme()?.appearance) { … }` の中で背景を塗る）。

## 4. 次に読むもの

- [画面ドキュメント v1 の仕様](../spec/schema-v1.md): ノード・式・アクション・データソース・スタイル・コンポーネントの決まり（リファレンス）
- [カスタムコンポーネント](custom-components.md): アプリのコンポーネントを JSON から使う
- [アプリが受け持つこと](app-responsibilities.md): 本番のアプリで用意するもの（キャッシュの保存・同梱の画面・認証・テーマの取得・多言語・ディープリンク・公開と巻き戻し）
- [既存のアプリから移す](migration.md): 既存の画面を 1 つずつ移す順番と、旧い実装との切り替え・配信の運用
- [状態管理・アクション・データの流し込みの設計](../design/state-actions-data.md): なぜこの形にしたか
