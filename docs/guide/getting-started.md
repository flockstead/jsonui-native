# 導入ガイド

日本語 | [English](getting-started.en.md)

sdui-json-native で、サーバから受け取った画面の JSON を SwiftUI / Jetpack Compose で描くまでの手順です。
JSON の書き方は [入門](writing-screens.md) と [仕様](../spec/schema-v1.md)、サンプルは [`schema/samples/documents/`](../../schema/samples/documents/) にあります。

## 1. 依存に足す

### iOS（Swift Package Manager）

Xcode のプロジェクトでは、File > Add Package Dependencies… に `https://github.com/flockstead/sdui-json-native.git` を入れ、`SduiNative` をアプリのターゲットに足します。`Package.swift` なら次のように書きます。

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/sdui-json-native.git", from: "0.3.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "SduiNative", package: "sdui-json-native")]),
]
```

版の決まりは [取り込み方と版](installation.md) にあります。iOS 16 / macOS 13 以上（自動のテストは iOS 27 で回しています。iOS 16・17 はビルドは通りますが、その OS での動作は未確認です。古い端末に出すアプリは、実機で確かめてください）。`SduiNative`（SwiftUI のレンダラ）は `SduiNativeCore`（UI に依存しないコア）を再公開しているので、`import SduiNative` だけで使えます。

### Android（Gradle）

Maven Central から取ります。

```kotlin
// app/build.gradle.kts
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose:0.3.0")
}
```

まだ出していない変更は、このリポジトリの `kotlin/` を composite build で取り込むか、ローカルに公開して使えます（手順は [取り込み方と版](installation.md)）。

minSdk は 24、`compileSdk` は 37 以上、Android Gradle Plugin は 9.1.0 以上、Kotlin は 2.2.0 以上です（足りないとビルドが止まります）。

## 2. 画面を描く

初めは、アプリに JSON を同梱して試せます。押すたびに数が増える画面 `hello.json` です。

```json
{
  "version": 1,
  "state": { "count": 0 },
  "body": {
    "type": "column",
    "props": { "padding": 24, "spacing": 16 },
    "children": [
      { "type": "text", "props": { "text": "こんにちは", "fontSize": 28, "fontWeight": "bold" } },
      { "type": "text", "props": { "text": "${state.count} 回押しました" } },
      {
        "type": "button",
        "props": { "title": "押す" },
        "onTap": { "type": "setState", "path": "count", "value": "${state.count + 1}" }
      }
    ]
  }
}
```

iOS は `hello.json` をアプリのターゲットに足し、Android は `app/src/main/assets/hello.json` に置きます。

```swift
import SduiNative
import SwiftUI

struct HelloScreen: View {
    // 一度だけ読んでパースする。
    private static let document = Result {
        guard let url = Bundle.main.url(forResource: "hello", withExtension: "json") else { throw SduiError("hello.json is not bundled") }
        return try SduiDocument.parse(Data(contentsOf: url))
    }

    var body: some View {
        switch Self.document {
        case let .success(document):
            SduiView(document: document)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) // 画面として左上から置く
        case let .failure(error):
            Text(String(describing: error))
        }
    }
}
```

```kotlin
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument

@Composable
fun HelloScreen() {
    val context = LocalContext.current
    // 一度だけ読んでパースする。
    val document = remember { SduiDocument.parse(context.assets.open("hello.json").use { it.readBytes().decodeToString() }) }
    SduiView(document)
}
```

これを最初の画面に置いて動かすと、文字とボタンが出て、押すたびに数が増えます。Android で画面の端まで描くアプリ（`enableEdgeToEdge()`、または `targetSdk` 35 以上）では、ステータスバーと重ならないように `Box(Modifier.safeDrawingPadding()) { HelloScreen() }` のように余白を付けて置きます。

### 値を渡して描く

ドキュメントは一度だけパースし、描くビューに渡します。パースは、JSON として不正なときとルートがオブジェクトでないときだけ失敗します。そのほかの問題（知らない `type`・読めない値など）は `issues` に入り、描画は既定値で続きます。

```swift
import SduiNative
import SwiftUI

