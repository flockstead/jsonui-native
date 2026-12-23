#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 並びを持つノード（`column`・`row`・`stack`・`scroll`）の、`transition` を持つ子の `visible` が変わったときに、
/// 出入りする子と周りの子を動かす（仕様 1.1 節）。そういう子が無ければ何もしない。動きは `transition` を持つ最初の子のもの。
struct TransitionAnimation: ViewModifier {
    let node: JsonUINode
    let scope: JsonUIScope

    func body(content: Content) -> some View {
        if let animation = node.firstChildTransitionAnimation {
            content.animation(animation, value: node.transitioningVisibilities(in: scope))
        } else {
            content
        }
    }
}

/// `transition` を持つ子の出入りを、その子の動きで動かす。無ければ何もしない。
private struct ChildTransitionAnimation: ViewModifier {
    let child: JsonUINode
    let scope: JsonUIScope

    func body(content: Content) -> some View {
        if let transition = child.transition {
            content.animation(transition.animation.swiftUI, value: child.visible?.evaluate(in: scope, report: nil).isTruthy ?? true)
        } else {
            content
        }
    }
}

/// 1 回の描画でノードが共有するもの。`data` を持つノードの子孫には、その段を足したもの（`entering`）を渡す。
struct JsonUIRenderContext {
    let model: JsonUIScreenModel
    /// この場所の範囲で `reload` を引くランナー。
    var runner: JsonUIActionRunner
    /// 描画を始めた時点の `state`・`data`・`env`（`data` はこの場所から見えるもの）。
    var scope: JsonUIScope
    let theme: JsonUITheme?
    let report: JsonUIIssueReporter?
    let imageProvider: JsonUIImageProvider?
    let asyncPlaceholder: JsonUIAsyncPlaceholder?
    /// アプリが登録したコンポーネント（仕様 13.3 節）。
    let components: JsonUIComponents
    /// この場所から見えるノードの `data`（仕様 11.1 節）。
    var dataScope: JsonUIDataScope
    /// 式を評価するスコープを作る（`data` の範囲ごと）。
    let makeScope: @MainActor (JsonUIDataScope) -> JsonUIScope
    /// その範囲で `reload` を引くランナーを作る。
    let makeRunner: @MainActor (JsonUIDataScope) -> JsonUIActionRunner
    /// 画面ごと描き直した回の番号（`JsonUIView` が描くたびに進める）。同じ番号の文脈を受け取った子は、親だけが描き直しても
    /// 描き直さない（`JsonUINodeView` の `==`。`state`・`env.now`・画面の `data` を読む子は自分の合図で描き直す。仕様 2.2 節）。
    var generation = 0

    /// `owner` のノードの `data`（名前 `names`）に入った、子孫に渡すもの。
    @MainActor
    func entering(owner: String, names: some Sequence<String>) -> JsonUIRenderContext {
        var copy = self
        copy.dataScope = dataScope.entering(owner: owner, names: names)
        copy.scope = makeScope(copy.dataScope)
        copy.runner = makeRunner(copy.dataScope)
        return copy
    }
}

extension JsonUINodeView: @preconcurrency Equatable {
    /// 同じ画面（モデル）の同じ回（`generation`）の文脈で、同じ場所・同じ一時スコープのノードなら同じとみなす（SwiftUI が子の
    /// body を評価し直さない）。ノードは画面の中の場所で決まる（同じモデルのドキュメントは変わらない）ので、木を中まで比べない。
    /// 一時スコープ（`item`・部品の `args`）はコードポイントの並びで比べる（`==` は NFC と NFD を同じとみなす）。
    static func == (a: JsonUINodeView, b: JsonUINodeView) -> Bool {
        a.context.model === b.context.model && a.context.generation == b.context.generation
            && a.location.unicodeScalars.elementsEqual(b.location.unicodeScalars) && a.itemKeys == b.itemKeys
            && a.parentAxis == b.parentAxis && a.parentHugsCross == b.parentHugsCross && a.parentIsRow == b.parentIsRow
            && a.enteredComponent == b.enteredComponent && a.liveRefreshed == b.liveRefreshed
            && a.refreshEnv == b.refreshEnv && a.refreshState == b.refreshState && a.refreshData == b.refreshData && a.refreshTick == b.refreshTick
            && JsonValue.object(a.locals).strictlyEquals(.object(b.locals))
    }
}

