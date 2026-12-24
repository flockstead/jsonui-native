#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

extension SduiNodeView {
    /// 画面の中に重ねるパネル（仕様 13 節）。置いた場所は大きさ 0 で、並びの間隔も取らない（`SduiOutOfFlowKey`）。
    /// 中身は `column` と同じに上から縦に並べ、ノードのスタイルは中身の枠に掛ける。`onAppear`・ノードの `data` は開くたびに始める。
    @ViewBuilder
    func panelNode(
        _ panel: SduiComponent.Panel, style: SduiStyle, writesTextScaling: Bool, propsLocation: String, inner: SduiRenderContext
    ) -> some View {
        let store = context.model.store
        let value = panel.bind.map { store.value(at: $0) } ?? .null
        SduiPanelHost(
            edge: panel.edge,
            // ノードの背景の色は、シート・引き出しの地（掴むところ・角を含む）に塗る。無ければ OS の地。
            ground: style.background?.swiftUI,
            isOpen: SduiComponent.Panel.isOpen(of: value, location: "\(propsLocation).bind", report: context.report),
            dismiss: {
                // 利用者が閉じた。ほかのアクションがもう閉じていれば、二重に閉じない（`panelDismiss`）。
                let current = panel.bind.map { store.value(at: $0) } ?? .null
                guard SduiComponent.Panel.dismisses(value: current, bound: panel.bind != nil) else { return }
                write(.bool(false), to: panel.bind, propsLocation: propsLocation)
                fire("onDismiss")
            }
        ) {
            SduiLinearLayout(axis: .vertical, spacing: 0, crossAlignment: .topLeading) {
                children(axis: .vertical, inner: inner)
            }
            // 子の幅は中身の幅いっぱいに広げず、書き始め側に寄せる。スタイル（背景など）は中身の枠（パネルの幅）に掛ける。
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .sduiStyle(style, alignment: .topLeading, containsAccessibility: containsAccessibility(nil), limits: style.limitsSize)
            // スタイルの値が変わったときの動き（仕様 12 節）。
            .sduiAnimation(style)
            // パネルの中は外側の scroll の中ではない。
            .environment(\.sduiScrollingAxes, [])
            .environment(\.sduiUnboundedAxes, [])
            .modifier(TransitionAnimation(node: node, scope: childScope(inner), entries: []))
            // 文字の拡大の指定（仕様 12 節の textScaling）。
            .modifier(SduiTextScalingIfNeeded(writes: writesTextScaling, scaling: style.textScaling))
            .background { if let id = node.id { SduiFrameProbe(id: id) } }
            // 配置の検査には、パネルがあることを残す（中身は別の窓に描く）。
            .background {
                SduiLayoutProbe(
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
        .layoutValue(key: SduiOutOfFlowKey.self, value: true)
    }
}
#endif
