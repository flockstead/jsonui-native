package io.github.flockstead.sdui.consumercheck

import android.graphics.Bitmap
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.flockstead.minisvg.SvgDocument
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.compose.map.SduiGoogleMap
import io.github.flockstead.sdui.compose.navigation.SduiNavigationHost
import io.github.flockstead.sdui.compose.svg.SduiSvg
import io.github.flockstead.sdui.compose.video.SduiMedia3Video
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.serialization.SduiAppAction
import io.github.flockstead.sdui.serialization.sduiAppActions
import kotlinx.serialization.Serializable

// 公開する成果物を使う、いちばん小さいアプリ（回さない。下限の Kotlin で作れるかだけを見る）。
@Serializable
sealed interface FloorAction : SduiAppAction {
    @Serializable
    data class AddFavorite(val id: String) : FloorAction
}

private val document = SduiDocument.parse("""{"version": 1, "body": {"type": "text", "props": {"text": "Hello"}}}""")

@Composable
fun FloorApp() {
    SduiConfiguration(
        actionHandler = sduiAppActions<FloorAction> { },
        videoProvider = { state -> SduiMedia3Video(state) },
        mapProvider = { state -> SduiGoogleMap(state) },
    ) {
        SduiNavigationHost(root = "home", modifier = Modifier) { _, _ -> SduiView(document) }
    }
}

fun floorBitmap(bytes: ByteArray): Bitmap? = if (SvgDocument.parse(bytes).issues.isEmpty()) SduiSvg.decode(bytes) else null
