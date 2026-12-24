package io.github.flockstead.sdui.compose.map

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.MapColorScheme
import com.google.maps.android.compose.ComposeMapColorScheme
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.MarkerComposable
import com.google.maps.android.compose.rememberCameraPositionState
import com.google.maps.android.compose.rememberUpdatedMarkerState
import io.github.flockstead.sdui.compose.SduiMapState
import io.github.flockstead.sdui.core.component.SduiMapCamera
import io.github.flockstead.sdui.core.component.SduiMapCoordinate
import io.github.flockstead.sdui.core.style.SduiColor

/**
 * `map` を Google の地図（Maps SDK for Android と maps-compose）で描く、同梱の地図のプロバイダ（仕様 13 節「地図」。iOS の
 * `SduiMapKitMap` と同じ役目）。
 *
 * 地図の絵は Google の地図が取得する（アプリが `mapProvider` で選んだときだけ使う。ライブラリの既定では取得しない）。
 * API キーはアプリのマニフェストの `com.google.android.geo.API_KEY` に置く（このモジュールはキーを持たない）。
 * 縮尺は Google の地図の zoom と同じ（1 辺 256 dp の世界を 2 の zoom 乗に広げる。仕様のメルカトルと同じ）。
 * `interactive` なら指で動かせる（傾け・回しは使わない。iOS と同じく真上から北を上に見る）。動かした位置は描き直しても保ち、
 * 真ん中・縮尺の値が変わったときにその位置へ戻す。ピンは代わりの絵と同じ丸い印を `tint` の色で描き（下の端を座標に合わせる。
 * iOS と同じ）、後の要素ほど手前に置き、押すと `onPinTap`（吹き出しは出さない。読み上げは `title`）。
 * Google の地図は小さい縮尺（ふつう 2 くらい）より引けないので、`zoom` 0〜2 の見え方は iOS と揃わないことがある。
 *
 * ```kotlin
 * SduiConfiguration(mapProvider = { state -> SduiGoogleMap(state) }) { SduiView(document) }
 * ```
 */
@Composable
public fun SduiGoogleMap(state: SduiMapState, modifier: Modifier = Modifier) {
    val current by rememberUpdatedState(state)
    val map = state.map
    val camera = rememberCameraPositionState { position = cameraPosition(map.center, map.zoom) }
    // 真ん中・縮尺の値が変わったら、利用者が動かした位置を捨ててその位置へ戻す。camera は別の画面から戻ったときも動かした位置を
    // 保つので、最後に合わせた値も一緒に保存し、同じ値なら動かさない（iOS と同じ）。
    val target = "${map.center.latitude},${map.center.longitude},${map.zoom}"
    var applied by rememberSaveable { mutableStateOf(target) }
    LaunchedEffect(target) {
        if (applied == target) return@LaunchedEffect
        applied = target
        camera.position = cameraPosition(map.center, map.zoom)
    }
    val settings =
        remember(map.interactive) {
            MapUiSettings(
                compassEnabled = false,
                indoorLevelPickerEnabled = false,
                mapToolbarEnabled = false,
                myLocationButtonEnabled = false,
                rotationGesturesEnabled = false,
                scrollGesturesEnabled = map.interactive,
                scrollGesturesEnabledDuringRotateOrZoom = map.interactive,
                tiltGesturesEnabled = false,
                zoomControlsEnabled = false,
                zoomGesturesEnabled = map.interactive,
            )
        }
    GoogleMap(
        modifier = modifier.fillMaxSize(),
        cameraPositionState = camera,
        // 端末のダーク表示に従う（maps-compose の既定は版によって違うので書く。初めの絵から合うように、地図を作るときにも渡す）。
        googleMapOptionsFactory = { GoogleMapOptions().mapColorScheme(MapColorScheme.FOLLOW_SYSTEM) },
        uiSettings = settings,
        mapColorScheme = ComposeMapColorScheme.FOLLOW_SYSTEM,
    ) {
        for (pin in map.pins) {
            key(pin.index) {
                val tint = pinColor(pin.tint)
                MarkerComposable(
                    tint,
                    state = rememberUpdatedMarkerState(position = latLng(pin.coordinate)),
                    title = pin.title,
                    contentDescription = pin.title,
                    anchor = Offset(0.5f, 1f),
                    zIndex = pin.index.toFloat(),
                    onClick = {
                        current.tapPin(pin)
                        // 吹き出しを出さず、真ん中へも動かさない（押した結果はアクションに任せる）。
                        true
                    },
                ) {
                    PinMark(tint)
                }
            }
        }
    }
}

/** ピンの絵の一辺（dp。代わりの絵と同じ）。 */
private const val PIN_SIZE = 28

/** 代わりの絵と同じ丸い印（影・`tint` の丸・白の縁と真ん中の点）。 */
@Composable
private fun PinMark(tint: Color) {
    Canvas(Modifier.size(PIN_SIZE.dp)) {
        val radius = size.minDimension / 2 - 1.dp.toPx()
        drawCircle(Color.Black.copy(alpha = 0.25f), radius, center + Offset(0f, 1.dp.toPx()))
        drawCircle(tint, radius)
        drawCircle(Color.White, radius - 1.dp.toPx(), style = Stroke(2.dp.toPx()))
        drawCircle(Color.White, radius * 0.32f)
    }
}

/** `props` の真ん中と縮尺の位置。緯度はメルカトルで描ける範囲に収める（仕様 13 節）。 */
private fun cameraPosition(
    center: SduiMapCoordinate,
    zoom: Double,
): CameraPosition = CameraPosition.fromLatLngZoom(latLng(center), zoom.toFloat())

private fun latLng(coordinate: SduiMapCoordinate): LatLng =
    LatLng(
        coordinate.latitude.coerceIn(-SduiMapCamera.MAX_LATITUDE, SduiMapCamera.MAX_LATITUDE),
        coordinate.longitude.coerceIn(-180.0, 180.0),
    )

/** `tint` の色（不透明度も使う）。 */
internal fun pinColor(color: SduiColor): Color = Color(color.red, color.green, color.blue, color.alpha)
