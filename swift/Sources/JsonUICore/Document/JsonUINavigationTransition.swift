import Foundation

/// 画面の移り方（`navigate` の `transition`。仕様 1.3 節）。Kotlin の `JsonUINavigationTransition` と同じ。
///
/// `push`・`modal` で開く画面が持ち、開くときと、JSON の `back`・閉じるボタンで戻るとき（開いたときの逆）に使う。
/// OS が動かす戻る操作（iOS の左上の戻るボタン・画面の端から払う戻る、Android の予測型の戻る）は、種類によらず OS の動きのまま。
public enum JsonUINavigationTransition: String, Sendable, Hashable, CaseIterable {
    /// その OS の標準（既定）。iOS の `push` は横から、Android の `push` は Navigation 3 の標準（薄れて入れ替わる）。`modal` は下から出る。
    case standard
    /// 動かさず、すぐ切り替える。
    case none
    /// 前の画面が薄れて、次の画面が浮かび上がる（クロスフェード）。
    case fade

    /// `navigate` の `transition` を読む。省略・`null` は ``standard``。知らない値・文字列でない値は `invalidAction` を
    /// `L.transition` に報告して ``standard``（`navigate` は読み飛ばさない。新しい版で増える種類を、古いアプリが標準で開けるように）。
    static func parse(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonUINavigationTransition {
        guard let value, value != .null else { return .standard }
        if let transition = value.stringValue.flatMap(JsonUINavigationTransition.init(rawValue:)) { return transition }
        issues.append(JsonUIIssue(.invalidAction, at: "\(location).transition", "transition must be 'standard', 'none' or 'fade'"))
        return .standard
    }
}
