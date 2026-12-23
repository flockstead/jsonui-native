import Foundation

/// 報告と評価の印を受け取る先（報告は `@Sendable` なので、鍵をかけて足す）。
final class ExploreSink: @unchecked Sendable {
    private let lock = NSLock()
    private var storedIssues: [JsonUIIssue] = []
    private var storedNotes: [JsonUIEvaluationNote] = []
    private var storedResults: [JsonUIActionList] = []
    private var storedTestCodes: [String] = []
    private var storedSlots: [Int] = []
    private var storedDelivered: [(JsonUIActionList, JsonValue)] = []
    private var storedReturns: [JsonValue] = []

    var issues: [JsonUIIssue] {
        lock.lock()
        defer { lock.unlock() }
        return storedIssues
    }

    var notes: [JsonUIEvaluationNote] {
        lock.lock()
        defer { lock.unlock() }
        return storedNotes
    }

    /// たどった `navigate` の `onResult`（走らせずに、書く `state` を読む）。
    var results: [JsonUIActionList] {
        lock.lock()
        defer { lock.unlock() }
        return storedResults
    }

    func append(result: JsonUIActionList) {
        lock.lock()
        storedResults.append(result)
        lock.unlock()
    }

    /// 開いた画面が返した値を待つ `onResult` と、その値（手の後に順に走らせる）。先頭を取り出す。
    var hasDelivered: Bool {
        lock.lock()
        defer { lock.unlock() }
        return !storedDelivered.isEmpty
    }

    func takeDelivered() -> (JsonUIActionList, JsonValue)? {
        lock.lock()
        defer { lock.unlock() }
        return storedDelivered.isEmpty ? nil : storedDelivered.removeFirst()
    }

    func deliver(_ onResult: JsonUIActionList, _ result: JsonValue) {
        lock.lock()
        storedDelivered.append((onResult, result))
        lock.unlock()
    }

    /// 手の中で `back` が返した値（`null` でないもの。返った順）。
    var returns: [JsonValue] {
        lock.lock()
        defer { lock.unlock() }
        return storedReturns
    }

    func append(returned: JsonValue) {
        lock.lock()
        storedReturns.append(returned)
        lock.unlock()
    }

    /// 画面のテストの実行器が同じ手で報告する `code` の列（#1484）。報告のほかに、実行器ではレンダラが無いので報告になる
    /// `scrollTo`・`focus`・`swipeCard` の `actionNotHandled` も入る。`slots` は `issues` のそれぞれの、この列の中の位置。
    var testCodes: [String] {
        lock.lock()
        defer { lock.unlock() }
        return storedTestCodes
    }

    var slots: [Int] {
        lock.lock()
        defer { lock.unlock() }
        return storedSlots
    }

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        storedIssues.append(issue)
        storedSlots.append(storedTestCodes.count)
        storedTestCodes.append(issue.code.rawValue)
        lock.unlock()
    }

    /// 探索では走ったことにするが、画面のテストの実行器では報告になるアクション（`scrollTo`・`focus`・`swipeCard`）。
    func appendRendererOnly() {
        lock.lock()
        storedTestCodes.append(JsonUIIssue.Code.actionNotHandled.rawValue)
        lock.unlock()
    }

    func append(_ note: JsonUIEvaluationNote) {
        lock.lock()
        storedNotes.append(note)
        lock.unlock()
    }
}

/// アクションの列が書く `state` を、走らせずに読む（`navigate` の `onResult` のように、たどらない値で書くもの）。Kotlin の
/// `ExploreResults` と同じ。
enum ExploreResults {
    /// `list` の中（入れ子の `if`・`request`・`custom` の結果・`alert` のボタン・`navigate` の `onResult`・`call` の先）の
    /// `setState` が書く `state` の 1 段目のキー（`state.coupon`）。パスが `${}` で始まって 1 段目が決まらないものは数えない。
    static func stateWrites(_ list: JsonUIActionList, named: [String: JsonUIActionList]) -> Set<String> {
        var out = Set<String>()
        var called = Set<String>()
        func visit(_ actions: JsonUIActionList) {
            for action in actions.steps + actions.finally {
                switch action {
                case let .setState(path, _):
                    if let key = firstKey(path) { out.insert("state.\(key)") }
                case let .if(_, then, otherwise):
                    visit(then)
                    visit(otherwise)
                case let .request(_, onSuccess, onFailure), let .custom(_, _, onSuccess, onFailure):
                    visit(onSuccess)
                    visit(onFailure)
                case let .alert(_, _, buttons, _):
                    for button in buttons { visit(button.onTap) }
                case let .navigate(_, _, _, onResult):
                    visit(onResult)
                case let .call(name, _):
                    // 名前付きのアクションは 1 回だけ見る（呼び合っても止まる）。
                    if called.insert(name).inserted, let list = named[name] { visit(list) }
                default:
                    break
                }
            }
        }
        visit(list)
        return out
    }

    private static func firstKey(_ path: JsonUIStatePath) -> String? {
        switch path {
        case let .fixed(path):
            return path.segments.first
        case let .template(template):
            let head = String(template.prefix { $0 != "." && $0 != "[" })
            return head.isEmpty || head.contains("${") ? nil : head
        }
    }
}
