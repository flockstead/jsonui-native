package io.github.flockstead.sdui.compose

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiEndReachedGate
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiImageFrame
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiProps
import io.github.flockstead.sdui.core.component.SduiScrollSection
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import io.github.flockstead.sdui.core.component.hugsCrossAxis
import io.github.flockstead.sdui.core.component.layoutStyle
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiStateReads
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiAccessibility
import io.github.flockstead.sdui.core.style.SduiGradient
import io.github.flockstead.sdui.core.style.SduiSize
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTextScaling
import io.github.flockstead.sdui.core.style.SduiTextStyle
import io.github.flockstead.sdui.core.style.SduiTheme

/** 1 回の描画で全ノードが共有するもの。 */
internal class SduiRenderContext(
    val model: SduiScreenModel,
    /** この場所の範囲で `reload` を引くランナー。 */
    val runner: SduiActionRunner,
    /** 描画を始めた時点の `state`・`data`・`env`（`data` はこの場所から見えるもの）。`state`・`env`・画面の `data` を読むノードは [refreshing] で今の値にしてから評価する。 */
    val scope: SduiScope,
    val theme: SduiTheme?,
    val report: SduiIssueReporter?,
    val imageProvider: SduiImageProvider?,
    val asyncPlaceholder: SduiAsyncPlaceholder?,
    /** アプリが登録したコンポーネント（仕様 13.3 節）。 */
    val components: SduiComponents,
    /** この場所から見えるノードの `data`（仕様 11.1 節）。 */
    val dataScope: SduiDataScope,
    /** 式を評価するスコープを作る（`data` の範囲ごと）。 */
    val makeScope: (SduiDataScope) -> SduiScope,
    /** その範囲で `reload` を引くランナーを作る。 */
    val makeRunner: (SduiDataScope) -> SduiActionRunner,
    /** コンポジションから外れても出ているとみなすか（回転などの作り直し・上に開いたモーダル。ノードの data を止めず、`onDisappear` も走らせない）。 */
    val staysShown: () -> Boolean,
) {
    /**
     * `env`・`state`・画面の `data` を読むノードが描くときの文脈（仕様 2.2・5.4 節）: [now] なら [SduiScreenModel.nowRevision] を、
     * [env]・[state]・[data] が空でなければ [SduiScreenModel.envRevisions]・[SduiScreenModel.stateRevisions]・
     * [SduiScreenModel.dataRevisions] のその範囲の合図を読み（変わると、このノードだけ描き直す）、[scope] の `env`・`state`・`data`
     * （この場所から見えるノードの `data` を重ねたもの）を Store の今の値にしたもの。入れ替える物が無ければそのまま返す。
     */
    fun refreshing(
        now: Boolean,
        state: SduiStateReads,
        data: SduiStateReads = SduiStateReads.NONE,
        env: SduiStateReads = SduiStateReads.NONE,
    ): SduiRenderContext {
        val readsEnv = !env.isEmpty
        val readsState = !state.isEmpty
        val readsData = !data.isEmpty
        if (!now && !readsEnv && !readsState && !readsData) return this
        var values = scope.values
        if (now || readsEnv) {
            if (now) model.nowRevision
            if (readsEnv) model.envRevisions.read(env)
            val env = model.store.value(JsonPath.of(SduiStore.ENV_SCOPE))
            if (values[SduiStore.ENV_SCOPE] != env) values = values + (SduiStore.ENV_SCOPE to env)
        }
        if (readsState) {
            model.stateRevisions.read(state)
            val current = model.store.value(JsonPath.of(SduiStore.STATE_SCOPE))
            // 同じ物かだけを見る（大きな state を、描くノードごとに中まで比べない）。
            if (values[SduiStore.STATE_SCOPE] !== current) values = values + (SduiStore.STATE_SCOPE to current)
        }
        if (readsData) {
            model.dataRevisions.read(data)
            // 画面の data に、この場所から見えるノードの data を重ねる（描き始めたときと同じ作り方。仕様 11.1 節）。
            val current = makeScope(dataScope).values[SduiStore.DATA_SCOPE] ?: JsonValue.Null
            // 同じ物かだけを見る（大きな data を、描くノードごとに中まで比べない）。
            if (values[SduiStore.DATA_SCOPE] !== current) values = values + (SduiStore.DATA_SCOPE to current)
        }
        if (values === scope.values) return this
        val fresh = SduiScope(values, scope.functions, scope.maxSteps, scope.strings)
        return SduiRenderContext(
            model, runner, fresh, theme, report, imageProvider, asyncPlaceholder, components,
            dataScope, makeScope, makeRunner, staysShown,
        )
    }

    /** [owner] のノードの `data`（名前 [names]）に入った、子孫に渡すもの。 */
    fun entering(owner: String, names: Iterable<String>): SduiRenderContext {
        val inner = dataScope.entering(owner, names)
        return SduiRenderContext(
            model, makeRunner(inner), makeScope(inner), theme, report, imageProvider, asyncPlaceholder, components,
            inner, makeScope, makeRunner, staysShown,
        )
    }
}

/**
 * 親が子に渡す、主軸の伸び方（仕様 12・13 節）。`column` / `row` の中では、`spacer`・`scroll`・主軸の `fill` の子が
 * ほかの子を測った残りを等分する（[weight] は `Modifier.weight(1f)`）。それ以外（`stack`・`scroll` の中・ルート）では
 * [weight] は `null` で、`spacer` は最小の長さだけを取る。[axis] は親が並べる向き（無ければ `null`）。
 * [overflow] は、固定の大きさの子が親より大きいときに置く場所（親の `column`・`row`・`stack` の揃え。それ以外は左上）。
 */
