import Foundation

/// 行の端のどちら側のボタンか（`swipeActions` の `leading`・`trailing`。仕様 14.1 節）。
public enum JsonUISwipeSide: String, Sendable, Hashable {
    /// 行の始まりの側（左から右の言語では左）。行を書き終わりの向きへずらすと出る。
    case leading
    /// 行の終わりの側（左から右の言語では右）。行を書き始めの向きへずらすと出る。
    case trailing
}

/// 指を離したときに行が落ち着く先（``JsonUISwipeGesture/settle(_:velocity:leading:trailing:fullSwipe:width:)``）。
public enum JsonUISwipeSettle: Sendable, Hashable {
    /// 閉じる（ずれ 0）。
    case closed
    /// その側のボタンを出したまま止める。
    case open(JsonUISwipeSide)
    /// 払い切った。その側の先頭（行の端に近い）のボタンを押したのと同じにする（`fullSwipe`）。
    case full(JsonUISwipeSide)
}

/// 一覧の行を横に払う操作（`swipeActions`。仕様 14.1 節）の判定。払っている間の行のずれと、指を離したときの落ち着く先を決める
/// 純粋な関数で、両プラットフォームで同じ値になる（表は `schema/samples/lists/swipe.json`）。
///
/// ずれ（offset）は pt / dp で、行の書き終わりの向き（左から右の言語では右）が正。正なら `leading` のボタンが、負なら
/// `trailing` のボタンが出る。描くときに右から左の言語の向きに直すのは描く側。
public enum JsonUISwipeGesture {
    /// 指を離した後に、落ち着く先へ動かす長さ（ミリ秒）。速さの変わり方は easeOut（3 次ベジェ 0, 0, 0.58, 1）。
    /// 払い切ったときは、行の幅まで動かし終えてから閉じ始める。
    public static let settleMillis = 250
    /// ボタン 1 つの幅。
    static let buttonWidth: Double = 74
    /// `fullSwipe` で、行の幅のこの割合以上ずらして離したら払い切ったとみなす。
    static let fullSwipeRatio: Double = 0.6
    /// 指を離したときの速さ（pt / dp 毎秒）がこれ以上なら、ずれの大きさによらずその向きへ開く・閉じる。
    static let flingVelocity: Double = 300
    /// `fullSwipe` でないとき、ボタンの幅を越えて引いた分のうち動かす割合。
    static let resistance: Double = 0.25

    /// `count` 個のボタンを出し切ったときのずれの大きさ。
    public static func revealWidth(_ count: Int) -> Double {
        buttonWidth * Double(max(count, 0))
    }

    /// 片側の `count` 個のボタンの幅（行の端に近い方から）。出した幅 `revealed` を等分し、`fullSwipe` でボタンの幅を越えたら
    /// 先頭のボタンが残りを取ります。`revealed` が 0 以下・数でなければすべて 0、`count` が 0 以下なら空。
    public static func buttonWidths(count: Int, revealed: Double, fullSwipe: Bool) -> [Double] {
        guard count > 0 else { return [] }
        guard revealed.isFinite, revealed > 0 else { return Array(repeating: 0, count: count) }
        if fullSwipe, revealed > revealWidth(count) {
            return [revealed - buttonWidth * Double(count - 1)] + Array(repeating: buttonWidth, count: count - 1)
        }
        return Array(repeating: revealed / Double(count), count: count)
    }

    /// 指の動きから決めたずれ `raw`（落ち着いていたずれ + 指の動き）を、描くずれに収めます。ボタンの無い側には動かず、
    /// `fullSwipe` なら行の幅 `width` まで指に付いて動き、そうでなければボタンの幅を越えた分は ``resistance`` だけ動きます。
    /// 幅が 0 以下・数でないときは `fullSwipe` を使いません。数でない `raw` は 0。
    public static func dragged(_ raw: Double, leading: Int, trailing: Int, fullSwipe: Bool, width: Double) -> Double {
        guard raw.isFinite, raw != 0 else { return 0 }
        let count = raw > 0 ? leading : trailing
        guard count > 0 else { return 0 }
        let sign: Double = raw > 0 ? 1 : -1
        let magnitude = abs(raw)
        if fullSwipe, usable(width) { return sign * min(magnitude, width) }
        let reveal = revealWidth(count)
        if magnitude <= reveal { return sign * magnitude }
        return sign * (reveal + (magnitude - reveal) * resistance)
    }

    /// 指を離したときのずれ `offset` と速さ `velocity`（pt / dp 毎秒。書き終わりの向きが正）から、落ち着く先を決めます。
    /// `fullSwipe` で行の幅の ``fullSwipeRatio`` 以上なら払い切り、開く向きに ``flingVelocity`` 以上の速さなら開き、閉じる向きに
    /// それ以上なら閉じ、それ以外はその側のボタン全部の幅の半分以上ずれていれば開きます。数でない `offset` は閉じ、`NaN` の速さは 0 とみなします。
    public static func settle(
        _ offset: Double, velocity: Double, leading: Int, trailing: Int, fullSwipe: Bool, width: Double
    ) -> JsonUISwipeSettle {
        guard offset.isFinite, offset != 0 else { return .closed }
        let side: JsonUISwipeSide = offset > 0 ? .leading : .trailing
        let count = offset > 0 ? leading : trailing
        guard count > 0 else { return .closed }
        let magnitude = abs(offset)
        if fullSwipe, usable(width), magnitude >= width * fullSwipeRatio { return .full(side) }
        let v = velocity.isNaN ? 0 : velocity
        let opening = offset > 0 ? v : -v
        if opening <= -flingVelocity { return .closed }
        if opening >= flingVelocity { return .open(side) }
        return magnitude >= revealWidth(count) / 2 ? .open(side) : .closed
    }

    /// 落ち着く先 `settle` のずれ。閉じれば 0、開けばその側のボタンの幅、払い切れば行の幅（使えない幅ならボタンの幅）。
    public static func offset(of settle: JsonUISwipeSettle, leading: Int, trailing: Int, width: Double) -> Double {
        switch settle {
        case .closed:
            return 0
        case let .open(side):
            return sign(side) * revealWidth(side == .leading ? leading : trailing)
        case let .full(side):
            return sign(side) * (usable(width) ? width : revealWidth(side == .leading ? leading : trailing))
        }
    }

    private static func sign(_ side: JsonUISwipeSide) -> Double {
        side == .leading ? 1 : -1
    }

    private static func usable(_ width: Double) -> Bool {
        width.isFinite && width > 0
    }
}
