import Foundation

/// 縦にスクロールする `scroll`・`list`・`grid` の `scrollState`（仕様 13 節）で `state` に書く、スクロールの今の様子。
/// Kotlin の `JsonUIScrollPosition` と同じ。
///
/// 書く値は `{"scrolled": bool, "direction": "none" | "up" | "down"}`（``value``）。レンダラはスクロールの位置が変わるたびに
/// ``next(offset:threshold:)`` で次の様子を決め、``value`` が前と違うときだけ Store に書く（毎フレームの位置は書かない）。
/// ヘッダーを「中身が潜ったら背景を付ける」「下へ送ると隠し、上へ戻すと出す」のように切り替えるのに使う。
public struct JsonUIScrollPosition: Sendable, Hashable {
    /// スクロールの向き。
    public enum Direction: String, Sendable, Hashable, CaseIterable {
        /// 先頭にいる（まだ向きが決まっていない）。
        case none
        /// 中身を上へ戻している（先頭の側へ）。
        case up
        /// 中身を下へ送っている（末尾の側へ。中身は上へ動く）。
        case down
    }

    /// 先頭にいるとみなす量（pt / dp。指の震えで切り替わらないように。`barStyle: scrollEdge` と同じ 0.5）。
    public static let topThreshold = 0.5
    /// 向きを変えたとみなす、同じ向きに続けて動いた量（pt / dp。小さな揺れで向きが行き来しないように）。
    public static let turnDistance = 8.0
    /// `scrollThreshold` の上限（pt / dp）。
    public static let maxThreshold = 100_000.0
    /// 描き始めの様子（先頭にいる。まだ位置を測っていない）。
    public static let initial = JsonUIScrollPosition(scrolled: false, direction: .none, travel: 0, offset: nil)

    /// 中身が先頭から `scrollThreshold` を越えて動いたか。
    public internal(set) var scrolled: Bool
    /// 最後に決まった向き。先頭に戻ると `none`。
    public internal(set) var direction: Direction
    /// 今の向きと逆に、続けて動いた量（符号付き。正は下へ送る向き）。向きを決めるためだけに持つ（`state` には書かない）。
    public internal(set) var travel: Double
    /// 前に測った位置（`nil` はまだ測っていない）。
    public internal(set) var offset: Double?

    init(scrolled: Bool, direction: Direction, travel: Double, offset: Double?) {
        self.scrolled = scrolled
        self.direction = direction
        self.travel = travel
        self.offset = offset
    }

    /// スクロールの位置が `offset` になった後の様子を返します。
    ///
    /// - Parameters:
    ///   - offset: 中身の先頭が、止まっているときの位置からどれだけ上へ動いたか（pt / dp）。先頭より下へ引っ張ったときは負、
    ///     末尾を越えて引っ張った分はレンダラが末尾の位置に収めて渡す。数でなければ位置を変えない（前の様子のまま）。
    ///   - threshold: `scrollThreshold`（pt / dp）。`scrolled` は位置がこれと ``topThreshold`` の大きい方を越えたときに真。
    ///
    /// 位置が ``topThreshold`` 以下なら先頭で、向きを `none` に戻す。先頭でなければ、前の位置からの差だけ動いたとして、
    /// 同じ向きに続けて ``turnDistance`` 以上動いたら `direction` をその向きにする（今と同じ向きへの動きは数えず、
    /// 逆の向きへの動きが来たら数え直す）。最初に測った位置では向きを決めない（戻ってきた画面の途中の位置で隠さないように）。
    public func next(offset newOffset: Double, threshold: Double = 0) -> JsonUIScrollPosition {
        guard newOffset.isFinite else { return self }
        let limit = threshold.isFinite ? max(threshold, Self.topThreshold) : Self.topThreshold
        var result = self
        result.offset = newOffset
        result.scrolled = newOffset > limit
        if newOffset <= Self.topThreshold {
            result.direction = .none
            result.travel = 0
            return result
        }
        guard let previous = offset else { return result }
        let delta = newOffset - previous
        guard delta != 0 else { return result }
        let toward: Direction = delta > 0 ? .down : .up
        if toward == direction {
            result.travel = 0
            return result
        }
        // 同じ向きに続けて動いた量を足す（向きが変わったら数え直す）。
        let sum = travel != 0 && (travel > 0) == (delta > 0) ? travel + delta : delta
        if abs(sum) >= Self.turnDistance {
            result.direction = toward
            result.travel = 0
        } else {
            result.travel = sum
        }
        return result
    }

    /// `state` に書く値（`{"scrolled": bool, "direction": 文字列}`）。
    public var value: JsonValue {
        ["scrolled": .bool(scrolled), "direction": .string(direction.rawValue)]
    }

    /// `scroll` が書く値（``value`` に、上端に来ている節の `id` の `section` を足したもの。無ければ `null`。``JsonUIScrollSpy``）。
    public func value(section: String?) -> JsonValue {
        ["scrolled": .bool(scrolled), "direction": .string(direction.rawValue), "section": section.map(JsonValue.string) ?? .null]
    }
}

/// `scroll`・`list`・`grid` の `scrollState`・`scrollThreshold`（仕様 13 節）。スクロールの様子をどこに書くか。
public struct JsonUIScrollStateBinding: Sendable, Hashable {
    /// 書く Store のパス（`state.` から始まる）。
    public var path: JsonPath
    /// `scrolled` を真にする位置（pt / dp。0 以上 ``JsonUIScrollPosition/maxThreshold`` 以下）。
    public var threshold: Double

    public init(path: JsonPath, threshold: Double = 0) {
        self.path = path
        self.threshold = threshold
    }
}

extension PropReader {
    /// `scrollState`（書かなくてよい `state` の下のパス）と `scrollThreshold`。`scrollState` が無い・`null`・読めない（報告する）なら
    /// `nil`。`scrollThreshold` は `scrollState` が無くても確かめ、無い・`null` なら 0、0〜上限の数でなければ報告して 0。
    func scrollStateBinding() -> JsonUIScrollStateBinding? {
        let threshold = number("scrollThreshold", "a number from 0 to 100000") { $0 >= 0 && $0 <= JsonUIScrollPosition.maxThreshold }
        guard let path = optionalStatePath("scrollState") else { return nil }
        return JsonUIScrollStateBinding(path: path, threshold: threshold ?? 0)
    }
}
