/// 画面の回転・プロセスの作り直しで `state` を保存して戻すときの、保存する文字列と戻す値（仕様 2.1 節。設計の決定 5）。
///
/// 保存する文字列は `{"initial": 文書の初めの state, "state": 今の state}` の正規化した JSON。戻すのは、読めて、
/// `initial` が今の文書の初めの `state` と同じ（`strictlyEquals`）ときの `state` だけ（サーバが画面を変えた後に、
/// 前の形の値を戻さない）。`data`・`env` は保存しない（取り直す・アプリが渡し直す）。
public enum JsonUIStateSnapshot {
    /// 保存する文字列の上限（UTF-8 のバイト数）。Android の保存先（`Bundle`）と同じ値にそろえる。
    public static let maxBytes = 65_536

    /// 報告の場所。
    private static var location: String { JsonUIStore.stateScope }

    /// 保存する文字列を作ります。UTF-8 で `maxBytes` を超えるなら `invalidState` を報告して `nil`（保存しない。戻すと初めの値）。
    /// 包んだ文字列の入れ子が JSON の読み方の上限（512）を超えて読み戻せないときも、同じく報告して `nil`
    /// （`setState` は深さ 512 の `state` を通すが、包むと 1 段深くなる）。
    public static func encode(
        initial: JsonValue, state: JsonValue, report: JsonUIIssueReporter?, maxBytes: Int = maxBytes
    ) -> String? {
        let text = JsonValue.object(["initial": initial, "state": state]).canonicalJSON
        if text.utf8.count > maxBytes {
            report?(JsonUIIssue(.invalidState, at: location, "the state is too large to save"))
            return nil
        }
        if nestingDepth(of: text) > JsonParser.maxDepth {
            report?(JsonUIIssue(.invalidState, at: location, "the state is nested too deeply to save"))
            return nil
        }
        return text
    }

    /// JSON の文字列の、オブジェクト・配列の入れ子の深さ（文字列の中の括弧は数えない）。再帰しない。
    static func nestingDepth(of text: String) -> Int {
        var depth = 0
        var deepest = 0
        var inString = false
        var escaped = false
        for byte in text.utf8 {
            if inString {
                if escaped {
                    escaped = false
                } else if byte == UInt8(ascii: "\\") {
                    escaped = true
                } else if byte == UInt8(ascii: "\"") {
                    inString = false
                }
                continue
            }
            switch byte {
            case UInt8(ascii: "\""): inString = true
            case UInt8(ascii: "{"), UInt8(ascii: "["):
                depth += 1
                deepest = Swift.max(deepest, depth)
            case UInt8(ascii: "}"), UInt8(ascii: "]"): depth -= 1
            default: break
            }
        }
        return deepest
    }

    /// 保存した `text` から戻す `state` を返します。`initial` が今の文書の初めの `state` と違えば、報告せずに `nil`。
    /// 大きすぎる・読めない・形が違うときは `invalidState` を報告して `nil`（どちらも初めの値で描く）。
    public static func decode(
        _ text: String, initial: JsonValue, report: JsonUIIssueReporter?, maxBytes: Int = maxBytes
    ) -> JsonValue? {
        func invalid(_ message: String) -> JsonValue? {
            report?(JsonUIIssue(.invalidState, at: location, message))
            return nil
        }
        if text.utf8.count > maxBytes { return invalid("the saved state is too large") }
        let saved: JsonValue
        do {
            saved = try JsonValue.parse(text)
        } catch {
            return invalid("the saved state is not JSON: \(error)")
        }
        guard case .object = saved else { return invalid("the saved state is not an object") }
        guard let savedInitial = saved["initial"] else { return invalid("the saved state has no initial state") }
        guard let state = saved["state"] else { return invalid("the saved state has no state") }
        guard case .object = state else { return invalid("the saved state is not an object") }
        // `nil` を三項演算子に書くと JsonValue の nil リテラル（.null）になり、「戻さない」が「null を戻す」に化ける。
        guard savedInitial.strictlyEquals(initial) else { return Optional.none }
        return state
    }
}
