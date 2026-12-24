import Foundation
import XCTest
@testable import SduiNativeCore

/// アプリへの呼び出しの記録（ハンドラ・Fetcher・reload の順番をまとめて見る）。
@MainActor
final class CallLog {
    var calls: [String] = []
}

/// 表の `handler` のとおりに返すハンドラ。
struct ScriptedHandler: SduiActionHandler {
    let log: CallLog
    let responses: [String: JsonValue]

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        log.calls.append("\(action.typeName) \(Self.describe(action).canonicalJSON)")
        var key = action.typeName
        if case let .custom(name, _, _, _) = action { key = "custom:\(name)" }
        return Self.result(responses[key])
    }

    /// 表の返事（`{handled: 値}` / `{failed: 文言, data: 値}` / それ以外）を結果にする。
    static func result(_ response: JsonValue?) -> SduiActionResult {
        guard let response else { return .notHandled }
        if let handled = response["handled"] { return .handled(handled) }
        if let message = response["failed"]?.stringValue { return .failed(SduiError(message, data: response["data"] ?? .null)) }
        return .notHandled
    }

    /// 評価し終えたアクションの中身（表の calls の形）。
    static func describe(_ action: SduiAction) -> JsonValue {
        switch action {
        case let .navigate(route, params, presentation, onResult):
            // detents は sheet のときだけ、transition は標準でないときだけ、onResult は空でないときだけ（列の長さ）書く（ほかの行の calls の形を変えない）。
            {
                var fields: [String: JsonValue] = ["route": route, "params": params, "presentation": .string(presentation.rawValue)]
                if case let .sheet(sheet) = presentation { fields["detents"] = .array(sheet.detents.map { .string($0.rawValue) }) }
                if presentation.transition != .standard { fields["transition"] = .string(presentation.transition.rawValue) }
                if !onResult.isEmpty { fields["onResult"] = .number(Double(onResult.steps.count)) }
                return .object(fields)
            }()
        case let .openURL(url): ["url": url]
        // result は書いたときだけ書く。
        case let .back(result): result.map { ["result": $0] } ?? [:]
        case let .track(name, params): ["name": name, "params": params]
        case let .custom(name, params, _, _): ["name": .string(name), "params": params]
        case let .alert(title, message, buttons, style):
            // style は actionSheet のときだけ書く（ほかの行の calls の形を変えない）。
            {
                var fields: [String: JsonValue] = [
                    "title": title, "message": message,
                    "buttons": .array(buttons.map { ["label": $0.label, "role": .string($0.role.rawValue)] }),
                ]
                if style != .alert { fields["style"] = .string(style.rawValue) }
                return .object(fields)
            }()
        case let .toast(message): ["message": message]
        case let .share(text, url): ["text": text, "url": url]
        case let .copy(text): ["text": text]
        case let .haptic(style): ["style": .string(style.rawValue)]
        case .openSettings, .requestReview: [:]
        case let .unknown(_, params): params
        default: .null
        }
    }
}

/// 表の `fetch` の返事を順に返す Fetcher。
actor ScriptedFetcher: SduiDataFetcher {
    let log: CallLog
    var responses: [JsonValue]

    init(log: CallLog, responses: [JsonValue]) {
        self.log = log
        self.responses = responses
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let line = "fetch \(request.canonicalJSON)"
        await MainActor.run { log.calls.append(line) }
        guard !responses.isEmpty else { throw SduiError("no more responses") }
        let response = responses.removeFirst()
        if let ok = response["ok"] { return ok }
        if let other = response["throw"]?.stringValue { throw OtherError(text: other) }
        throw SduiError(response["fail"]?.stringValue ?? "", data: response["data"] ?? .null)
    }
}

/// SduiError でないエラー。
struct OtherError: Error {
    let text: String
}

/// 時間切れ付きで待つ。時間切れなら `nil`。
@MainActor
func withTimeout<T: Sendable>(_ seconds: Double = 5, _ body: @escaping @MainActor @Sendable () async -> T) async -> T? {
    await withTaskGroup(of: T?.self) { group in
        group.addTask { await body() }
        group.addTask {
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            return nil
        }
        let first = await group.next() ?? nil
        group.cancelAll()
        return first
    }
}

