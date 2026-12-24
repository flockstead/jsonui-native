import Foundation

// 画面のテストの実行器（`SduiScreenTest`）が、アプリの代わりに使う偽物と、その記録。

/// 実行中に出た報告を集める（報告の関数は `@Sendable` なので、ロックで守った参照型にする）。
final class IssueSink: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [SduiIssue] = []

    var items: [SduiIssue] {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func append(_ issue: SduiIssue) {
        lock.lock()
        stored.append(issue)
        lock.unlock()
    }
}

/// アプリに渡ったアクションの記録。
@MainActor
final class CallRecorder {
    var items: [JsonValue] = []
    /// `given.actions` のキー（UTF-16 の並び）→ 配列の返事を使った数。
    var used: [[UInt16]: Int] = [:]
    /// 開いた画面が返した結果を待つ `onResult` と、その値（手順の後に順に走らせる）。
    var results: [(SduiActionList, JsonValue)] = []
}

/// アプリに渡ったアクションを記録し、`given.actions` の返事を返すハンドラ。返事が配列なら、同じキーのアクションが来るたびに順に使い、
/// 尽きたら書かなかったときと同じにする。Kotlin と同じ。
struct RecordingHandler: SduiActionHandler {
    let calls: CallRecorder
    let responses: [String: JsonValue]

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        var call: [String: JsonValue] = ["type": .string(action.typeName)]
        for (key, value) in Self.describe(action).objectValue ?? [:] { call[key] = value }
        calls.items.append(.object(call))
        var key = action.typeName
        if case let .custom(name, _, _, _) = action { key = "custom:\(name)" }
        if case .alert = action { return answer(key, unwritten: .notHandled) }
        let reply = answer(key, unwritten: .handled())
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす。root は onResult を走らせない（仕様 1.5 節）。
        if case let .navigate(_, _, presentation, onResult) = action, presentation != .root,
           !(onResult.steps.isEmpty && onResult.finally.isEmpty),
           case let .handled(result) = reply, result != .null {
            calls.results.append((onResult, result))
        }
        return reply
    }

    /// `reload`・`loadMore` を `{type, source}` で記録し、`given.actions` の同じ `type` の返事を返す（書かなければ成功）。
    /// 取得はしないので、データソースの値は変わらない（読み直した後の様子は `data` の手順で書く）。Kotlin と同じ。
    @MainActor
    func dataAction(_ type: String, source: String) -> SduiActionResult {
        calls.items.append(.object(["type": .string(type), "source": .string(source)]))
        return answer(type, unwritten: .handled())
    }

    /// `key` の返事（配列なら次の 1 つ）。書いていない・尽きたら `unwritten`。Kotlin と同じ。
    @MainActor
    private func answer(_ key: String, unwritten: SduiActionResult) -> SduiActionResult {
        var response = responses.exactValue(forKey: key)
        if case let .array(list)? = response {
            let n = calls.used[Array(key.utf16), default: 0]
            calls.used[Array(key.utf16)] = n + 1
            // JsonValue は nil リテラルで .null になるので、尽きたら Optional の none にする（書かなかったときと同じ）。
            if n < list.count { response = list[n] } else { response = Optional<JsonValue>.none }
        }
        guard let response else { return unwritten }
        if let handled = response["handled"] { return .handled(handled) }
        if let message = response["failed"]?.stringValue { return .failed(SduiError(message, data: response["data"] ?? .null)) }
        return .notHandled
    }

    /// 評価し終えたアクションの中身（共有の表 `schema/samples/actions` の calls と同じ形。テストの `ScriptedHandler.describe` と同じだが onResult の数は書かない）。Kotlin と同じ。
    static func describe(_ action: SduiAction) -> JsonValue {
        switch action {
        case let .navigate(route, params, presentation, _):
            var fields: [String: JsonValue] = ["route": route, "params": params, "presentation": .string(presentation.rawValue)]
            if case let .sheet(sheet) = presentation { fields["detents"] = .array(sheet.detents.map { .string($0.rawValue) }) }
            if presentation.transition != .standard { fields["transition"] = .string(presentation.transition.rawValue) }
            return .object(fields)
        case let .openURL(url): return ["url": url]
        case let .back(result): return result.map { ["result": $0] } ?? [:]
        case let .track(name, params): return ["name": name, "params": params]
        case let .custom(name, params, _, _): return ["name": .string(name), "params": params]
        case let .alert(title, message, buttons, style):
            var fields: [String: JsonValue] = [
                "title": title, "message": message,
                "buttons": .array(buttons.map { ["label": $0.label, "role": .string($0.role.rawValue)] }),
            ]
            if style != .alert { fields["style"] = .string(style.rawValue) }
            return .object(fields)
        case let .toast(message): return ["message": message]
        case let .share(text, url): return ["text": text, "url": url]
        case let .copy(text): return ["text": text]
        case let .haptic(style): return ["style": .string(style.rawValue)]
        case let .unknown(_, params):
            if case .object = params { return params }
            return [:]
        default: return [:]
        }
    }
}

/// 取得に渡された中身を集める（取得は actor の中から呼ぶので、ロックで守った参照型にする）。
final class RequestSink: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [JsonValue] = []

    var items: [JsonValue] {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func append(_ request: JsonValue) {
        lock.lock()
        stored.append(request)
        lock.unlock()
    }
}

/// `given.fetch` の返事（`{ok: 値}` / `{fail: 文言, data?}`）を順に返す取得。尽きたら失敗。渡された中身は `requests` に残す。
actor QueueFetcher: SduiDataFetcher {
    private var queue: [JsonValue]
    private let requests: RequestSink

    init(_ responses: [JsonValue], requests: RequestSink) {
        queue = responses
        self.requests = requests
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        requests.append(request)
        guard !queue.isEmpty else { throw SduiError("given.fetch に返事が残っていない") }
        let response = queue.removeFirst()
        if let ok = response["ok"] { return ok }
        throw SduiError(response["fail"]?.stringValue ?? "", data: response["data"] ?? .null)
    }
}
