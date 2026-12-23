#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

extension JsonUINodeView {
    /// 画面の中に重ねるパネル（仕様 13 節）。置いた場所は大きさ 0 で、並びの間隔も取らない（`JsonUIOutOfFlowKey`）。
    /// 中身は `column` と同じに上から縦に並べ、ノードのスタイルは中身の枠に掛ける。`onAppear`・ノードの `data` は開くたびに始める。
    @ViewBuilder
    func panelNode(
        _ panel: JsonUIComponent.Panel, style: JsonUIStyle, propsLocation: String, inner: JsonUIRenderContext
    ) -> some View {
        let store = context.model.store
        let value = panel.bind.map { store.value(at: $0) } ?? .null
        JsonUIPanelHost(
            edge: panel.edge,
            // ノードの背景の色は、シート・引き出しの地（掴むところ・角を含む）に塗る。無ければ OS の地。
            ground: style.background?.swiftUI,
            isOpen: JsonUIComponent.Panel.isOpen(of: value, location: "\(propsLocation).bind", report: context.report),
            dismiss: {
                // 利用者が閉じた。ほかのアクションがもう閉じていれば、二重に閉じない（`panelDismiss`）。
                let current = panel.bind.map { store.value(at: $0) } ?? .null
                guard JsonUIComponent.Panel.dismisses(value: current, bound: panel.bind != nil) else { return }
                write(.bool(false), to: panel.bind, propsLocation: propsLocation)
                fire("onDismiss")
            }
        ) {
            JsonUILinearLayout(axis: .vertical, spacing: 0, crossAlignment: .topLeading) {
                children(axis: .vertical, inner: inner)
            }
            // 子の幅は中身の幅いっぱいに広げず、書き始め側に寄せる。スタイル（背景など）は中身の枠（パネルの幅）に掛ける。
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .jsonUIStyle(style, alignment: .topLeading, containsAccessibility: containsAccessibility(nil))
            // スタイルの値が変わったときの動き（仕様 12 節）。
            .jsonUIAnimation(style)
            // パネルの中は外側の scroll の中ではない。
            .environment(\.jsonUIScrollingAxes, [])
            .environment(\.jsonUIUnboundedAxes, [])
            .modifier(TransitionAnimation(node: node, scope: childScope(inner)))
            .background { if let id = node.id { JsonUIFrameProbe(id: id) } }
            // 配置の検査には、パネルがあることを残す（中身は別の窓に描く。#1075）。
            .background {
                JsonUILayoutProbe(
                    location: location, itemKeys: itemKeys, type: node.type, id: node.id, props: [:], propsLocation: propsLocation,
                    theme: context.theme
                )
            }
            .onAppear {
                if !node.data.isEmpty { context.model.startNodeData(owner) }
                fire("onAppear")
            }
            .onDisappear {
                if !node.data.isEmpty { context.model.stopNodeData(owner) }
                fire("onDisappear")
            }
            // 締め切りに達したら onExpire を 1 回だけ実行する（中身が出ている間。仕様 1.1 節）。
            .modifier(expiryWatch(scope: nodeScope))
        }
        .layoutValue(key: JsonUIOutOfFlowKey.self, value: true)
    }
}
#endif
