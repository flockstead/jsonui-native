package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIAlignment
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.stretches
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITheme

/**
 * スタイルが自分の枠の大きさを決めるか（`width`・`height`・`aspectRatio`・`padding`・`ignoresSafeArea` のどれかがある）。
 * 無ければ（背景・枠線・角丸・影・opacity などの見た目だけなら）、`async` は自分の枠を持たず、中身が親の並びに直に置いたように
 * 大きさを決める（仕様 14.2 節。SwiftUI の `ownsFrame` と同じ判定）。
 */
internal val JsonUIStyle.ownsFrame: Boolean
    get() = width != null || height != null || aspectRatio != null || padding != null || ignoresSafeArea != null

/**
 * `column` / `row`（[slot] の向き）の中で、ほかの子を測った残りを分け合うか。判定はコアの [io.github.flockstead.jsonui.core.component.stretches]
 * （親の主軸に上限が無いか [JsonUIChildSlot.mainUnbounded] を渡す）。親が並べる向きを持たなければ分け合わない。
 */
internal fun JsonUIComponent.stretches(style: JsonUIStyle, slot: JsonUIChildSlot, emptyFills: () -> Boolean = { false }): Boolean {
    val axis = slot.axis ?: return false
    return stretches(style, axis, slot.mainUnbounded, emptyFills)
}

/**
 * 枠（`width`・`height`・`fill`）が中身より大きいときの中身の置き場所（仕様 13 節。SwiftUI の `contentAlignment` と同じ）。
 * `column` は横を自分の揃え・縦は上、`row` は横は先頭・縦を自分の揃え、`stack` は自分の揃え。それ以外は左上
 * （`text`・`button` は呼ぶ側で `textAlign` から決める）。
 */
internal val JsonUIComponent.contentAlignment: Alignment
    get() = when (this) {
        is JsonUIComponent.Column -> when (alignment) {
            JsonUIAlignment.START -> Alignment.TopStart
            JsonUIAlignment.CENTER -> Alignment.TopCenter
            JsonUIAlignment.END -> Alignment.TopEnd
        }
        is JsonUIComponent.Row -> rowAlignment(alignment)
        is JsonUIComponent.Marquee -> rowAlignment(alignment)
        is JsonUIComponent.Stack -> alignment.alignment
        // 枠（固定の大きさ）が中身より大きいとき、中身（BoxWithConstraints）を枠の中で揃える。
        is JsonUIComponent.Scroll -> childAlignment
        else -> Alignment.TopStart
    }

/** `row`・`marquee` の中身を、枠の中で置く場所（横は先頭、縦は子の揃え）。 */
private fun rowAlignment(alignment: JsonUIAlignment): Alignment = when (alignment) {
    JsonUIAlignment.START -> Alignment.TopStart
    JsonUIAlignment.CENTER -> Alignment.CenterStart
    JsonUIAlignment.END -> Alignment.BottomStart
}

/** `scroll` の中で子を置く場所。横は子の縦の揃え（row と同じ）、縦は子の横の揃え（column と同じ）。 */
internal val JsonUIComponent.Scroll.childAlignment: Alignment
    get() = when (axis) {
        JsonUIAxis.HORIZONTAL -> when (alignment) {
            JsonUIAlignment.START -> Alignment.TopStart
            JsonUIAlignment.CENTER -> Alignment.CenterStart
            JsonUIAlignment.END -> Alignment.BottomStart
        }
        JsonUIAxis.VERTICAL -> when (alignment) {
            JsonUIAlignment.START -> Alignment.TopStart
            JsonUIAlignment.CENTER -> Alignment.TopCenter
            JsonUIAlignment.END -> Alignment.TopEnd
        }
    }

/**
 * `onTap` を書けば枠全体が押せるもの（`button` は自分で押せる。入力系・`scroll`・繰り返し・カスタム・`zoomable` の `image`
 * （押す操作は拡大に使う）は対象外。仕様 13 節）。
 */
