/// `image` の枠のうち、JSON で大きさが決まらない向き（仕様 13 節）。
///
/// 画像の大きさは JSON だけで決め、読み込んだ画像の大きさ・アプリの画像ローダーの描き方では変えない（読み込みの前後と OS で
/// 大きさが変わらないように）。`width` も `aspectRatio` も無ければ幅を 0、`height` も `aspectRatio` も無ければ高さを 0 にする。
/// 0 にした向きは `invalidProp`（`<props>.width`・`<props>.height`）を報告する。
public struct JsonUIImageFrame: Sendable, Hashable {
    /// 幅を 0 にするか。
    public var zeroWidth: Bool
    /// 高さを 0 にするか。
    public var zeroHeight: Bool

    public init(zeroWidth: Bool, zeroHeight: Bool) {
        self.zeroWidth = zeroWidth
        self.zeroHeight = zeroHeight
    }

    /// 評価済みのスタイルから決めます。`location` は `props` の場所。
    public static func resolve(_ style: JsonUIStyle, location: String, report: JsonUIIssueReporter?) -> JsonUIImageFrame {
        let frame = JsonUIImageFrame(
            zeroWidth: style.width == nil && style.aspectRatio == nil,
            zeroHeight: style.height == nil && style.aspectRatio == nil
        )
        if frame.zeroWidth {
            report?(JsonUIIssue(.invalidProp, at: "\(location).width", "an image needs a width or an aspectRatio (its width is 0)"))
        }
        if frame.zeroHeight {
            report?(JsonUIIssue(.invalidProp, at: "\(location).height", "an image needs a height or an aspectRatio (its height is 0)"))
        }
        return frame
    }
}
