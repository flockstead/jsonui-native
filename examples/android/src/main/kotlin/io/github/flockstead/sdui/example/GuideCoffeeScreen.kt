package io.github.flockstead.sdui.example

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