struct ProductScreen: View {
    let document: SduiDocument   // try SduiDocument.parse(data)

    var body: some View {
        SduiView(document: document, env: ["route": ["productId": "p-1"], "locale": "ja"])
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) // 画面として左上から置く
    }
}
```

```kotlin
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument

@Composable
fun ProductScreen(json: String) {
    val document = remember(json) { SduiDocument.parse(json) }
    SduiView(document, env = JsonValue.Object(mapOf("route" to JsonValue.Object(mapOf("productId" to JsonValue.Str("p-1"))))))
}
```

- `SduiView` の大きさは中身で決まります。画面いっぱいに使うときは、iOS では上の `frame` で左上に寄せてください（SwiftUI は、枠より小さい中身を真ん中に置きます。Compose は左上に置くので、何も要りません）。`SduiScreenView` も同じです。
- `env` は式から `${env.…}` で読める、アプリが決める読み取り専用の値です（ルートの引数・ロケール・ログイン状態など）。変われば描き直します。
- `state`（画面の中で変わる値）はビューが持ちます。iOS では画面が消えるまで、Android では画面の履歴（`NavBackStackEntry` など）にある間残ります。プロセスが作り直されたときの戻し方は仕様 2.1 節を見てください。
- 別のドキュメントを出すときは、iOS では `.id(...)` を変えて作り直します。Android では別の内容のドキュメントを渡すと初めから作り直します。

### サーバから画面を取得して描く

ドキュメント自体もサーバから取るなら、`SduiScreenView` にリクエストを渡します。取得はデータと同じ fetcher（3 節）で行い、キャッシュ・同梱のフォールバックと合わせて出すものを決めます（決まりは [画面の取得](../spec/screen-loading.md)）。

```swift
SduiScreenView(request: ["screen": "home"], cache: SduiMemoryScreenCache(), maxAge: 300, fallback: bundledHome)
    .sduiDataFetcher(APIFetcher(api: api))
