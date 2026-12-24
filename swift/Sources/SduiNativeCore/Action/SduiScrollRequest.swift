import Foundation

/// `scrollTo` アクション（仕様 9 節）を評価したもの。ランナーが画面に渡し、画面が `target` の並びを動かす。
/// Kotlin の `SduiScrollRequest` と同じ。
public struct SduiScrollRequest: Sendable, Hashable {
    /// 行き先。
    public enum Position: Sendable, Hashable {
        /// 先頭（横の並びでは書く向きの始まりの側。左から右の言語では左端）。
        case top
        /// 末尾（横の並びでは書く向きの終わりの側。左から右の言語では右端）。
        case bottom
        /// キー。`key` を評価した文字列（数値は `JsonNumberFormat.canonical` の形）と、枠のどこに合わせるか。
        case key(String, align: SduiScrollAlign = .start)
    }

    /// 動かす `scroll`・`list`・`grid` の `id`。
    public let target: String
    public let position: Position
    /// 動きを付けるか。
    public let animated: Bool

    /// `animated` のときに動かす時間（ミリ秒）。両 OS で同じにする（遠い節へ飛ぶタブで速すぎないように。仕様 9 節）。
    /// 曲線は各 OS の標準のもの（iOS は `easeInOut`、Android は `FastOutSlowInEasing`）。
    public static let animationMillis = 500

    public init(target: String, position: Position, animated: Bool) {
        self.target = target
        self.position = position
        self.animated = animated
    }

    /// 評価した `key` の値をキーの文字列にする。文字列はそのまま、数値は正規の形（`list` の `key` と同じ）。それ以外は `nil`。
    public static func key(of value: JsonValue) -> String? {
        switch value {
        case let .string(s): s
        case let .number(n) where n.isFinite: JsonNumberFormat.canonical(n)
        default: nil
        }
    }

    /// `scroll` のすぐ中の子のうち、`id` が [key] と同じ最初のものの添字。比べるのは Unicode スカラーの並び
    /// （NFC と NFD は別の `id`。`list` のキーと同じ）。無ければ `nil`。
    public static func childIndex(of key: String, in children: [SduiNode]) -> Int? {
        let wanted = Array(key.unicodeScalars)
        return children.firstIndex { $0.id.map { Array($0.unicodeScalars) == wanted } ?? false }
    }

    /// `list`・`grid` の項目のうち、キーが [key] のものの添字。`key` で引けなかった・重なった項目（`i:` のキー）は指せない。
    public static func entryIndex(of key: String, in entries: [SduiListEntry]) -> Int? {
        let wanted = Array(("k:" + key).unicodeScalars)
        return entries.firstIndex { $0.id == wanted }
    }
}
