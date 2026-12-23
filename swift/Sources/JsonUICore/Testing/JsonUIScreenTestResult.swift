/// 画面ドキュメントのユニットテストの 1 つの失敗（仕様 `docs/spec/screen-tests.md`）。
public struct JsonUIScreenTestFailure: Sendable, Hashable {
    /// 何の確かめか。`step` は手順そのもの（書き方の誤り・押せないノードなど）、ほかは `expect` のキー。
    public enum Check: String, Sendable, Hashable, CaseIterable {
        /// 手順そのもの。
        case step
        /// `expect.state`。
        case state
        /// `expect.visible`。
        case visible
        /// `expect.hidden`。
        case hidden
        /// `expect.enabled`。
        case enabled
        /// `expect.disabled`。
        case disabled
        /// `expect.text`。
        case text
        /// `expect.props`。
        case props
        /// `expect.actions`。
        case actions
        /// `expect.requests`。
        case requests
        /// `expect.issues`。
        case issues
    }

    /// 失敗した手順の番号（`steps` の添字。テストそのもの・`given` の誤りは -1）。
    public let step: Int
    /// 何の確かめか。
    public let check: Check
    /// 確かめた先（`state` は `state.` から始まるパス、`visible`・`hidden`・`text` はノードの `id`、手順の失敗は指したノードの `id`、ほかは空）。
    public let target: String
    /// 人が読む説明。両実装で同じ文言は約束しない。
    public let message: String

    public init(step: Int, check: Check, target: String, message: String) {
        self.step = step
        self.check = check
        self.target = target
        self.message = message
    }
}

/// 画面ドキュメントのユニットテストの結果。`failures` が空なら通った。
public struct JsonUIScreenTestResult: Sendable, Hashable {
    /// テストの `name`（書いていなければ `nil`）。
    public let name: String?
    /// 失敗の列（手順の順）。
    public let failures: [JsonUIScreenTestFailure]
    /// 失敗が 1 つも無い。
    public var passed: Bool { failures.isEmpty }

    public init(name: String?, failures: [JsonUIScreenTestFailure]) {
        self.name = name
        self.failures = failures
    }
}
