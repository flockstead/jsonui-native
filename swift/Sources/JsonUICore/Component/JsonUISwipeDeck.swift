import Foundation

/// `swipeCards` のカードを払った向き（画面の左右。書字方向では入れ替えない）。
public enum JsonUISwipeDirection: String, Sendable, Hashable, CaseIterable {
    /// 左へ払った（`onSwipeLeft`）。
    case left
    /// 右へ払った（`onSwipeRight`）。
    case right
}

extension JsonUIComponent {
    /// 指で左右に払って 1 枚ずつ選ぶ、重ねたカード（14.4 節）。いちばん上のカードの番号は `JsonUISwipeDeck.top` で決め、払い切ったら
    /// 次の番号を `bind` に書いてから `onSwipeLeft` / `onSwipeRight` を実行する。残りのカードが無ければスロット `empty` を描く。
    public struct SwipeCards: Sendable, Hashable {
        /// 描く項目（1 項目が 1 枚）。
        public var entries: [JsonUIListEntry]
        /// いちばん上のカードの番号を読み書きする Store のパス（`state.` から始まる）。`nil` ならレンダラの中だけで持つ。
        public var bind: JsonPath?
        /// 重ねて描く枚数（いちばん上を含む。1〜`JsonUISwipeDeck.maxVisibleCount`）。
        public var visibleCount: Int
        /// 払い切ったとみなす横の動き（カードの幅に対する割合。0 より大きく 1 以下）。
        public var threshold: Double
        /// 読み上げで、左へ払う操作の名前。
        public var leftLabel: String
        /// 読み上げで、右へ払う操作の名前。
        public var rightLabel: String

        public init(
            entries: [JsonUIListEntry] = [],
            bind: JsonPath? = nil,
            visibleCount: Int = JsonUISwipeDeck.defaultVisibleCount,
            threshold: Double = JsonUISwipeDeck.defaultThreshold,
            leftLabel: String = JsonUISwipeDeck.defaultLeftLabel,
            rightLabel: String = JsonUISwipeDeck.defaultRightLabel
        ) {
            self.entries = entries
            self.bind = bind
            self.visibleCount = visibleCount
            self.threshold = threshold
            self.leftLabel = leftLabel
            self.rightLabel = rightLabel
        }
    }
}

/// `swipeCards`（仕様 14.4 節）の、指の動きから決めること。レンダラは指の動き・速さ・カードの幅を渡し、ここで決めた値で描く。
/// Kotlin の `JsonUISwipeDeck` と同じ。長さは pt / dp、速さは 1 秒あたりの pt / dp、角度は度。表は `schema/samples/swipe/deck.json`。
public enum JsonUISwipeDeck {
    /// 重ねて描く枚数の既定。
    public static let defaultVisibleCount = 3
    /// 重ねて描く枚数の上限。
    public static let maxVisibleCount = 5
    /// 払い切ったとみなす横の動きの既定（カードの幅に対する割合）。
    public static let defaultThreshold = 0.3
    /// 読み上げの、左へ払う操作の名前の既定。
    public static let defaultLeftLabel = "Swipe left"
    /// 読み上げの、右へ払う操作の名前の既定。
    public static let defaultRightLabel = "Swipe right"
    /// 指を離したときにこの速さ以上で横に動いていれば、`threshold` に届かなくても払い切ったとみなす。
    public static let flingVelocity = 800.0
    /// カードの幅と同じだけ横に動いたときの傾き。動きに比例し、幅を超えたらこれで止める。
    public static let maxRotationDegrees = 12.0
    /// 1 枚下のカードを縮める割合。
    public static let stackScaleStep = 0.05
    /// 1 枚下のカードを下にずらす長さ。
    public static let stackOffsetStep = 12.0
    /// 払い切ったカードを飛ばす先（横の動き）の、カードの幅に対する倍率。
    public static let exitWidthFactor = 1.5
    /// 払い切ったカードを飛ばす時間（ミリ秒。`easeOut`）。飛び終えてから番号を書き、アクションを実行する。
    public static let flyOutMillis = 250
    /// 払い切らずに離したカードを元の位置に戻す時間と、下のカードが 1 枚上がる時間（ミリ秒。`easeOut`）。
    public static let settleMillis = 200

    /// `bind` の値と項目の数 `count` から、いちばん上のカードの番号（0 から）を決めます。`null` は 0。整数は 0〜`count` に収める
    /// （`count` は全部払い終えたことを表し、`empty` を描く。報告しない）。整数でない値は `invalidProp` を `location` に報告して 0。
    public static func top(of value: JsonValue, count: Int, location: String, report: JsonUIIssueReporter?) -> Int {
        switch value {
        case let .number(n) where n.isFinite && n.rounded(.towardZero) == n:
            return Int(min(max(n, 0), Double(max(count, 0))))
        case .null:
            return 0
        default:
            report?(JsonUIIssue(.invalidProp, at: location, "a swipeCards index is an integer"))
            return 0
        }
    }

