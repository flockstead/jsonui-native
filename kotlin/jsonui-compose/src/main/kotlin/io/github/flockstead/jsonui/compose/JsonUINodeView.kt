package io.github.flockstead.jsonui.compose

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
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIEndReachedGate
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIImageFrame
import io.github.flockstead.jsonui.core.component.JsonUIProps
import io.github.flockstead.jsonui.core.component.JsonUIScrollSection
import io.github.flockstead.jsonui.core.component.JsonUISwipeDirection
import io.github.flockstead.jsonui.core.component.hugsCrossAxis
import io.github.flockstead.jsonui.core.component.layoutStyle
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUIAccessibility
import io.github.flockstead.jsonui.core.style.JsonUIGradient
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import io.github.flockstead.jsonui.core.style.JsonUITheme

/** 1 回の描画で全ノードが共有するもの。 */
internal class JsonUIRenderContext(
    val model: JsonUIScreenModel,
    /** この場所の範囲で `reload` を引くランナー。 */
    val runner: JsonUIActionRunner,
    /** 描画を始めた時点の `state`・`data`・`env`（`data` はこの場所から見えるもの）。`state`・`env`・画面の `data` を読むノードは [refreshing] で今の値にしてから評価する。 */
    val scope: JsonUIScope,
    val theme: JsonUITheme?,
    val report: JsonUIIssueReporter?,
    val imageProvider: JsonUIImageProvider?,
    val asyncPlaceholder: JsonUIAsyncPlaceholder?,
    /** アプリが登録したコンポーネント（仕様 13.3 節）。 */
    val components: JsonUIComponents,
    /** この場所から見えるノードの `data`（仕様 11.1 節）。 */
    val dataScope: JsonUIDataScope,
    /** 式を評価するスコープを作る（`data` の範囲ごと）。 */
    val makeScope: (JsonUIDataScope) -> JsonUIScope,
    /** その範囲で `reload` を引くランナーを作る。 */
    val makeRunner: (JsonUIDataScope) -> JsonUIActionRunner,
    /** 回転などでコンポジションを作り直している途中か（そのときはノードの data を止めない）。 */
    val changingConfigurations: () -> Boolean,
) {
    /**
     * `env`・`state`・画面の `data` を読むノードが描くときの文脈（仕様 2.2・5.4 節）: [now] なら [JsonUIScreenModel.nowRevision] を、
     * [env]・[state]・[data] が空でなければ [JsonUIScreenModel.envRevisions]・[JsonUIScreenModel.stateRevisions]・
     * [JsonUIScreenModel.dataRevisions] のその範囲の合図を読み（変わると、このノードだけ描き直す）、[scope] の `env`・`state`・`data`
     * （この場所から見えるノードの `data` を重ねたもの）を Store の今の値にしたもの。入れ替える物が無ければそのまま返す。
     */
    fun refreshing(
        now: Boolean,
        state: JsonUIStateReads,
        data: JsonUIStateReads = JsonUIStateReads.NONE,
        env: JsonUIStateReads = JsonUIStateReads.NONE,
    ): JsonUIRenderContext {
        val readsEnv = !env.isEmpty
        val readsState = !state.isEmpty
        val readsData = !data.isEmpty
        if (!now && !readsEnv && !readsState && !readsData) return this
        var values = scope.values
        if (now || readsEnv) {
            if (now) model.nowRevision
            if (readsEnv) model.envRevisions.read(env)
            val env = model.store.value(JsonPath.of(JsonUIStore.ENV_SCOPE))
            if (values[JsonUIStore.ENV_SCOPE] != env) values = values + (JsonUIStore.ENV_SCOPE to env)
        }
        if (readsState) {
            model.stateRevisions.read(state)
            val current = model.store.value(JsonPath.of(JsonUIStore.STATE_SCOPE))
            // 同じ物かだけを見る（大きな state を、描くノードごとに中まで比べない）。
            if (values[JsonUIStore.STATE_SCOPE] !== current) values = values + (JsonUIStore.STATE_SCOPE to current)
        }
        if (readsData) {
            model.dataRevisions.read(data)
            // 画面の data に、この場所から見えるノードの data を重ねる（描き始めたときと同じ作り方。仕様 11.1 節）。
            val current = makeScope(dataScope).values[JsonUIStore.DATA_SCOPE] ?: JsonValue.Null
            // 同じ物かだけを見る（大きな data を、描くノードごとに中まで比べない）。
            if (values[JsonUIStore.DATA_SCOPE] !== current) values = values + (JsonUIStore.DATA_SCOPE to current)
        }
        if (values === scope.values) return this
        val fresh = JsonUIScope(values, scope.functions, scope.maxSteps, scope.strings)
        return JsonUIRenderContext(
            model, runner, fresh, theme, report, imageProvider, asyncPlaceholder, components,
            dataScope, makeScope, makeRunner, changingConfigurations,
        )
    }

    /** [owner] のノードの `data`（名前 [names]）に入った、子孫に渡すもの。 */
    fun entering(owner: String, names: Iterable<String>): JsonUIRenderContext {
        val inner = dataScope.entering(owner, names)
        return JsonUIRenderContext(
            model, makeRunner(inner), makeScope(inner), theme, report, imageProvider, asyncPlaceholder, components,
            inner, makeScope, makeRunner, changingConfigurations,
        )
    }
}