```

```kotlin
SduiConfiguration(dataFetcher = remember(api) { ApiFetcher(api) }) {
    SduiScreenView(JsonValue.parse("""{"screen": "home"}"""), cache = screenCache, maxAge = 300.0, fallback = bundledHome)
}
```

- `fallback` は画面の JSON（`JsonValue`）です。同梱したファイルなら、iOS は `try JsonValue.parse(Data(contentsOf: url))`、Android は `JsonValue.parse(text)` で作ります（`SduiDocument` ではありません）。
- 取得の結果は画面の JSON（`{"version": 1, "body": …}`）を返します。パースできない応答は失敗として扱い、キャッシュに書きません。
- 出すものが無い間は `sduiAsyncPlaceholder` / `asyncPlaceholder` の `loading`、何も出せずに失敗したら `error` を描きます。
- キャッシュはアプリが `SduiScreenCache`（`read` / `write`）で実装します。`SduiMemoryScreenCache` はメモリだけのものです。
- キャッシュの後に新しいドキュメントが届くと、中のビューを作り直します（`state` は初めから）。

## 3. アプリが渡すもの

この節の全部を 1 つの画面にまとめたコードは [1 画面の完成形](complete-example.md) にあります。先に動かしてから読んでも構いません。

ライブラリは HTTP を叩かず、画面遷移もしません。取得・遷移・画像の読み込みは、アプリが実装を渡します。iOS はビューの修飾子で、Android は `SduiConfiguration` で渡します（入れ子にすると、渡さなかったものは外側から引き継ぎます）。

| 役割 | iOS | Android |
| --- | --- | --- |
| `data` のデータソースと `request` アクションの取得 | `.sduiDataFetcher(_:)` | `dataFetcher =` |
| `navigate`・`openURL`・`back`・`track`・`alert`・`toast`・`custom` | `.sduiActionHandler(_:)` | `actionHandler =` |
| `share`・`copy`・`haptic`・`openSettings`（処理しなければ画面が OS の標準で共有シート・クリップボード・触覚・設定画面を使う） | `.sduiActionHandler(_:)` | `actionHandler =` |
| `requestReview`（iOS は処理しなければ画面が OS の標準で頼む。Android はストアのレビュー依頼をアプリが出す） | `.sduiActionHandler(_:)` | `actionHandler =` |
| `t(key, 値…)` の文言の表（仕様 16 節） | `.sduiStrings(_:)` | `strings =` |
| 報告（パースの問題・式のエラー・読めない値・アクションの失敗） | `.sduiIssueReporter(_:)` | `issueReporter =` |
| デザイントークン（`@color/…` など。仕様 15 節） | `.sduiTheme(_:)` | `theme =` |
| `image` を描く | `.sduiImageProvider(_:)` | `imageProvider =` |
| `async` の既定の読み込み中・エラーの表示 | `.sduiAsyncPlaceholder(_:)` | `asyncPlaceholder =` |
| 式から呼べるアプリの関数 | `.sduiFunctions(_:)` | `functions =` |
| `icon`・`button` で使うアプリのアイコン（組み込みに無い名前） | `.sduiIcons(_:)` | `icons =` |
| 下のタブのアイコンの画像（骨格の `iconImage`。URL から絵を取って返す） | `.sduiTabIconLoader(_:)` | `tabIconLoader =` |
| 組み込みでない `type` | `.sduiComponents(_:)` | `components =`（[カスタムコンポーネント](custom-components.md)） |

iOS で設定をまとめて 1 つの値にしたいときは `SduiConfiguration` を作り、`.sduiConfiguration(_:)` で渡します（Android の `SduiConfiguration` と同じ項目。`nil` の項目は外側のものを使い、`components`・`fonts`・`icons` は外側に足します）。既存のアプリに画面を 1 つずつ入れるときに便利です（[既存のアプリとの共存](coexistence.md)）。

`setState`・`reload`・`request`・`if`・`call`・`scrollTo`（画面の中の `scroll`・`list`・`grid` のスクロールの位置を動かす）は、ライブラリが実行します。ハンドラには届きません。

Kotlin の例で使う型は、次のパッケージにあります（Swift は `import SduiNative` だけです）。

| パッケージ | 型 |
| --- | --- |
| `io.github.flockstead.sdui.compose` | `SduiView`・`SduiScreenView`・`SduiConfiguration`・`SduiFixedAppearance`・`currentSduiTheme`・`LocalSduiAccentColor` |
| `io.github.flockstead.sdui.core` | `JsonValue` |
| `io.github.flockstead.sdui.core.document` | `SduiDocument`・`SduiAction`・`SduiAlertStyle`・`SduiScreenCache`・`SduiMemoryScreenCache` |
| `io.github.flockstead.sdui.core.action` | `SduiDataFetcher`・`SduiActionHandler`・`SduiActionResult`・`SduiError` |
| `io.github.flockstead.sdui.core.component` | `SduiContentMode` |
| `io.github.flockstead.sdui.core.style` | `SduiTheme`・`SduiColor` |

### 文字の大きさの設定

文字は、OS の「文字の大きさ」の設定に合わせて拡大します。画面の一部だけ止める・上限を付けるなら、その部品に `textScaling` を書きます（中の部品の文字にも効きます）。

```json
{ "type": "row", "props": { "height": 32, "textScaling": "fixed" }, "children": [ … ] }
{ "type": "column", "props": { "textScaling": 1.3 }, "children": [ … ] }
```

今のアプリが拡大に対応していないなどで画面の全部を止めたいときは、`SduiView` を包んで OS の標準の方法で固定します。大きな文字が要る利用者がいるので、止めるのは移行の間だけにし、上限を付けるほうをおすすめします。

```swift
SduiView(document: document)
    .dynamicTypeSize(.large)            // 拡大しない。上限を付けるなら ...DynamicTypeSize.xxLarge
