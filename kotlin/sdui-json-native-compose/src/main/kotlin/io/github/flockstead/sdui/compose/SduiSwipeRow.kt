package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.core.component.SduiSwipeGesture
import io.github.flockstead.sdui.core.component.SduiSwipeSettle
import io.github.flockstead.sdui.core.component.SduiSwipeSide
import io.github.flockstead.sdui.core.document.SduiMenuItem
import io.github.flockstead.sdui.core.document.SduiSwipeActions
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/** 一覧で開いている行を 1 つにする（別の行を払い始めたら、開いていた行を閉じる）。縦の `list` ごとに持つ。 */
internal class SduiSwipeCoordinator {
    /** 開いている（払っている）行のキー。 */
    var active: String? by mutableStateOf(null)
}

/**
 * 縦の `list` の行（`template` のルート）の `swipeActions`（仕様 14.1 節）。行を横に払うと、行の端からボタンを出す。
 * ずれ・落ち着く先・ボタンの幅はコアの [SduiSwipeGesture] が決める（ずれは dp で、行の書き終わりの向きが正。`offset` の向きは
 * 右から左の言語で反転するので、そのまま使う）。ボタンを押すと行を閉じてから [select] に側と添字を渡し、`fullSwipe` で払い切ったら、
 * すぐに先頭のボタンを渡し、行を払い切った所まで動かし終えてから閉じる。開いている間に行を押すと閉じるだけ（行の `onTap` は走らない）。
 * 読み上げでは、払う代わりに行の操作の一覧（`customActions`）から選べる（選ぶと行を閉じる）。Swift の `SduiSwipeRow` と同じ。
 * 見出しは呼ぶ側が評価して [titles] に渡す（払っている間の 1 コマごとには評価し直さない）。
 */