/**
 * 親が子に渡す、主軸の伸び方（仕様 12・13 節）。`column` / `row` の中では、`spacer`・`scroll`・主軸の `fill` の子が
 * ほかの子を測った残りを等分する（[weight] は `Modifier.weight(1f)`）。それ以外（`stack`・`scroll` の中・ルート）では
 * [weight] は `null` で、`spacer` は最小の長さだけを取る。[axis] は親が並べる向き（無ければ `null`）。
 * [overflow] は、固定の大きさの子が親より大きいときに置く場所（親の `column`・`row`・`stack` の揃え。それ以外は左上）。
 */
internal data class JsonUIChildSlot(
    val weight: Modifier?,
    val axis: JsonUIAxis?,
    val overflow: Alignment = Alignment.TopStart,
    /** 親の主軸の大きさに上限が無い（外側の `scroll` の向きで、固定の大きさが無い）。 */
    val mainUnbounded: Boolean = false,
    /**
     * 親が交わる向きの長さの無い並べ方（`height` の無い `row`・`row` の直接の子で `width` の無い `column`）を
     * [JsonUIHuggingLinear] で並べている。[weight] はその並べ方の印で、交わる向きをほかの子に合わせる子（[followsCrossAxis]）は印を足す。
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
) {
    companion object {
        val NONE: JsonUIChildSlot = JsonUIChildSlot(null, null)
    }
}

/**
 * ノード 1 つを描く。`props` を評価して `JsonUIComponent`・`JsonUIStyle`・`JsonUITextStyle` に読み、Compose に写す。
 *
 * 読み方（何を報告し、何を既定値にするか）はコアが決める。ここは写すだけにする（SwiftUI の `JsonUINodeView` と同じ）。
 *
 * @param location ノードの場所（`body.children.0`）。報告とイベントの場所に使う。
 * @param locals 一時スコープ（繰り返しの `item`・`index`）。
 * @param itemKeys 囲む `list` / `grid` の項目のキー（外側から順）。同じテンプレートの項目どうしでイベントのゲートを分ける。
 * @param transitioning `visible` を外側で見た（親が `transition` の出入りを動かしている・部品を使う所で見た）ので、ここでは見ない。
 *   出入りの動きの途中なら、消える途中も描く。
 * @param enteredComponent 部品を展開したノード（[JsonUINode.componentArgs]）の中に入ったところ（[locals] は部品の `args`）。
 */
@Composable
internal fun JsonUINodeView(
    node: JsonUINode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: JsonUIRenderContext,
    slot: JsonUIChildSlot = JsonUIChildSlot.NONE,
    transitioning: Boolean = false,
    enteredComponent: Boolean = false,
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
        JsonUINodeView(node, location, componentArgs.locals(scope, report), itemKeys, outerContext, slot, transitioning = true, enteredComponent = true)
        return
    }
    val propsLocation = "$location.props"
    // 名前付きのスタイル（props.style）をテーマから重ねてから読む（仕様 15.1 節）。
    val props = node.resolvedProps(scope, propsLocation, context.theme, report)
    val component = JsonUIComponent.resolve(
        node.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(node.type, location, itemKeys),
        report = report,
    )
    // 登録の無い未知の type は何も描かず、onAppear も実行しない。登録が無いことを type の場所に報告する
    // （同じ報告は画面ごとに 1 回。仕様 13.3 節）。
    val custom = (component as? JsonUIComponent.Unknown)?.let { context.components.builder(it.type) }
    if (component is JsonUIComponent.Unknown && custom == null) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.type", "no component is registered for this type"))
        return
    }
    // スタイルの値が変わったときの動き（仕様 12 節）。動かす途中の値にしたスタイルで描く。
    // wrap の row は width が無ければ fill（仕様 13 節「折り返しの並び」）。
    val targetStyle = component.layoutStyle(JsonUIStyle.resolve(props, propsLocation, context.theme, report))
    val style = animatedStyle(targetStyle)
    // width / height の種類が変わったときの外枠の動きの覚え（animation のあるノードだけ。[jsonUISizeKindAnimation]）。
    // 種類が変わると親の並べ方ごと作り直されることがあるので、画面のモデルに場所ごとに持つ。
    val sizeMemory = if (targetStyle.animation != null) context.model.sizeMemory(JsonUIDataScope.owner(location, itemKeys)) else null
    val fire: (String) -> Unit = { event -> fireEvent(node, event, location, itemKeys, locals, context) }
    // パネルは置いた場所で何も並べず、開いている間だけ窓に重ねて描く（onAppear・data は開くたびに始める。仕様 13 節）。
    if (component is JsonUIComponent.Panel) {
        // 配置の検査には、パネルがあることだけを残す（中身は別の窓に描くので、枠は持たない）。
        LocalJsonUILayoutRecorder.current?.let { recorder ->
            DisposableEffect(recorder, location, itemKeys) {
                recorder.record(JsonUILayoutRecorder.Frame(location, itemKeys, node.type, node.id, Rect.Zero, Rect.Zero, null, null))
                onDispose { recorder.forget(location, itemKeys) }
            }
        }
        JsonUIPanelNode(node, component, style, location, propsLocation, locals, itemKeys, outerContext, context)
        return
    }
    // ノードの data: 初めて描くときに作り、出たら読む（onAppear の列より先）。子孫にはその段を足して渡す（仕様 11.1 節）。
    // 自分の props・イベント・async の source は外側の範囲のまま。
    val inner = if (node.data.isEmpty()) {
        outerContext
    } else {
        val owner = JsonUIDataScope.owner(location, itemKeys)
        val model = context.model
        model.prepareNodeData(owner, node.data, context.dataScope, locals, "$location.data")
        val changing = context.changingConfigurations
        DisposableEffect(model, owner) {
            model.startNodeData(owner)
            onDispose { if (changing()) model.pauseNodeData(owner) else model.stopNodeData(owner) }
        }
        outerContext.entering(owner, node.data.keys)
    }
    // このノードが子の visible・sticky を評価するときの文脈（state を差し替えたもの。data があれば entering が Store の今の値で作る）。
    val innerFresh = if (node.data.isEmpty()) context else inner
    // 出たとき・消えたときに 1 回（回転などの作り直しでは走らない。仕様 1.1 節）。書いたノードだけ。
    JsonUIAppearanceEvents(node, location, itemKeys, context, fire)
    // 締め切りに達したら onExpire を 1 回だけ実行する（仕様 1.1 節）。
    JsonUIExpiryWatch(node, location, itemKeys, scope, context, fire)
    // column / row の中で、ほかの子を測った残りを分け合うか（SwiftUI の stretches と同じ判定）。
    val stretches = component.stretches(style, slot) { component.emptySlotFills(node, slot, innerFresh.scope, locals, context.theme) }
    // レイアウトのテストが外枠を測る（記録先があるときだけ。一番外に置き、padding・背景を含む大きさを測る）。
    val recorder = LocalJsonUIFrameRecorder.current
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
    val accessibility = JsonUIAccessibility.resolve(props, propsLocation, report).applied(node.type)
    // button 以外でも、text・image・icon・column・row・stack に onTap・onLongPress があれば、枠全体（padding・背景を含む）を
    // 押せるようにする（仕様 13 節）。長押しは OS の標準の長さで、振動を返す（combinedClickable の既定）。長押しでは onTap を走らせない。
    // menu のある button・icon は、押すとメニューが開く（onTap・onLongPress は走らない。仕様 13 節）。
    val menu = node.menu.takeIf { component is JsonUIComponent.Button || component is JsonUIComponent.Icon }.orEmpty()
    val hasTap = menu.isEmpty() && node.events["onTap"]?.isEmpty == false
    val longPress: (() -> Unit)? =
        if (menu.isEmpty() && (component.tapsByFrame || component is JsonUIComponent.Button) && node.events["onLongPress"]?.isEmpty == false) {
            { fire("onLongPress") }
        } else {
            null
        }
    // メニューが開いているか（押す操作・読み上げの「押す」で開く）。押せなくなったら閉じた状態に戻す（picker と同じ）。
    val menuDisabled = (component as? JsonUIComponent.Button)?.disabled == true
    val menuOpen = if (menu.isNotEmpty()) remember(menuDisabled) { mutableStateOf(false) } else null
    // 押したときの波紋は、押す範囲（外）とは別に、角丸で切り抜いた内側に描く（[jsonUIStyle] の press。#1526）。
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
    val scrollProbe = Modifier.jsonUIScrollChildProbe(LocalJsonUIScrollChildProbe.current, node)
    // 安全領域を無視するノードは、重ねて描いたバー・状態バーの下まで広げる（仕様 12 節。押せる範囲などより外に掛ける）。
    // 書いたノードだけが読む（値が変わっても、ほかのノードを作り直さない）。
    val safeArea = if (style.ignoresSafeArea != null) LocalJsonUISafeArea.current else JsonUISafeArea()
    // 払える行のルートなら、読み上げの操作（払う代わりに選ぶボタン）を載せる（仕様 14.1 節）。
    val swipeSemantics = LocalJsonUISwipeSemantics.current?.takeIf { it.location == location }?.modifier ?: Modifier
    // 交わる向きの長さの無い並べ方の中で、交わる向きをほかの子に合わせる（並べ方を広げない。仕様 13 節）。主軸が固定なら、その長さを渡す。
    val maxLength = maxLength()
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    val appear = jsonUIAppear(node.appear, JsonUIDataScope.owner(location, itemKeys), context.model)
    // 主軸の伸び方・交わる向きの合わせ方は並べ方の側の印なので外に置き、その内側をこのノードの飾りにする。
    // 枠の大きさを決めるスタイルの無い async は自分の枠を持たないので、飾りと見た目だけを中身に渡す（[JsonUIChildSlot.around]）。
    val decoration = swipeSemantics
        .jsonUIIgnoresSafeArea(style.ignoresSafeArea, safeArea)
        .jsonUIOverflow(style, maxLength, slot.overflow, animatesSize = sizeMemory != null).then(probe).then(scrollProbe)
        // scroll の子なら scrollEffect を掛ける（仕様 13.9 節。測る枠より内側）。
        .jsonUIScrollEffect(LocalJsonUIScrollEffectSlot.current, node)
        // 初めて見える範囲に入ったときの動き（仕様 1.1 節「出現の動き」。測る枠より内側）。
        .then(appear)
        // 描く位置のずらし（仕様 12 節）。押す操作・読み上げより外で一緒に動かし、出現の動き・枠を測る目印より内に掛ける
        // （Swift と同じ順）。Modifier.offset は右から左の画面で x の符号を返すので、x の正は書き終わり側になる。
        .then(style.offset?.let { Modifier.offset(it.x.dp, it.y.dp) } ?: Modifier)
        .jsonUIAccessibility(
            accessibility,
            component,
            longPress,
            framePressable = component.tapsByFrame && (hasTap || longPress != null || menuOpen != null),
            frameTaps = component.tapsByFrame && (hasTap || menuOpen != null),
        ) { if (menuOpen != null) menuOpen.value = true else fire("onTap") }
        .then(blocks)
        .then(tap)
    val outer = (slot.weight?.takeIf { stretches } ?: Modifier).then(follow).then(slot.around).then(decoration)
    // 部品の中身に渡す並べ方。async の飾りは outer に入れたので、中身には渡さない（2 度掛けない）。list・grid・pager の empty も
    // outer から作った modifier で包むので、このノードと async の飾りが残る（[EmptySlot]。#525・#560）。
    val passedSlot = slot.copy(around = Modifier)
    // text・button は、広い枠の中で文字のかたまりを textAlign の向きに寄せる（仕様 12 節）。報告は textStyle の側で出す。
    val textFrame = when (component) {
        is JsonUIComponent.Text, is JsonUIComponent.Button ->
            JsonUITextStyle.resolve(props, propsLocation, context.theme, null).textAlign.frameAlignment
        else -> null
    }
    // すりガラスの塗りは明るい・暗いの表示で変える（Android は後ろをぼかせないため。仕様 8 節）。
    val dark = style.material != null && isSystemInDarkTheme()
    // list・grid の padding はスクロールの内側に付ける（JsonUICollectionView の側で掛ける。仕様 14.1 節）。
    val framed = if (component is JsonUIComponent.List || component is JsonUIComponent.Grid) style.copy(padding = null) else style
    // 上のバーを隠した画面のルートは、背景を状態バーの帯まで広げる（仕様 1.4 節。ignoresSafeArea: top なら枠ごと広がっている）。
    // 枠で切る・層に描くルート（角丸・blur・opacity）は広げない（両 OS とも帯を塗らない）。
    val band = if (location == "body" && style.extendsToStatusBar) LocalJsonUIRootBackgroundBand.current else 0.dp
    // 塗りだけを安全領域の外まで広げる（仕様 12 節の backgroundIgnoresSafeArea）。書いたノードだけが安全領域を読む。
    // 行き先のスタイルで決める（opacity を動かしている間に塗りが縮まないように。iOS と同じ）。
    val fillEdges = targetStyle.extendedBackgroundEdges
    val fillArea = if (fillEdges != null) LocalJsonUISafeArea.current else JsonUISafeArea()
    val fill = JsonUIFillExtension.of(fillEdges, fillArea, band)
    val press = JsonUIPressIndication(pressSource, pressIndication)
    val modifier = outer.jsonUIStyle(
        framed,
        maxLength(),
        textFrame ?: component.contentAlignment,
        dark = dark,
        fill = fill,
        press = press.takeIf { framePress },
        sizeMemory = sizeMemory,
    )
    val textStyle: @Composable () -> TextStyle = {
        JsonUITextStyle.resolve(props, propsLocation, context.theme, report)
            .compose(defaultTextColor(), LocalLayoutDirection.current, LocalJsonUISettings.current.fonts)
    }
    val maxLines: () -> Int = { JsonUITextStyle.resolve(props, propsLocation, context.theme, null).maxLines ?: Int.MAX_VALUE }
    val textGradient: () -> JsonUIGradient? = { JsonUITextStyle.resolve(props, propsLocation, context.theme, null).colorGradient }
    // maxLines に入りきらない文字を縮める（仕様 12 節の minimumScaleFactor）。
    val textAutoSize: @Composable () -> TextAutoSize? = {
        val resolved = JsonUITextStyle.resolve(props, propsLocation, context.theme, null)
        if (resolved.minimumScaleFactor == null || resolved.maxLines == null) null else resolved.autoSize(textStyle())
    }
    if (menuOpen != null) {
        JsonUIMenuAnchor(menu, scope, "$location.menu", report, !menuDisabled, menuOpen, outer, { fireMenu(node, it, location, itemKeys, locals, context) }) {
            when (component) {
                is JsonUIComponent.Button -> JsonUIBasicText(
                    component.title,
                    Modifier.jsonUIStyle(style, maxLength(), textFrame ?: Alignment.TopStart, if (menuDisabled) DISABLED_ALPHA else 1f, dark),
                    style = textStyle(),
                    gradient = textGradient(),
                    overflow = TextOverflow.Ellipsis,
                    maxLines = maxLines(),
                    autoSize = textAutoSize(),
                )
                is JsonUIComponent.Icon -> JsonUIIconView(
                    component,
                    component.color?.compose ?: defaultTextColor(),
                    Modifier.jsonUIStyle(framed, maxLength(), component.contentAlignment, dark = dark),
                    propsLocation,
                    report,
                )
                else -> Unit
            }
        }
        return
    }
    when (component) {
        is JsonUIComponent.Text -> if (component.spans != null) {
            val onLink = node.events["onLink"]?.takeIf { !it.isEmpty }?.let {
                { link: JsonValue -> fireEvent(node, "onLink", location, itemKeys, locals + ("link" to link), context) }
            }
            JsonUISpanText(
                component.spans.orEmpty(),
                component.linkColor,
                JsonUITextStyle.resolve(props, propsLocation, context.theme, report),
                defaultTextColor(),
                modifier,
                maxLines(),
                onLink,
            )
        } else {
            JsonUIBasicText(
                component.text,
                modifier,
                style = textStyle(),
                gradient = textGradient(),
                overflow = TextOverflow.Ellipsis,
                maxLines = maxLines(),
                autoSize = textAutoSize(),
            )
        }
        is JsonUIComponent.Markdown -> JsonUIMarkdownView(
            component,
            JsonUITextStyle.resolve(props, propsLocation, context.theme, report),
            defaultTextColor(),
            modifier,
            node.events["onLink"]?.takeIf { !it.isEmpty }?.let {
                { link: JsonValue -> fireEvent(node, "onLink", location, itemKeys, locals + ("link" to link), context) }
            },
        )
        // 枠は JSON だけで決める（決まらない向きは 0。アプリの画像ローダーの大きさでは広げない。仕様 13 節）。
        is JsonUIComponent.Image -> JsonUIMediaFrame(JsonUIImageFrame.resolve(style, propsLocation, report), modifier) {
            val provider = context.imageProvider
            when {
                // zoomable なら、その場でピンチ・ダブルタップで拡大する（拡大した絵は枠で切る。仕様 13 節）。
                provider != null && component.zoomable -> Box(Modifier.fillMaxSize().jsonUIZoomable(true, component.url)) { provider(component) }
                provider != null -> provider(component)
                else -> JsonUIImagePlaceholder(component)
            }
        }
        // 枠は image と同じく JSON だけで決める（仕様 13 節）。
        is JsonUIComponent.Video -> JsonUIMediaFrame(JsonUIImageFrame.resolve(style, propsLocation, report), modifier) {
            JsonUIVideoView(
                component,
                JsonUIDataScope.owner(location, itemKeys),
                "$propsLocation.url",
                context.imageProvider,
                LocalJsonUISettings.current.videoProvider,
                context.model.videos,
                report,
            )
        }
        // 枠は image と同じく JSON だけで決める。ピンを押したら、そのピンの item・index で onPinTap（仕様 13 節「地図」）。
        is JsonUIComponent.Map -> JsonUIMediaFrame(JsonUIImageFrame.resolve(style, propsLocation, report), modifier) {
            JsonUIMapView(component, LocalJsonUISettings.current.mapProvider) { pin ->
                fireEvent(node, "onPinTap", location, itemKeys, locals + JsonUIComponent.Map.locals(pin), context)
            }
        }
        is JsonUIComponent.Icon -> JsonUIIconView(
            component,
            component.color?.compose ?: defaultTextColor(),
            modifier,
            propsLocation,
            report,
        )
        // 押せる範囲は枠全体（padding・背景を含む）。押せないときは全体を薄くする（仕様 13 節）。
        is JsonUIComponent.Button -> JsonUIBasicText(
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
                .jsonUIStyle(style, maxLength(), textFrame ?: Alignment.TopStart, if (component.disabled) DISABLED_ALPHA else 1f, dark, press = press),
            style = textStyle(),
            gradient = textGradient(),
            overflow = TextOverflow.Ellipsis,
            maxLines = maxLines(),
            autoSize = textAutoSize(),
        )
        // 外側の scroll がスクロールさせている向きに固定の大きさが無ければ、その向きの大きさに上限が無い。子の scroll は
        // そのとき残りを分け合わない（Compose は上限の無い向きでは weight の子に 0 を渡す。SwiftUI は中身の大きさになる）。
        is JsonUIComponent.Column -> UnboundedAxes(style.height is JsonUISize.Fixed, JsonUIAxis.VERTICAL) { unbounded ->
            // row の直接の子で width の無い column に、幅をほかの子に合わせる子がありうれば、その子で幅を広げない並べ方にする
            // （仕様 13 節。#492。横の scroll・marquee の子は除く）。
            if (slot.inRow && style.width == null && style.aspectRatio == null &&
                node.mayHaveCrossFollowers(JsonUIAxis.VERTICAL, context.theme)
            ) {
                JsonUIHuggingLinear(modifier, JsonUIAxis.VERTICAL, component.spacing.dp, horizontalAlignment = component.alignment.horizontal) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        JsonUIChildSlot(Modifier.huggingWeight(), JsonUIAxis.VERTICAL, component.contentAlignment, unbounded, hugsCross = true),
                    )
                }
            } else {
                Column(
                    modifier,
                    verticalArrangement = spacing(component.spacing),
                    horizontalAlignment = component.alignment.horizontal,
                ) {
                    Children(node, location, locals, itemKeys, inner, JsonUIChildSlot(Modifier.weight(1f), JsonUIAxis.VERTICAL, component.contentAlignment, unbounded))
                }
            }
        }
        // 折り返しの並び（仕様 13 節）。子は重ねる並べ方と同じに測り（fill は行の幅いっぱい）、spacer は描かない。
        is JsonUIComponent.Row if component.wrap ->
            JsonUIWrapLayout(modifier, component.spacing.dp, component.lineSpacing.dp, component.alignment) {
                val slotForWrap = JsonUIChildSlot(null, null)
                node.children.indices.filter { node.children[it].type != "spacer" }.forEach { index ->
                    key(index) { Child(node, index, location, locals, itemKeys, inner, slotForWrap) }
                }
            }
        is JsonUIComponent.Row -> UnboundedAxes(style.width is JsonUISize.Fixed, JsonUIAxis.HORIZONTAL) { unbounded ->
            // height の無い row に高さをほかの子に合わせる子がありうれば、その子で row を伸ばさない並べ方にする（仕様 13 節。#489・#492）。
            if (style.height == null && style.aspectRatio == null && node.mayHaveCrossFollowers(JsonUIAxis.HORIZONTAL, context.theme)) {
                JsonUIHuggingLinear(modifier, JsonUIAxis.HORIZONTAL, component.spacing.dp, verticalAlignment = component.alignment.vertical) {
                    Children(
                        node, location, locals, itemKeys, inner,
                        JsonUIChildSlot(
                            Modifier.huggingWeight(), JsonUIAxis.HORIZONTAL, component.contentAlignment, unbounded, hugsCross = true, inRow = true,
                        ),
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
                        JsonUIChildSlot(Modifier.weight(1f), JsonUIAxis.HORIZONTAL, component.contentAlignment, unbounded, inRow = true),
                    )
                }
            }
        }
        is JsonUIComponent.Stack -> Box(modifier, contentAlignment = component.alignment.alignment) {
            Children(node, location, locals, itemKeys, inner, JsonUIChildSlot(null, null, component.alignment.alignment))
        }
        is JsonUIComponent.Spacer -> {
            val min = component.minLength.dp
            Spacer(
                when (slot.axis) {
                    JsonUIAxis.VERTICAL -> modifier.heightIn(min = min)
                    JsonUIAxis.HORIZONTAL -> modifier.widthIn(min = min)
                    null -> modifier.size(min)
                },
            )
        }
        is JsonUIComponent.Scroll -> {
            // 貼り付く子（sticky）は、自分でスクロールする縦の scroll だけで読む（仕様 1.1 節）。評価は JsonUIScrollView がそのときだけする。
            val sections = {
                JsonUIScrollSection.sections(node.children, if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals), innerFresh.report)
            }
            // scrollTo の key が指した子が出ているか（出ていなければ動かさない。SwiftUI と同じ）。
            val shown = { index: Int ->
                val childScope = if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals)
                node.children.getOrNull(index)?.let { it.visible?.evaluate(childScope, innerFresh.report)?.isTruthy ?: true } ?: false
            }
            // 親の並びと向きの違う scroll で、その向きの大きさ（row なら width）が無ければ、中身の大きさを取る（コアの hugsCrossAxis）。
            val hugsCross = slot.axis?.let { component.hugsCrossAxis(style, it) } ?: false
            JsonUIScrollView(
                node, component, passedSlot, modifier, refreshAction(node, component.axis, location, itemKeys, locals, context), sections, shown,
                JsonUIScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report), hugsCross,
            ) { index, childSlot -> Child(node, index, location, locals, itemKeys, inner, childSlot) }
        }
        is JsonUIComponent.Divider -> Box(
            // 横の線。row の中では、ほかの子を測った残りの幅を取る（SwiftUI の frame(maxWidth: .infinity) と同じ）。
            modifier
                .fillMaxWidth()
                .height(component.thickness.dp)
                .background(component.color?.compose ?: DEFAULT_DIVIDER_COLOR),
        )
        is JsonUIComponent.Progress -> JsonUIProgressView(component, modifier)
        is JsonUIComponent.Skeleton -> JsonUISkeletonView(
            component,
            sizedHeight = style.height != null || style.aspectRatio != null,
            sized = style.width != null || style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is JsonUIComponent.QRCode -> JsonUIQRCodeView(
            component,
            sized = style.width != null || style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is JsonUIComponent.Barcode -> JsonUIBarcodeView(
            component,
            sizedWidth = style.width != null || style.aspectRatio != null,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        is JsonUIComponent.Table -> TableNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle(), modifier)
        is JsonUIComponent.Chart -> JsonUIChartView(
            component,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        // aspectRatio もどちらの向きの大きさも決める（barcode・SwiftUI と同じ）。
        is JsonUIComponent.Confetti -> JsonUIConfettiView(
            component,
            sizedWidth = style.width != null || style.aspectRatio != null,
            sizedHeight = style.height != null || style.aspectRatio != null,
            modifier = modifier,
        )
        // 中身は横に上限なしで測る（`scroll` の横の中と同じ。同じ向きの scroll はスクロールさせずに並べる。SwiftUI と同じ）。
        is JsonUIComponent.Marquee -> JsonUIMarqueeView(component, modifier) {
            CompositionLocalProvider(
                LocalJsonUIUnboundedAxes provides LocalJsonUIUnboundedAxes.current + JsonUIAxis.HORIZONTAL,
                LocalJsonUIScrollingAxes provides LocalJsonUIScrollingAxes.current + JsonUIAxis.HORIZONTAL,
            ) {
                Children(node, location, locals, itemKeys, inner, JsonUIChildSlot(null, JsonUIAxis.HORIZONTAL))
            }
        }
        is JsonUIComponent.TextField -> TextFieldNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier, fire)
        is JsonUIComponent.Toggle -> ToggleNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is JsonUIComponent.DatePicker -> DatePickerNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is JsonUIComponent.Calendar -> CalendarNode(component, node, location, propsLocation, itemKeys, locals, context, modifier)
        is JsonUIComponent.Slider -> SliderNode(component, location, propsLocation, locals, context, modifier, fire)
        is JsonUIComponent.Picker -> PickerNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier)
        is JsonUIComponent.List -> JsonUICollectionView(
            node, location, locals, itemKeys, inner, component.entries,
            JsonUICollectionLayout.List(component.axis, component.spacing, component.anchor), style, slot, modifier,
            refreshAction(node, component.axis, location, itemKeys, locals, context),
            endReachedAction(node, props, propsLocation, location, itemKeys, locals, context),
            endReachedAction(node, props, propsLocation, location, itemKeys, locals, context, JsonUIEndReachedGate.Edge.START),
            component.sections,
            JsonUIScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report),
        )
        is JsonUIComponent.Grid -> JsonUICollectionView(
            node, location, locals, itemKeys, inner, component.entries,
            JsonUICollectionLayout.Grid(component.columns, component.spacing), style, slot, modifier,
            refreshAction(node, JsonUIAxis.VERTICAL, location, itemKeys, locals, context),
            endReachedAction(node, props, propsLocation, location, itemKeys, locals, context),
            endReachedAction(node, props, propsLocation, location, itemKeys, locals, context, JsonUIEndReachedGate.Edge.START),
            scrollState = JsonUIScrollStateSink.make(component.scrollState, context.model.store, propsLocation, report),
        )
        is JsonUIComponent.Pager -> JsonUIPagerView(
            node, location, locals, itemKeys, inner, component, propsLocation, style, slot, modifier,
            commit = { write(node, JsonValue.Number(it.toDouble()), component.bind, location, propsLocation, itemKeys, locals, context) },
        )
        is JsonUIComponent.SwipeCards -> JsonUISwipeCardsView(
            node, location, locals, itemKeys, inner, component, propsLocation, passedSlot, modifier,
            commit = { direction, entry ->
                val event = if (direction == JsonUISwipeDirection.LEFT) "onSwipeLeft" else "onSwipeRight"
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
        // 上で JsonUIPanelNode が描いている。
        is JsonUIComponent.Panel -> Unit
        JsonUIComponent.Async -> JsonUIAsyncView(
            node, location, locals, itemKeys, inner, context.dataScope, style, slot, modifier,
            // 枠の大きさを決めるスタイルの無い async は、背景・枠線などの見た目も中身の外枠に描く（仕様 14.2 節、#573）。
            // スタイルが無ければ jsonUIStyle は何も足さない。
            slot.around.then(decoration).let { if (style.ownsFrame) it else it.jsonUIStyle(framed, maxLength(), component.contentAlignment, dark = dark, fill = fill) },
        )
        // 登録の無いものは上で外している。登録したものは、中身をアプリが描き、スタイルは外側で掛ける（仕様 13.3 節）。
        is JsonUIComponent.Unknown -> if (custom != null) {
            val customNode = JsonUICustomNode(
                type = component.type,
                id = node.id,
                props = JsonUIProps(props, propsLocation, context.theme, report),
                node = node,
                location = location,
                locals = locals,
                itemKeys = itemKeys,
                context = inner,
                fireEvent = fire,
            )
            Box(modifier) { custom(customNode) }
        }
    }
}