/// 表の `data`（画面の data）と `layers`（外側から順のノードの data）を Store に入れ、いちばん内側から見える範囲を返す。
@MainActor
private func dataScope(_ c: JsonValue, in store: SduiStore) -> SduiDataScope {
    for (key, value) in c["data"]?.objectValue ?? [:] { store.setData(value, for: key) }
    var scope = SduiDataScope()
    for (i, layer) in (c["layers"]?.arrayValue ?? []).enumerated() {
        let values = layer.objectValue ?? [:]
        for (key, value) in values { store.setData(value, for: key, owner: "layer\(i)") }
        scope = scope.entering(owner: "layer\(i)", names: values.keys)
    }
    return scope
}

final class ActionTableTests: XCTestCase {
    @MainActor
    func testActionTables() async throws {
        let files = try Samples.files("actions")
        XCTAssertFalse(files.isEmpty, "action tables are missing")
        var total = 0
        for file in files {
            let table = try Samples.load(file)
            let cases = try XCTUnwrap(table["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                var parseIssues: [SduiIssue] = []
                let list = SduiActionList.parse(c["run"], location: "run", issues: &parseIssues)
                var actions: [String: SduiActionList] = [:]
                for (key, value) in c["actions"]?.objectValue ?? [:] {
                    actions[key] = SduiActionList.parse(value, location: "actions.\(key)", issues: &parseIssues)
                }
                XCTAssertEqual(parseIssues.map(\.key), (c["parseIssues"]?.arrayValue ?? []).compactMap(\.stringValue), name)

                let log = CallLog()
                let collector = IssueCollector()
                let store = SduiStore(state: c["state"] ?? .object([:]))
                let fetcher = c["fetch"].map { ScriptedFetcher(log: log, responses: $0.arrayValue ?? []) }
                let runner = SduiActionRunner(
                    store: store,
                    actions: actions,
                    handler: ScriptedHandler(log: log, responses: c["handler"]?.objectValue ?? [:]),
                    fetcher: fetcher,
                    functions: testFunctions,
                    report: collector.report,
                    strings: SduiStrings(try (c["strings"]?.objectValue ?? [:]).mapValues { try XCTUnwrap($0.stringValue, "\(name): strings must be strings") }),
                    reload: c["reload"].map { response in
                        { @MainActor source in
                            log.calls.append("reload \(JsonValue.object(["source": .string(source)]).canonicalJSON)")
                            return ScriptedHandler.result(response)
                        }
                    },
                    loadMore: c["loadMore"].map { response in
                        { @MainActor source in
                            log.calls.append("loadMore \(JsonValue.object(["source": .string(source)]).canonicalJSON)")
                            return ScriptedHandler.result(response)
                        }
                    },
                    scroll: c["scroll"].map { response in
                        { @MainActor request in
                            log.calls.append("scrollTo \(scrollDescription(request).canonicalJSON)")
                            return ScriptedHandler.result(response)
                        }
                    },
                    swipe: c["swipe"].map { response in
                        { @MainActor target, direction in
                            let fields: [String: JsonValue] = ["target": .string(target), "direction": .string(direction.rawValue)]
                            log.calls.append("swipeCard \(JsonValue.object(fields).canonicalJSON)")
                            return ScriptedHandler.result(response)
                        }
                    },
                    focus: c["focus"].map { focus in
                        let accept = (focus["accept"]?.arrayValue ?? []).compactMap(\.stringValue)
                        return { @MainActor id async in
                            log.calls.append("focus \(JsonValue.object(["id": id.map(JsonValue.string) ?? .null]).canonicalJSON)")
                            guard let id else { return true }
                            return accept.contains { $0.unicodeScalars.elementsEqual(id.unicodeScalars) }
                        }
                    }
                )
                .scoped(to: dataScope(c, in: store))
                let locals = c["locals"]?.objectValue ?? [:]
                let finished = await withTimeout { await runner.run(list, at: "run", locals: locals) }
                let outcome = try XCTUnwrap(finished, "\(name): timed out")

                let expect = try XCTUnwrap(c["expect"], name)
                XCTAssertEqual("\(outcome)", expect["outcome"]?.stringValue, name)
                let state = store.value(at: JsonPath(["state"]))
                let expectedState = expect["state"] ?? .object([:])
                XCTAssertTrue(state.strictlyEquals(expectedState), "\(name): state \(state), expected \(expectedState)")
                XCTAssertEqual(log.calls, (expect["calls"]?.arrayValue ?? []).compactMap(\.stringValue), name)
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (expect["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThanOrEqual(total, 30)
    }
}

/// 表の calls に書く `scrollTo` の中身（`to` は top・bottom、キーは `key`、真ん中に合わせるなら `align`）。
func scrollDescription(_ request: SduiScrollRequest) -> JsonValue {
    var fields: [String: JsonValue] = ["target": .string(request.target), "animated": .bool(request.animated)]
    switch request.position {
    case .top: fields["to"] = "top"
    case .bottom: fields["to"] = "bottom"
    case let .key(key, align):
        fields["key"] = .string(key)
        if align == .center { fields["align"] = "center" }
    }
    return .object(fields)
}

/// 待ち続けるハンドラ。取り消しのテストに使う。
struct BlockingHandler: SduiActionHandler {
    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        return .handled()
    }
}

final class ActionRunnerTests: XCTestCase {
    /// 取り消されたら、続くアクションも finally も実行しない。
    @MainActor
    func testCancelledRunStopsWithoutFinally() async throws {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse(
            ["do": [["type": "back"], ["type": "setState", "path": "after", "value": true]],
             "finally": [["type": "setState", "path": "cleaned", "value": true]]],
            location: "run", issues: &issues
        )
        let store = SduiStore()
        let runner = SduiActionRunner(store: store, handler: BlockingHandler())
        let task = Task { await runner.run(list, at: "run") }
        try await Task.sleep(nanoseconds: 50_000_000)
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
        XCTAssertEqual(store.value(at: JsonPath(["state"])), .object([:]))
    }

    /// 最後のアクションの途中で取り消されても、完了ではなく取り消しになる（ハンドラが取り消しを吸収しても）。
    @MainActor
    func testCancelDuringLastActionIsCancelled() async throws {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse([["type": "back"]], location: "run", issues: &issues)
        let runner = SduiActionRunner(store: SduiStore(), handler: BlockingHandler())
        let task = Task { await runner.run(list, at: "run") }
        try await Task.sleep(nanoseconds: 50_000_000)
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
    }

    /// request の応答を待つ間に取り消されたら、onFailure も finally も実行しない。
    @MainActor
    func testCancelDuringRequestSkipsOnFailureAndFinally() async throws {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse(
            ["do": [["type": "request", "request": "r", "onFailure": [["type": "setState", "path": "failed", "value": true]]]],
             "finally": [["type": "setState", "path": "cleaned", "value": true]]],
            location: "run", issues: &issues
        )
        let store = SduiStore()
        let collector = IssueCollector()
        let runner = SduiActionRunner(store: store, fetcher: BlockingFetcher(), report: collector.report)
        let task = Task { await runner.run(list, at: "run") }
        try await Task.sleep(nanoseconds: 50_000_000)
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
        XCTAssertEqual(store.value(at: JsonPath(["state"])), .object([:]))
        XCTAssertEqual(collector.issues, [])
    }

    /// alert の返事を待つ間に取り消されたら、返事を見ない。範囲外の番号が返っても報告せず、onTap も finally も実行しない。
    @MainActor
    func testCancelDuringAlertSkipsButtonAndFinally() async throws {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse(
            ["do": ["type": "alert", "title": "OK?",
                    "buttons": [["label": "OK", "onTap": ["type": "setState", "path": "tapped", "value": true]]]],
             "finally": ["type": "setState", "path": "cleaned", "value": true]],
            location: "run", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let store = SduiStore()
        let collector = IssueCollector()
        let handler = AnsweringBlockingHandler(answer: 99)
        let runner = SduiActionRunner(store: store, handler: handler, report: collector.report)
        let task = Task { await runner.run(list, at: "run") }
        let started = await withTimeout { await handler.started.wait() }
        XCTAssertNotNil(started, "handler was not called")
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
        XCTAssertEqual(store.value(at: JsonPath(["state"])), .object([:]))
        XCTAssertEqual(collector.issues, [])
    }

    /// custom の返事を待つ間に取り消されたら、返事を見ない。処理したと返っても onSuccess も finally も実行しない。
    @MainActor
    func testCancelDuringCustomSkipsOnSuccessAndFinally() async throws {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse(
            ["do": ["type": "custom", "name": "pick",
                    "onSuccess": [["type": "setState", "path": "picked", "value": "${result}"]],
                    "onFailure": [["type": "setState", "path": "failed", "value": true]]],
             "finally": ["type": "setState", "path": "cleaned", "value": true]],
            location: "run", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let store = SduiStore()
        let collector = IssueCollector()
        let handler = AnsweringBlockingHandler(answer: "選んだ")
        let runner = SduiActionRunner(store: store, handler: handler, report: collector.report)
        let task = Task { await runner.run(list, at: "run") }
        let started = await withTimeout { await handler.started.wait() }
        XCTAssertNotNil(started, "handler was not called")
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
        XCTAssertEqual(store.value(at: JsonPath(["state"])), .object([:]))
        XCTAssertEqual(collector.issues, [])
    }

    /// ハンドラも Fetcher も無いときは、報告して続ける（request だけは失敗）。
    @MainActor
    func testNoHandlerReportsAndContinues() async {
        var issues: [SduiIssue] = []
        let list = SduiActionList.parse(
            [["type": "custom", "name": "x"], ["type": "setState", "path": "after", "value": true]],
            location: "run", issues: &issues
        )
        let store = SduiStore()
        let collector = IssueCollector()
        let runner = SduiActionRunner(store: store, report: collector.report)
        let outcome = await withTimeout { await runner.run(list, at: "run") }
        XCTAssertEqual(outcome, .completed)
        XCTAssertEqual(collector.issues.map(\.key), ["actionNotHandled@run.0"])
        XCTAssertEqual(store.value(at: JsonPath(["state", "after"])), true)
    }
}

/// 呼ばれたことを知らせ、取り消されるまで待ってから、取り消されても `answer` を返すハンドラ。
struct AnsweringBlockingHandler: SduiActionHandler {
    let answer: JsonValue
    let started = Signal()

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        await started.fire()
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        return .handled(answer)
    }
}

/// 一度だけ鳴らす合図。鳴る前に待ち始めても、鳴った後に待ち始めても戻る。
actor Signal {
    private var fired = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    func fire() {
        fired = true
        waiters.forEach { $0.resume() }
        waiters = []
    }

    func wait() async {
        if fired { return }
        await withCheckedContinuation { waiters.append($0) }
    }
}

/// 取り消されるまで待つ Fetcher。
struct BlockingFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        try await Task.sleep(nanoseconds: 5_000_000_000)
        return .null
    }
}

final class EventGateTests: XCTestCase {
    func testEventGateTables() throws {
        // events/ のほかの表（activity.json・expire.json・expire-model-random.json）は、それぞれのテストが読む。表が増えたら、読むテストを決めてここに足す。
        let all = try Samples.files("events")
        XCTAssertEqual(Set(all.map(\.lastPathComponent)), ["activity.json", "expire.json", "expire-model-random.json", "gate.json", "gate-model-random.json"])
        // gate-model-random.json は Lean の模型（formal/events）が期待値を決めた表（同じ形）。
        let files = all.filter { ["gate.json", "gate-model-random.json"].contains($0.lastPathComponent) }
        XCTAssertFalse(files.isEmpty, "event tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let concurrency = try XCTUnwrap(SduiConcurrency(rawValue: c["concurrency"]?.stringValue ?? "drop"), name)
                var gate = SduiEventGate(concurrency: concurrency, debounceMs: try c["debounceMs"].map { try Self.integer($0, name) })
                var actual: [[String]] = []
                var busy: [Bool] = []
                var dropped: [Bool] = []
                for event in c["events"]?.arrayValue ?? [] {
                    let effects: [SduiEventGate.Effect]
                    if let t = event["trigger"] {
                        effects = gate.trigger(now: try Self.integer(t, name))
                    } else if let t = event["tick"] {
                        effects = gate.tick(now: try Self.integer(t, name))
                    } else if let id = event["finished"] {
                        effects = gate.finished(id: try Self.integer(id, name))
                    } else {
                        XCTFail("\(name): unknown event \(event)")
                        continue
                    }
                    actual.append(effects.map(Self.describe))
                    busy.append(gate.isBusy)
                    dropped.append(gate.droppedLast)
                }
                let expected = try (c["expect"]?.arrayValue ?? []).map { step in
                    try (step.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, "\(name): expect must be strings") }
                }
                XCTAssertEqual(actual, expected, name)
                let expectedBusy = try (c["busy"]?.arrayValue ?? []).map { try XCTUnwrap($0.boolValue, "\(name): busy must be booleans") }
                XCTAssertEqual(busy, expectedBusy, "\(name): busy")
                let expectedDropped = try (c["dropped"]?.arrayValue ?? []).map { try XCTUnwrap($0.boolValue, "\(name): dropped must be booleans") }
                XCTAssertEqual(dropped, expectedDropped, "\(name): dropped")
            }
        }
    }

    /// 引っ張って更新を受けるか（仕様 14.1 節）。空の列・書いていないときは引っ張れず、横は無視する。
    func testRefreshRule() throws {
        let events = try SduiDocument.parse(#"""
        {"body":{"type":"list","onRefresh":{"type":"reload","source":"feed"},"onTap":[]}}
        """#).body.events
        let list = try XCTUnwrap(events["onRefresh"])
        let empty = try XCTUnwrap(events["onTap"])
        XCTAssertEqual(SduiRefreshRule.of(events: ["onRefresh": list], axis: .vertical), .enabled)
        XCTAssertEqual(SduiRefreshRule.of(events: ["onRefresh": list], axis: .horizontal), .ignoredHorizontal)
        XCTAssertEqual(SduiRefreshRule.of(events: ["onRefresh": empty], axis: .vertical), .none)
        XCTAssertEqual(SduiRefreshRule.of(events: ["onRefresh": empty], axis: .horizontal), .none)
        XCTAssertEqual(SduiRefreshRule.of(events: [:], axis: .vertical), .none)
        XCTAssertEqual(SduiRefreshRule.of(events: ["onTap": list], axis: .vertical), .none)
        // 名前は大文字小文字を区別する。
        XCTAssertEqual(SduiRefreshRule.of(events: ["onrefresh": list], axis: .vertical), .none)
    }

    /// 時刻が溢れても落ちない。
    func testDeadlineOverflowDoesNotCrash() {
        var gate = SduiEventGate(debounceMs: 10)
        XCTAssertEqual(gate.trigger(now: Int.max - 1), [.schedule(at: Int.max)])
        XCTAssertEqual(gate.tick(now: Int.max), [.start(id: 1)])
    }

    /// 表の整数（小数・範囲外はテストの失敗にする）。
    static func integer(_ value: JsonValue, _ name: String) throws -> Int {
        let n = try XCTUnwrap(value.numberValue, "\(name): \(value) is not a number")
        guard n == n.rounded(), abs(n) < 1e15 else {
            XCTFail("\(name): \(value) is not an integer")
            return 0
        }
        return Int(n)
    }

    static func describe(_ effect: SduiEventGate.Effect) -> String {
        switch effect {
        case let .start(id): "start \(id)"
        case let .cancel(id): "cancel \(id)"
        case let .schedule(at): "schedule \(at)"
        }
    }
}

final class FocusRegistryTests: XCTestCase {
    /// 共有の表 `schema/samples/focus/registry.json`。
    func testFocusRegistryTable() throws {
        let file = try XCTUnwrap(Samples.files("focus").first { $0.lastPathComponent == "registry.json" })
        let table = try Samples.load(file)
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            var registry = SduiFocusRegistry()
            for step in c["steps"]?.arrayValue ?? [] {
                if let id = step["register"]?.stringValue {
                    XCTAssertEqual(Double(registry.register(id)), step["expect"]?.numberValue, name)
                } else if let token = step["unregister"]?.numberValue {
                    registry.unregister(Int(token))
                } else if let id = step["target"]?.stringValue {
                    let actual: JsonValue = switch registry.target(for: id) {
                    case let .field(token): ["field": .number(Double(token))]
                    case .none: "none"
                    case let .ambiguous(count): ["ambiguous": .number(Double(count))]
                    }
                    XCTAssertTrue(actual.strictlyEquals(step["expect"] ?? .null), "\(name): \(actual)")
                } else {
                    XCTFail("\(name): unknown step \(step)")
                }
            }
        }
    }
}
