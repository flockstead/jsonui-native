/// `async` ノードが描くスロット。
public enum JsonUIAsyncPhase: String, Sendable, Hashable, CaseIterable {
    /// `content`。
    case content
    /// `loading`（無ければアプリの既定のプレースホルダ）。
    case loading
    /// `error`（無ければアプリの既定のプレースホルダ）。
    case error

    /// `data.<source>` の値（`{status, value, error}`。未公開なら `nil`）から決めます。
    ///
    /// - `success` なら `content`。
    /// - `idle`・`loading`・`error` でも `value` が `null` でなければ `content`（再取得中・失敗後も前の値を出し続け、画面がちらつかない）。
    /// - `value` が無く、`error` なら `error`、`idle`・`loading` なら `loading`。
    /// - 知らない状態・形が違うものは `loading`。
    public static func of(_ published: JsonValue?) -> JsonUIAsyncPhase {
        guard let published, case .object = published else { return .loading }
        let hasValue = !(published["value"]?.isNull ?? true)
        switch published["status"]?.stringValue.flatMap(JsonUIDataSourceState.Status.init(rawValue:)) {
        case .success: return .content
        case .idle, .loading: return hasValue ? .content : .loading
        case .error: return hasValue ? .content : .error
        case nil: return .loading
        }
    }
}