@Composable
internal fun SduiSwipeRow(
    actions: SduiSwipeActions,
    rowKey: String,
    rowLocation: String,
    titles: SwipeTitles,
    coordinator: SduiSwipeCoordinator,
    select: (SduiSwipeSide, Int) -> Unit,
    content: @Composable () -> Unit,
) {
    val density = LocalDensity.current.density
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val coroutines = rememberCoroutineScope()
    // 今のずれと、指を置いたときのずれ（落ち着いていたずれ）。dp。今のずれはコンポジションでは読まない（配置と下のボタンだけが読む）。
    val shift = remember { mutableFloatStateOf(0f) }
    var settled by remember { mutableFloatStateOf(0f) }
    var finishing by remember { mutableStateOf(false) }
    val width = remember { mutableFloatStateOf(0f) }
    val dragged = remember { mutableFloatStateOf(0f) }
    val motion = remember { arrayOfNulls<Job>(1) }
    val leading = actions.leading.size
    val trailing = actions.trailing.size
    // 覚えておいた読み上げの操作からも、今の行の select を呼ぶ。
    val currentSelect by rememberUpdatedState(select)

    fun animateTo(target: Float, velocity: Float = 0f, then: () -> Unit = {}) {
        motion[0]?.cancel()
        motion[0] = coroutines.launch {
            animate(shift.floatValue, target, velocity, tween(SduiSwipeGesture.SETTLE_MILLIS, easing = SWIPE_EASE_OUT)) { value, _ ->
                shift.floatValue = value
            }
            then()
        }
    }

    fun close() {
        settled = 0f
        animateTo(0f)
        if (coordinator.active == rowKey) coordinator.active = null
    }

    fun press(side: SduiSwipeSide, index: Int) {
        close()
        currentSelect(side, index)
    }

    // 別の行を払い始めたら閉じる（開いている行のキーは、ここでだけ見る。行ごとに描き直さない）。
    LaunchedEffect(coordinator, rowKey) {
        snapshotFlow { coordinator.active }.collect { active -> if (active != rowKey && shift.floatValue != 0f) close() }
    }

    // 読み上げの操作は、行のルートのノード（押せる行なら、その押せる要素）に載せる（外側の枠に載せると、行の要素とは別になり選べない）。
    // 並べ替えられる行（SduiReorderRow）なら、その操作の後に並べる。
    val outer = LocalSduiSwipeSemantics.current?.takeIf { it.location == rowLocation }
    val accessibility = remember(titles, rowLocation, outer) {
        SduiSwipeSemantics(
            rowLocation,
            outer?.actions.orEmpty() +
                titles.leading.mapIndexed { i, title -> CustomAccessibilityAction(title) { press(SduiSwipeSide.LEADING, i); true } } +
                titles.trailing.mapIndexed { i, title -> CustomAccessibilityAction(title) { press(SduiSwipeSide.TRAILING, i); true } },
        )
    }

    val dragState = rememberDraggableState { delta ->
        // 指の動きは画面の向き（右が正）。書き終わりの向きに直す。
        dragged.floatValue += (if (rtl) -delta else delta) / density
        shift.floatValue = SduiSwipeGesture.dragged(
            (settled + dragged.floatValue).toDouble(),
            leading,
            trailing,
            actions.fullSwipe,
            width.floatValue.toDouble(),
        ).toFloat()
    }
    Box(Modifier.onSizeChanged { width.floatValue = it.width / density }) {
        // ボタンは行の枠（高さは行のまま）の下に置く。
        SwipeBackground(actions, titles, { shift.floatValue }, ::press, Modifier.matchParentSize())
        Box(
            Modifier
                .offset { IntOffset((shift.floatValue * density).roundToInt(), 0) }
                .draggable(
                    dragState,
                    Orientation.Horizontal,
                    enabled = !finishing,
                    onDragStarted = {
                        motion[0]?.cancel()
                        // 閉じる・開く動きの途中で指を置いたら、その位置から払う。
                        settled = shift.floatValue
                        dragged.floatValue = 0f
                        if (coordinator.active != rowKey) coordinator.active = rowKey
                    },
                    onDragStopped = { velocity ->
                        val v = (if (rtl) -velocity else velocity) / density
                        val offset = shift.floatValue.toDouble()
                        val rowWidth = width.floatValue.toDouble()
                        val settle = SduiSwipeGesture.settle(offset, v.toDouble(), leading, trailing, actions.fullSwipe, rowWidth)
                        val target = SduiSwipeGesture.offset(settle, leading, trailing, rowWidth).toFloat()
                        when (settle) {
                            SduiSwipeSettle.Closed -> close()
                            is SduiSwipeSettle.Open -> {
                                settled = target
                                animateTo(target, v)
                            }
                            // 払い切ったら必ず押したことにする（行を消すのはアクションの結果。仕様 14.1 節）。動きは見た目だけ。
                            is SduiSwipeSettle.Full -> {
                                settled = 0f
                                finishing = true
                                currentSelect(settle.side, 0)
                                animateTo(target, v) {
                                    finishing = false
                                    close()
                                }
                            }
                        }
                    },
                ),
        ) {
            CompositionLocalProvider(LocalSduiSwipeSemantics provides accessibility, content = content)
            // 開いている間は、行を押すと閉じるだけにする（行の onTap を走らせない）。
            if (settled != 0f || finishing) {
                Box(Modifier.matchParentSize().pointerInput(Unit) { detectTapGestures { close() } })
            }
        }
    }
}

/**
 * 行のルートのノード（場所が [location] のノード）に載せる、読み上げの操作の一覧。行の中身をまとめて 1 つの要素にし、
 * 払う代わりに選べるボタンを `customActions` に並べる（`leading` の後に `trailing`）。
 */
internal class SduiSwipeSemantics(val location: String, val actions: List<CustomAccessibilityAction>) {
    val modifier: Modifier = Modifier.semantics(mergeDescendants = true) { customActions = actions }
}

/** 払える行の中で、行のルートのノードが読む [SduiSwipeSemantics]。 */
internal val LocalSduiSwipeSemantics = compositionLocalOf<SduiSwipeSemantics?> { null }