internal data class SduiChildSlot(
    val weight: Modifier?,
    val axis: SduiAxis?,
    val overflow: Alignment = Alignment.TopStart,
    /** 親の主軸の大きさに上限が無い（外側の `scroll` の向きで、固定の大きさが無い）。 */
    val mainUnbounded: Boolean = false,
    /**
     * 親が交わる向きの長さの無い並べ方（`height` の無い `row`・`row` の直接の子で `width` の無い `column`）を
     * [SduiHuggingLinear] で並べている。[weight] はその並べ方の印で、交わる向きをほかの子に合わせる子（[followsCrossAxis]）は印を足す。
     */
    val hugsCross: Boolean = false,
    /**
     * 親が `row` か（横の `scroll`・`marquee` では偽）。`row` の直接の子で `width` の無い `column` だけが、幅をほかの子に合わせる子で
     * 広がらない並べ方になる（仕様 13 節「縦横を入れ替えた形」）。
     */
    val inRow: Boolean = false,
    /**
     * 枠の大きさを決めるスタイル（[ownsFrame]）の無い `async` が、スロットの中身にそのまま渡す自分の飾り（測る外枠・読み上げ・scroll の目印と、
     * 背景・枠線などの見た目のスタイル。async は押す操作を持たない。仕様 14.2 節）。
     * 中身は親の並びに直に置いたように大きさを決めるので、`async` は自分の枠を持たない。代わりに中身の外側にこれを掛ける。
     */
    val around: Modifier = Modifier,
    /** 主軸に上限（`maxWidth` / `maxHeight`）のある子の [weight]。分けた長さより短くてよい（余りはほかの子に配らない）。 */
    val cappedWeight: Modifier? = weight,
) {
    companion object {
        val NONE: SduiChildSlot = SduiChildSlot(null, null)
    }
}

/**
 * ノード 1 つを描く。`props` を評価して `SduiComponent`・`SduiStyle`・`SduiTextStyle` に読み、Compose に写す。
 *
 * 読み方（何を報告し、何を既定値にするか）はコアが決める。ここは写すだけにする（SwiftUI の `SduiNodeView` と同じ）。
 *
 * @param location ノードの場所（`body.children.0`）。報告とイベントの場所に使う。
 * @param locals 一時スコープ（繰り返しの `item`・`index`）。
 * @param itemKeys 囲む `list` / `grid` の項目のキー（外側から順）。同じテンプレートの項目どうしでイベントのゲートを分ける。
 * @param transitioning `visible` を外側で見た（親が `transition` の出入りを動かしている・部品を使う所で見た）ので、ここでは見ない。
 *   出入りの動きの途中なら、消える途中も描く。
 * @param textScaled `textScaling` を文字の大きさの設定に当てた中に入ったところ。
 * @param enteredComponent 部品を展開したノード（[SduiNode.componentArgs]）の中に入ったところ（[locals] は部品の `args`）。
 */
