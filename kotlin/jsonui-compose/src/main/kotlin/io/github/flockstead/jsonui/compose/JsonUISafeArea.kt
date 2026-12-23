package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.style.JsonUISafeAreaEdges
import io.github.flockstead.jsonui.core.style.JsonUIStyle

/**
 * 画面の上・下に重ねて描いたもの（透かしたナビゲーションバー・状態バーなど）の高さ（仕様 12 節の `ignoresSafeArea`）。
 *
 * iOS の安全領域に当たるもの。Compose には画面の中から「バーの下まで広げる」標準の仕組みが無いので、画面の上にバーを
 * 重ねて描く側（`jsonui-compose-navigation` のホストなど）が [LocalJsonUISafeArea] で渡す。`JsonUIView` は中身をこの分だけ
 * 内側に置き、`ignoresSafeArea` を書いたノードだけをこの分まで広げる。渡さなければ 0（今までどおり。広げない）。
 *
 * @property top 上に重ねたものの高さ。
 * @property bottom 下に重ねたものの高さ。
 * @property extendsRootBackground 上の分（[top]）を、画面のルートの `background` で塗るか。上のバーを隠した画面で、
 *   状態バーの帯をルートの背景にする（iOS と同じ。仕様 1.4 節）。
 */
@Immutable
public class JsonUISafeArea(public val top: Dp = 0.dp, public val bottom: Dp = 0.dp) {
    public var extendsRootBackground: Boolean = false
        private set

    /** [extendsRootBackground] も決める（2 引数の構築子は残す。アプリのバイナリを壊さない）。 */
    public constructor(top: Dp = 0.dp, bottom: Dp = 0.dp, extendsRootBackground: Boolean) : this(top, bottom) {
        this.extendsRootBackground = extendsRootBackground
    }

    // data class にしない（項目を足しても、アプリのバイナリを壊さない）。
    override fun equals(other: Any?): Boolean =
        other is JsonUISafeArea && other.top == top && other.bottom == bottom && other.extendsRootBackground == extendsRootBackground

    override fun hashCode(): Int = 31 * (31 * top.hashCode() + bottom.hashCode()) + extendsRootBackground.hashCode()

    override fun toString(): String = "JsonUISafeArea(top=$top, bottom=$bottom, extendsRootBackground=$extendsRootBackground)"
}

/** 画面に重ねて描いたものの高さ（[JsonUISafeArea]）。既定は 0。 */
public val LocalJsonUISafeArea: ProvidableCompositionLocal<JsonUISafeArea> = compositionLocalOf { JsonUISafeArea() }

/**
 * 画面のルート（`body` のノード）の背景を、上へ広げる高さ（[JsonUISafeArea.extendsRootBackground]）。いちばん外の
 * `JsonUIView` が渡し、入れ子の `JsonUIView` は 0 に戻す。`body` のノードだけが読む。
 */
internal val LocalJsonUIRootBackgroundBand = compositionLocalOf { 0.dp }

/**
 * 上のバーを隠した画面のルートとして、背景を状態バーの帯まで広げるか（仕様 1.4 節。Swift の `extendsToStatusBar` と同じ）。
 * `ignoresSafeArea: top` なら枠ごと広がっているので広げない。角丸・`blur`・`opacity` は枠で切る・枠の層に描くので塗らない。
 */
internal val JsonUIStyle.extendsToStatusBar: Boolean
    get() = ignoresSafeArea != JsonUISafeAreaEdges.TOP && ignoresSafeArea != JsonUISafeAreaEdges.ALL &&
        cornerRadii == null && blur == null && opacity == null

/**
 * `ignoresSafeArea` のノードを、[safeArea] の分だけ上（下）へ広げる。大きさは親に今までどおりの大きさで伝え、中身だけを
 * 広げた大きさで測って上へずらして置く（後ろの兄弟の位置は変えない）。画面の端に接するノード（body・scroll・list）に書く。
 */
internal fun Modifier.jsonUIIgnoresSafeArea(edges: JsonUISafeAreaEdges?, safeArea: JsonUISafeArea): Modifier {
    val top = if (edges == JsonUISafeAreaEdges.TOP || edges == JsonUISafeAreaEdges.ALL) safeArea.top else 0.dp
    val bottom = if (edges == JsonUISafeAreaEdges.BOTTOM || edges == JsonUISafeAreaEdges.ALL) safeArea.bottom else 0.dp
    if (top <= 0.dp && bottom <= 0.dp) return this
    return layout { measurable, constraints ->
        val above = top.coerceAtLeast(0.dp).roundToPx()
        val below = bottom.coerceAtLeast(0.dp).roundToPx()
        val extra = above + below
        val maxHeight = if (constraints.hasBoundedHeight) constraints.maxHeight + extra else Constraints.Infinity
        val minHeight = if (constraints.minHeight > 0) constraints.minHeight + extra else 0
        val placeable = measurable.measure(constraints.copy(minHeight = minHeight, maxHeight = maxHeight))
        val height = (placeable.height - extra).coerceIn(constraints.minHeight, constraints.maxHeight)
        layout(placeable.width, height) { placeable.place(0, -above) }
    }
}
