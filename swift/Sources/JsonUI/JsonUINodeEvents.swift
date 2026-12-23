#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// ノードのイベント（押す・メニュー・引っ張って更新・末尾に近づく）と、そのゲートのキー。
extension JsonUINodeView {
    /// このノードの押し方（`onTap`・`onLongPress`。仕様 13 節）。
    func pressPlan(_ component: JsonUIComponent) -> JsonUIPressPlan {
        let disabled: Bool = { if case let .button(button) = component { return button.disabled } else { return false } }()
        let isButton: Bool = { if case .button = component { return true } else { return false } }()
        return JsonUIPressPlan.resolve(
            tapsByFrame: component.tapsByFrame, isButton: isButton, disabled: disabled,
            hasTap: hasEvent("onTap"), hasLongPress: hasEvent("onLongPress"), insideLongPress: insideLongPress,
            // menu のあるノードは、押すとメニューが開く（onTap・onLongPress は走らない。仕様 13 節）。
            hasMenu: !node.menu.isEmpty
        )
    }

    /// 枠を読み上げの入れ物にするか（#472。``JsonUIAccessibilityContainer``）。[component] が `nil`（パネルの中身）なら押せない枠とみなす。
    func containsAccessibility(_ component: JsonUIComponent?) -> Bool {
        JsonUIAccessibilityContainer.contains(
            mayHaveBackground: JsonUIAccessibilityContainer.mayHaveBackground(props: node.propsBinding, type: node.type, theme: context.theme),
            definesAccessibility: JsonUIAccessibilityContainer.definesAccessibility(props: node.propsBinding),
            pressable: component.map { pressPlan($0).framePressable } ?? false,
            hasMenu: !node.menu.isEmpty, insideGroup: accessibilityGrouped
        )
    }

    /// `event` のアクション列があるか（空の列は無いのと同じ）。
    func hasEvent(_ event: String) -> Bool {
        !(node.events[event]?.isEmpty ?? true)
    }

    /// イベントがあれば、その列を実行する（`concurrency`・`debounceMs` はモデルが扱う）。
    /// `extra` はこのイベントだけの一時スコープ（`onLink` の `link`）。外側の `item` などに重ねる。
    func fire(_ event: String, extra: [String: JsonValue] = [:]) {
        guard let list = node.events[event], !list.isEmpty else { return }
        context.model.trigger(
            list, at: "\(location).\(event)", gateKey: gateKey(event), locals: locals.merging(extra) { _, new in new },
            runner: context.runner
        )
    }

    /// このノードを描くときのスコープ（外側の `item` などを重ねたもの）。
    /// `env`（`env.now` を含む）・`state`・画面の `data` を読むノードは、それを Store の今の値にしたもの（`refreshEnv`・`refreshState`・`refreshData`）。
    var nodeScope: JsonUIScope {
        let base = context.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope
        return locals.isEmpty ? base : base.adding(locals)
    }

    /// `menu` の `index` 番目の項目が選ばれたら、その `onTap` を実行する（イベントと同じく同時に来たものは `concurrency` で扱う）。
    func fireMenu(_ index: Int) {
        guard node.menu.indices.contains(index) else { return }
        let list = node.menu[index].onTap
        guard !list.isEmpty else { return }
        let event = "menu.\(index).onTap"
        context.model.trigger(list, at: "\(location).\(event)", gateKey: gateKey(event), locals: locals, runner: context.runner)
    }

    /// 引っ張って更新（`onRefresh`。仕様 14.1 節）の処理。列が無ければ `nil`（引っ張れない）。縦にスクロールするものだけが
    /// 引っ張れる。横の `list`・`scroll` に書いたら無視して報告する。
    func refreshAction(axis: JsonUIAxis) -> (@Sendable () async -> Void)? {
        switch JsonUIRefreshRule.of(events: node.events, axis: axis) {
        case .none:
            return nil
        case .ignoredHorizontal:
            context.report?(JsonUIIssue(
                .invalidNode, at: "\(location).onRefresh", "onRefresh works only on a vertical list, grid or scroll; ignored"
            ))
            return nil
        case .enabled:
            break
        }
        guard let list = node.events["onRefresh"] else { return nil }
        return JsonUIScreenModel.refreshAction(
            model: context.model, list: list, at: "\(location).onRefresh", gateKey: gateKey("onRefresh"),
            locals: locals, runner: context.runner
        )
    }

    /// 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`edge` が `.start` なら `onStartReached`。
    /// 仕様 14.1 節）の処理。列が無ければ `nil`。
    func endReachedAction(
        props: [String: JsonValue], propsLocation: String, edge: JsonUIEndReachedGate.Edge = .end
    ) -> JsonUIEndReached? {
        let event = edge == .end ? "onEndReached" : "onStartReached"
        guard let list = node.events[event], !list.isEmpty else { return nil }
        let threshold = JsonUIEndReachedGate.threshold(props: props, location: propsLocation, report: context.report, edge: edge)
        return JsonUIEndReached(
            model: context.model, threshold: threshold, edge: edge, list: list, location: "\(location).\(event)",
            gateKey: gateKey(event), locals: locals, runner: context.runner
        )
    }

    /// イベントのゲート（`concurrency`・`debounceMs`）を見分けるキー。テンプレートの中では項目ごとに別にする（仕様 10 節）。
    func gateKey(_ event: String) -> String {
        JsonUIDataScope.owner(location: location, itemKeys: itemKeys) + "#" + event
    }
}
#endif
