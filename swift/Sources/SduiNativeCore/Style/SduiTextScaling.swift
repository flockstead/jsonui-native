/// 利用者の文字の大きさの設定に、どこまで従うか（仕様 12 節の `textScaling`）。書いたノードと子孫の文字に効く。Kotlin の
/// `SduiTextScaling` と同じ。
public enum SduiTextScaling: Sendable, Hashable {
    /// 設定のとおりに拡大する（`"system"`。既定）。外側のノードの指定を打ち消すのにも使う。
    case system
    /// 拡大・縮小しない（`"fixed"`）。
    case fixed
    /// 標準の大きさのこの倍率までは設定に従う（数。1〜`maxScale`）。
    case upTo(Double)

    /// `props` のキー。
    public static let key = "textScaling"
    /// 上限の倍率の上限。
    public static let maxScale = 10.0

    /// 評価済みの値を読みます。読めなければ `nil`（報告は `SduiStyle.resolve` が出す）。
    public static func parse(_ value: JsonValue?) -> SduiTextScaling? {
        switch value {
        case let .string(name)?:
            if name.unicodeScalars.elementsEqual("system".unicodeScalars) { return .system }
            if name.unicodeScalars.elementsEqual("fixed".unicodeScalars) { return .fixed }
            return nil
        case let .number(scale)?: return scale >= 1 && scale <= maxScale ? .upTo(scale) : nil
        default: return nil
        }
    }

    /// 大きさの段（小さい順の倍率 `scales`）のうち、設定の段 `current` にこの指定を当てた段。`standard` は標準（1 倍）の段。
    /// 上限の倍率を超えない、いちばん大きい段にする（`current` より大きくはしない）。
    package func step(current: Int, scales: [Double], standard: Int) -> Int {
        switch self {
        case .system: current
        case .fixed: standard
        case let .upTo(limit): min(current, scales.lastIndex { $0 <= limit } ?? current)
        }
    }
}

/// 枠・`maxLines` に入りきらない文字の切り方（仕様 12 節の `textOverflow`）。Kotlin の `SduiTextOverflow` と同じ。
public enum SduiTextOverflow: String, Sendable, Hashable, CaseIterable {
    /// 最後に見える行の末尾を `…` にする（既定）。
    case ellipsis
    /// `…` を付けず、入る行だけを描く。
    case clip
}
