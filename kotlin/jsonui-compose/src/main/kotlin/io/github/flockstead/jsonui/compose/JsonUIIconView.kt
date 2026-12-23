package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIIconSource
import io.github.flockstead.jsonui.core.component.source

/**
 * `icon`（仕様 13・13.5 節）。アプリの絵（[JsonUISettings.icons]）を先に引き、無ければ同梱の Material Symbols で描く。
 * どちらにも無い名前は `size` の空きにして `props.name` に報告する。絵は [color] で塗る（アプリの絵も単色に塗り替える。SwiftUI の
 * テンプレートの描画と同じ）。`color` がグラデーションなら、[color]（最初の色）で描いた絵の形をグラデーションで塗る。
 * アプリの絵は余白を足さず枠いっぱいに描く。
 */
@Composable
internal fun JsonUIIconView(
    icon: JsonUIComponent.Icon,
    color: Color,
    modifier: Modifier,
    propsLocation: String,
    report: JsonUIIssueReporter?,
) {
    val name = icon.name
    val custom = LocalJsonUISettings.current.icons
    // Kotlin の String の == はコードポイントの並びで比べ、正規化しない（Swift の側も同じに引く）。
    val source = icon.source(hasApp = { it in custom }, hasBuiltIn = { it in JSON_UI_BUILT_IN_ICONS })
    val vector = when (source) {
        JsonUIIconSource.APP -> name?.let { custom[it] }
        JsonUIIconSource.BUILT_IN -> name?.let { builtInVector(it) }
        JsonUIIconSource.MISSING, JsonUIIconSource.UNSET -> null
    }
    // 大きさは width・height と同じく、制約で表せる長さまでに抑える（大きな値で Constraints が例外を投げないため）。
    // aspectRatio の枠は中身を枠ちょうどの大きさで測るので、絵は size のまま枠の左上に置く（width・height の枠と同じ。SwiftUI と同じ）。
    val sized = modifier.wrapContentSize(Alignment.TopStart).size(minOf(icon.size.dp, maxLength()))
    val alt = icon.alt
    val semantics = if (alt != null) {
        Modifier.semantics {
            contentDescription = alt
            role = Role.Image
        }
    } else {
        // alt が無いアイコンは飾りとして読み上げない（仕様 13 節）。
        Modifier.clearAndSetSemantics {}
    }
    if (vector == null) {
        if (source == JsonUIIconSource.MISSING) {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "$propsLocation.name", "no icon is registered for this name"))
        }
        Box(sized.then(semantics))
        return
    }
    Image(
        painter = rememberVectorPainter(vector),
        contentDescription = null,
        // color がグラデーションなら、絵の形をグラデーションで塗る（余白を含めた枠全体に掛ける。仕様 12 節）。
        modifier = sized.then(semantics).jsonUIGradientTint(icon.colorGradient),
        // グラデーションのときは不透明な色で描き、絵の形だけを残す（最初の色の透明度を覆いに掛けない。SwiftUI の切り抜きと同じ）。
        colorFilter = ColorFilter.tint(if (icon.colorGradient.let { it != null && it.stops.size >= 2 }) Color.Black else color),
    )
}

/** 組み込みの絵を名前ごとに 1 度だけ作って使い回す（list の行ごとにパスを読み直さないため）。描画のスレッドだけで使う。 */
private val builtInVectors = HashMap<String, ImageVector>()

/** 同梱の絵（無い名前は `null`）。 */
internal fun jsonUIBuiltInIcon(name: String): ImageVector? = builtInVector(name)

private fun builtInVector(name: String): ImageVector? =
    builtInVectors[name] ?: JSON_UI_BUILT_IN_ICONS[name]?.toImageVector(name)?.also { builtInVectors[name] = it }

/** 同梱の絵を [ImageVector] にする。SVG のパスは y が -960〜0 なので、960 だけ下げて 0〜960 の枠に入れる。 */
private fun JsonUIBuiltInIconPath.toImageVector(name: String): ImageVector =
    ImageVector.Builder(
        name = name,
        defaultWidth = 24.dp,
        defaultHeight = 24.dp,
        viewportWidth = 960f,
        viewportHeight = 960f,
        autoMirror = mirrored,
    )
        .addGroup(translationY = 960f)
        .addPath(pathData = addPathNodes(path), fill = SolidColor(Color.Black))
        .clearGroup()
        .build()
