/// 画面に描いている `textField` を、ノードの `id` で引く表（`focus` アクション。仕様 9 節）。Kotlin の `JsonUIFocusRegistry` と同じ。
///
/// レンダラは欄を描いたときに ``register(_:)`` で番号を受け取り、欄が消えたら ``unregister(_:)`` で返す。`focus` を実行するときは
/// ``target(for:)`` で番号を引き、その番号の欄にフォーカスを移す。同じ `id` の欄が 2 つ以上描かれていれば、どれにも移さない
/// （どれが選ばれるかを描いた順で決めない。`list` などの `template` の中の欄は、どの項目も同じ `id` なので選べない）。
public struct JsonUIFocusRegistry: Sendable {
    /// ``target(for:)`` の答え。
    public enum Target: Sendable, Hashable {
        /// その `id` の欄が 1 つだけある（番号）。
        case field(Int)
        /// その `id` の欄が描かれていない。
        case none
        /// その `id` の欄が 2 つ以上ある（数）。
        case ambiguous(Int)
    }

    private var next = 1
    /// 番号 → `id`。番号は 1 から振り、返されても使い回さない。
    private var ids: [Int: String] = [:]

    public init() {}

    /// `id` の欄を描いた。返した番号で、消えたときに ``unregister(_:)`` を呼ぶ。
    public mutating func register(_ id: String) -> Int {
        let token = next
        next += 1
        ids[token] = id
        return token
    }

    /// 番号 `token` の欄が消えた。知らない番号は何もしない。
    public mutating func unregister(_ token: Int) {
        ids[token] = nil
    }

    /// `id` の欄。`id` はコードポイントの並びで比べる（正規化しない）。
    public func target(for id: String) -> Target {
        let matches = ids.filter { $0.value.unicodeScalars.elementsEqual(id.unicodeScalars) }.map(\.key)
        switch matches.count {
        case 0: return .none
        case 1: return .field(matches[0])
        default: return .ambiguous(matches.count)
        }
    }

    /// 描いている欄の番号（小さい順）。フォーカスを外すときに、どの欄から外すかを見る。
    public var tokens: [Int] { ids.keys.sorted() }
}
