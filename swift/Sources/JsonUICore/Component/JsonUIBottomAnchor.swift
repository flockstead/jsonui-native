/// 下から並べる縦の `list`（チャット・コメント欄）が、下端に付いたままにするかを決める、純粋な型（仕様 14.1 節）。
///
/// レンダラは、ユーザーが指で触り始めた・離したら `dragging`、ユーザーのスクロールで位置が変わったら `scrolled`
/// （プログラムで動かした分は渡さない）、項目・大きさ（中身の高さ・見える高さ）が変わったら `layout` を呼び、
/// `layout` が返す動きどおりに下端へ動かす。
/// - 初めて項目が並んだとき: 下端から見せる（`jump`。アニメーションなし）。
/// - 下端にいた（変わる前に `tolerance` 以内だった）とき:
///   - 末尾に項目が足された: 下端へ動かす（`followAnimated`）。
///   - 同じ項目のまま中身が伸びた・見える高さが縮んだ（キーボード）: 下端に付けたままにする（`follow`。アニメーションなし）。
/// - ユーザーが触っている間: 位置を変えない（`stay`。少しずつ上へ引いても、下端へ引き戻さない）。
/// - 上へ読み返しているとき: 位置を変えない（`stay`。先頭に古い項目を足したときに見ている項目を保つのは、
///   プラットフォームの並びの仕事）。
///
/// 表は `schema/samples/lists/bottom-anchor.json`。
public struct JsonUIBottomAnchor: Sendable, Hashable {
    /// 下端に付いたままにする動き。
    public enum Action: String, Sendable, Hashable {
        /// 動かさない。
        case stay
        /// 下端へ、アニメーションなしで動かす（初めて並んだとき）。
        case jump
        /// 下端に付けたままにする（アニメーションなし）。
        case follow
        /// 下端へ、アニメーションで動かす（末尾に項目が足されたとき）。
        case followAnimated
    }

    /// 下端から、この長さ（pt / dp）以内なら下端にいるとみなす。
    public static let tolerance: Double = 24

    /// 下端にいる（最後に分かった位置で）。項目が並ぶ前は `true`。
    public private(set) var atBottom = true
    /// 初めて項目が並んで、下端へ動かした。
    private var appeared = false
    /// 前の `layout` の末尾の項目のキー（Unicode スカラーの並びで比べる）。
    private var lastKey: [Unicode.Scalar]?
    /// ユーザーが触っている。
    private var touching = false

    public init() {}

    /// 上端からのスクロール量 `offset`・中身の長さ `content`・見える長さ `viewport` で、下端にいるか。
    /// 中身が見える長さより短いときは下端にいる。どれかが数でない（NaN・無限）ときは `nil`（分からない）。
    public static func isAtBottom(offset: Double, content: Double, viewport: Double) -> Bool? {
        guard offset.isFinite, content.isFinite, viewport.isFinite else { return nil }
        return content - viewport - offset <= tolerance
    }

    /// ユーザーがスクロールした。下端にいるかを覚え直す（分からない大きさなら前のまま）。
    public mutating func scrolled(offset: Double, content: Double, viewport: Double) {
        if let bottom = Self.isAtBottom(offset: offset, content: content, viewport: viewport) { atBottom = bottom }
    }

    /// ユーザーが指で触り始めた（`true`）・離した（`false`）。触っている間は `layout` が動かさない。
    public mutating func dragging(_ active: Bool) {
        touching = active
    }

    /// 項目・大きさが変わった。`last` は末尾の項目のキー（空なら `nil`）、`count` は項目の数。
    /// 動き（`Action`）を返し、そのあと下端にいるかを覚え直す（動かすなら下端にいる）。
    public mutating func layout(
        last: String?, count: Int, offset: Double, content: Double, viewport: Double
    ) -> Action {
        let key = last.map { Array($0.unicodeScalars) }
        defer { lastKey = key }
        guard count > 0, let last else {
            // 項目が無い間は、次に並んだときに下端から見せる。
            appeared = false
            atBottom = true
            return .stay
        }
        let action: Action
        if !appeared {
            appeared = true
            action = .jump
        } else if touching || !atBottom {
            action = .stay
        } else if key != lastKey {
            action = .followAnimated
        } else {
            action = .follow
        }
        if action == .stay {
            scrolled(offset: offset, content: content, viewport: viewport)
        } else {
            atBottom = true
        }
        return action
    }
}
