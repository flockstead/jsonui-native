# 1 画面の完成形

取得・押したときの動き・画像・テーマ・報告を 1 つの画面にまとめた例です。3 つのファイルを写すと、サーバが無くても商品の画面が出て、ボタンが動きます。部分ごとの説明は [導入ガイド](getting-started.md) の 3 節にあります。

| ファイル | 置く所 |
| --- | --- |
| `guide-coffee.json` | iOS はアプリのターゲットに足す。Android は `app/src/main/assets/` |
| `GuideCoffeeScreen.swift` | iOS のアプリのターゲット |
| `GuideCoffeeScreen.kt` | Android の `app/src/main/kotlin/` の下（先頭に自分の `package` を書く） |

Android は画像をネットから読むので、`AndroidManifest.xml` に `<uses-permission android:name="android.permission.INTERNET" />` が要ります。

## 画面の JSON

<!-- examples/shared/guide-coffee.json -->
```json
{
  "version": 1,
  "data": {
    "product": { "request": { "endpoint": "product", "params": { "id": "${env.route.productId}" } } }
  },
  "body": {
    "type": "async",
    "source": "product",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "product" } }
      ]
    },
    "content": {
      "type": "column",
      "props": { "padding": 16, "spacing": 12, "width": "fill" },
      "children": [
        {
          "type": "image",
          "props": { "url": "${data.product.value.imageUrl}", "alt": "${data.product.value.name}", "contentMode": "fill", "width": "fill", "height": 200, "cornerRadius": 12 }
        },
        { "type": "text", "props": { "text": "${data.product.value.name}", "fontSize": 24, "fontWeight": "bold" } },
        { "type": "text", "props": { "text": "${formatCurrency(data.product.value.price, 'JPY')}", "color": "@color/price" } },
        {
          "type": "button",
          "props": { "title": "カートに入れる", "width": "fill" },
          "onTap": {
            "type": "request",
            "request": { "endpoint": "cart.add", "params": { "id": "${data.product.value.id}" } },
            "onSuccess": { "type": "toast", "message": "カートに入れました（${result.count} 点）" },
            "onFailure": { "type": "toast", "message": "${result.error.message}" }
          }
        },
        {
          "type": "button",
          "props": { "title": "レビューを見る", "style": "@style/link" },
          "onTap": { "type": "navigate", "route": "reviews", "params": { "id": "${data.product.value.id}" } }
        }
      ]
    }
  }
}
```

`endpoint` と `params` はライブラリの決まりではなく、下の `CoffeeFetcher` と決めた書き方です。

## iOS

<!-- examples/ios/Sources/GuideCoffeeScreen.swift -->
```swift
import SduiNative
import SwiftUI

/// 商品の画面。JSON は同梱の guide-coffee.json、データは CoffeeFetcher、押したときの動きは CoffeeActions が受け持つ。
struct GuideCoffeeScreen: View {
    private static let document = Result {
        guard let url = Bundle.main.url(forResource: "guide-coffee", withExtension: "json") else { throw SduiError("guide-coffee.json is not bundled") }
        return try SduiDocument.parse(Data(contentsOf: url))
    }

    let productId: String
    @State private var message: String?

    var body: some View {
        switch Self.document {
        case let .success(document):
            SduiView(document: document, env: ["route": ["productId": .string(productId)]])
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .sduiDataFetcher(CoffeeFetcher())
                .sduiActionHandler(CoffeeActions { message = $0 })
                .sduiImageProvider { image in AnyView(CoffeeImage(image: image)) }
                .sduiTheme(coffeeTheme)
                .sduiIssueReporter { issue in print("SDUI: \(issue)") } // 本番では集計に送る
                .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {}
        case let .failure(error):
            Text(String(describing: error))
        }
    }
}

/// 取得。ここでは決まった答えを返す。本物のアプリでは API を呼び、応答の本文を `JsonValue.parse` で読んで返す。
struct CoffeeFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        switch request["endpoint"]?.stringValue {
        case "product":
            return [
                "id": request["params"]?["id"] ?? .null,
                "name": "深煎りブレンド",
                "price": 680,
                "imageUrl": "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=1200&h=900&fit=crop",
            ]
        case "cart.add":
            return ["count": 1]
        default:
            throw SduiError("unknown request")
        }
    }
}

/// 押したときの動き。ここでは文字で知らせるだけにする。本物のアプリでは `navigate` で画面を開く。
struct CoffeeActions: SduiActionHandler {
    let show: @MainActor (String) -> Void

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .toast(message):
            show(message.stringValue ?? "")
            return .handled()
        case let .navigate(route, _, _, _):
            show("\(route.stringValue ?? "") を開きます")
            return .handled()
        default:
            return .notHandled
        }
    }
}

/// 画像。大きさは JSON で決まる枠に合わせ、はみ出した所は切る。
struct CoffeeImage: View {
    let image: SduiComponent.Image

    var body: some View {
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

/// アプリのデザインの値。JSON からは `@color/price` のように名前で読む。`button` は、書かなくてもこの見た目になる。
let coffeeTheme = SduiTheme(
    colors: ["brand": SduiColor(red: 0x6B, green: 0x4A, blue: 0x2F), "price": SduiColor(red: 0xB3, green: 0x26, blue: 0x1E)],
    styles: [
        "primaryButton": ["background": "@color/brand", "color": "#FFFFFF", "cornerRadius": 12, "padding": ["horizontal": 20, "vertical": 12]],
        "link": ["background": "#00000000", "color": "@color/brand", "padding": 0],
    ],
    defaults: ["button": ["primaryButton"]]
)
```

