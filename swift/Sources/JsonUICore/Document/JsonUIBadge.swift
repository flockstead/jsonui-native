import Foundation

/// バッジの値を描く文字にする決まり（タブの `badge`・ナビゲーションバーのボタンの `badge` で同じ。仕様 18 節・1.4 節）。
/// Kotlin の `JsonUIBadge` と同じ。
enum JsonUIBadge {
    /// 配列・オブジェクトのバッジの報告の文言（タブとボタンで同じ）。
    static let message = "badge must be a number, string or bool"

    /// 評価したバッジの値を描く文字にします。`nil` は出さない、空文字は印（点）だけ。
    ///
    /// `null`・`false`・空文字・1 未満の数・整数でない数・有限でない数は出さない。`true` は印だけ。1 以上の整数は数字
    /// （99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは `invalid` を呼んで出さない（報告は呼ぶ側が決める）。
    static func text(_ value: JsonValue, invalid: () -> Void) -> String? {
        switch value {
        case .null, .bool(false):
            return nil
        case .bool(true):
            return ""
        case let .number(n):
            guard n.isFinite, n >= 1, n == n.rounded() else { return nil }
            return n > 99 ? "99+" : JsonNumberFormat.canonical(n)
        case let .string(s):
            return s.isEmpty ? nil : s
        case .array, .object:
            invalid()
            return nil
        }
    }
}