/// ノード 1 つを描く。`props` を評価して `JsonUIComponent`・`JsonUIStyle`・`JsonUITextStyle` に読み、SwiftUI に写す。
///
/// 読み方（何を報告し、何を既定値にするか）はコアが決める。ここは写すだけにする。
struct JsonUINodeView: View {
    let node: JsonUINode
    /// ノードの場所（`body.children.0`）。報告とイベントの場所に使う。
    let location: String
    /// 一時スコープ（繰り返しの `item`・`index`）。
    let locals: [String: JsonValue]
    /// 囲む `list` / `grid` の項目のキー（外側から順）。同じテンプレートの項目どうしでイベントのゲートを分けるのに使う。
    let itemKeys: [String]
    var context: JsonUIRenderContext
    /// 親が子を並べる向き（`column` は縦、`row` は横、`scroll` はその向き）。`stack` の中とルートでは nil。
    /// `spacer` は `column` / `row` の中で残りを埋める。`scroll` の中では主軸の提案が無いので `minLength` になる。
    /// nil（`stack` の中・ルート）では `minLength` の大きさだけを取る（仕様 13 節）。
    var parentAxis: JsonUIAxis? = nil
    /// 親（`parentAxis` の向きに並べる `column` / `row`）の交わる向きの長さが決まっていないか（`height` の無い `row`、
    /// `row` の直接の子で `width` の無い `column`）。真なら、交わる向きをほかの子に合わせる子になりうる（仕様 13 節）。
    var parentHugsCross = false
    /// 親が `row` か（横の `scroll`・`marquee` では偽）。`row` の直接の子で `width` の無い `column` だけが、幅をほかの子に合わせる子で
    /// 広がらない並べ方になる（仕様 13 節「縦横を入れ替えた形」）。
    var parentIsRow = false
    /// 部品を展開したノード（``JsonUINode/componentArgs``）の中に入ったところか。入ったら `visible` と出入りの動きは外側で済んでいる。
    var enteredComponent = false
    /// `env`・`state`・画面の `data` を読むノードを、それが変わったときに自分だけ描き直す包み（`JsonUILiveRefresh`）の中か。
    var liveRefreshed = false
    /// 式を評価するとき、`env`・`state` を Store の今の値にするか（`JsonUILiveRefresh` が決める）。子に渡す `context` は
    /// 受け取ったままにする（親だけが描き直したときに、子を描き直さないため。仕様 2.2 節）。
    var refreshEnv = false
    var refreshState = false
    /// 式を評価するとき、`data` を Store の今の値にするか（`JsonUILiveRefresh` が決める）。
    var refreshData = false
    /// 包みが購読する合図の進み（`JsonUILiveRefresh` が入れる。進むと `==` が違うとみなし、描き直す）。
    var refreshTick = 0
    /// 外側の `scroll` がスクロールさせている向き。同じ向きの `scroll` はスクロールさせずに並べる（仕様 13 節）。
    @Environment(\.jsonUIScrollingAxes) var scrollingAxes
    /// 外側の `scroll` が並べていて、大きさに上限の無い向き（間の固定の大きさのノードで外れる）。同じ向きの `scroll`・`list`・`grid` は
    /// 自分ではスクロールしない（``unscrolledAxes(_:)``）。
    @Environment(\.jsonUIUnboundedAxes) var unboundedAxes
    /// 祖先に長押し（`onLongPress`）を持つノードがあるか。
    @Environment(\.jsonUIInsideLongPress) var insideLongPress
    /// 祖先が子孫の読み上げをまとめる・役割を足すか（``JsonUIAccessibilityContainer``）。
    @Environment(\.jsonUIAccessibilityGrouped) var accessibilityGrouped

    var body: some View {
        // env（env.now を含む）・state・画面の data を読むノードは、それが変わったときに自分だけ描き直す（画面全体は描き直さない。仕様 2.2・5.4 節。
        // Kotlin と同じ）。
        let model = context.model
        let readsNow = model.document.readsNow && node.readsNow
        let readsEnv = !node.envReads.isEmpty
        let readsState = !node.stateReads.isEmpty
        let readsData = !node.dataReads.isEmpty
        if !liveRefreshed && (readsNow || readsEnv || readsState || readsData) {
            JsonUILiveRefresh(
                now: readsNow ? model.nowTicker : model.idleTicker,
                env: readsEnv ? model.envTickers.ticker(for: node.envReads) : model.idleTicker,
                state: readsState ? model.stateTickers.ticker(for: node.stateReads) : model.idleTicker,
                data: readsData ? model.dataTickers.ticker(for: node.dataReads) : model.idleTicker,
                readsEnv: readsNow || readsEnv,
                readsState: readsState,
                readsData: readsData,
                view: self
            )
        } else {
            content
        }
    }

