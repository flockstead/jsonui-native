package io.github.flockstead.jsonui.consumercheck

import android.graphics.Bitmap
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.compose.map.JsonUIGoogleMap
import io.github.flockstead.jsonui.compose.navigation.JsonUINavigationHost
import io.github.flockstead.jsonui.compose.svg.JsonUISvg
import io.github.flockstead.jsonui.compose.video.JsonUIMedia3Video
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.serialization.JsonUIAppAction
import io.github.flockstead.jsonui.serialization.jsonUIAppActions
import io.github.flockstead.minisvg.SvgDocument
import kotlinx.serialization.Serializable

// 公開する成果物を使う、いちばん小さいアプリ（回さない。下限の Kotlin で作れるかだけを見る）。
@Serializable
sealed interface FloorAction : JsonUIAppAction {
    @Serializable
    data class AddFavorite(val id: String) : FloorAction
}

private val document = JsonUIDocument.parse("""{"version": 1, "body": {"type": "text", "props": {"text": "Hello"}}}""")

@Composable
fun FloorApp() {
    JsonUIConfiguration(
        actionHandler = jsonUIAppActions<FloorAction> { },
        videoProvider = { state -> JsonUIMedia3Video(state) },
        mapProvider = { state -> JsonUIGoogleMap(state) },
    ) {
        JsonUINavigationHost(root = "home", modifier = Modifier) { _, _ -> JsonUIView(document) }
    }
}

fun floorBitmap(bytes: ByteArray): Bitmap? = if (SvgDocument.parse(bytes).issues.isEmpty()) JsonUISvg.decode(bytes) else null
