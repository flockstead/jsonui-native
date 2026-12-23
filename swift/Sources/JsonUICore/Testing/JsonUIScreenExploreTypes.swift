import Foundation

// 状態の網羅検査（JsonUIScreenExplorer.swift）の公開の型。1 ファイル 1,000 行の決まりのために分けた。

/// 画面の状態をたどる上限（仕様 `docs/spec/screen-explore.md`）。Kotlin の `JsonUIScreenExploreLimits` と同じ。
public struct JsonUIScreenExploreLimits: Sendable, Hashable {
    /// 初めの状態から数えた手数の上限。
    public var maxDepth: Int
    /// たどる状態（state・data・env の値の組）の数の上限。
    public var maxStates: Int
    /// 1 つの状態で 1 つのイベントを、アプリの返事（成功・失敗・ボタン）を変えて走らせる回数の上限。
    public var maxRuns: Int

    public init(maxDepth: Int = 6, maxStates: Int = 500, maxRuns: Int = 16) {
        self.maxDepth = maxDepth
        self.maxStates = maxStates
        self.maxRuns = maxRuns
    }
}

/// 1 手。`node` はノードの `id`（無ければ `nil`）、`location` はノードの場所（`body.children.0`。データの応答なら `data.<名前>`）、
/// `event` はイベントの名前（入力は `input`、データの応答は `data`）、`outcomes` はその手の中でアプリに渡ったアクションへの返事を順に
/// （`success`・`failure`・`button:<番号>`・`dismiss`）、`value` は入れた値・届いたデータソースの値（ほかは `nil`）。
public struct JsonUIScreenExploreStep: Sendable, Hashable {
    public let node: String?
    public let location: String
    public let event: String
    public let outcomes: [String]
    public let value: JsonValue?

    public init(node: String?, location: String, event: String, outcomes: [String], value: JsonValue? = nil) {
        self.node = node
        self.location = location
        self.event = event
        self.outcomes = outcomes
        self.value = value
    }
}

/// 見つけたもの 1 つ。種類・コード・場所の意味は Kotlin の `JsonUIScreenExploreFinding` と同じ（仕様の「見つけるもの」）。
public struct JsonUIScreenExploreFinding: Sendable, Hashable {
    /// 見つけたものの種類。
    public enum Kind: String, Sendable, Hashable, CaseIterable {
        /// 実行・評価の報告。
        case issue
        /// 無いキーを読んだ。
        case undefinedRead
        /// 型の合わない演算。
        case typeMismatch
        /// 初めは押せたのに、押せるものが 1 つも無くなった。
        case deadEnd
        /// どの状態でも押せないノード。
        case neverOperable
        /// 同じ値で出し分けている兄弟が 2 つ以上同時に出た。
        case visibleOverlap
    }

    /// 見つけたものの種類。
    public let kind: Kind
    /// `issue` は報告の種類、`undefinedRead` は読んだパス、`typeMismatch` は演算子、`deadEnd` は空、`neverOperable` はノードの `id`、
    /// `visibleOverlap` は同時に出た兄弟の添字（`1,2`）。
    public let code: String
    /// 報告・式の場所。
    public let location: String
    public let message: String
    /// 初めの状態からの手順（幅優先で最初に見つけたもの＝一番短い手数）。
    public let steps: [JsonUIScreenExploreStep]
    /// 同じ手順の画面のユニットテスト（`{given, steps}`。最後に手順を終えた後の `state` を `expect` で確かめる）。書けなければ `nil`。
    public let test: JsonValue?
}

/// 状態をたどった結果。`truncated` が `true` なら上限で打ち切った。`states` はたどった状態の数。
/// `truncatedBy` は当たった上限（``Limit`` の並びの順。どれを上げればよいか。時間切れで止めたときは空）。
public struct JsonUIScreenExploreResult: Sendable, Hashable {
    /// 探索の上限（`JsonUIScreenExploreLimits` の名前）。
    public enum Limit: String, Sendable, Hashable, CaseIterable {
        /// 手順の長さ。
        case maxDepth
        /// たどる状態の数。
        case maxStates
        /// 手を実行する回数。
        case maxRuns
    }

    public let findings: [JsonUIScreenExploreFinding]
    public let states: Int
    public let truncated: Bool
    public let truncatedBy: [Limit]
    /// 値の候補を作れず、どの状態でも値を入れなかった入力部品（場所の順）。その入力の先はたどっていない。
    public let notExplored: [JsonUIScreenExploreSkippedInput]
    /// たどった手で `back` が返した値（`null` でないもの。見つけた順、同じ値は 1 つ、``JsonUIScreenExplorer/maxReturns`` 個まで）。この画面を
    /// 開く画面の探索の `results` に渡す。
    public let returns: [JsonValue]
}
