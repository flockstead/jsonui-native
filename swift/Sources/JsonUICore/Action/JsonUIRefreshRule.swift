/// 引っ張って更新（`onRefresh`。仕様 14.1 節）を受けるかの判定。レンダラは縦にスクロールするもの（`list`・`grid`・`scroll`）で、
/// そのスクロールの向きを渡して使う。
public enum JsonUIRefreshRule: Sendable, Hashable {
    /// 引っ張れない（`onRefresh` が無い・空の列）。報告しない。
    case none
    /// 引っ張れる。
    case enabled
    /// 書いてあるが横にスクロールするので無視する。`<ノード>.onRefresh` に `invalidNode` を報告する。
    case ignoredHorizontal

    /// ノードのイベントとスクロールの向きから決める。名前はコードポイントの並びで引く（正規等価で引かない）。
    public static func of(events: [String: JsonUIActionList], axis: JsonUIAxis) -> JsonUIRefreshRule {
        let list = events.first { $0.key.unicodeScalars.elementsEqual("onRefresh".unicodeScalars) }?.value
        guard let list, !list.isEmpty else { return .none }
        return axis == .vertical ? .enabled : .ignoredHorizontal
    }
}
