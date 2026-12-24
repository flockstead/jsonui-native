package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiPanelEdge
import io.github.flockstead.sdui.core.component.dismisses
import io.github.flockstead.sdui.core.component.drawerWidth
import io.github.flockstead.sdui.core.component.isOpen
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/*
 * 画面の中に重ねるパネル（`panel`。仕様 13 節）。置いた場所では何も並べず（場所も間隔も取らない）、開いている間だけ
 * ダイアログの窓（ナビゲーションバー・タブのバーの上）に、Material 3 のボトムシート・モーダルのナビゲーションドロワーの形で描く。
 * sdui-json-native-compose は Material に依存しないので、形と色は Material 3 の標準の値を写す。
 */

/** パネルのノード。開いているかは `bind` の Store の値だけで決める。 */
@Composable
internal fun SduiPanelNode(
    node: SduiNode,
    panel: SduiComponent.Panel,
    style: SduiStyle,
    location: String,
    propsLocation: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    context: SduiRenderContext,
) {
    val store = context.model.store
    val bind = panel.bind
    val open = SduiComponent.Panel.isOpen(bind?.let { store.value(it) } ?: JsonValue.Null, "$propsLocation.bind", context.report)
    // 閉じる動きの間は、open が偽でもダイアログを出したままにする。
    var presented by remember { mutableStateOf(open) }
    // 選んでいないタブの画面のパネルは出さない（別の窓なので、画面を置かなくても新しいタブの上に残ってしまう）。開いたままなら、
    // そのタブに戻ったときに開き直す（選んでいないタブのシートと同じ。仕様 13 節）。
    val hidden = LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN
    SideEffect {
        if (hidden) {
            presented = false
        } else if (open) {
            presented = true
        }
    }
    // 開いた回数。閉じる動きの途中で開き直しても、中身を作り直して onAppear・data を始め直す（「開くたびに」。iOS と同じ）。
    val generation = remember { PanelOpenings(open) }.generation(open)
    if (hidden || (!open && !presented)) return
    val latestContext by rememberUpdatedState(context)
    val dismiss: () -> Unit = {
        // 利用者が閉じた。ほかのアクションがもう閉じていれば、二重に閉じない（panelDismiss）。
        val current = bind?.let { store.value(it) } ?: JsonValue.Null
        if (SduiComponent.Panel.dismisses(current, bind != null)) {
            write(node, JsonValue.Bool(false), bind, location, propsLocation, itemKeys, locals, latestContext)
            fireEvent(node, "onDismiss", location, itemKeys, locals, latestContext)
        }
    }
    // 窓の中に、開いた所の見た目（固定した見た目）を引き継ぐ。
    val appearance = sduiWindowAppearance()
    val density = LocalDensity.current
    Dialog(
        onDismissRequest = dismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false),
    ) {
        // Dialog の窓の暗転と出入りの動きは使わない（幕と動きは自分で描く。暗転が幕に重ならないように）。
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect {
            window?.setDimAmount(0f)
            window?.setWindowAnimations(0)
        }
        SduiFixedAppearance(appearance) {
            // ノードの背景の色は、シート・引き出しの地（掴むところ・角を含む）に塗る。無ければ Material 3 の地。
            PanelSurface(panel.edge, style.background?.compose, open, dismiss, closed = { presented = false }) { bottomSheet ->
                SduiKeepTextScaling(density) {
                    key(generation) { PanelContent(node, style, location, locals, itemKeys, outerContext, context, bottomSheet) }
                }
            }
        }
    }
}

