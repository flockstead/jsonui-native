/// スクロールの位置に合わせて、子の見た目を毎フレーム変える効果（ノードの `scrollEffect`。仕様 13.9 節）。
///
/// 効くのは、自分でスクロールする縦の `scroll` のすぐ中の子だけで、ほかの所では書いても何もしない（`sticky` と同じ）。
/// 位置は `state` に書かず、レンダラの中で毎フレーム ``transform(scrolled:pulled:height:reduceMotion:)`` で見た目に変える
/// （`state` を通さないので、画面は描き直さない）。
public struct JsonUIScrollEffect: Sendable, Hashable {
    /// 先頭より手前へ引っ張った分だけ、下の辺を保って大きくするか（引き伸ばし）。効くのは見えている子のうち最初の子だけ
    /// （`onRefresh` のある `scroll` では効かない）。
    public internal(set) var stretch: Bool
    /// 上へ送った量に掛けて、子を下へずらす割合（0〜1）。0.5 なら子は中身の半分の速さで動く（視差）。既定は 0。
    public internal(set) var parallax: Double
    /// 上へ送った量に合わせて、子の高さの分で消えていくか。
    public internal(set) var fade: Bool

    /// 子に掛ける見た目の変化。拡大は子の下の辺の中央を中心にし、ずらしは拡大の後に掛ける。
    public struct Transform: Sendable, Hashable {
        /// 縦横に同じだけ掛ける倍率（1 以上）。
        public let scale: Double
        /// 下へずらす長さ（pt / dp。0 以上）。
        public let translateY: Double
        /// 不透明度（0〜1）。
        public let opacity: Double

        /// 何も変えない。
        public static let identity = Transform(scale: 1, translateY: 0, opacity: 1)
    }

    /// 子の見た目の変化を決めます。
    /// - Parameters:
    ///   - scrolled: 中身が子の上端を越えて上へ送られた長さ（スクロールの量 − 中身の中での子の上端。負なら 0、子の高さで頭打ち）。
    ///   - pulled: 中身を先頭より手前へ引っ張った長さ（負なら 0）。見えている最初の子でない・`onRefresh` のある `scroll` の子には 0 を渡す。
    ///   - height: 子の高さ。0 以下・有限でなければ何も変えない。
    ///   - reduceMotion: 端末の「視差効果を減らす」（Android は「アニメーションを削除」）。真なら何も変えない。
    public func transform(scrolled: Double, pulled: Double, height: Double, reduceMotion: Bool) -> Transform {
        guard !reduceMotion, height.isFinite, height > 0 else { return .identity }
        // -0 は 0 にそろえる（Kotlin と同じ値を返す）。
        let s = scrolled.isNaN ? 0 : min(max(scrolled, 0), height) + 0
        let d = stretch && pulled.isFinite ? max(pulled, 0) : 0
        return Transform(
            scale: (height + d) / height,
            translateY: s * parallax,
            opacity: fade ? 1 - s / height : 1
        )
    }

    /// `scroll` のすぐ中の子のうち、引き伸ばす子の添字（仕様 13.9 節）。見えている子（`shown` が真）のうち最初の子が、
    /// `sticky` を書かず `stretch` の効果を持つときだけ、その添字。`refreshes`（`onRefresh` で引っ張れる）なら `nil`。
    public static func stretchIndex(children: [JsonUINode], shown: (Int) -> Bool, refreshes: Bool) -> Int? {
        guard !refreshes, let first = children.indices.first(where: shown) else { return nil }
        let child = children[first]
        return child.sticky == nil && child.scrollEffect?.stretch == true ? first : nil
    }

    /// `scroll` のすぐ中の子 `child` に効かせる効果。`sticky` を書いた子には効かせない（仕様 13.9 節）。
    public static func of(_ child: JsonUINode) -> JsonUIScrollEffect? {
        child.sticky == nil ? child.scrollEffect : nil
    }

    /// ノードの `scrollEffect` を読みます。`null`・キーが無い・何も変えない（`stretch`・`fade` が偽で `parallax` が 0）ときは `nil`。
    /// オブジェクトでなければ `<location>` に、`stretch`・`fade` が bool でない・`parallax` が数でないときはその場所に
    /// `invalidNode` を報告します（読めない値は既定値）。`parallax` が 0〜1 の外なら報告して 0〜1 に収めます。
    static func parse(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonUIScrollEffect? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: location, "scrollEffect must be an object"))
            return nil
        }
        func flag(_ key: String) -> Bool {
            guard let v = f[key], v != .null else { return false }
            if case let .bool(b) = v { return b }
            issues.append(JsonUIIssue(.invalidNode, at: "\(location).\(key)", "scrollEffect '\(key)' must be a bool"))
            return false
        }
        let stretch = flag("stretch")
        let fade = flag("fade")
        var parallax = 0.0
        if let v = f["parallax"], v != .null {
            if case let .number(n) = v, n.isFinite {
                parallax = min(max(n, 0), 1) + 0
                if parallax != n {
                    issues.append(JsonUIIssue(.invalidNode, at: "\(location).parallax", "scrollEffect 'parallax' must be between 0 and 1"))
                }
            } else {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).parallax", "scrollEffect 'parallax' must be a number"))
            }
        }
        guard stretch || fade || parallax > 0 else { return nil }
        return JsonUIScrollEffect(stretch: stretch, parallax: parallax, fade: fade)
    }
}