/** 子を順に描く。 */
@Composable
internal fun Children(
    node: JsonUINode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: JsonUIRenderContext,
    slot: JsonUIChildSlot,
) {
    node.children.indices.forEach { index ->
        key(index) { Child(node, index, location, locals, itemKeys, context, slot) }
    }
}

/** [node] の [index] 番目の子を描く（`transition` があれば出入りを動かす）。 */
@Composable
private fun Child(
    node: JsonUINode,
    index: Int,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: JsonUIRenderContext,
    slot: JsonUIChildSlot,
) {
    // 添字は children の中のもの（Children と JsonUIScrollSection が children から作る）。念のため外れたら描かない。
    val child = node.children.getOrNull(index) ?: return
    val transition = child.transition
    // panel は置いた場所に何も並べないので、出入りの動き（AnimatedVisibility の枠）で包まない（包むと並びの間隔を 1 つ取る。仕様 13 節）。
    if (transition == null || child.type == "panel") {
        JsonUINodeView(child, "$location.children.$index", locals, itemKeys, context, slot)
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
        val layout = transitionLayout(child, "$location.children.$index", scope, fresh, locals, itemKeys, slot, maxLength())
        // 残りを分け合う子は、出ている間と出入りの動きの間だけ分け合う（消えたら場所を取らない。動きの間も場所を取るのは iOS と同じ）。
        // 分け合う長さは枠が決めるので、場所を広げる・縮める動きは付けず、中身は枠いっぱいに描く。
        val shown = state.currentState || state.targetState
        val weight = if (layout.stretches && shown) slot.weight ?: Modifier else Modifier
        val axis = if (layout.stretches) null else slot.axis
        AnimatedVisibility(
            visibleState = state,
            modifier = weight.then(layout.follow),
            enter = transition.enter(axis, rightToLeft),
            exit = transition.exit(axis, rightToLeft),
        ) {
            val fills = when {
                !layout.stretches -> null
                slot.axis == JsonUIAxis.VERTICAL -> Modifier.fillMaxHeight()
                else -> Modifier.fillMaxWidth()
            }
            JsonUINodeView(
                child, "$location.children.$index", locals, itemKeys, context,
                JsonUIChildSlot(fills, slot.axis, slot.overflow, slot.mainUnbounded, hugsCross = slot.hugsCross, inRow = slot.inRow),
                transitioning = true,
            )
        }
    }
}

