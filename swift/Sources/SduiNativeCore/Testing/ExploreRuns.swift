import Foundation

/// 1 つの手。イベントを起こす、入力部品に値を入れる、データソースに値が届く、のどれか。
struct Operation {
    let entry: ExploreNode?
    let event: String
    let list: SduiActionList?
    let locals: [String: JsonValue]
    var value: JsonValue? = nil
    var bind: JsonPath? = nil
    var source: String? = nil
    /// ノードでない手（ナビゲーションのバーのボタン・検索欄）の場所と `id`。
    var place: String? = nil
    var placeId: String? = nil
    /// 文字・数・日付の入力（とその確定）の手か。
    var free = false
    /// `menu` の項目・`swipeActions` のボタンを押す手なら、その番号と（`swipeActions` なら）`leading`・`trailing`。
    var pick: Int? = nil
    var side: String? = nil
    /// swipeCards を払う手なら、その報告と `bind` の有無（`bind` に `value` を書いてから `list` を実行する）。
    var deck: DeckSwipe? = nil
    /// `list` の行を並べ替える手（1 行目を 2 行目の後ろへ）か。`bind` に `value` を書いてから `list` を実行する。
    var reorders = false

    /// 手の場所（ノード・バーのボタン・検索欄は場所、データの応答は `data.<名前>`）。
    var at: String { entry?.location ?? place ?? "data.\(source ?? "")" }
}

/// swipeCards を払う手の、いちばん上の番号を決めるときの報告と、`bind` で番号を持つか。
struct DeckSwipe {
    let issues: [SduiIssue]
    let bound: Bool
}

/// アプリへの返事の選び方 1 つ。`arity` 通りのうち `index` 番目を選んだ。`values` は取得の成功の値の候補（取得だけ）。
struct Choice: Sendable {
    enum Kind: Sendable { case custom, fetch, alert, navigate }

    let kind: Kind
    let key: String
    let arity: Int
    let index: Int
    var values: [JsonValue] = []
    /// 取得の失敗の候補（`{"message", "data"}`。取得だけ）。成功の候補の後に数える。
    var failures: [JsonValue] = []

    /// 手順の表の書き方。`navigate` は 0 番が結果なし（戻るだけ）、ほかは `values` の 1 つを開いた画面が返した。結果の候補の無い
    /// `navigate`（1 通りだけ）は手順の表に出さない。Kotlin と同じ。
    var label: String {
        switch kind {
        case .alert: return index == arity - 1 ? "dismiss" : "button:\(index)"
        case .navigate:
            if index == 0 { return "noResult" }
            return values.count == 1 ? "result" : "result:\(index - 1)"
        // 取得は成功・失敗の候補が 2 つ以上あれば何番目かを付ける（成功の後に失敗）。Kotlin と同じ。
        case .fetch:
            if index >= values.count { return failures.count <= 1 ? "failure" : "failure:\(index - values.count)" }
            return values.count == 1 ? "success" : "success:\(index)"
        default: return index == 0 ? "success" : "failure"
        }
    }

    /// 画面のユニットテストの `given.fetch` の 1 つ（取得だけ）。失敗の `data` は `null` なら書かない。Kotlin と同じ。
    var fetchAnswer: JsonValue {
        if index < values.count { return .object(["ok": values[index]]) }
        let failure = index - values.count < failures.count ? failures[index - values.count] : defaultFailure
        let message = failure["message"] ?? .string(failureMessage)
        guard let data = failure["data"], data != .null else { return .object(["fail": message]) }
        return .object(["fail": message, "data": data])
    }

    /// 画面のユニットテストの `given.actions` の値。
    var answer: JsonValue {
        switch kind {
        case .navigate: return .object(["handled": index >= 1 && index - 1 < values.count ? values[index - 1] : .null])
        case .alert: return .object(["handled": index == arity - 1 ? .null : .number(Double(index))])
        default: return index == 0 ? .object(["handled": .null]) : .object(["failed": .string(failureMessage)])
        }
    }
}

/// 決めた選び方 `forced` を順に使い、尽きたら 0 を選んで、選んだものを `made` に残す。
final class Chooser: @unchecked Sendable {
    private let lock = NSLock()
    private let forced: [Int]
    private var stored: [Choice] = []

    init(_ forced: [Int]) {
        self.forced = forced
    }

    var made: [Choice] {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func choose(_ kind: Choice.Kind, _ key: String, _ arity: Int, values: [JsonValue] = [], failures: [JsonValue] = []) -> Int {
        lock.lock()
        defer { lock.unlock() }
        let index = stored.count < forced.count ? min(max(forced[stored.count], 0), arity - 1) : 0
        stored.append(Choice(kind: kind, key: key, arity: arity, index: index, values: values, failures: failures))
        return index
    }
}

/// 1 つの手とアプリへの返事の選び方。`testCodes` は画面のテストの実行器がこの手で報告する `code` の列（手の実行で出た報告と、
/// 実行器ではレンダラが無いので報告になる `scrollTo`・`focus`・`swipeCard`）。
struct Trace {
    let op: Operation
    let choices: [Choice]
    var testCodes: [String] = []
    /// `onResult` が 1 つの手の上限を超えて続いたか（画面のテストの実行器では手順の失敗になるので、テストに書かない）。Kotlin と同じ。
    var overflow = false