/** パネルの中身。`column` と同じに上から縦に並べる。開くたびに `onAppear` とノードの `data` を始める。 */
@Composable
private fun PanelContent(
    node: SduiNode,
    style: SduiStyle,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    context: SduiRenderContext,
    bottomSheet: Boolean,
) {
    val fire: (String) -> Unit = { event -> fireEvent(node, event, location, itemKeys, locals, context) }
    val inner = if (node.data.isEmpty()) {
        outerContext
    } else {
        val owner = SduiDataScope.owner(location, itemKeys)
        val model = context.model
        model.prepareNodeData(owner, node.data, context.dataScope, locals, "$location.data")
        SduiNodeDataEffect(model, owner, context.staysShown)
        outerContext.entering(owner, node.data.keys)
    }
    // 開いたとき・閉じたときに 1 回ずつ（回転などの作り直しでは走らない。仕様 1.1 節）。
    SduiAppearanceEvents(node, location, itemKeys, context, fire)
    // 締め切りに達したら onExpire を 1 回だけ実行する（中身が出ている間。仕様 1.1 節）。
    SduiExpiryWatch(node, location, itemKeys, if (locals.isEmpty()) context.scope else context.scope.adding(locals), context, fire)
    val recorder = LocalSduiFrameRecorder.current
    val id = node.id
    val probe = if (recorder != null && id != null) {
        Modifier.onGloballyPositioned { recorder.record(id, Rect(it.positionInRoot(), it.size.toSize())) }
    } else {
        Modifier
    }
    // 下から出るシートは中身の高さにする（分け合う子は、残りまでで中身の大きさ。iOS の測り方と同じ）。
    // 引き出しは高さが窓いっぱいなので、分け合う子が残りを取る。
    // パネルの中は外側の scroll の中ではない。
    CompositionLocalProvider(LocalSduiUnboundedAxes provides emptySet(), LocalSduiScrollingAxes provides emptySet()) {
        // 中身の枠はパネルの幅いっぱい。width を書いたら、その幅で書き始め側に寄せる（iOS と同じ）。
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopStart) {
            Column(
                probe.sduiStyle(style, maxLength(), Alignment.TopStart, dark = style.material != null && isSystemInDarkTheme()).fillMaxWidth(),
                horizontalAlignment = Alignment.Start,
            ) {
                Children(node, location, locals, itemKeys, inner, SduiChildSlot(Modifier.weight(1f, fill = !bottomSheet), SduiAxis.VERTICAL, cappedWeight = Modifier.weight(1f, fill = false)))
            }
        }
    }
}