@Composable
internal fun SduiNodeView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    slot: SduiChildSlot = SduiChildSlot.NONE,
    transitioning: Boolean = false,
    enteredComponent: Boolean = false,
    textScaled: Boolean = false,
) {
    // env.now・state・画面の data を読むノードは、それが変わったときに自分だけ描き直す（画面全体は描き直さない。仕様 2.2・5.4 節。
    // SwiftUI と同じ）。
    // 差し替えた文脈は自分の評価だけに使い、子には描き始めの文脈（outerContext）をそのまま渡す。子は読むキーが変わったときだけ
    // 自分で描き直す（親が描き直しても、引数が同じ子は Compose が飛ばす）。
    val context = outerContext.refreshing(outerContext.model.document.readsNow && node.readsNow, node.stateReads, node.dataReads, node.envReads)
    val scope = if (locals.isEmpty()) context.scope else context.scope.adding(locals)
    val report = context.report
    if (!transitioning) {
        val visible = node.visible?.evaluate(scope, report)?.isTruthy ?: true
        if (!visible) return
    }
    val componentArgs = node.componentArgs
    if (componentArgs != null && !enteredComponent) {
        // 部品の中は、使う側のスコープで評価した args だけを一時スコープにして描く（仕様 1.6 節）。visible は上で見た。
        SduiNodeView(node, location, componentArgs.locals(scope, report), itemKeys, outerContext, slot, transitioning = true, enteredComponent = true)
        return
    }
    val propsLocation = "$location.props"
    // 名前付きのスタイル（props.style）をテーマから重ねてから読む（仕様 15.1 節）。
    val props = node.resolvedProps(scope, propsLocation, context.theme, report)
    // textScaling を書いたノードは、文字の大きさの設定を替えた中で描き直す（書いていないノードは何も足さない。仕様 12 節）。
    if (!textScaled && writesTextScaling(node, props, context.theme)) {
        SduiTextScalingProvider(SduiTextScaling.parse(props[SduiTextScaling.KEY])) {
            SduiNodeView(node, location, locals, itemKeys, outerContext, slot, transitioning = true, enteredComponent = enteredComponent, textScaled = true)
        }
        return
    }
    val component = SduiComponent.resolve(
        node.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(node, location, itemKeys),
        report = report,
    )
    // 登録の無い未知の type は何も描かず、onAppear も実行しない。登録が無いことを type の場所に報告する
    // （同じ報告は画面ごとに 1 回。仕様 13.3 節）。
    val custom = (component as? SduiComponent.Unknown)?.let { context.components.builder(it.type) }
    if (component is SduiComponent.Unknown && custom == null) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.type", "no component is registered for this type"))
        return
    }
    // スタイルの値が変わったときの動き（仕様 12 節）。動かす途中の値にしたスタイルで描く。
    // wrap の row は width が無ければ fill（仕様 13 節「折り返しの並び」）。
    val targetStyle = component.layoutStyle(SduiStyle.resolve(props, propsLocation, context.theme, report))
    val style = animatedStyle(targetStyle)
    // width / height の種類が変わったときの外枠の動きの覚え（animation のあるノードだけ。[sduiSizeKindAnimation]）。
    // 種類が変わると親の並べ方ごと作り直されることがあるので、画面のモデルに場所ごとに持つ。
    // 大きさを測るだけの写し（firstFit）は動かさない（描くものと同じ場所なので、覚えを書き換え合う）。
    val sizeMemory = if (targetStyle.animation != null && !LocalSduiMeasureOnly.current) context.model.sizeMemory(SduiDataScope.owner(location, itemKeys)) else null
    val fire: (String) -> Unit = { event -> fireEvent(node, event, location, itemKeys, locals, context) }
    // パネルは置いた場所で何も並べず、開いている間だけ窓に重ねて描く（onAppear・data は開くたびに始める。仕様 13 節）。
    if (component is SduiComponent.Panel) {
        // 配置の検査には、パネルがあることだけを残す（中身は別の窓に描くので、枠は持たない）。
        LocalSduiLayoutRecorder.current?.let { recorder ->
            DisposableEffect(recorder, location, itemKeys) {
                recorder.record(SduiLayoutRecorder.Frame(location, itemKeys, node.type, node.id, Rect.Zero, Rect.Zero, null, null))
                onDispose { recorder.forget(location, itemKeys) }
            }
        }
        SduiPanelNode(node, component, style, location, propsLocation, locals, itemKeys, outerContext, context)
        return
    }
    // ノードの data: 初めて描くときに作り、出たら読む（onAppear の列より先）。子孫にはその段を足して渡す（仕様 11.1 節）。
    // 自分の props・イベント・async の source は外側の範囲のまま。
    val inner = if (node.data.isEmpty()) {
        outerContext
    } else {
        val owner = SduiDataScope.owner(location, itemKeys)
        val model = context.model
        model.prepareNodeData(owner, node.data, context.dataScope, locals, "$location.data")
        SduiNodeDataEffect(model, owner, context.staysShown)
        outerContext.entering(owner, node.data.keys)
    }
    // このノードが子の visible・sticky を評価するときの文脈（state を差し替えたもの。data があれば entering が Store の今の値で作る）。
    val innerFresh = if (node.data.isEmpty()) context else inner
    // 出たとき・消えたときに 1 回（回転などの作り直しでは走らない。仕様 1.1 節）。書いたノードだけ。
    SduiAppearanceEvents(node, location, itemKeys, context, fire)
    // 締め切りに達したら onExpire を 1 回だけ実行する（仕様 1.1 節）。
    SduiExpiryWatch(node, location, itemKeys, scope, context, fire)
    // column / row の中で、ほかの子を測った残りを分け合うか（SwiftUI の stretches と同じ判定）。
    val stretches = component.stretches(style, slot) { component.emptySlotFills(node, slot, innerFresh.scope, locals, context.theme) }
    // レイアウトのテストが外枠を測る（記録先があるときだけ。一番外に置き、padding・背景を含む大きさを測る）。
    val recorder = LocalSduiFrameRecorder.current
    val id = node.id
    // boundsInRoot は親の枠で切り抜くので、はみ出した外枠を測れない。位置と大きさから作る。
    val frameProbe = if (recorder != null && id != null) {
        Modifier.onGloballyPositioned { recorder.record(id, Rect(it.positionInRoot(), it.size.toSize())) }
    } else {
        Modifier
    }
    val probe = frameProbe.then(layoutProbe(node, location, itemKeys, props, propsLocation, context, style))
    // はみ出しは一番外に掛け、外枠はその内側（はみ出した大きさ）で測る。
    // 読み上げ（仕様 12.1 節）。何を掛けるかはコアの applied が決める。clickable などより外に掛ける。
    val accessibility = SduiAccessibility.resolve(props, propsLocation, report).applied(node.type)
    // button 以外でも、text・image・icon・column・row・stack に onTap・onLongPress があれば、枠全体（padding・背景を含む）を
    // 押せるようにする（仕様 13 節）。長押しは OS の標準の長さで、振動を返す（combinedClickable の既定）。長押しでは onTap を走らせない。
    // menu のある button・icon は、押すとメニューが開く（onTap・onLongPress は走らない。仕様 13 節）。
    val menu = node.menu.takeIf { component is SduiComponent.Button || component is SduiComponent.Icon }.orEmpty()
    val hasTap = menu.isEmpty() && node.events["onTap"]?.isEmpty == false
    val longPress: (() -> Unit)? =
        if (menu.isEmpty() && (component.tapsByFrame || component is SduiComponent.Button) && node.events["onLongPress"]?.isEmpty == false) {
            { fire("onLongPress") }
        } else {
            null
        }
    // メニューが開いているか（押す操作・読み上げの「押す」で開く）。押せなくなったら閉じた状態に戻す（picker と同じ）。
    val menuDisabled = (component as? SduiComponent.Button)?.disabled == true
    val menuOpen = if (menu.isNotEmpty()) remember(menuDisabled) { mutableStateOf(false) } else null
    // 押したときの波紋は、押す範囲（外）とは別に、角丸で切り抜いた内側に描く（[sduiStyle] の press）。
    val pressSource = remember { MutableInteractionSource() }
    val pressIndication = LocalIndication.current
    val framePress = component.tapsByFrame && (hasTap || longPress != null)
    val tap = if (framePress) {
        // 長押しの振動は明示する（既定に頼らない）。
        Modifier.combinedClickable(
            interactionSource = pressSource,
            indication = null,
            role = Role.Button,
            onLongClick = longPress,
            hapticFeedbackEnabled = true,
        ) {
            if (hasTap) fire("onTap")
        }
    } else {
        Modifier
    }
    // 描いたもの（文字・画像・塗り）の枠の中で押したら、`stack` で下に重なった兄弟には届かない（SwiftUI と同じ。仕様 13 節）。
    val blocks = if (component.blocksTapsBelow(style)) Modifier.blockTapsBelow() else Modifier
    // scroll の子なら、scrollTo の key で動かす先として外枠の座標を書く（孫は書かない）。
    val scrollProbe = Modifier.sduiScrollChildProbe(LocalSduiScrollChildProbe.current, node)
    // 安全領域を無視するノードは、重ねて描いたバー・状態バーの下まで広げる（仕様 12 節。押せる範囲などより外に掛ける）。
    // 書いたノードだけが読む（値が変わっても、ほかのノードを作り直さない）。
    val safeArea = if (style.ignoresSafeArea != null) LocalSduiSafeArea.current else SduiSafeArea()
    // 払える行のルートなら、読み上げの操作（払う代わりに選ぶボタン）を載せる（仕様 14.1 節）。
    val swipeSemantics = LocalSduiSwipeSemantics.current?.takeIf { it.location == location }?.modifier ?: Modifier
    // 交わる向きの長さの無い並べ方の中で、交わる向きをほかの子に合わせる（並べ方を広げない。仕様 13 節）。主軸が固定なら、その長さを渡す。
    val maxLength = maxLength()
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    val appear = sduiAppear(node.appear, SduiDataScope.owner(location, itemKeys), context.model)
    // 主軸の伸び方・交わる向きの合わせ方は並べ方の側の印なので外に置き、その内側をこのノードの飾りにする。
    // 枠の大きさを決めるスタイルの無い async は自分の枠を持たないので、飾りと見た目だけを中身に渡す（[SduiChildSlot.around]）。
    val decoration = swipeSemantics
        .sduiIgnoresSafeArea(style.ignoresSafeArea, safeArea)
        .sduiOverflow(style, maxLength, slot.overflow, animatesSize = sizeMemory != null).then(probe).then(scrollProbe)
        // scroll の子なら scrollEffect を掛ける（仕様 13.9 節。測る枠より内側）。
        .sduiScrollEffect(LocalSduiScrollEffectSlot.current, node)
        // 初めて見える範囲に入ったときの動き（仕様 1.1 節「出現の動き」。測る枠より内側）。
        .then(appear)
        // 描く位置のずらし（仕様 12 節）。押す操作・読み上げより外で一緒に動かし、出現の動き・枠を測る目印より内に掛ける
        // （Swift と同じ順）。Modifier.offset は右から左の画面で x の符号を返すので、x の正は書き終わり側になる。
        .then(style.offset?.let { Modifier.offset(it.x.dp, it.y.dp) } ?: Modifier)
        .sduiAccessibility(
            accessibility,
            component,
            longPress,
            framePressable = component.tapsByFrame && (hasTap || longPress != null || menuOpen != null),
            frameTaps = component.tapsByFrame && (hasTap || menuOpen != null),
        ) { if (menuOpen != null) menuOpen.value = true else fire("onTap") }
        .then(blocks)
        .then(tap)
    val cappedAxis = style.cappedAxis(slot, stretches)
    // 主軸に上限が無ければ、分け合う子も中身の大きさにする（Compose の weight は、上限の無い向きでは 0 を渡す。SwiftUI と同じ）。
    val outer = ((if (cappedAxis != null) slot.cappedWeight else slot.weight)?.takeIf { stretches && !slot.mainUnbounded } ?: Modifier).then(follow).then(slot.around).then(decoration)
    // 部品の中身に渡す並べ方。async の飾りは outer に入れたので、中身には渡さない（2 度掛けない）。list・grid・pager の empty も
    // outer から作った modifier で包むので、このノードと async の飾りが残る（[EmptySlot]）。
    val passedSlot = slot.copy(around = Modifier)
    // text・button は、広い枠の中で文字のかたまりを textAlign の向きに寄せる（仕様 12 節）。報告は textStyle の側で出す。
    val textFrame = when (component) {
        is SduiComponent.Text, is SduiComponent.Button ->
            SduiTextStyle.resolve(props, propsLocation, context.theme, null).textAlign.frameAlignment
        else -> null
    }
    // すりガラスの塗りは明るい・暗いの表示で変える（Android は後ろをぼかせないため。仕様 8 節）。
    val dark = style.material != null && isSystemInDarkTheme()
    // list・grid の padding はスクロールの内側に付ける（SduiCollectionView の側で掛ける。仕様 14.1 節）。
    val framed = if (component is SduiComponent.List || component is SduiComponent.Grid) style.copy(padding = null) else style
    // 上のバーを隠した画面のルートは、背景を状態バーの帯まで広げる（仕様 1.4 節。ignoresSafeArea: top なら枠ごと広がっている）。
    // 枠で切る・層に描くルート（角丸・blur・opacity）は広げない（両 OS とも帯を塗らない）。
    val band = if (location == "body" && style.extendsToStatusBar) LocalSduiRootBackgroundBand.current else 0.dp
    // 塗りだけを安全領域の外まで広げる（仕様 12 節の backgroundIgnoresSafeArea）。書いたノードだけが安全領域を読む。
    // 行き先のスタイルで決める（opacity を動かしている間に塗りが縮まないように。iOS と同じ）。
    val fillEdges = targetStyle.extendedBackgroundEdges
    val fillArea = if (fillEdges != null) LocalSduiSafeArea.current else SduiSafeArea()
    val fill = SduiFillExtension.of(fillEdges, fillArea, band)
    val press = SduiPressIndication(pressSource, pressIndication)
    val modifier = outer.sduiStyle(
        framed,
        maxLength(),
        textFrame ?: component.contentAlignment,
        dark = dark,
        fill = fill,
        press = press.takeIf { framePress },
        sizeMemory = sizeMemory,
        cappedAxis = cappedAxis,
    )
    val textStyle: @Composable () -> TextStyle = {
        SduiTextStyle.resolve(props, propsLocation, context.theme, report)
            .compose(defaultTextColor(), LocalLayoutDirection.current, LocalSduiSettings.current.fonts)
    }
    val maxLines: () -> Int = { SduiTextStyle.resolve(props, propsLocation, context.theme, null).maxLines ?: Int.MAX_VALUE }
    // 入りきらない文字を … なしで切る（仕様 12 節の textOverflow）。
    val clipsText: () -> Boolean = { SduiTextStyle.resolve(props, propsLocation, context.theme, null).clipsOverflow }
    val textGradient: () -> SduiGradient? = { SduiTextStyle.resolve(props, propsLocation, context.theme, null).colorGradient }
    // maxLines に入りきらない文字を縮める（仕様 12 節の minimumScaleFactor）。
    val textAutoSize: @Composable () -> TextAutoSize? = {
        val resolved = SduiTextStyle.resolve(props, propsLocation, context.theme, null)
        if (resolved.minimumScaleFactor == null || resolved.maxLines == null) null else resolved.autoSize(textStyle())
    }
    if (menuOpen != null) {
        SduiMenuAnchor(menu, scope, "$location.menu", report, !menuDisabled, menuOpen, outer, { fireMenu(node, it, location, itemKeys, locals, context) }) {
            when (component) {
                is SduiComponent.Button -> SduiBasicText(
                    component.title,
                    Modifier.sduiStyle(style, maxLength(), textFrame ?: Alignment.TopStart, if (menuDisabled) DISABLED_ALPHA else 1f, dark, cappedAxis = cappedAxis),
                    style = textStyle(),
                    gradient = textGradient(),
                    overflow = TextOverflow.Ellipsis,
                    maxLines = maxLines(),
                    autoSize = textAutoSize(),
                    clips = clipsText(),
                )
                is SduiComponent.Icon -> SduiIconView(
                    component,
                    component.color?.compose ?: defaultTextColor(),
                    Modifier.sduiStyle(framed, maxLength(), component.contentAlignment, dark = dark, cappedAxis = cappedAxis),
                    propsLocation,
                    report,
                )
                else -> Unit
            }
        }
        return
    }
    when (component) {
        is SduiComponent.Text -> if (component.spans != null) {
            val onLink = node.events["onLink"]?.takeIf { !it.isEmpty }?.let {
                { link: JsonValue -> fireEvent(node, "onLink", location, itemKeys, locals + ("link" to link), context) }
            }
            SduiSpanText(
                component.spans.orEmpty(),
                component.linkColor,
                SduiTextStyle.resolve(props, propsLocation, context.theme, report),
                defaultTextColor(),
                modifier,
                maxLines(),
                onLink,
            )
        } else {
            SduiBasicText(
                component.text,
                modifier,
                style = textStyle(),
                gradient = textGradient(),
                overflow = TextOverflow.Ellipsis,
                maxLines = maxLines(),
                autoSize = textAutoSize(),
                clips = clipsText(),
            )
        }
        is SduiComponent.Markdown -> SduiMarkdownView(
            component,
            SduiTextStyle.resolve(props, propsLocation, context.theme, report),
            defaultTextColor(),
            modifier,
            node.events["onLink"]?.takeIf { !it.isEmpty }?.let {
                { link: JsonValue -> fireEvent(node, "onLink", location, itemKeys, locals + ("link" to link), context) }
            },
            context.imageProvider,
        )
        // 枠は JSON だけで決める（決まらない向きは 0。アプリの画像ローダーの大きさでは広げない。仕様 13 節）。
        is SduiComponent.Image -> SduiMediaFrame(SduiImageFrame.resolve(style, propsLocation, report), modifier) {
            // 大きさを測るだけの写し（firstFit）では、枠だけを取る（描かない候補の画像を取りに行かない）。
            if (LocalSduiMeasureOnly.current) return@SduiMediaFrame
            val provider = context.imageProvider
            when {
                // zoomable なら、その場でピンチ・ダブルタップで拡大する（拡大した絵は枠で切る。仕様 13 節）。
                provider != null && component.zoomable -> Box(Modifier.fillMaxSize().sduiZoomable(true, component.url)) { provider(component) }
                provider != null -> provider(component)
                else -> SduiImagePlaceholder(component)
            }
        }
        // 枠は image と同じく JSON だけで決める（仕様 13 節）。
        is SduiComponent.Video -> SduiMediaFrame(SduiImageFrame.resolve(style, propsLocation, report), modifier) {
            // 大きさを測るだけの写し（firstFit）では、枠だけを取る。
            if (LocalSduiMeasureOnly.current) return@SduiMediaFrame
            SduiVideoView(
                component,
                SduiDataScope.owner(location, itemKeys),
                "$propsLocation.url",
                context.imageProvider,
                LocalSduiSettings.current.videoProvider,
                context.model.videos,
                report,
            )
        }
        // 枠は image と同じく JSON だけで決める。ピンを押したら、そのピンの item・index で onPinTap（仕様 13 節「地図」）。
        is SduiComponent.Map -> SduiMediaFrame(SduiImageFrame.resolve(style, propsLocation, report), modifier) {
            if (LocalSduiMeasureOnly.current) return@SduiMediaFrame
            SduiMapView(component, LocalSduiSettings.current.mapProvider) { pin ->
                fireEvent(node, "onPinTap", location, itemKeys, locals + SduiComponent.Map.locals(pin), context)
            }
        }
        is SduiComponent.Icon -> SduiIconView(
            component,
            component.color?.compose ?: defaultTextColor(),
            modifier,
            propsLocation,
            report,
        )
        // 押せる範囲は枠全体（padding・背景を含む）。押せないときは全体を薄くする（仕様 13 節）。
        is SduiComponent.Button -> SduiBasicText(
            component.title,
            // 押せないときの薄さは opacity に掛ける（影も同じ割合で薄くし、枠の外の影を alpha の層で切らないため）。
            outer
                .combinedClickable(
                    interactionSource = pressSource,
                    indication = null,
                    enabled = !component.disabled,
                    role = Role.Button,
                    onLongClick = longPress,
                    hapticFeedbackEnabled = true,
                ) { fire("onTap") }
                .sduiStyle(style, maxLength(), textFrame ?: Alignment.TopStart, if (component.disabled) DISABLED_ALPHA else 1f, dark, press = press, cappedAxis = cappedAxis),
            style = textStyle(),
            gradient = textGradient(),
            overflow = TextOverflow.Ellipsis,
            maxLines = maxLines(),
            autoSize = textAutoSize(),
            clips = clipsText(),
        )
        // 外側の scroll がスクロールさせている向きに固定の大きさが無ければ、その向きの大きさに上限が無い。子の scroll は
        // そのとき残りを分け合わない（Compose は上限の無い向きでは weight の子に 0 を渡す。SwiftUI は中身の大きさになる）。
        is SduiComponent.Column -> BoundedAxes(style) { axes ->
            val unbounded = SduiAxis.VERTICAL in axes
            // row の直接の子で width の無い column に、幅をほかの子に合わせる子がありうれば、その子で幅を広げない並べ方にする
            // （仕様 13 節。横の scroll・marquee の子は除く）。
            if (unbounded && SduiAxis.VERTICAL in LocalSduiFitAxes.current) {
                SduiFitLinear(modifier, SduiAxis.VERTICAL, component.spacing.dp) {
                    Children(node, location, locals, itemKeys, inner, fitLinearSlot(SduiAxis.VERTICAL, component.contentAlignment), component.entries)
                }
            } else if (slot.inRow && style.width == null && style.aspectRatio == null &&
                node.mayHaveCrossFollowers(SduiAxis.VERTICAL, context.theme)
            ) {
                SduiHuggingLinear(modifier, SduiAxis.VERTICAL, component.spacing.dp, horizontalAlignment = component.alignment.horizontal) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        SduiChildSlot(
                            Modifier.huggingWeight(), SduiAxis.VERTICAL, component.contentAlignment, unbounded, hugsCross = true,
                            cappedWeight = Modifier.huggingWeight(capped = true),
                        ),
                        component.entries,
                    )
                }
            } else {
                Column(
                    modifier,
                    verticalArrangement = spacing(component.spacing),
                    horizontalAlignment = component.alignment.horizontal,
                ) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        SduiChildSlot(
                            Modifier.weight(1f), SduiAxis.VERTICAL, component.contentAlignment, unbounded,
                            cappedWeight = Modifier.weight(1f, fill = false),
                        ),
                        component.entries,
                    )
                }
            }
        }
        // 折り返しの並び（仕様 13 節）。子は重ねる並べ方と同じに測り（fill は行の幅いっぱい）、spacer は描かない。
        is SduiComponent.Row if component.wrap -> BoundedAxes(style) {
            SduiWrapLayout(
                modifier,
                component.spacing.dp,
                component.lineSpacing.dp,
                component.alignment,
                component.lineAlignment,
                component.minColumnWidth,
            ) {
                val slotForWrap = SduiChildSlot(null, null)
                Children(node, location, locals, itemKeys, inner, slotForWrap, component.entries, skipsSpacers = true)
            }
        }
        is SduiComponent.Row -> BoundedAxes(style) { axes ->
            val unbounded = SduiAxis.HORIZONTAL in axes
            // height の無い row に高さをほかの子に合わせる子がありうれば、その子で row を伸ばさない並べ方にする（仕様 13 節）。
            if (unbounded && SduiAxis.HORIZONTAL in LocalSduiFitAxes.current) {
                SduiFitLinear(modifier, SduiAxis.HORIZONTAL, component.spacing.dp) {
                    Children(node, location, locals, itemKeys, inner, fitLinearSlot(SduiAxis.HORIZONTAL, component.contentAlignment), component.entries)
                }
            } else if (style.height == null && style.aspectRatio == null && node.mayHaveCrossFollowers(SduiAxis.HORIZONTAL, context.theme)) {
                SduiHuggingLinear(modifier, SduiAxis.HORIZONTAL, component.spacing.dp, verticalAlignment = component.alignment.vertical) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        SduiChildSlot(
                            Modifier.huggingWeight(), SduiAxis.HORIZONTAL, component.contentAlignment, unbounded, hugsCross = true, inRow = true,
                            cappedWeight = Modifier.huggingWeight(capped = true),
                        ),
                        component.entries,
                    )
                }
            } else {
                Row(
                    modifier,
                    horizontalArrangement = spacing(component.spacing),
                    verticalAlignment = component.alignment.vertical,
                ) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        SduiChildSlot(
                            Modifier.weight(1f), SduiAxis.HORIZONTAL, component.contentAlignment, unbounded, inRow = true,
                            cappedWeight = Modifier.weight(1f, fill = false),
                        ),
                        component.entries,
                    )
                }
            }
        }
        is SduiComponent.Stack -> BoundedAxes(style) {
            Box(modifier, contentAlignment = component.alignment.alignment) {
                Children(node, location, locals, itemKeys, inner, SduiChildSlot(null, null, component.alignment.alignment))
            }
        }
        is SduiComponent.FirstFit -> BoundedAxes(style) {
            // どの子が出ているか（visible）は、このノードの文脈で見る。候補に数えない子は測らない。
            val childScope = if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals)
            val shown = node.children.indices.filter { node.children[it].visible?.evaluate(childScope, innerFresh.report)?.isTruthy ?: true }
            // 子は、測る向きと交わる向きに並べる column / row に 1 つだけ置いたのと同じに描く（横の scroll は中身の高さになる）。
            val across = if (component.axis == SduiAxis.HORIZONTAL) SduiAxis.VERTICAL else SduiAxis.HORIZONTAL
            // 測る写しは入れ子の段ごとに倍になるので、深いものは測らない。
            val depth = LocalSduiFitDepth.current + 1
            val measures = depth <= SduiComponent.FirstFit.MAX_DEPTH
            if (!measures) report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NODE, location, SduiComponent.FirstFit.TOO_DEEP))
            CompositionLocalProvider(LocalSduiFitDepth provides depth) {
                SduiFirstFitView(component.axis, shown, measures, modifier) { index ->
                    SduiNodeView(node.children[index], "$location.children.$index", locals, itemKeys, inner, SduiChildSlot(null, across))
                }
            }
        }
        is SduiComponent.Spacer -> {
            val min = component.minLength.dp
            Spacer(
                when (slot.axis) {
                    SduiAxis.VERTICAL -> modifier.heightIn(min = min)
                    SduiAxis.HORIZONTAL -> modifier.widthIn(min = min)
                    null -> modifier.size(min)
                },
            )
        }
        is SduiComponent.Scroll -> {
            // 貼り付く子（sticky）は、自分でスクロールする縦の scroll だけで読む（仕様 1.1 節）。評価は SduiScrollView がそのときだけする。
            val sections = {
                SduiScrollSection.sections(node.children, if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals), innerFresh.report)
            }
            // scrollTo の key が指した子が出ているか（出ていなければ動かさない。SwiftUI と同じ）。
            val shown = { index: Int ->
                val childScope = if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals)
                node.children.getOrNull(index)?.let { it.visible?.evaluate(childScope, innerFresh.report)?.isTruthy ?: true } ?: false
            }
            // 親の並びと向きの違う scroll で、その向きの大きさ（row なら width）が無ければ、中身の大きさを取る（コアの hugsCrossAxis）。
            val hugsCross = slot.axis?.let { component.hugsCrossAxis(style, it) } ?: false
            BoundedAxes(style) {
                SduiScrollView(
                    node, component, passedSlot, if (style.capped(component.axis)) modifier.fillMain(component.axis) else modifier,
                    refreshAction(node, component.axis, location, itemKeys, locals, context), sections, shown,
                    SduiScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report), hugsCross,
                ) { index, childSlot ->
                    // 添字は SduiScrollSection が children から作る。念のため外れたら描かない。
                    node.children.getOrNull(index)?.let { Child(it, "$location.children.$index", locals, itemKeys, inner, childSlot) }
                }
            }
        }
        is SduiComponent.Divider -> Box(
            // 横の線。row の中では、ほかの子を測った残りの幅を取る（SwiftUI の frame(maxWidth: .infinity) と同じ）。
            modifier
                .fillMaxWidth()
                .height(component.thickness.dp)
                .background(component.color?.compose ?: DEFAULT_DIVIDER_COLOR),
        )
        is SduiComponent.Progress -> SduiProgressView(component, modifier)
        is SduiComponent.Skeleton -> SduiSkeletonView(
            component,
            sizedHeight = style.height != null || style.aspectRatio != null,
            sized = style.width != null || style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is SduiComponent.QRCode -> SduiQRCodeView(
            component,
            sized = style.width != null || style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is SduiComponent.Barcode -> SduiBarcodeView(
            component,
            sizedWidth = style.width != null || style.aspectRatio != null,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is SduiComponent.Table -> TableNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle(), modifier)
        is SduiComponent.Chart -> SduiChartView(
            component,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        // aspectRatio もどちらの向きの大きさも決める（barcode・SwiftUI と同じ）。
        is SduiComponent.Confetti -> SduiConfettiView(
            component,
            sizedWidth = style.width != null || style.aspectRatio != null,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        // 中身は横に上限なしで測る（`scroll` の横の中と同じ。同じ向きの scroll はスクロールさせずに並べる。SwiftUI と同じ）。
        is SduiComponent.Marquee -> BoundedAxes(style, scrolls = SduiAxis.HORIZONTAL) {
            SduiMarqueeView(component, modifier) {
                CompositionLocalProvider(LocalSduiScrollingAxes provides LocalSduiScrollingAxes.current + SduiAxis.HORIZONTAL) {
                    Children(node, location, locals, itemKeys, inner, SduiChildSlot(null, SduiAxis.HORIZONTAL))
                }
            }
        }
        is SduiComponent.TextField -> TextFieldNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier, fire)
        is SduiComponent.Toggle -> ToggleNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is SduiComponent.DatePicker -> DatePickerNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is SduiComponent.Calendar -> CalendarNode(component, node, location, propsLocation, itemKeys, locals, context, modifier)
        is SduiComponent.Slider -> SliderNode(component, location, propsLocation, locals, context, modifier, fire)
        is SduiComponent.Picker -> PickerNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is SduiComponent.List -> BoundedAxes(style, scrolls = component.axis.takeIf { component.entries.isNotEmpty() }) {
            SduiCollectionView(
                node, location, locals, itemKeys, inner, component.entries,
                SduiCollectionLayout.List(component.axis, component.spacing, component.anchor), style, slot, modifier,
                refreshAction(node, component.axis, location, itemKeys, locals, context),
                endReachedAction(node, props, propsLocation, location, itemKeys, locals, context),
                endReachedAction(node, props, propsLocation, location, itemKeys, locals, context, SduiEndReachedGate.Edge.START),
                component.sections,
                SduiScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report),
                reorderAction(component.reorder, component.entries, node, location, propsLocation, itemKeys, locals, context),
            )
        }
        is SduiComponent.Grid -> BoundedAxes(style, scrolls = SduiAxis.VERTICAL.takeIf { component.entries.isNotEmpty() }) {
            SduiCollectionView(
                node, location, locals, itemKeys, inner, component.entries,
                SduiCollectionLayout.Grid(component.columns, component.spacing, component.minColumnWidth), style, slot, modifier,
                refreshAction(node, SduiAxis.VERTICAL, location, itemKeys, locals, context),
                endReachedAction(node, props, propsLocation, location, itemKeys, locals, context),
                endReachedAction(node, props, propsLocation, location, itemKeys, locals, context, SduiEndReachedGate.Edge.START),
                scrollState = SduiScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report),
            )
        }
        is SduiComponent.Pager -> BoundedAxes(style) {
            SduiPagerView(
                node, location, locals, itemKeys, inner, component, propsLocation, style, slot, modifier,
                commit = { write(node, JsonValue.Number(it.toDouble()), component.bind, location, propsLocation, itemKeys, locals, context) },
            )
        }
        is SduiComponent.SwipeCards -> BoundedAxes(style) {
            SduiSwipeCardsView(
                node, location, locals, itemKeys, inner, component, propsLocation, passedSlot, modifier,
                commit = { direction, entry ->
                    val event = if (direction == SduiSwipeDirection.LEFT) "onSwipeLeft" else "onSwipeRight"
                    // 書けなければ（報告済み）、払わなかったことにしてアクションも実行しない。
                    val written = component.bind?.let { path ->
                        context.model.commitInput(
                            JsonValue.Number(entry.index + 1.0), path, null, location, gateKey(location, itemKeys, event),
                            propsLocation, locals, context.runner, context.report,
                        )
                    } ?: true
                    if (written) fireEvent(node, event, location, itemKeys, locals + entry.locals, context)
                    written
                },
            )
        }
        // 上で SduiPanelNode が描いている。
        is SduiComponent.Panel -> Unit
        SduiComponent.Async -> BoundedAxes(style) {
            SduiAsyncView(
                node, location, locals, itemKeys, inner, context.dataScope, style, slot, modifier,
                // 枠の大きさを決めるスタイルの無い async は、背景・枠線などの見た目も中身の外枠に描く（仕様 14.2 節）。
                // スタイルが無ければ sduiStyle は何も足さない。
                slot.around.then(decoration).let { if (style.ownsFrame) it else it.sduiStyle(framed, maxLength(), component.contentAlignment, dark = dark, fill = fill) },
            )
        }
        // 登録の無いものは上で外している。登録したものは、中身をアプリが描き、スタイルは外側で掛ける（仕様 13.3 節）。
        is SduiComponent.Unknown -> if (custom != null) {
            val customNode = SduiCustomNode(
                type = component.type,
                id = node.id,
                props = SduiProps(props, propsLocation, context.theme, report),
                node = node,
                location = location,
                locals = locals,
                itemKeys = itemKeys,
                context = inner,
                fireEvent = fire,
            )
            BoundedAxes(style) { Box(modifier) { custom(customNode) } }
        }
    }
}

