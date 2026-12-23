/// 下から出るシートの出し方（`navigate` の `presentation: "sheet"`。仕様 1.3 節）。Kotlin の `JsonUISheet` と同じ。
///
/// `detents` はシートが止まれる高さ。いつも 1 つ以上あり、重なりが無く、低い順（`medium` → `large`）に並ぶ
/// （書いた順・重なりは意味を持たない）。シートは、いちばん低い高さで開く。
public struct JsonUISheet: Sendable, Hashable {
    /// シートが止まれる高さ。
    public enum Detent: String, Sendable, Hashable, CaseIterable {
        /// 画面の半分ほど（iOS の `.medium`。Android は画面の半分）。
        case medium
        /// 画面いっぱい（iOS の `.large`。Android は広げきった高さ）。
        case large
    }

    /// 止まれる高さ（1 つ以上・重なりなし・低い順）。
    public let detents: [Detent]

    /// `detents` を低い順に並べ、重なりを除いて持つ。空なら ``standard`` と同じ（`medium`・`large`）。
    public init(detents: [Detent]) {
        let set = Set(detents)
        let sorted = Detent.allCases.filter { set.contains($0) }
        self.detents = sorted.isEmpty ? Self.standard.detents : sorted
    }

    private init(sorted: [Detent]) {
        detents = sorted
    }

    /// 既定（`detents` を書かないとき）: 半分と全体。
    public static let standard = JsonUISheet(sorted: [.medium, .large])

    /// 開いたときの高さ（いちばん低いもの）。
    public var initial: Detent {
        detents.first ?? .large
    }

    /// `navigate` の `detents` を読む。省略・`null` は ``standard``。配列でない値と、知らない値・文字列でない要素は
    /// `invalidAction` を報告して読み飛ばす（`navigate` 自体は読む。新しい版で増える高さを、古いアプリが
    /// 読める高さで開けるように）。読める値が 1 つも無ければ ``standard``。
    static func parse(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonUISheet {
        guard let value, value != .null else { return .standard }
        guard let items = value.arrayValue else {
            issues.append(JsonUIIssue(.invalidAction, at: "\(location).detents", "detents must be an array of 'medium' or 'large'"))
            return .standard
        }
        var detents: [Detent] = []
        for (i, item) in items.enumerated() {
            if let detent = item.stringValue.flatMap(Detent.init(rawValue:)) {
                detents.append(detent)
            } else {
                issues.append(JsonUIIssue(.invalidAction, at: "\(location).detents.\(i)", "a detent must be 'medium' or 'large'"))
            }
        }
        return JsonUISheet(detents: detents)
    }
}
