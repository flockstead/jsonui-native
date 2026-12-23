package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.absoluteOffset
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.InfiniteAnimationPolicy
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIMapCamera
import io.github.flockstead.jsonui.core.component.JsonUIMapPin

/**
 * アプリの地図のプロバイダに渡す、1 つの `map` の中身と、ピンを押したときの知らせ先（仕様 13 節「地図」。Swift の `JsonUIMapState` と同じ）。
 *
 * プロバイダは [map] の真ん中・縮尺（`JsonUIMapCamera` で範囲にできる）・ピンを描き、ピンが押されたら [tapPin] を呼ぶ
 * （ライブラリが `onPinTap` を実行する）。作るのはライブラリだけ。
 */
public class JsonUIMapState internal constructor(
    /** 描く地図の `props`。 */
    public val map: JsonUIComponent.Map,
    /** ピンが押された。 */
    public val tapPin: (pin: JsonUIMapPin) -> Unit,
)

/**
 * `map` を描く、アプリの Composable（仕様 13 節「地図」）。地図の絵（タイル）の取得はプロバイダの地図が行い、ライブラリは取得しない。
 *
 * 渡さなければ（と見本のスクショのテストでは）、淡い色の下地にピンだけを置いた代わりの絵を描く。
 */
public typealias JsonUIMapProvider = @Composable (state: JsonUIMapState) -> Unit

/** ピンの絵の一辺（dp）。 */
private const val PIN_SIZE = 28.0

/** `map` の中身。プロバイダがあればそれで描き、無ければ代わりの絵を描く。読み上げは地図全体を `alt` の入れ物にし、中にピンをボタンとして並べる。 */
@Composable
internal fun JsonUIMapView(
    map: JsonUIComponent.Map,
    provider: JsonUIMapProvider?,
    tapPin: (JsonUIMapPin) -> Unit,
) {
    Box(
        Modifier.fillMaxSize().semantics {
            contentDescription = map.alt
            isTraversalGroup = true
        },
    ) {
        // 時計を止めた所（スクショのテスト）ではプロバイダを使わない。分かるまでは代わりの絵（最初の一コマに地図を作らない）。
        var still by remember { mutableStateOf(true) }
        LaunchedEffect(Unit) { still = coroutineContext[InfiniteAnimationPolicy] != null }
        // 押したときの知らせ先は最新のものを呼ぶ。プロバイダに渡す中身は props が変わったときだけ作り直す（動かした位置を保てるように）。
        val latestTap by rememberUpdatedState(tapPin)
        val state = remember(map) { JsonUIMapState(map) { latestTap(it) } }
        if (provider != null && !still) {
            provider(state)
        } else {
            JsonUIMapPlaceholder(map, tapPin)
        }
    }
}

/** プロバイダが無いときの代わりの絵。下地の上に、枠に入るピンを Web メルカトルの位置（`JsonUIMapCamera`）に置く。動かせない。 */
@Composable
private fun JsonUIMapPlaceholder(
    map: JsonUIComponent.Map,
    tapPin: (JsonUIMapPin) -> Unit,
) {
    val ground = if (isSystemInDarkTheme()) Color(0xFF3C4043) else Color(0xFFE8EAED)
    // 位置は左からなので、右から左の言語でも裏返さない（仕様 13 節「地図」）。
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        BoxWithConstraints(Modifier.fillMaxSize().background(ground)) {
            val width = maxWidth.value.toDouble()
            val height = maxHeight.value.toDouble()
            for (pin in map.pins) {
                val point = JsonUIMapCamera.point(pin.coordinate, map.center, map.zoom, width, height)
                if (!JsonUIMapCamera.contains(point, width, height)) continue
                JsonUIMapPinButton(
                    pin,
                    tapPin,
                    Modifier.absoluteOffset((point.x - PIN_SIZE / 2).dp, (point.y - PIN_SIZE).dp),
                )
            }
        }
    }
}

/** ピン 1 本（先が座標を指す丸い印）。押すと `onPinTap`、読み上げは `title` の名前のボタン。 */
@Composable
private fun JsonUIMapPinButton(
    pin: JsonUIMapPin,
    tap: (JsonUIMapPin) -> Unit,
    modifier: Modifier,
) {
    val tint = pin.tint.compose
    Canvas(
        modifier
            .size(PIN_SIZE.dp)
            .clickable(role = Role.Button) { tap(pin) }
            .semantics { contentDescription = pin.title },
    ) {
        val radius = size.minDimension / 2
        drawCircle(Color.Black.copy(alpha = 0.25f), radius, center + Offset(0f, 1.dp.toPx()))
        drawCircle(tint, radius)
        drawCircle(Color.White, radius - 1.dp.toPx(), style = Stroke(2.dp.toPx()))
        drawCircle(Color.White, radius * 0.32f)
    }
}