    @ViewBuilder
    private var content: some View {
        let scope = nodeScope
        let report = context.report
        if enteredComponent {
            visibleBody(scope: scope, report: report)
        } else if node.visible?.evaluate(in: scope, report: report).isTruthy ?? true {
            // 出入りの動き（仕様 1.1 節）は、出入りするこの塊に掛ける。動かすのは、並びを持つ親が visible の変化を見て掛ける animation。
            Group {
                if let args = node.componentArgs {
                    // 部品の中は、使う側のスコープで評価した args だけを一時スコープにして描く（仕様 1.6 節）。
                    JsonUINodeView(
                        node: node, location: location, locals: args.locals(in: scope, report: report), itemKeys: itemKeys,
                        context: context, parentAxis: parentAxis, parentHugsCross: parentHugsCross, parentIsRow: parentIsRow, enteredComponent: true, liveRefreshed: liveRefreshed,
                        refreshEnv: refreshEnv, refreshState: refreshState, refreshData: refreshData, refreshTick: refreshTick
                    )
                } else {
                    visibleBody(scope: scope, report: report)
                }
            }
            .jsonUITransition(node.transition)
        }
    }

    @ViewBuilder
    private func visibleBody(scope: JsonUIScope, report: JsonUIIssueReporter?) -> some View {
        let propsLocation = "\(location).props"
        // 名前付きのスタイル（props.style）をテーマから重ねてから読む（仕様 15.1 節）。
        let props = node.resolvedProps(in: scope, location: propsLocation, theme: context.theme, report: report)
        let component = JsonUIComponent.resolve(
            type: node.type, props: props, location: propsLocation, theme: context.theme, report: report,
            entrySlot: context.model.listEntries.slot(type: node.type, location: location, itemKeys: itemKeys)
        )
        if case let .unknown(type) = component, context.components.builder(for: type) == nil {
            // 登録の無い未知の type は何も描かず、イベント（onAppear を含む）も実行しない。
            // 登録が無いことを type の場所に報告する（同じ報告は画面ごとに 1 回。仕様 13.3 節）。
            let _ = report?(JsonUIIssue(.invalidNode, at: "\(location).type", "no component is registered for this type"))
            EmptyView()
        } else {
            // wrap の row は width が無ければ fill（仕様 13 節「折り返しの並び」）。
            let style = component.layoutStyle(JsonUIStyle.resolve(props, location: propsLocation, theme: context.theme, report: report))
            // button はスタイルをラベルの側に掛ける（枠全体を押せるように）。
            let isButton: Bool = { if case .button = component { return true } else { return false } }()
            // ノードの data は初めて描くときに作り、出たら読む（onAppear の列より先。仕様 11.1 節）。
            let _ = prepareData()
            // 子孫に渡すもの（data を持てばその段を足す）。子ごとに作り直さないよう、ここで 1 回だけ作る。
            let inner = node.data.isEmpty ? context : context.entering(owner: owner, names: node.data.keys)
            // text は、広い枠の中で文字のかたまりを textAlign の向きに寄せる（仕様 12 節）。報告は content の側で出す。
            let textAlign: JsonUITextAlign? = {
                guard case .text = component else { return nil }
                return JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: nil).textAlign
            }()
            let isPager: Bool = { if case .pager = component { return true } else { return false } }()
            // 項目も empty も無い pager は何も描かず場所も取らない（Compose と同じ）。比の枠は自前の Layout なので空でも枠ができる。
            // 比を外すと View が無くなって onAppear・onExpire が走らないので、大きさ 0・並べ方の外の View として残す（#1752）。
            let vanishes: Bool = {
                guard case let .pager(pager) = component else { return false }
                return style.aspectRatio != nil && pager.entries.isEmpty && node.slots["empty"] == nil
            }()
            // list・grid の padding はスクロールの内側に付ける（content の側で掛ける。仕様 14.1 節）。
            let framed: JsonUIStyle = {
                if isButton { return JsonUIStyle() }
                var outer = style
                if component.padsInsideScroll { outer.padding = nil }
                if vanishes {
                    outer.width = .fixed(0)
                    outer.height = .fixed(0)
                }
                return outer
            }()
            if case let .panel(panel) = component {
                // パネルは置いた場所で大きさを取らず、スタイル・押す操作・読み上げは重ねて出す中身の側に掛ける（仕様 13 節）。
                panelNode(panel, style: style, propsLocation: propsLocation, inner: inner)
            } else {
                content(component, style: style, props: props, propsLocation: propsLocation, inner: inner)
                    // 固定の大きさの向きは、中身には上限がある（外側の scroll の中でも、中の scroll・list・grid は自分でスクロールする。仕様 13 節）。
                    .environment(\.jsonUIUnboundedAxes, unscrolledAxes(style))
                    .jsonUIStyle(
                        framed, alignment: component.contentAlignment(textAlign: textAlign),
                        // 背景を持ちうる枠を読み上げの入れ物にする（ノードの定義で決める。#472）。
                        containsAccessibility: containsAccessibility(component),
                        // 交わる向きをほかの子に合わせるなら、padding を含めた外枠をその長さちょうどにする（仕様 13 節）。
                        followsCross: followsCross(component, style: style) ? parentAxis : nil
                    )
                    // 使えない入力は、背景・枠線を含めて全体を薄くする（仕様 13.1 節。button と同じ。Compose と同じ形）。
                    .opacity(component.dimsWhenDisabled ? 0.4 : 1)
                    // 描いたものは、空いた所も含めて枠全体（padding を含む）で押す操作を止める（stack の下の兄弟に届けない。仕様 13 節）。
                    .modifier(JsonUIBlocksTapsBelow(enabled: component.blocksTapsBelow(style: style)))
                    // icon の menu は枠全体を押すと開く（button は content の側で Menu にする。仕様 13 節）。
                    .modifier(JsonUIMenuTarget(
                        items: isButton ? [] : node.menu, scope: scope, location: "\(location).menu", report: report,
                        swallowsLongPress: pressPlan(component).swallowsLongPress, select: { fireMenu($0) }
                    ))
                    // button 以外でも、text・image・icon・column・row・stack に onTap・onLongPress があれば枠全体を押せる（仕様 13 節）。
                    .modifier(JsonUITapTarget(
                        plan: pressPlan(component),
                        tap: { fire("onTap") },
                        longPress: { fire("onLongPress") }
                    ))
                    // 長押しを持つノードの子孫には、そのことを伝える（入れ子では内側だけが走るように。仕様 13 節）。
                    .environment(\.jsonUIInsideLongPress, insideLongPress || pressPlan(component).longPress)
                    // 読み上げをまとめる・役割を足すノードの子孫は、読み上げの入れ物にしない（#472）。
                    .environment(\.jsonUIAccessibilityGrouped, JsonUIAccessibilityContainer.groupsDescendants(
                        definesAccessibility: JsonUIAccessibilityContainer.definesAccessibility(props: node.propsBinding),
                        pressable: pressPlan(component).framePressable, hasMenu: !node.menu.isEmpty, insideGroup: accessibilityGrouped
                    ))
                    // 読み上げ（仕様 12.1 節）。何を掛けるかはコアの applied が決める。
                    .jsonUIAccessibility(
                        JsonUIAccessibility.resolve(props, location: propsLocation, report: report).applied(toType: node.type),
                        // progress も元から 1 つの要素（進み具合の値を持つ）なので、button と同じくまとめ直さない。
                        // menu のある icon もボタンとして読み、押す操作を残す（まとめ直すと Menu の押す操作が消える。仕様 13 節）。
                        isButton: isButton || !node.menu.isEmpty || { if case .progress = component { return true } else { return false } }(),
                        isImage: node.menu.isEmpty && { switch component { case .image, .icon: return true; default: return false } }()
                    )
                    // 読み上げの操作で onTap を走らせる（読み上げの指定より外。#1254）。
                    .modifier(JsonUITapAccessibilityAction(plan: pressPlan(component), tap: { fire("onTap") }))
                    // スタイルの値が変わったときの動き（仕様 12 節）。
                    .jsonUIAnimation(style)
                    // 描く位置のずらし（仕様 12 節）。押す操作・読み上げ・animation より外（一緒に動き、animation では動かさない）。
                    .modifier(JsonUIOffsetModifier(offset: style.offset))
                    // 子の出入りで、周りの子と自分の背景・枠の大きさも動かす（仕様 1.1 節）。
                    .modifier(TransitionAnimation(node: node, scope: childScope(inner)))
                    // 初めて見える範囲に入ったときの動き（仕様 1.1 節「出現の動き」）。レイアウトのテストが測る枠より内側に掛ける。
                    // 書いたノードにだけ掛ける（書いていないノードに状態・環境の購読を作らない。Compose と同じ方針）。
                    .modifier(JsonUIAppearIfNeeded(appear: node.appear, key: owner, model: context.model))
                    .background { if !vanishes, let id = node.id { JsonUIFrameProbe(id: id) } }
                    // 配置の検査の記録（テストで記録係を入れたときだけ。#1075）。
                    .background {
                        JsonUILayoutProbe(
                            location: location, itemKeys: itemKeys, type: node.type, id: node.id, props: props,
                            propsLocation: propsLocation, theme: context.theme, style: style
                        )
                    }
                    // data・onAppear・onDisappear のどれかを書いたノードにだけ、出入りを見る。
                    .modifier(JsonUINodeLifecycle(
                        observes: !node.data.isEmpty || hasEvent("onAppear") || hasEvent("onDisappear"),
                        appear: {
                            if !node.data.isEmpty { context.model.startNodeData(owner) }
                            fire("onAppear")
                        },
                        disappear: {
                            if !node.data.isEmpty { context.model.stopNodeData(owner) }
                            fire("onDisappear")
                        }
                    ))
                    // 締め切りに達したら onExpire を 1 回だけ実行する（仕様 1.1 節）。
                    .modifier(expiryWatch(scope: scope))
                    // column / row の中で、ほかの子を測った残りを分け合うか（JsonUILinearLayout が読む）。
                    .layoutValue(key: JsonUIStretchKey.self, value: component.stretches(
                        style: style, parentAxis: parentAxis, emptyFills: emptySlotFills(component, inner: inner)
                    ))
                    .modifier(JsonUIPagerFlow(isPager: isPager, vanishes: vanishes))
                    // 交わる向きの大きさをほかの子に合わせるか（交わる向きの長さの無い JsonUILinearLayout が読む）。
                    .layoutValue(key: JsonUICrossFollowKey.self, value: followsCross(component, style: style))
            }
        }
    }

    @ViewBuilder
    private func content(
        _ component: JsonUIComponent, style: JsonUIStyle, props: [String: JsonValue], propsLocation: String,
        inner: JsonUIRenderContext
    ) -> some View {
        switch component {
        case let .text(text):
            textContent(text, props: props, propsLocation: propsLocation)
        case let .markdown(markdown):
            markdownContent(markdown, props: props, propsLocation: propsLocation)
        case let .image(image):
            imageContent(image, style: style, propsLocation: propsLocation)
        case let .video(video):
            videoContent(video, style: style, propsLocation: propsLocation)
        case let .map(map):
            mapContent(map, style: style, propsLocation: propsLocation)
        case let .icon(icon):
            JsonUIIconView(icon: icon, location: propsLocation, report: context.report)
        case let .button(button):
            buttonContent(button, component: component, style: style, props: props, propsLocation: propsLocation)
        case let .column(column):
            // row の直接の子で width の無い column は、幅をほかの子に合わせる子では広がらない（仕様 13 節。横の scroll・marquee の子は除く）。
            let hugs = parentIsRow && style.width == nil && style.aspectRatio == nil
            JsonUIContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                JsonUILinearLayout(
                    axis: .vertical, spacing: column.spacing, crossAlignment: Alignment(horizontal: column.alignment.horizontal, vertical: .top),
                    hugsCross: hugs
                ) { children(axis: .vertical, hugsCross: hugs, inner: inner) }
            }
        case let .row(row) where row.wrap:
            // 折り返しの並び（仕様 13 節）。子は重ねる並べ方と同じに測り（fill は行の幅いっぱい）、spacer は描かない。
            JsonUIContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                JsonUIWrapLayout(spacing: row.spacing, lineSpacing: row.lineSpacing, alignment: row.alignment) {
                    ForEach(node.children.indices.filter { !node.children[$0].type.unicodeScalars.elementsEqual("spacer".unicodeScalars) }, id: \.self) {
                        child($0, axis: nil, inner: inner)
                    }
                }
            }
        case let .row(row):
            JsonUIContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                JsonUILinearLayout(
                    axis: .horizontal, spacing: row.spacing, crossAlignment: Alignment(horizontal: .leading, vertical: row.alignment.vertical),
                    hugsCross: style.height == nil && style.aspectRatio == nil
                ) {
                    children(axis: .horizontal, hugsCross: style.height == nil && style.aspectRatio == nil, inRow: true, inner: inner)
                }
            }
        case let .stack(stack):
            JsonUIContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                ZStack(alignment: stack.alignment.alignment) { children(axis: nil, inner: inner) }
            }
        case let .spacer(spacer):
            spacerContent(spacer)
        case let .scroll(scroll):
            scrollNode(scroll, component: component, style: style, inner: inner)
        case let .divider(divider):
            Rectangle()
                .fill(divider.color.map(\.swiftUI) ?? Color.secondary.opacity(0.3))
                .frame(height: divider.thickness)
                .frame(maxWidth: .infinity)
        case let .progress(progress):
            JsonUIProgressView(progress: progress)
        case let .skeleton(skeleton):
            JsonUISkeletonView(
                skeleton: skeleton,
                sizedHeight: style.height != nil || style.aspectRatio != nil,
                sized: style.width != nil || style.height != nil || style.aspectRatio != nil
            )
        case let .qrCode(qrCode):
            JsonUIQRCodeView(qrCode: qrCode, sized: style.width != nil || style.height != nil || style.aspectRatio != nil)
        case let .barcode(barcode):
            JsonUIBarcodeView(
                barcode: barcode, sizedWidth: style.width != nil || style.aspectRatio != nil, sizedHeight: style.height != nil || style.aspectRatio != nil
            )
        case let .table(table):
            tableContent(table, props: props, propsLocation: propsLocation)
        case let .chart(chart):
            JsonUIChartView(chart: chart, sizedHeight: style.height != nil || style.aspectRatio != nil)
        case let .confetti(confetti):
            JsonUIConfettiView(
                confetti: confetti, sizedWidth: style.width != nil || style.aspectRatio != nil, sizedHeight: style.height != nil || style.aspectRatio != nil
            )
        case let .marquee(marquee):
            JsonUIMarqueeView(marquee: marquee) {
                JsonUILinearLayout(
                    axis: .horizontal, spacing: marquee.spacing, crossAlignment: Alignment(horizontal: .leading, vertical: marquee.alignment.vertical)
                ) { children(axis: .horizontal, inner: inner) }
                // 中身は横に上限なしで測る（`scroll` の横の中と同じ。同じ向きの scroll はスクロールさせずに並べる）。
                .environment(\.jsonUIScrollingAxes, scrollingAxes.union([.horizontal]))
                .environment(\.jsonUIUnboundedAxes, unscrolledAxes(style).union([.horizontal]))
            }
        case let .textField(field):
            textFieldContent(field, props: props, propsLocation: propsLocation)
        case let .toggle(toggle):
            toggleContent(toggle, props: props, propsLocation: propsLocation)
        case let .datePicker(picker):
            datePickerContent(picker, props: props, propsLocation: propsLocation)
        case let .calendar(calendar):
            calendarContent(calendar, propsLocation: propsLocation)
        case let .slider(slider):
            sliderContent(slider, propsLocation: propsLocation)
        case let .picker(picker):
            pickerContent(picker, props: props, propsLocation: propsLocation)
        case let .list(list):
            listContent(list, style: style, props: props, propsLocation: propsLocation, inner: inner)
        case let .grid(grid):
            gridContent(grid, style: style, props: props, propsLocation: propsLocation, inner: inner)
        case let .pager(pager):
            pagerContent(pager, propsLocation: propsLocation, inner: inner)
        case let .swipeCards(cards):
            swipeCardsContent(cards, propsLocation: propsLocation, inner: inner)
        case .async:
            asyncContent(style: style, inner: inner)
        case .panel:
            // visibleBody が panelNode で描く（ここには来ない）。
            EmptyView()
        case let .unknown(type):
            customContent(type, props: props, propsLocation: propsLocation, inner: inner)
        }
    }

    /// 子を順に描く。子の View の型は再帰するので AnyView で包む。[axis] は子を並べる向き（`stack` は nil）。
    /// [hugsCross] は、並べ方の交わる向きの長さが決まっていないか（``parentHugsCross``）。[inRow] は並べ方が `row` か（``parentIsRow``）。
    func children(axis: JsonUIAxis?, hugsCross: Bool = false, inRow: Bool = false, inner: JsonUIRenderContext) -> some View {
        ForEach(node.children.indices, id: \.self) { index in child(index, axis: axis, hugsCross: hugsCross, inRow: inRow, inner: inner) }
    }

    /// 交わる向きをほかの子に合わせるか（親がそれを許す並べ方のときだけ。仕様 13 節）。
    private func followsCross(_ component: JsonUIComponent, style: JsonUIStyle) -> Bool {
        parentHugsCross && component.followsCrossAxis(style: style, parentAxis: parentAxis)
    }

    /// [index] 番目の子を描く。
    /// 不変条件: [index] は `node.children` の添字（`children` の `indices` と、`children` から作った `JsonUIScrollSection` だけが渡す）。
    func child(_ index: Int, axis: JsonUIAxis?, hugsCross: Bool = false, inRow: Bool = false, inner: JsonUIRenderContext) -> some View {
        let child = node.children[index]
        // 親だけが描き直したとき（子の visible・sticky が読む state が変わった）は、子を描き直さない（`Equatable` の `==`。仕様 2.2 節）。
        // EquatableView では包まない（包むと、描かない子も並びの 1 つになり、レイアウトの値も親に届かない）。
        return AnyView(JsonUINodeView(
            node: child, location: "\(location).children.\(index)", locals: locals, itemKeys: itemKeys, context: inner,
            parentAxis: axis, parentHugsCross: hugsCross, parentIsRow: inRow
        ))
        // 子ごとの長さ・速さで出入りさせる（周りの子は TransitionAnimation が最初の子の動きで動かす）。
        .modifier(ChildTransitionAnimation(child: child, scope: childScope(inner)))
    }

    /// 項目の無い `list`・`grid`・`pager` の `empty` が、親の並べる向き（[parentAxis]）に `fill` か（仕様 14.1 節）。
    /// 真なら、主軸の大きさの無い空の並びは残りを分け合う（`empty` を親の並びに直に置いたときと同じ大きさ。#554）。
    /// `empty` の `visible`・`props` は子を描くときと同じ範囲で評価する（部品なら `args` を評価して差し替える）。
    /// `panel`（開閉によらず並べ方の外）・隠れた `empty` は場所を取らないので偽。報告は `empty` を描くときに出すので、ここでは出さない
    /// （Compose の `emptySlotFills` と同じ）。
    func emptySlotFills(_ component: JsonUIComponent, inner: JsonUIRenderContext) -> Bool {
        guard let parentAxis else { return false }
        let showsEmpty: Bool = {
            switch component {
            case let .list(list): return list.entries.isEmpty
            case let .grid(grid): return grid.entries.isEmpty
            case let .pager(pager): return pager.entries.isEmpty
            default: return false
            }
        }()
        guard showsEmpty, let empty = node.slots["empty"], !empty.type.unicodeScalars.elementsEqual("panel".unicodeScalars)
        else { return false }
        let scope = childScope(inner)
        guard empty.visible?.evaluate(in: scope, report: nil).isTruthy ?? true else { return false }
        let propsScope = empty.componentArgs.map {
            inner.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope.adding($0.locals(in: scope, report: nil))
        } ?? scope
        let props = empty.resolvedProps(in: propsScope, location: "", theme: inner.theme, report: nil)
        let style = JsonUIStyle.resolve(props, location: "", theme: inner.theme, report: nil)
        return (parentAxis == .horizontal ? style.width : style.height) == .fill
    }

    /// 子が式を評価するスコープ（子の JsonUINodeView の body と同じ）。
    func childScope(_ inner: JsonUIRenderContext) -> JsonUIScope {
        let base = inner.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope
        return locals.isEmpty ? base : base.adding(locals)
    }

    /// このノードを区別する文字列（ノードの data の持ち主。仕様 11.1 節）。
    var owner: String { JsonUIDataScope.owner(location: location, itemKeys: itemKeys) }

    /// ノードの data のデータソースを作る（初めてのときだけ。取得前の値を最初の描画から見せる）。
    func prepareData() {
        guard !node.data.isEmpty else { return }
        context.model.prepareNodeData(
            owner: owner, sources: node.data, outer: context.dataScope, locals: locals, location: "\(location).data"
        )
    }
}
#endif