/**
 * 子を順に描く。`template` を繰り返す `row`・`column`（仕様 13 節「並びの繰り返し」）では、子の代わりに `template` を [entries] の数だけ、
 * 項目の `item`・`index` を足して描く（描画の状態は項目のキーで引き継ぐ）。[skipsSpacers] なら `spacer` を描かない（折り返しの並び）。
 */
@Composable
internal fun Children(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    slot: SduiChildSlot,
    entries: List<SduiListEntry> = emptyList(),
    skipsSpacers: Boolean = false,
) {
    if (node.repeatsTemplate) {
        val template = node.slots["template"]?.takeUnless { skipsSpacers && it.type == "spacer" } ?: return
        entries.forEach { entry ->
            key(entry.key) { Child(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context, slot) }
        }
        return
    }
    node.children.forEachIndexed { index, child ->
        if (skipsSpacers && child.type == "spacer") return@forEachIndexed
        key(index) { Child(child, "$location.children.$index", locals, itemKeys, context, slot) }
    }
}

/** 場所 [location] の子 [child] を描く（`transition` があれば出入りを動かす）。 */
@Composable
private fun Child(
    child: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    slot: SduiChildSlot,
) {
    val transition = child.transition
    // panel は置いた場所に何も並べないので、出入りの動き（AnimatedVisibility の枠）で包まない（包むと並びの間隔を 1 つ取る。仕様 13 節）。
    if (transition == null || child.type == "panel") {
        SduiNodeView(child, location, locals, itemKeys, context, slot)
    } else {
        // 出入りを動かす（仕様 1.1 節）。visible はここで見て、消える途中も子を描く。
        val rightToLeft = LocalLayoutDirection.current == LayoutDirection.Rtl
        // visible が読むキーが変わったら、ここ（子の出入り）だけ描き直す。子には受け取った文脈をそのまま渡す。
        val fresh = context.refreshing(context.model.document.readsNow && child.readsNow, child.stateReads, child.dataReads, child.envReads)
        val scope = if (locals.isEmpty()) fresh.scope else fresh.scope.adding(locals)
        val visible = child.visible?.evaluate(scope, fresh.report)?.isTruthy ?: true
        val state = remember { MutableTransitionState(visible) }
        state.targetState = visible
        // 並べ方の側の印（残りを分け合う・交わる向きを合わせる）は、子の代わりに出入りの枠に付ける（並べ方が読むのはすぐ中の子の印だけ）。
        val layout = transitionLayout(child, location, scope, fresh, locals, itemKeys, slot, maxLength())
        // 残りを分け合う子は、出ている間と出入りの動きの間だけ分け合う（消えたら場所を取らない。動きの間も場所を取るのは iOS と同じ）。
        // 分け合う長さは枠が決めるので、場所を広げる・縮める動きは付けず、中身は枠いっぱいに描く。
        val shown = state.currentState || state.targetState
        val weight = if (layout.stretches && shown && !slot.mainUnbounded) (if (layout.capped) slot.cappedWeight else slot.weight) ?: Modifier else Modifier
        val axis = if (layout.stretches) null else slot.axis
        AnimatedVisibility(
            visibleState = state,
            modifier = weight.then(layout.follow),
            enter = transition.enter(axis, rightToLeft),
            exit = transition.exit(axis, rightToLeft),
        ) {
            val fills = when {
                !layout.stretches -> null
                // 上限のある子は、分けた長さより短くてよい（枠いっぱいに広げない）。
                layout.capped -> Modifier
                slot.axis == SduiAxis.VERTICAL -> Modifier.fillMaxHeight()
                else -> Modifier.fillMaxWidth()
            }
            SduiNodeView(
                child, location, locals, itemKeys, context,
                SduiChildSlot(fills, slot.axis, slot.overflow, slot.mainUnbounded, hugsCross = slot.hugsCross, inRow = slot.inRow),
                transitioning = true,
            )
        }
    }
}