/** 幕と、下から出るシート・横から出る引き出し。幕を押す・出てきた辺へ払う・戻る操作で [requestDismiss]。[open] が偽になったら出ていき、出きったら [closed]。 */
@Composable
private fun PanelSurface(
    edge: SduiPanelEdge,
    ground: Color?,
    open: Boolean,
    requestDismiss: () -> Unit,
    closed: () -> Unit,
    content: @Composable (bottomSheet: Boolean) -> Unit,
) {
    // 0 は隠れた所、1 は出きった所。
    val progress = remember { Animatable(0f) }
    val latestClosed by rememberUpdatedState(closed)
    LaunchedEffect(open) {
        if (open) {
            progress.animateTo(1f, tween(ENTER_MILLIS))
        } else {
            progress.animateTo(0f, tween(EXIT_MILLIS))
            latestClosed()
        }
    }
    // 指で払っている量（px。出てきた辺へ向かう向きが正）。
    var dragged by remember { mutableFloatStateOf(0f) }
    // 払う量の向きの大きさ（シートの高さ・引き出しの幅。幕を払う量に合わせて薄くする）。
    var dragExtent by remember { mutableFloatStateOf(1f) }
    val scope = rememberCoroutineScope()
    // 払い終えて元に戻す動き（また払い始めたら止める）。
    var settling by remember { mutableStateOf<Job?>(null) }
    val settle: () -> Unit = {
        settling?.cancel()
        settling = scope.launch { animate(dragged, 0f, animationSpec = tween(EXIT_MILLIS)) { value, _ -> dragged = value } }
    }
    val flingVelocity = with(LocalDensity.current) { FLING_VELOCITY.toPx() }
    val systemDark = isSystemInDarkTheme()
    val container = ground ?: if (systemDark) CONTAINER_DARK else CONTAINER_LIGHT
    // 掴むところの色は、地の明るさで選ぶ（地を書いたときは端末の見た目でなく地に合わせる）。
    val dark = if (ground != null) ground.luminance() < 0.5f else systemDark
    val noIndication = remember { MutableInteractionSource() }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val density = LocalDensity.current
        val fullWidthPx = constraints.maxWidth.toFloat()
        val fullHeightPx = constraints.maxHeight.toFloat()
        Box(
            Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = progress.value * (1f - (dragged / dragExtent.coerceAtLeast(1f)).coerceIn(0f, 1f)) }
                .background(SCRIM)
                // 幕は読み上げに出さない（閉じるのはパネルの「閉じる」操作。iOS と同じ）。
                .clearAndSetSemantics {}
                .clickable(interactionSource = noIndication, indication = null, onClick = requestDismiss),
        )
        if (edge == SduiPanelEdge.BOTTOM) {
            var sheetHeight by remember { mutableFloatStateOf(fullHeightPx) }
            Column(
                Modifier
                    .align(Alignment.BottomCenter)
                    .widthIn(max = SHEET_MAX_WIDTH)
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))
                    .onGloballyPositioned {
                        sheetHeight = it.size.height.toFloat()
                        dragExtent = sheetHeight
                    }
                    .graphicsLayer { translationY = (1f - progress.value) * sheetHeight + dragged }
                    .clip(RoundedCornerShape(topStart = SHEET_CORNER, topEnd = SHEET_CORNER))
                    .background(container)
                    .semantics {
                        dismiss {
                            requestDismiss()
                            true
                        }
                    }
                    .draggable(
                        rememberDraggableState { delta -> dragged = (dragged + delta).coerceAtLeast(0f) },
                        Orientation.Vertical,
                        onDragStarted = { settling?.cancel() },
                        onDragStopped = { velocity ->
                            if (dragged > sheetHeight / 3 || velocity > flingVelocity) requestDismiss()
                            settle()
                        },
                    ),
            ) {
                // 掴むところ（Material 3 のボトムシートのドラッグハンドル）。
                Box(Modifier.fillMaxWidth().padding(vertical = 22.dp), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(32.dp, 4.dp).clip(RoundedCornerShape(2.dp)).background(if (dark) HANDLE_DARK else HANDLE_LIGHT))
                }
                Box(
                    Modifier
                        .fillMaxWidth()
                        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)),
                ) { content(true) }
            }
        } else {
            val width = SduiComponent.Panel.drawerWidth(with(density) { fullWidthPx.toDp().value.toDouble() }).dp
            val widthPx = with(density) { width.toPx() }
            SideEffect { dragExtent = widthPx }
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            // 引き出しが隠れる向き（画面の座標で -1 は左、1 は右）。start は書き始め側。
            val hidingSign = if ((edge == SduiPanelEdge.START) != rtl) -1f else 1f
            val corner = RoundedCornerShape(
                topStart = if (edge == SduiPanelEdge.START) 0.dp else DRAWER_CORNER,
                bottomStart = if (edge == SduiPanelEdge.START) 0.dp else DRAWER_CORNER,
                topEnd = if (edge == SduiPanelEdge.START) DRAWER_CORNER else 0.dp,
                bottomEnd = if (edge == SduiPanelEdge.START) DRAWER_CORNER else 0.dp,
            )
            Box(
                Modifier
                    .align(if (edge == SduiPanelEdge.START) Alignment.CenterStart else Alignment.CenterEnd)
                    .width(width)
                    .fillMaxHeight()
                    .graphicsLayer { translationX = hidingSign * ((1f - progress.value) * widthPx + dragged) }
                    .clip(corner)
                    .background(container)
                    .semantics {
                        dismiss {
                            requestDismiss()
                            true
                        }
                    }
                    .draggable(
                        rememberDraggableState { delta -> dragged = (dragged + delta * hidingSign).coerceAtLeast(0f) },
                        Orientation.Horizontal,
                        onDragStarted = { settling?.cancel() },
                        onDragStopped = { velocity ->
                            if (dragged > widthPx / 3 || velocity * hidingSign > flingVelocity) requestDismiss()
                            settle()
                        },
                    )
                    // 安全領域は上下と、出てきた辺の側だけ（反対側の切り欠きで中身を縮めない）。
                    .windowInsetsPadding(
                        WindowInsets.safeDrawing.only(
                            WindowInsetsSides.Vertical + if (edge == SduiPanelEdge.START) WindowInsetsSides.Start else WindowInsetsSides.End,
                        ),
                    ),
            ) { content(false) }
        }
    }
}

/** 閉じた → 開いたの回数を数える（描くたびに今の開閉を渡す。状態ではないので、数えても描き直さない）。 */
private class PanelOpenings(private var open: Boolean) {
    private var count = 0

    fun generation(open: Boolean): Int {
        if (open && !this.open) count++
        this.open = open
        return count
    }
}

private const val ENTER_MILLIS = 300
private const val EXIT_MILLIS = 250

/** 払って閉じる速さ（dp / 秒。画面の密度に依らない）。 */
private val FLING_VELOCITY = 1_000.dp

/** Material 3 の幕（scrim を 32%）。 */
private val SCRIM = Color.Black.copy(alpha = 0.32f)

/** Material 3 の surfaceContainerLow（シート・ドロワーの地）。 */
private val CONTAINER_LIGHT = Color(0xFFF7F2FA)
private val CONTAINER_DARK = Color(0xFF1D1B20)

/** Material 3 の onSurfaceVariant を 40% にしたドラッグハンドル。 */
private val HANDLE_LIGHT = Color(0x6649454F)
private val HANDLE_DARK = Color(0x66CAC4D0)

/** Material 3 のボトムシートの幅の上限と角。 */
private val SHEET_MAX_WIDTH = 640.dp
private val SHEET_CORNER = 28.dp

/** Material 3 のモーダルのナビゲーションドロワーの角。 */
private val DRAWER_CORNER = 16.dp