    var step: SduiScreenExploreStep {
        // swipeCards を払う手・行を並べ替える手の value は bind に書く値（探索の中のこと）なので、手順の表には出さない。Kotlin と同じ。
        SduiScreenExploreStep(
            node: op.entry?.node.id ?? op.placeId, location: op.at, event: op.event, outcomes: choices.filter { $0.arity > 1 || $0.kind != .navigate }.map(\.label),
            value: op.deck != nil || op.reorders ? nil : op.value
        )
    }
}

/// `custom` は成功・失敗、`alert` はボタンのどれか・閉じる、ほかは処理した（返事 `null`）。`navigate` の `onResult` は `sink` に渡し、
/// `root` でなく `onResult` を書いたものは、行き先の `results`（開いた画面が `back` で返す値の候補）のどれかを返した・結果なしを選ぶ
/// （選んだ値と `onResult` は `sink` に積み、手の後に走らせる。画面のユニットテストの実行器と同じ）。どの `navigate` も選び方を
/// 1 つ残す（テストの `given.actions` の `navigate` を呼ばれた順の列で書くため）。`back` が返す値（`null` でないもの）も `sink` に渡す。
/// Kotlin と同じ。
struct ExploreHandler: SduiActionHandler {
    let chooser: Chooser
    let sink: ExploreSink
    /// 行き先の名前（UTF-16 の並びで比べる。Kotlin と同じく正規化しない）→ 開いた画面が返しうる値。
    var results: [[UInt16]: [JsonValue]] = [:]

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .navigate(route, _, presentation, onResult):
            sink.append(result: onResult)
            let waits = presentation != .root && !(onResult.steps.isEmpty && onResult.finally.isEmpty)
            let values = waits ? route.stringValue.flatMap { results[Array($0.utf16)] } ?? [] : []
            let i = chooser.choose(.navigate, "navigate", values.count + 1, values: values)
            if i >= 1, i - 1 < values.count { sink.deliver(onResult, values[i - 1]) }
            return .handled()
        case let .back(result):
            if let result, result != .null { sink.append(returned: result) }
            return .handled()
        case let .custom(name, _, _, _):
            return chooser.choose(.custom, "custom:\(name)", 2) == 0 ? .handled() : .failed(SduiError(failureMessage))
        case let .alert(_, _, buttons, _):
            let i = chooser.choose(.alert, action.typeName, buttons.count + 1)
            return .handled(i == buttons.count ? .null : .number(Double(i)))
        default:
            return .handled()
        }
    }
}

/// `request` は当たる見本のそれぞれでの成功（見本が無ければ値 `null`）と、当たる失敗の見本のそれぞれでの失敗（無ければ決まった失敗 1 つ）。
struct ExploreFetcher: SduiDataFetcher {
    let chooser: Chooser
    let requests: [JsonValue]

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let found = ExploreInputs.requestSamples(requests, request)
        let samples = found.isEmpty ? [JsonValue.null] : found
        let errors = ExploreInputs.requestErrors(requests, request)
        let failures = errors.isEmpty ? [defaultFailure] : errors
        let index = chooser.choose(.fetch, "request", samples.count + failures.count, values: samples, failures: failures)
        if index < samples.count { return samples[index] }
        let failure = failures[index - samples.count]
        throw SduiError(failure["message"]?.stringValue ?? failureMessage, data: failure["data"] ?? .null)
    }
}

/// 見つけたもの（テストの `name` と確かめ）。`stepIssueAt` は手の実行で出た報告の、手順の `testCodes` を並べた中の位置
/// （実行器も報告するので `expect.issues` で確かめられる）。Kotlin の `Check` と同じ。
struct ExploreCheck {
    let kind: SduiScreenExploreFinding.Kind
    let code: String
    let location: String
    var stepIssueAt: Int?

    /// 何を見つけたかと、テストが何を確かめるか。報告（手の実行で出たもの）だけは `expect.issues` で確かめ、ほかは実行器が見ない
    /// （評価は黙って `null`）ので、直した後の様子を書き足すよう書く。Kotlin の `testName` と同じ文。
    var testName: String {
        switch kind {
        case .issue where stepIssueAt != nil: return "報告 \(code)（\(location)）が出ないこと"
        case .issue: return "報告 \(code)（\(location)）は描くときの評価で出るので確かめない。直した後の表示を expect に足す"
        case .undefinedRead: return "\(code) を読む（\(location)）のは確かめない。直した後の表示を expect に足す"
        case .typeMismatch: return "型の合わない \(code)（\(location)）は確かめない。直した後の表示を expect に足す"
        case .deadEnd: return "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す"
        case .visibleOverlap: return "\(location) の子 \(code) が同時に出る。出ないはずの子を expect の hidden に足す"
        case .neverOperable: return "\(kind.rawValue) \(code)（\(location)）"
        }
    }
}