internal val JsonUIComponent.tapsByFrame: Boolean
    get() = this is JsonUIComponent.Text || (this is JsonUIComponent.Image && !zoomable) || this is JsonUIComponent.Icon ||
        this is JsonUIComponent.Column || this is JsonUIComponent.Row || this is JsonUIComponent.Stack

/**
 * 押した場所で、`stack` の下に重なった兄弟へ押す操作を通さないもの: 自分で何かを描くもの（`text`・`image`・`video`・`map`・`icon`・`divider`・`markdown`・`progress`・`skeleton`・`qrCode`・`barcode`・`table`・`chart`）と、
 * 塗り・すりガラスのあるもの。止めるのは枠全体で、SwiftUI の側も同じ判定で枠全体を当たりにする（`contentShape`）。
 * 塗りの無い `column`・`row`・`stack`・`spacer` の空いた所は通す（SwiftUI でも透明な所は当たらない）。`border` だけの枠も
 * 通す（SwiftUI は線を上に重ねて描くので、内側は当たらない）。止めるのはノードの枠全体（`padding` を含む）。
 * `button`・入力系・スクロールは、もともと自分で押す操作を受けるので対象にしない。
 */
internal fun JsonUIComponent.blocksTapsBelow(style: JsonUIStyle): Boolean =
    this is JsonUIComponent.Text || this is JsonUIComponent.Image || this is JsonUIComponent.Video || this is JsonUIComponent.Map || this is JsonUIComponent.Icon ||
        this is JsonUIComponent.Divider || this is JsonUIComponent.Markdown || this is JsonUIComponent.Progress || this is JsonUIComponent.Skeleton ||
        this is JsonUIComponent.QRCode || this is JsonUIComponent.Barcode || this is JsonUIComponent.Table || this is JsonUIComponent.Chart ||
        style.background != null || style.backgroundGradient != null || style.material != null

/**
 * 当たりの判定にだけ入り、何もしない入力の受け口。Compose は重なった兄弟を上から順に当て、入力の受け口を持つ最初の兄弟で
 * 止めるので、これを付けたノードの下の兄弟には届かない。消費はしないので、外側（祖先）の `onTap`・スクロール・ページャは
 * 今までどおり受ける。
 */
internal fun Modifier.blockTapsBelow(): Modifier = pointerInput(Unit) {
    awaitPointerEventScope {
        while (true) awaitPointerEvent()
    }
}

/** 親の並べる向き [axis] の大きさが `fill` か。 */
private fun mainFill(axis: JsonUIAxis?, style: JsonUIStyle): Boolean = when (axis) {
    JsonUIAxis.VERTICAL -> style.height == JsonUISize.Fill
    JsonUIAxis.HORIZONTAL -> style.width == JsonUISize.Fill
    null -> false
}

/**
 * 項目の無い `list`・`grid`・`pager` の `empty`（[node] のスロット）が、親の並べる向き（[slot] の向き）に `fill` か（仕様 14.1 節）。
 * 真なら、主軸の大きさの無い空の並びは残りを分け合う（`empty` を親の並びに直に置いたときと同じ大きさ。#554）。
 * [base] は子を評価する文脈の範囲で、[locals] を足して `empty` の `visible`・`props` を評価する（部品なら `args` を評価して差し替える）。
 * `panel`（開閉によらず並べ方の外）・隠れた `empty` は場所を取らないので偽。報告は `empty` を描くときに出すので、ここでは出さない（SwiftUI の `emptySlotFills` と同じ）。
 */
