import Foundation

/// 縦の `scroll` の `scrollState` の `section`（仕様 13.8 節）。上端に来ている節（すぐ中の、`id` を書いた子）を決める。
/// Kotlin の `JsonUIScrollSpy` と同じ。
///
/// 長い画面を節に分け、貼り付けたタブで節へ飛ぶ画面で、今見ている節のタブを選んだ見た目にするのに使う。
public enum JsonUIScrollSpy {
    /// 子の枠（スクロールの枠の上端から測った上端・下端。pt / dp）。
    public struct Frame: Sendable, Hashable {
        public var top: Double
        public var bottom: Double

        public init(top: Double, bottom: Double) {
            self.top = top
            self.bottom = bottom
        }
    }

    /// 境目のゆらぎ（pt / dp。ちょうど境目に止めたときに、丸めで前の節にならないように）。
    public static let tolerance = 0.5

    /// 上端に来ている節の `id`。無ければ `nil`。
    ///
    /// - Parameters:
    ///   - ids: すぐ中の子の `id`（並びどおり。書いていない・`visible` が偽なら `nil`）。
    ///   - sticky: 貼り付く子の添字（節にはしない）。
    ///   - frames: 今置かれている子の枠（添字ごと）。置かれていない子（遅延の並びで作っていない・`visible` が偽）は無い。
    ///   - lazy: 遅延の並びか。遅延の並びでは、置かれている貼り付かない子の最初より前の子を、上へ通り過ぎたとみなす
    ///     （貼り付いたままの見出しは前にあっても数えない）。全部置く並びでは、置かれていない子は数えない。
    ///   - atEnd: 末尾まで送った（短い最後の節が上端に届かなくても、最後の節にする）。
    ///
    /// 線は、上端に貼り付いている（上端が ``tolerance`` 以下の）貼り付く子の下端のうち最も下（無ければ 0。負なら 0）。
    /// 貼り付かない `id` の子のうち、上端が線 + ``tolerance`` 以下のもの（通り過ぎた子を含む）の最後を節にする。
    /// `atEnd` なら、置かれている貼り付かない `id` の子の最後を節にする。
    public static func section(ids: [String?], sticky: Set<Int>, frames: [Int: Frame], lazy: Bool, atEnd: Bool) -> String? {
        section(ids: ids, sticky: sticky, frames: frames, lazy: lazy, atEnd: atEnd, inset: 0)
    }

    /// 上端の線を `inset`（`scroll` の `stickyInset`。上に重ねた固定のヘッダーの高さ。pt / dp）だけ下げて、上端に来ている節を決める。
    ///
    /// 線は、`inset` に貼り付いている（上端が `inset` + ``tolerance`` 以下の）貼り付く子の下端のうち最も下と、`inset` の
    /// 大きい方（負なら 0）。ほかは ``section(ids:sticky:frames:lazy:atEnd:)`` と同じ（`inset` が 0 ならそれと同じ）。
    public static func section(
        ids: [String?], sticky: Set<Int>, frames: [Int: Frame], lazy: Bool, atEnd: Bool, inset: Double
    ) -> String? {
        let pinned = sticky.compactMap { frames[$0] }.filter { $0.top <= inset + tolerance }.map(\.bottom).max() ?? 0
        let line = max(pinned, inset, 0)
        let before = lazy ? (frames.keys.filter { !sticky.contains($0) }.min() ?? 0) : 0
        var found: String?
        for (index, id) in ids.enumerated() {
            guard let id, !sticky.contains(index) else { continue }
            if let frame = frames[index] {
                if atEnd || frame.top <= line + tolerance { found = id }
            } else if index < before {
                found = id
            }
        }
        return found
    }

    /// `scrollTo` で節へ動かしている間の行き先。着くまで、`section` に ``key`` を書く（途中の節を通るたびにタブの選択が揺れないように）。
    public struct Hold: Sendable, Hashable {
        /// 行き先の節の `id`。
        public let key: String
        /// 動かし始めたときの位置（pt / dp。まだ測っていなければ `nil`）。
        public let from: Double?
        /// この時刻（秒）を過ぎたら、着いたと分からなくても外す。
        public let until: Double
    }

    /// 行き先を書き続ける長さの上限（秒）。
    public static let holdLimit = 1.5

    /// `scrollTo` で `key` の子へ動かし始めたときの行き先。`key` が節（`ids` にあって貼り付かない子）でなければ `nil`。
    /// `id` は Unicode のスカラー値の並びで比べる（`scrollTo` の `key` と同じ）。`now` は秒（単調に増える時計）。
    public static func hold(_ key: String, ids: [String?], sticky: Set<Int>, offset: Double?, now: Double) -> Hold? {
        let isSection = ids.enumerated().contains { item in
            item.element.map { same($0, key) } == true && !sticky.contains(item.offset)
        }
        return isSection ? Hold(key: key, from: offset, until: now + holdLimit) : nil
    }

    /// 位置を測り直したときの行き先。着いた（決めた節 `found` が行き先になった・動かし始めた位置から ``tolerance`` を越えて
    /// 下へ動いて末尾に着いた・`until` を過ぎた）なら `nil`（`found` を書く）。着いていなければ `held`（行き先を書く）。
    public static func resolve(_ held: Hold, found: String?, offset: Double, atEnd: Bool, now: Double) -> Hold? {
        let movedDown = held.from.map { offset > $0 + tolerance } ?? true
        let arrived = found.map { same($0, held.key) } == true || (atEnd && movedDown) || now >= held.until
        return arrived ? nil : held
    }

    private static func same(_ a: String, _ b: String) -> Bool {
        a.unicodeScalars.elementsEqual(b.unicodeScalars)
    }
}