/** `transition` の子を包む出入りの枠に付ける、並べ方の側の印。 */
private class TransitionLayout(val stretches: Boolean, val follow: Modifier)

/**
 * `transition` の子 [child] が、並べ方の中で残りを分け合うか（`stretches`。仕様 13 節）と、交わる向きの長さの無い並べ方
 * （[slot] の `hugsCross`）の中で交わる向きをほかの子に合わせるならその印（`follow`）を返す。子は出入りの枠（`AnimatedVisibility`）の
 * 中で描くので、子が自分に付ける印は並べ方に届かない。そこで同じ判定をここでも行う（部品を使う子は、使う側のスコープで評価した args の
 * 中で props を読む。JsonUINodeView と同じ）。報告は子が自分を描くときに出すので、ここでは出さない（項目の表は同じ場所の使い回しを引く）。
 * 分け合わないときの主軸は固定の長さ（[maxLength] で抑える）か、中身の長さ。
 */
private fun transitionLayout(
    child: JsonUINode,
    location: String,
    scope: JsonUIScope,
    context: JsonUIRenderContext,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    slot: JsonUIChildSlot,
    maxLength: Dp,
): TransitionLayout {
    if (slot.axis == null) return TransitionLayout(stretches = false, follow = Modifier)
    val componentArgs = child.componentArgs
    val inner = if (componentArgs == null) scope else context.scope.adding(componentArgs.locals(scope, null))
    val propsLocation = "$location.props"
    val props = child.resolvedProps(inner, propsLocation, context.theme, null)
    val component = JsonUIComponent.resolve(
        child.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(child.type, location, itemKeys),
        report = null,
    )
    val style = JsonUIStyle.resolve(props, propsLocation, context.theme, null)
    val innerBase = if (componentArgs == null) context.scope else inner
    val stretches = component.stretches(style, slot) { component.emptySlotFills(child, slot, innerBase, if (componentArgs == null) locals else emptyMap(), context.theme) }
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    return TransitionLayout(stretches, follow)
}