/** 両側のボタンの見出し（行の端に近い方から JSON の順）。 */
internal data class SwipeTitles(val leading: List<String>, val trailing: List<String>)

/**
 * 今のずれ [shift]（dp。書き終わりの向きが正）の分だけ、その側のボタンを出す。正なら `leading`、負なら `trailing`。
 * 幅はコアの [SduiSwipeGesture.buttonWidths]、並びは行の端に近い方から JSON の順。`Row` は書き始めの向きから並べるので、
 * 行の終わりの側は並びを逆にする。ずれはここでだけ読む（払っている間に描き直すのは、ここだけ）。
 */
@Composable
private fun SwipeBackground(
    actions: SduiSwipeActions,
    titles: SwipeTitles,
    shift: () -> Float,
    press: (SduiSwipeSide, Int) -> Unit,
    modifier: Modifier,
) {
    val revealed = shift()
    if (revealed == 0f) return
    val side = if (revealed > 0f) SduiSwipeSide.LEADING else SduiSwipeSide.TRAILING
    val items = if (side == SduiSwipeSide.LEADING) actions.leading else actions.trailing
    val names = if (side == SduiSwipeSide.LEADING) titles.leading else titles.trailing
    val widths = SduiSwipeGesture.buttonWidths(items.size, abs(revealed).toDouble(), actions.fullSwipe)
    val order = if (side == SduiSwipeSide.LEADING) items.indices.toList() else items.indices.reversed()
    Row(modifier.clipToBounds(), horizontalArrangement = if (side == SduiSwipeSide.LEADING) Arrangement.Start else Arrangement.End) {
        order.forEach { i ->
            val w = widths.getOrElse(i) { 0.0 }.toFloat()
            SwipeButton(items[i], names.getOrElse(i) { "" }, Modifier.width(w.dp).fillMaxHeight()) { press(side, i) }
        }
    }
}

/** 1 つのボタン。行の高さいっぱいの色の面に、アイコンと見出しを描く（Material の色。元に戻せない操作は error の色）。 */
@Composable
private fun SwipeButton(item: SduiMenuItem, title: String, modifier: Modifier, onClick: () -> Unit) {
    val dark = isSystemInDarkTheme()
    val destructive = item.role == SduiMenuItem.Role.DESTRUCTIVE
    val background = when {
        destructive -> if (dark) ERROR_DARK else ERROR_LIGHT
        else -> if (dark) SECONDARY_DARK else SECONDARY_LIGHT
    }
    val foreground = when {
        destructive -> if (dark) ON_ERROR_DARK else Color.White
        else -> if (dark) ON_SECONDARY_DARK else Color.White
    }
    Column(
        modifier
            // 読み上げは行の操作の一覧から選ぶ（出ている間だけのボタンは読み上げの並びに入れない。Swift と同じ）。
            .clearAndSetSemantics { }
            .background(background)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val name = item.icon
        val vector = name?.let { LocalSduiSettings.current.icons[it] ?: sduiBuiltInIcon(it) }
        if (vector != null) {
            Image(rememberVectorPainter(vector), contentDescription = null, modifier = Modifier.size(20.dp), colorFilter = ColorFilter.tint(foreground))
        }
        BasicText(
            title,
            style = TextStyle(color = foreground, fontSize = 14.sp, fontWeight = FontWeight.Medium),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** 落ち着く先へ動かす速さの変わり方（easeOut。SwiftUI と同じ）。 */
private val SWIPE_EASE_OUT = CubicBezierEasing(0f, 0f, 0.58f, 1f)

// Material 3 の基準の色（error・secondary とその上の文字）。
private val ERROR_LIGHT = Color(0xFFB3261E)
private val ERROR_DARK = Color(0xFFF2B8B5)
private val ON_ERROR_DARK = Color(0xFF601410)
private val SECONDARY_LIGHT = Color(0xFF625B71)
private val SECONDARY_DARK = Color(0xFFCCC2DC)
private val ON_SECONDARY_DARK = Color(0xFF332D41)