`GuideCoffeeScreen(productId: "p-1")` を画面に置きます。

## Android

<!-- examples/android/src/main/kotlin/io/github/flockstead/sdui/example/GuideCoffeeScreen.kt -->
```kotlin
import android.graphics.BitmapFactory
import android.util.Log
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.URL

/** 商品の画面。JSON は同梱の guide-coffee.json、データは [CoffeeFetcher]、押したときの動きは下の `handler` が受け持つ。 */
@Composable
fun GuideCoffeeScreen(productId: String) {
    val context = LocalContext.current
    val document = remember { SduiDocument.parse(context.assets.open("guide-coffee.json").use { it.readBytes().decodeToString() }) }
    val env = remember(productId) {
        JsonValue.Object(mapOf("route" to JsonValue.Object(mapOf("productId" to JsonValue.Str(productId)))))
    }
    // 押したときの動き。ここでは文字で知らせるだけにする。本物のアプリでは Navigate で画面を開く。
    val handler = remember(context) {
        SduiActionHandler { action ->
            when (action) {
                is SduiAction.Toast -> {
                    Toast.makeText(context, action.message.stringValue.orEmpty(), Toast.LENGTH_SHORT).show()
                    SduiActionResult.Handled()
                }
                is SduiAction.Navigate -> {
                    Toast.makeText(context, "${action.route.stringValue} を開きます", Toast.LENGTH_SHORT).show()
                    SduiActionResult.Handled()
                }
                else -> SduiActionResult.NotHandled
            }
        }
    }
    SduiConfiguration(
        dataFetcher = CoffeeFetcher,
        actionHandler = handler,
        imageProvider = { image -> CoffeeImage(image) },
        theme = coffeeTheme,
        issueReporter = { issue -> Log.w("Sdui", issue.toString()) }, // 本番では集計に送る
    ) {
        SduiView(document, env = env)
    }
}

/** 取得。ここでは決まった答えを返す。本物のアプリでは API を呼び、応答の本文を `JsonValue.parse` で読んで返す。 */
object CoffeeFetcher : SduiDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue = when (request["endpoint"]?.stringValue) {
        "product" -> JsonValue.Object(
            mapOf(
                "id" to (request["params"]?.get("id") ?: JsonValue.Null),
                "name" to JsonValue.Str("深煎りブレンド"),
                "price" to JsonValue.Number(680.0),
                "imageUrl" to JsonValue.Str("https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=1200&h=900&fit=crop"),
            ),
        )
        "cart.add" -> JsonValue.Object(mapOf("count" to JsonValue.Number(1.0)))
        else -> throw SduiError("unknown request")
    }
}

/** 画像。ライブラリを足さずに動く最小の形。本物のアプリでは Coil などの画像ライブラリで描く。 */
@Composable
fun CoffeeImage(image: SduiComponent.Image) {
    val bitmap by produceState<ImageBitmap?>(null, image.url) {
        value = withContext(Dispatchers.IO) {
            try {
                URL(image.url).openStream().use { BitmapFactory.decodeStream(it) }?.asImageBitmap()
            } catch (e: IOException) {
                Log.w("Sdui", "image failed: ${image.url}", e)
                null
            }
        }
    }
    when (val loaded = bitmap) {
        null -> Box(Modifier.fillMaxSize().background(Color(0x26808080)))
        else -> Image(
            bitmap = loaded,
            contentDescription = image.alt,
            contentScale = if (image.contentMode == SduiContentMode.FILL) ContentScale.Crop else ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/** アプリのデザインの値。JSON からは `@color/price` のように名前で読む。`button` は、書かなくてもこの見た目になる。 */
val coffeeTheme = SduiTheme(
    colors = mapOf("brand" to SduiColor(0x6B, 0x4A, 0x2F), "price" to SduiColor(0xB3, 0x26, 0x1E)),
    styles = mapOf(
        "primaryButton" to mapOf(
            "background" to JsonValue.Str("@color/brand"),
            "color" to JsonValue.Str("#FFFFFF"),
            "cornerRadius" to JsonValue.Number(12.0),
            "padding" to JsonValue.Object(mapOf("horizontal" to JsonValue.Number(20.0), "vertical" to JsonValue.Number(12.0))),
        ),
        "link" to mapOf(
            "background" to JsonValue.Str("#00000000"),
            "color" to JsonValue.Str("@color/brand"),
            "padding" to JsonValue.Number(0.0),
        ),
    ),
    defaults = mapOf("button" to listOf("primaryButton")),
)
```

`GuideCoffeeScreen(productId = "p-1")` を画面に置きます。画面の端まで描くアプリでは `Box(Modifier.safeDrawingPadding())` で囲みます。

## 本物のアプリにするとき

1. `CoffeeFetcher` を、自分の API を呼ぶ形に替えます。失敗は `SduiError` で投げると、JSON の `onFailure` で文を読めます。
2. `navigate` を、アプリの画面を開く処理に替えます。履歴ごとライブラリに任せるなら `SduiNavigationHost` を使います（[アプリが受け持つこと](app-responsibilities.md) の 8 節）。
3. 画像を、アプリで使っている画像ライブラリに替えます（キャッシュが付きます）。
4. 報告を、アプリの集計に送ります。配信した JSON の誤りに気づけます。
5. 画面の JSON をサーバから取るなら、`SduiView` を `SduiScreenView` に替えます（[導入ガイド](getting-started.md) の「サーバから画面を取得して描く」）。