```

```kotlin
val density = LocalDensity.current
CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 1f)) {
    SduiView(document)                  // 上限を付けるなら minOf(density.fontScale, 1.3f)
}
```

Android の `panel`・`picker` の一覧・`menu`・シートの画面は別の窓に描くので、`LocalDensity` では止まりません。アプリ全体で止めるなら、Activity の設定を固定します。

```kotlin
override fun attachBaseContext(base: Context) {
    val configuration = Configuration(base.resources.configuration).apply { fontScale = 1f }
    super.attachBaseContext(base.createConfigurationContext(configuration))
}
```

### データの取得（fetcher）

画面の `data` と `request` アクションの `request` は、JSON のまま fetcher に渡ります。どの API をどう呼ぶかは、アプリが `request` の中身を見て決めます。下の `APIClient`・`ApiClient` はアプリの側の型で、応答の本文を `JsonValue.parse` で読んで返すものです。

```json
"data": {
  "product": { "request": { "endpoint": "product", "params": { "id": "${env.route.productId}" } } }
}
```

```swift
struct APIFetcher: SduiDataFetcher {
    let api: APIClient

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        guard let endpoint = request["endpoint"]?.stringValue else { throw SduiError("unknown request") }
        return try await api.get(endpoint, params: request["params"] ?? .null)   // 結果を JsonValue にして返す
    }
}

SduiView(document: document).sduiDataFetcher(APIFetcher(api: api))
```

```kotlin
class ApiFetcher(private val api: ApiClient) : SduiDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue {
        val endpoint = request["endpoint"]?.stringValue ?: throw SduiError("unknown request")
        return api.get(endpoint, request["params"] ?: JsonValue.Null)
    }
}