    /// 描くときのいちばん上の番号。払い終えて書いた番号 `pending`（`bind` の値が変わるまで持つ。描き直しが Store に追いつく前の
    /// 1 コマで、払ったカードが元の位置に戻って見えないように）、`bind` から決めた番号 `bound`、`bind` が無いときにレンダラが持つ番号
    /// `local` の順に使い、0〜`count` に収める。
    public static func current(bound: Int?, local: Int, pending: Int?, count: Int) -> Int {
        min(max(pending ?? bound ?? local, 0), max(count, 0))
    }

    /// 指を離したときに払い切ったか。横の動き `offset` が幅 `width` × `threshold` 以上（逆向きに `flingVelocity` 以上で投げ戻して
    /// いなければ）か、動いた向きに `flingVelocity` 以上の速さ `velocity` なら、その向き。どちらでもない・幅が 0 以下・数でない値は `nil`
    /// （元の位置に戻す）。
    public static func decide(offset: Double, velocity: Double, width: Double, threshold: Double) -> JsonUISwipeDirection? {
        guard offset.isFinite, velocity.isFinite, width.isFinite, width > 0, offset != 0 else { return nil }
        let sign: Double = offset > 0 ? 1 : -1
        let along = velocity * sign
        let passed = (offset * sign >= width * threshold && along > -flingVelocity) || along >= flingVelocity
        guard passed else { return nil }
        return sign > 0 ? .right : .left
    }

    /// 払い切るまでの進み具合（0〜1）。横の動きの大きさを 幅 × `threshold` で割って 1 で止める。幅が 0 以下・数でない値は 0。
    public static func progress(offset: Double, width: Double, threshold: Double) -> Double {
        guard offset.isFinite, width.isFinite, width > 0, threshold > 0 else { return 0 }
        return min(max(abs(offset) / (width * threshold), 0), 1)
    }

    /// `direction` の側に重ねる `leftOverlay` / `rightOverlay` の不透明度。その向きに動いていれば `progress`、そうでなければ 0。
    public static func overlayOpacity(_ direction: JsonUISwipeDirection, offset: Double, width: Double, threshold: Double) -> Double {
        let toward = direction == .right ? offset > 0 : offset < 0
        return toward ? progress(offset: offset, width: width, threshold: threshold) : 0
    }

    /// いちばん上のカードの傾き（度。右へ動けば時計回りが正）。幅に対する横の動きの割合 × `maxRotationDegrees` を ±それで止める。
    public static func rotation(offset: Double, width: Double) -> Double {
        guard offset.isFinite, width.isFinite, width > 0 else { return 0 }
        let r = min(max(offset / width, -1), 1) * maxRotationDegrees
        return r == 0 ? 0 : r
    }

    /// いちばん上から `depth` 枚下（0 がいちばん上）のカードの縮め方。上のカードを動かしている間は、`progress` だけ 1 枚上の形に近づける
    /// （`depth - progress`。0 より上にはしない）。
    public static func stackScale(depth: Int, progress: Double) -> Double {
        1 - stackScaleStep * lifted(depth, progress)
    }

    /// `stackScale(depth:progress:)` と同じ決め方の、下へのずらし。
    public static func stackOffset(depth: Int, progress: Double) -> Double {
        stackOffsetStep * lifted(depth, progress)
    }

    /// 払い切ったカードを飛ばす先の横の位置。
    public static func exitOffset(_ direction: JsonUISwipeDirection, width: Double) -> Double {
        let w = width.isFinite && width > 0 ? width : 0
        return (direction == .right ? 1 : -1) * w * exitWidthFactor
    }

    private static func lifted(_ depth: Int, _ progress: Double) -> Double {
        guard depth > 0 else { return 0 }
        let p = progress.isFinite ? min(max(progress, 0), 1) : 0
        return max(Double(depth) - p, 0)
    }
}

extension PropReader {
    /// `swipeCards` の `props`。`visibleCount` は 1〜5 の整数、`threshold` は 0 より大きく 1 以下の数、`leftLabel`・`rightLabel` は空でない文字。
    func swipeCards() -> JsonUIComponent.SwipeCards {
        let cap = JsonUISwipeDeck.maxVisibleCount
        let visible = read("visibleCount", "an integer from 1 to \(cap)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(cap), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        let threshold = read("threshold", "a number greater than 0 and at most 1") { value -> Double? in
            guard case let .number(n) = value, n > 0, n <= 1 else { return nil }
            return n
        }
        let left = text("leftLabel")
        let right = text("rightLabel")
        return JsonUIComponent.SwipeCards(
            entries: entries(readsSection: false),
            bind: optionalBind(),
            visibleCount: visible ?? JsonUISwipeDeck.defaultVisibleCount,
            threshold: threshold ?? JsonUISwipeDeck.defaultThreshold,
            leftLabel: left.isEmpty ? JsonUISwipeDeck.defaultLeftLabel : left,
            rightLabel: right.isEmpty ? JsonUISwipeDeck.defaultRightLabel : right
        )
    }
}