/** `transition` の子を包む出入りの枠に付ける、並べ方の側の印。 */
private class TransitionLayout(val stretches: Boolean, val follow: Modifier, val capped: Boolean = false)

/**
 * `transition` の子 [child] が、並べ方の中で残りを分け合うか（`stretches`。仕様 13 節）と、交わる向きの長さの無い並べ方
 * （[slot] の `hugsCross`）の中で交わる向きをほかの子に合わせるならその印（`follow`）を返す。子は出入りの枠（`AnimatedVisibility`）の
 * 中で描くので、子が自分に付ける印は並べ方に届かない。そこで同じ判定をここでも行う（部品を使う子は、使う側のスコープで評価した args の
 * 中で props を読む。SduiNodeView と同じ）。報告は子が自分を描くときに出すので、ここでは出さない（項目の表は同じ場所の使い回しを引く）。
 * 分け合わないときの主軸は固定の長さ（[maxLength] で抑える）か、中身の長さ。
 */
private fun transitionLayout(
    child: SduiNode,
    location: String,
    scope: SduiScope,
    context: SduiRenderContext,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    slot: SduiChildSlot,
    maxLength: Dp,
): TransitionLayout {
    if (slot.axis == null) return TransitionLayout(stretches = false, follow = Modifier)
    val componentArgs = child.componentArgs
    val inner = if (componentArgs == null) scope else context.scope.adding(componentArgs.locals(scope, null))
    val propsLocation = "$location.props"
    val props = child.resolvedProps(inner, propsLocation, context.theme, null)
    val component = SduiComponent.resolve(
        child.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(child, location, itemKeys),
        report = null,
    )
    val style = SduiStyle.resolve(props, propsLocation, context.theme, null)
    val innerBase = if (componentArgs == null) context.scope else inner
    val stretches = component.stretches(style, slot) { component.emptySlotFills(child, slot, innerBase, if (componentArgs == null) locals else emptyMap(), context.theme) }
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    return TransitionLayout(stretches, follow, capped = style.cappedAxis(slot, stretches) != null)
}