internal fun JsonUIComponent.emptySlotFills(
    node: JsonUINode,
    slot: JsonUIChildSlot,
    base: JsonUIScope,
    locals: Map<String, JsonValue>,
    theme: JsonUITheme?,
): Boolean {
    val axis = slot.axis ?: return false
    val showsEmpty = when (this) {
        is JsonUIComponent.List -> entries.isEmpty()
        is JsonUIComponent.Grid -> entries.isEmpty()
        is JsonUIComponent.Pager -> entries.isEmpty()
        else -> false
    }
    val empty = node.slots["empty"]?.takeIf { showsEmpty } ?: return false
    if (empty.type == "panel") return false
    val scope = if (locals.isEmpty()) base else base.adding(locals)
    if (empty.visible?.evaluate(scope, null)?.isTruthy == false) return false
    val propsScope = empty.componentArgs?.let { base.adding(it.locals(scope, null)) } ?: scope
    val style = JsonUIStyle.resolve(empty.resolvedProps(propsScope, "", theme, null), "", theme, null)
    return mainFill(axis, style)
}

/**
 * 外側の `scroll` がスクロールさせていて、大きさに上限の無い向き（SwiftUI の `jsonUIScrollingAxes` と同じ役目）。
 * その向きに固定の大きさを持つノードの中では、上限がまたできるので外す。
 */
internal val LocalJsonUIUnboundedAxes = staticCompositionLocalOf { emptySet<JsonUIAxis>() }

/**
 * 外側の `scroll`・`marquee` が並べている向き（SwiftUI の `jsonUIScrollingAxes` とちょうど同じ範囲。パネルの中で空にし、
 * 固定の大きさのノードでは外さない）。縦の `scroll` が子を全部描くかを、両 OS で同じ材料で決めるのに使う（仕様 13 節）。
 */
internal val LocalJsonUIScrollingAxes = staticCompositionLocalOf { emptySet<JsonUIAxis>() }

/**
 * `column` / `row` の主軸 [axis] に上限が無いかを [content] に渡す。主軸に固定の大きさがあれば（[fixed]）上限ができるので、
 * 中身には上限の無い向きから外して渡す。
 */
@Composable
internal fun UnboundedAxes(fixed: Boolean, axis: JsonUIAxis, content: @Composable (unbounded: Boolean) -> Unit) {
    val axes = LocalJsonUIUnboundedAxes.current
    if (fixed && axis in axes) {
        CompositionLocalProvider(LocalJsonUIUnboundedAxes provides axes - axis) { content(false) }
    } else {
        content(axis in axes)
    }
}

/**
 * 親の残りに広がるもの（`scroll`・`list`・`grid`）の交差する向き。`column` / `row` の中では主軸は weight で残りを取り、
 * 交差する向きはいっぱいにする。それ以外（`stack`・ルート）では両方の向きでいっぱいにする。
 */
internal fun JsonUIChildSlot.crossFill(): Modifier = when (axis) {
    JsonUIAxis.VERTICAL -> Modifier.fillMaxWidth()
    JsonUIAxis.HORIZONTAL -> Modifier.fillMaxHeight()
    null -> Modifier.fillMaxSize()
}

/**
 * レイアウトのテストが、`id` の付いたノードの外枠（px。はみ出しも測れるよう、位置と大きさから作る）を集める（共有の表 `schema/samples/layout/`）。
 * アプリには出さない。[LocalJsonUIFrameRecorder] に入れたときだけ測る。
 */
internal class JsonUIFrameRecorder {
    private val recorded = HashMap<String, Rect>()

    /** 測った外枠（id ごとに最後のもの）。 */
    val frames: Map<String, Rect> get() = recorded

    fun record(id: String, bounds: Rect) {
        recorded[id] = bounds
    }
}

internal val LocalJsonUIFrameRecorder = staticCompositionLocalOf<JsonUIFrameRecorder?> { null }

/** 固定の長さの上限（px で 32766）。Compose の制約は、縦横とも 32767 px 以上だと表せずに例外を投げる（15 + 16 ビットまで）。 */
@Composable
internal fun maxLength(): Dp = with(LocalDensity.current) { MAX_CONSTRAINT_PX.toDp() }

internal const val MAX_CONSTRAINT_PX: Int = 32_766
internal val DEFAULT_DIVIDER_COLOR = Color.Gray.copy(alpha = 0.3f)