SduiConfiguration(dataFetcher = remember(api) { ApiFetcher(api) }) { SduiView(document) }
```

- 失敗は例外で伝えます。`SduiError(message, data)` を投げると、`onFailure` で `${result.error.message}`・`${result.error.data}` として読めます。
- アプリのキャッシュを購読できるなら `values(_:)` も書くと、キャッシュが変わるたびに `data.<名前>.value` が変わります。
- 結果は `data.<名前>` に `{status, value, error}` として入り、`async` ノードや式から読みます（仕様 11 節）。

### アクションのハンドラ

`navigate` などライブラリが処理しないアクションは、`${}` を評価し終えた値でハンドラに渡ります。関心のないものには「処理しなかった」を返してください（報告して次へ進みます）。

```swift
struct Router: SduiActionHandler {
    let navigate: @MainActor (String) -> Void

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .navigate(route, _, _, _):
            guard let route = route.stringValue else { return .failed(SduiError("bad route")) }
            navigate(route)
            return .handled()
        default:
            return .notHandled
        }
    }
}
```

```kotlin
val handler = SduiActionHandler { action ->
    when (action) {
        is SduiAction.Navigate -> {
            navController.navigate(action.route.stringValue ?: return@SduiActionHandler SduiActionResult.Failed(SduiError("bad route")))
            SduiActionResult.Handled()
        }
        else -> SduiActionResult.NotHandled
    }
}
```

`alert` はダイアログを出して、選ばれたボタンの番号（0 から）を `handled` の値で返します。ボタンの `onTap` はライブラリが実行します。`style` が `actionSheet`（Swift は `.actionSheet`、Kotlin は `SduiAlertStyle.ACTION_SHEET`）なら、アプリのハンドラで下から出る選択肢として出し分けます（iOS なら `confirmationDialog`、Android なら下から出るシートの一覧）。

### 画像

`image` の取得と描画は、アプリの画像ライブラリに任せます。渡さなければ、灰色の枠だけを描きます。`url` は評価済みの文字列で、`contentMode`（`fit`・`fill`）と `alt`（読み上げ）もアプリの側で当てます。

```swift
struct AppImage: View {
    let image: SduiComponent.Image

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

SduiView(document: document).sduiImageProvider { image in AnyView(AppImage(image: image)) }
```

```kotlin
// 例は画像ライブラリ Coil の AsyncImage。アプリで使っているものに読み替えてください。
SduiConfiguration(
    imageProvider = { image ->
        AsyncImage(
            model = image.url,
            contentDescription = image.alt,
            contentScale = if (image.contentMode == SduiContentMode.FILL) ContentScale.Crop else ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
    },
) { SduiView(document) }
```

動く画像・SVG・画面に埋めた画像の扱いは [アプリが受け持つこと](app-responsibilities.md) の「画像とフォント」にあります。

### 報告

壊れた JSON や式のエラーでクラッシュさせず、既定値で描き続けて報告に流します。報告先を渡さなければ、開発のビルド（iOS は `DEBUG`、Android は `debuggable`）ではログに出し、本番のビルドでは捨てます。本番では集計に送ると、配信した JSON の誤りに気づけます。

```swift
SduiView(document: document).sduiIssueReporter { issue in print(issue) }
```

```kotlin
SduiConfiguration(issueReporter = { issue -> Log.w("SduiNative", issue.toString()) }) { SduiView(document) }
```

### テーマ

アプリのデザインシステムの値を名前で渡すと、JSON から `@color/primary`・`@space/m`・`@typography/body`・`@style/card` で参照できます。サーバから配るときは `SduiTheme.parse` で JSON から作れます（仕様 15 節）。

スタイルを付けていない `button` は、プラットフォームの標準の塗りのボタン（iOS は青地・白い文字の角丸、Android は Material の塗りのボタン）で描きます。アプリのデザインのボタンにするときは、テーマの `defaults` の `button` に自分のスタイルを指定します（空の配列なら文字だけ。仕様 15.2 節）。

```swift
let theme = SduiTheme(
    colors: ["brand": SduiColor(red: 0xE9, green: 0x1E, blue: 0x63)],
    styles: ["primaryButton": ["background": "@color/brand", "color": "#FFFFFF", "cornerRadius": 12, "padding": ["horizontal": 20, "vertical": 12]]],
    defaults: ["button": ["primaryButton"]]
)
```

```kotlin
val theme = SduiTheme(
    colors = mapOf("brand" to SduiColor(0xE9, 0x1E, 0x63)),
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

色（`color`・`tint`）を書かない `progress`・`slider`・`calendar`・`toggle`（iOS は `checkbox` だけ。`switch` は OS の緑）は、アプリの強調の色で描きます。iOS はアプリの Asset の `AccentColor`（無ければシステムの青）です。Android はライブラリが Material に依存しないため、アプリのテーマの色を `LocalSduiAccentColor` で渡します。渡さなければ Material 3 の既定の紫です。渡すのは 1 色なので、テーマの `appearance` を固定した画面では、その見た目に合う色を渡してください。Android では、引っ張って更新の印と読み込み中の既定のくるくる（渡さなければ灰色）もこの色になります（iOS の 2 つは OS の灰色のまま）。

```kotlin
CompositionLocalProvider(LocalSduiAccentColor provides MaterialTheme.colorScheme.primary) {
    SduiView(document)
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

JSON では `"background": "@color/background"` のように参照します。`SduiNavigationHost` を使い、テーマをホストの外側に渡す（`SduiNavigationHost(…).sduiTheme(theme)`、Android はホストを囲む `SduiConfiguration(theme = theme)`）と、固定した見た目はバー・背景を含めた画面全体に効きます（iOS ではウィンドウ全体に効きます）。使わないときは、アプリの画面の背景も同じ見た目にしてください（iOS は `.preferredColorScheme(.dark)`、Android は `SduiFixedAppearance(currentSduiTheme()?.appearance) { … }` の中で背景を塗る）。

## 4. 次に読むもの

- [画面の JSON の書き方（入門）](writing-screens.md): 並べる・動かす・データを出す・移るを順に
- [画面ドキュメント v1 の仕様](../spec/schema-v1.md): ノード・式・アクション・データソース・スタイル・コンポーネントの決まり（リファレンス）
- [カスタムコンポーネント](custom-components.md): アプリのコンポーネントを JSON から使う
- [アプリが受け持つこと](app-responsibilities.md): 本番のアプリで用意するもの（キャッシュの保存・同梱の画面・認証・テーマの取得・多言語・ディープリンク・公開と巻き戻し）
- [既存のアプリから移す](migration.md): 既存の画面を 1 つずつ移す順番と、旧い実装との切り替え・配信の運用
- [状態管理・アクション・データの流し込みの設計](../design/state-actions-data.md): なぜこの形にしたか
