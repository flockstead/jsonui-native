/// 入力欄の値を書いたのが「その欄の入力の流れ」か「ほかのアクション」かを見分けるための、書き込みの記録（仕様 13.1 節）。
///
/// アクションの列が `setState` で `state` に書くたびに、その列のゲートのキー（`onChange` なら欄ごとのキー）と書いたパスを `record` する。
/// レンダラは列を `JsonUIChainActivity.$writer` の値を付けて実行し、ランナーが書いたときにその値の `chain` で記録する。
/// 欄は自分の入力を書く直前に `mark` を取っておき、`bind` の値が変わったときに `outside(since:own:)` で「その後に、自分の
/// `onChange` 以外の列が `bind` に書いたか」を聞く。真なら、その値はほかのアクション（送信のボタンの `setState` など）が書いたものとみなし、
/// 変換中でも表示を合わせる（`JsonUIComponent.TextField.syncsDisplay`）。
///
/// 覚えるのは最近の `capacity` 個の書き込みだけ。表は `schema/samples/events/activity.json`。
@MainActor
public final class JsonUIChainActivity {
    /// 列を実行するときに付ける、書き込みの記録先と列のキー（`$writer.withValue` で付ける）。
    @TaskLocal public static var writer: Writer?

    /// 書き込みの記録先と、書いている列のキー。
    public struct Writer: Sendable {
        public let activity: JsonUIChainActivity
        /// 書いている列のキー（ゲートのキー）。
        public let chain: String

        public init(activity: JsonUIChainActivity, chain: String) {
            self.activity = activity
            self.chain = chain
        }
    }

    /// 覚えておく書き込みの数。これより古い書き込みは、聞かれたら「ほかの列が書いた」とみなす（合わせる側に倒す）。
    public static let capacity = 32

    /// 今までに記録した書き込みの数（`mark` が返す）。
    private var sequence: Int64 = 0
    /// 新しい順に並べた、最近の書き込み（番号・キー・パス）。
    private var recent: [(sequence: Int64, key: String, path: JsonPath)] = []

    public init() {}

    /// キー `key` の列（またはその欄の入力）が `state` の `path` に書いた。
    public func record(_ key: String, path: JsonPath) {
        sequence += 1
        recent.insert((sequence, key, path), at: 0)
        if recent.count > Self.capacity { recent.removeLast() }
    }

    /// 今の位置。欄が入力を書く直前に取っておく。
    public var mark: Int64 { sequence }

    /// `mark` の後に、キーが `own` でない列が `path` に書いたか（`path` の中・`path` を含む所に書いたものも数える）。
    /// 覚えている数を超えて書かれていたら、真（確かめられないので、合わせる側に倒す）。
    public func outside(since mark: Int64, own: String, path: JsonPath) -> Bool {
        for write in recent where write.sequence > mark {
            if !Self.same(write.key, own), Self.overlaps(write.path, path) { return true }
        }
        let oldest = recent.last?.sequence ?? sequence + 1
        return sequence > mark && oldest > mark + 1
    }

    /// 片方がもう片方の前の部分（同じも含む）か。
    private static func overlaps(_ a: JsonPath, _ b: JsonPath) -> Bool {
        zip(a.segments, b.segments).allSatisfy { same($0, $1) }
    }

    /// キー・パスはコードポイントの並びで比べる（Swift の `==` は正規化して比べるので、Kotlin とそろえる）。
    private static func same(_ a: String, _ b: String) -> Bool {
        a.unicodeScalars.elementsEqual(b.unicodeScalars)
    }
}