/** 主軸（[axis] が横なら幅、縦なら高さ）の固定の長さ。無い・`fill` なら `null`。 */
private fun SduiStyle.fixedMain(axis: SduiAxis?): Dp? =
    ((if (axis == SduiAxis.VERTICAL) height else width) as? SduiSize.Fixed)?.value?.dp

/** 指定なしの文字の色。暗いモードでは白、それ以外は黒（SwiftUI の `primary` と同じ。仕様 13 節）。 */
@Composable
private fun defaultTextColor(): Color = if (isSystemInDarkTheme()) Color.White else Color.Black

/**
 * `imageProvider` が無いときの `image`。画像は取得せず、`alt` を読み上げのラベルにした空の枠を描く（大きさは囲む側が決める）。
 */
private const val DISABLED_ALPHA = 0.4f

/**
 * 配置の検査の記録係（[SduiLayoutRecording]）があれば、このノードの外枠と見えている所、枠に掛けたスタイル [style] と文字の見た目を
 * 残す。無ければ何もしない。
 */
@Composable
private fun layoutProbe(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    props: Map<String, JsonValue>,
    propsLocation: String,
    context: SduiRenderContext,
    style: SduiStyle,
): Modifier {
    val recorder = LocalSduiLayoutRecorder.current ?: return Modifier
    val textStyle = SduiTextStyle.resolve(props, propsLocation, context.theme, null)
    val maxLines = textStyle.maxLines
    val background = SduiStyle.resolve(props, propsLocation, context.theme, null).background
    val text = ((props["text"] ?: props["title"] ?: props["label"]) as? JsonValue.Str)?.value
    // 描かなくなったら（visible で隠した・項目が消えた）記録から消す（前の枠と重なって見えないように）。
    DisposableEffect(recorder, location, itemKeys) { onDispose { recorder.forget(location, itemKeys) } }
    // 配置が変わらずに描き直した（読み込みで色が変わった・値の動きの途中）ときも、記録の見た目を今の値にする（枠を測り直すのは
    // 配置が変わったときだけなので）。
    SideEffect {
        recorder.frame(location, itemKeys)?.let { recorded ->
            recorded.background = background
            recorded.props = props
            recorded.style = style
            recorded.textStyle = textStyle
        }
    }
    return Modifier.onGloballyPositioned {
        val frame = Rect(it.positionInRoot(), it.size.toSize())
        recorder.record(
            SduiLayoutRecorder.Frame(location, itemKeys, node.type, node.id, frame, it.boundsInRoot(), maxLines, text).also { recorded ->
                recorded.background = background
                recorded.props = props
                // 描画の記録：このノードの枠に掛けたスタイルと、文字の見た目。
                recorded.style = style
                recorded.textStyle = textStyle
            },
        )
    }
}