/** 主軸（[axis] が横なら幅、縦なら高さ）の固定の長さ。無い・`fill` なら `null`。 */
private fun JsonUIStyle.fixedMain(axis: JsonUIAxis?): Dp? =
    ((if (axis == JsonUIAxis.VERTICAL) height else width) as? JsonUISize.Fixed)?.value?.dp

/** 指定なしの文字の色。暗いモードでは白、それ以外は黒（SwiftUI の `primary` と同じ。仕様 13 節）。 */
@Composable
private fun defaultTextColor(): Color = if (isSystemInDarkTheme()) Color.White else Color.Black

/**
 * `imageProvider` が無いときの `image`。画像は取得せず、`alt` を読み上げのラベルにした空の枠を描く（大きさは囲む側が決める）。
 */
private const val DISABLED_ALPHA = 0.4f

/**
 * 配置の検査の記録係（[JsonUILayoutRecording]）があれば、このノードの外枠と見えている所、枠に掛けたスタイル [style] と文字の見た目を
 * 残す。無ければ何もしない。
 */
@Composable
private fun layoutProbe(
    node: JsonUINode,
    location: String,
    itemKeys: List<String>,
    props: Map<String, JsonValue>,
    propsLocation: String,
    context: JsonUIRenderContext,
    style: JsonUIStyle,
): Modifier {
    val recorder = LocalJsonUILayoutRecorder.current ?: return Modifier
    val textStyle = JsonUITextStyle.resolve(props, propsLocation, context.theme, null)
    val maxLines = textStyle.maxLines
    val background = JsonUIStyle.resolve(props, propsLocation, context.theme, null).background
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
            JsonUILayoutRecorder.Frame(location, itemKeys, node.type, node.id, frame, it.boundsInRoot(), maxLines, text).also { recorded ->
                recorded.background = background
                recorded.props = props
                // 描画の記録（#1107）：このノードの枠に掛けたスタイルと、文字の見た目。
                recorded.style = style
                recorded.textStyle = textStyle
            },
        )
    }
}
