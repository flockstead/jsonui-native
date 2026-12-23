/// 一覧の末尾に近づいたこと（`list`・`grid` の `onEndReached`。仕様 14.1 節）を決める、純粋な型。
///
/// レンダラは項目が描かれた（`appeared`）・消えた（`disappeared`）ことを伝え、`appeared` が `true` を返したときだけ
/// `onEndReached` の列を実行する。末尾の `threshold` 個（「末尾の範囲」）のどれかが描かれたときに、次のどちらかなら実行する。
/// - 前に実行したときから項目の数が変わった（続きを足した・読み直した）。
/// - 末尾の範囲に、ほかに描かれている項目が無い（範囲に入り直した。読み直して同じ数になったときも、もう一度スクロールすれば実行する）。
///
/// 末尾の範囲の中でスクロールしても、項目の数が変わるまでは繰り返さない。
///
/// `true` を返して渡した実行を、イベントのゲートが捨てた（前の列がまだ走っている。`debounceMs` があれば期限の `tick` のとき。`JsonUIEventGate.droppedLast`）ときは `dropped` を呼ぶ。
/// その場合は、列が終わったとき（`idle`）に末尾の範囲がまだ描かれていれば、もう一度実行する（画面に収まる短い一覧で
/// 続きを読み損ねないため）。表は `schema/samples/lists/end-reached.json`。
///
/// `edge` が `.start` なら、先頭の `threshold` 個で同じことを決める（`onStartReached`。チャットの古いページを上に足す一覧）。
/// 添字は末尾から数え直して覚えるので、前に項目を足しても、描かれている項目の覚えはずれない。
public struct JsonUIEndReachedGate: Sendable {
    /// どちらの端の範囲を見るか。
    public enum Edge: Sendable {
        /// 末尾（`onEndReached`・`endThreshold`）。
        case end
        /// 先頭（`onStartReached`・`startThreshold`）。
        case start

        /// 閾値の `props` のキー。
        public var thresholdKey: String { self == .end ? "endThreshold" : "startThreshold" }
    }

    /// `endThreshold` の既定値。
    public static let defaultThreshold = 5
    /// `endThreshold` の上限。
    public static let maxThreshold = 100

    public let threshold: Int
    public let edge: Edge
    /// 描かれている項目の添字（`edge` が `.start` なら末尾から数えた添字）。
    private var visible: Set<Int> = []
    /// 前に実行したときの項目の数。
    private var firedCount: Int?
    /// 最後に `true` を返す前の `firedCount`（`dropped` で戻す）。
    private var previousFiredCount: Int?
    /// 最後に伝えられた項目の数。
    private var lastCount = 0
    /// 実行を捨てられたので、列が終わったら見直す。
    private var pending = false

    /// `edge` の端を見る。`threshold` は 1〜`maxThreshold` に収める。
    public init(threshold: Int = JsonUIEndReachedGate.defaultThreshold, edge: Edge = .end) {
        self.threshold = min(max(threshold, 1), Self.maxThreshold)
        self.edge = edge
    }

    /// 見る端の項目ほど大きくなる添字（末尾なら添字のまま、先頭なら末尾から数えた添字）。
    private func key(_ index: Int, count: Int) -> Int {
        edge == .end ? index : count - 1 - index
    }

    /// 添字 `index` の項目が描かれた（項目の数は `count`）。列を実行するなら `true`。
    public mutating func appeared(index: Int, count: Int) -> Bool {
        let index = key(index, count: count)
        let start = max(0, count - threshold)
        // 範囲の中に、すでに描かれている項目があるか（同じ項目が消えずにもう一度来たときも含む）。
        let zoneVisible = zoneVisible(count: count)
        visible.insert(index)
        lastCount = count
        guard count > 0, index >= start, index < count else { return false }
        guard firedCount != count || !zoneVisible else { return false }
        previousFiredCount = firedCount
        firedCount = count
        return true
    }

    /// 最後に `true` を返した実行が、イベントのゲートに捨てられた（`debounceMs` があれば期限のとき）。実行しなかったことにして、`idle` で見直す。
    public mutating func dropped() {
        firedCount = previousFiredCount
        pending = true
    }

    /// `onEndReached` の列が終わった。捨てられた実行があり、末尾の範囲がまだ描かれていれば、実行するなら `true`。
    public mutating func idle() -> Bool {
        guard pending else { return false }
        pending = false
        guard lastCount > 0, zoneVisible(count: lastCount) else { return false }
        previousFiredCount = firedCount
        firedCount = lastCount
        return true
    }

    private func zoneVisible(count: Int) -> Bool {
        let start = max(0, count - threshold)
        return visible.contains { $0 >= start && $0 < count }
    }

    /// 添字 `index` の項目が消えた（スクロールで外れた・描かなくなった）。
    public mutating func disappeared(index: Int) {
        disappeared(index: index, count: nil)
    }

    /// 添字 `index` の項目が消えた。`count` はそのときの項目の数（`edge` が `.start` のときに要る。`nil` なら最後に伝えられた数）。
    public mutating func disappeared(index: Int, count: Int?) {
        visible.remove(key(index, count: count ?? lastCount))
    }

    /// `props.endThreshold` を読む。無い・`null` は既定値。1〜100 の整数でなければ `invalidProp` を報告して既定値。
    public static func threshold(
        props: [String: JsonValue], location: String, report: JsonUIIssueReporter?
    ) -> Int {
        threshold(props: props, location: location, report: report, edge: .end)
    }

    /// `props.endThreshold`（`edge` が `.start` なら `startThreshold`）を読む。無い・`null` は既定値。
    /// 1〜100 の整数でなければ `invalidProp` を報告して既定値。
    public static func threshold(
        props: [String: JsonValue], location: String, report: JsonUIIssueReporter?, edge: Edge
    ) -> Int {
        let name = edge.thresholdKey
        guard let raw = props.exactValue(forKey: name), raw != .null else { return defaultThreshold }
        if case let .number(n) = raw, n == n.rounded(), n >= 1, n <= Double(maxThreshold) { return Int(n) }
        report?(JsonUIIssue(.invalidProp, at: "\(location).\(name)", "\(name) must be an integer from 1 to \(maxThreshold)"))
        return defaultThreshold
    }
}
