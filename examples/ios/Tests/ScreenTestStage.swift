import SduiNative
import SwiftUI

/// 画面のテスト（`docs/spec/screen-tests.md`）の 1 件を、本物の描画で開いた画面。`given` の返事はアプリのハンドラ・取得・画面の履歴の役で
/// 返し、渡ったアクションと今の `state` を覚える（`ScreenTestRenderTests` が実行器の結果と比べる。Android の `ScreenTestStage` と同じ）。
@MainActor
final class ScreenTestStage: ObservableObject {
    /// アプリに渡ったアクションの `type`（データソースの読み直しは `reload`）。
    private(set) var calls: [String] = []
    /// 描いた時点の `state`。
    private(set) var state = JsonValue.null
    @Published var env: JsonValue
    @Published fileprivate var returned: [SduiNavigationStack.ResultDelivery] = []

    let recorder = SduiLayoutRecorder()
    let document: SduiDocument
    /// `panel` のノードの `id`。
    let panels: Set<String>
    private let given: JsonValue?
    private var used: [String: Int] = [:]
    private var loaded: Set<String> = []
    private var fetches: [JsonValue]

    private static let probe = "stateProbe"
    /// `data` の取得を、テストの `given.data` の名前で見分けるキー。
    private static let source = "givenSource"

    init(screen: JsonValue, given: JsonValue?) throws {
        self.given = given
        panels = Self.panels(in: screen)
        env = given?["env"] ?? .object([:])
        fetches = given?["fetch"]?.arrayValue ?? []
        document = try SduiDocument.parse(Data(Self.staged(screen, given).canonicalJSON.utf8))
    }

    /// 画面のビュー。
    var view: some View { ScreenTestStageView(stage: self) }

    /// `state` を覗く部品。
    fileprivate var components: SduiComponents {
        var components = SduiComponents()
        components.register(Self.probe) { [weak self] node in
            self?.state = node.props.values["state"] ?? .null
            return AnyView(Color.clear.frame(width: 0, height: 0))
        }
        return components
    }

    fileprivate func handle(_ action: SduiAction) -> SduiActionResult {
        calls.append(action.typeName)
        let key = if case let .custom(name, _, _, _) = action { "custom:\(name)" } else { action.typeName }
        let written = given?["actions"]?[key]
        let turn = used[key] ?? 0
        used[key] = turn + 1
        var response = written
        // `nil` と書くと JSON の null になる（JsonValue は nil リテラルで作れる）。
        if case let .array(items)? = written { response = turn < items.count ? items[turn] : Optional<JsonValue>.none }
        guard let response else {
            if case .alert = action { return .notHandled }
            return .handled()
        }
        if let handled = response["handled"] {
            if case let .navigate(_, _, _, onResult) = action, handled != .null {
                returned.append(SduiNavigationStack.ResultDelivery(entryID: 0, onResult: onResult, result: handled))
            }
            return .handled(handled)
        }
        guard let message = response["failed"]?.stringValue else { return .notHandled }
        return .failed(SduiError(message, data: response["data"] ?? .null))
    }

    fileprivate func fetch(_ request: JsonValue) async throws -> JsonValue {
        guard let source = request[Self.source]?.stringValue else {
            guard !fetches.isEmpty else { throw SduiError("given.fetch に返事が残っていない") }
            let reply = fetches.removeFirst()
            if let value = reply["ok"] { return value }
            throw SduiError(reply["fail"]?.stringValue ?? "", data: reply["data"] ?? .null)
        }
        if !loaded.insert(source).inserted { calls.append("reload") }
        let value = given?["data"]?[source]
        switch value?["status"]?.stringValue {
        case "success":
            return value?["value"] ?? .null
        case "error":
            throw SduiError(value?["error"]?["message"]?.stringValue ?? "", data: value?["error"]?["data"] ?? .null)
        default:
            // 読み込み中のまま（画面が消えれば取り消される）。
            while true { try await Task.sleep(nanoseconds: 60_000_000_000) }
        }
    }

    /// `id`（`id[番号]`・`使う側/id` も）の、描いてあるノードの記録。描いていなければ nil。
    func find(_ id: String) -> SduiLayoutRecorder.Frame? {
        var name = Substring(id)
        var want: [Int?] = []
        while name.hasSuffix("]"), let open = name.lastIndex(of: "[") {
            want.insert(Int(name[name.index(after: open)...].dropLast()), at: 0)
            name = name[..<open]
        }
        let last = name.split(separator: "/", omittingEmptySubsequences: false).last.map(String.init) ?? ""
        let frames = recorder.frames
        let hits = frames.filter { $0.id == last && indices($0, frames) == want }
        return hits.count == 1 ? hits[0] : nil
    }

    /// ノードを囲む項目の、`items` の中の番号（外側から順）。
    private func indices(_ frame: SduiLayoutRecorder.Frame, _ frames: [SduiLayoutRecorder.Frame]) -> [Int?] {
        let parts = frame.location.components(separatedBy: ".")
        return parts.indices.filter { parts[$0] == "template" }.enumerated().map { depth, cut -> Int? in
            let location = parts[..<cut].joined(separator: ".")
            guard depth < frame.itemKeys.count,
                  let owner = frames.first(where: { $0.location == location && $0.itemKeys == Array(frame.itemKeys.prefix(depth)) })
            else { return nil }
            let entries: [SduiListEntry] = switch SduiComponent.resolve(type: owner.type, props: owner.props, location: "", report: nil) {
            case let .list(c): c.entries
            case let .grid(c): c.entries
            case let .pager(c): c.entries
            case let .swipeCards(c): c.entries
            case let .row(c): c.entries
            case let .column(c): c.entries
            default: []
            }
            return entries.firstIndex { $0.key == frame.itemKeys[depth] }
        }
    }

    private static func panels(in value: JsonValue) -> Set<String> {
        if let items = value.arrayValue { return items.reduce(into: []) { $0.formUnion(panels(in: $1)) } }
        guard let fields = value.objectValue else { return [] }
        let own: Set<String> = fields["type"] == "panel" ? Set([fields["id"]?.stringValue].compactMap { $0 }) : []
        return fields.values.reduce(into: own) { $0.formUnion(panels(in: $1)) }
    }

    /// `given.state` を重ね、`given.data` を取得で返すようにし、`state` を覗く部品を重ねた画面。
    private static func staged(_ screen: JsonValue, _ given: JsonValue?) -> JsonValue {
        var fields = screen.objectValue ?? [:]
        if let state = given?["state"] { fields["state"] = merge(fields["state"], state) }
        let declared = fields["data"]?.objectValue ?? [:]
        var data: [String: JsonValue] = [:]
        for name in Set(declared.keys).union((given?["data"]?.objectValue ?? [:]).keys) {
            var one = declared[name]?.objectValue ?? [:]
            one["request"] = .object([source: .string(name)])
            data[name] = .object(one)
        }
        fields["data"] = .object(data)
        let probe: JsonValue = ["type": .string(Self.probe), "props": ["state": "${state}"]]
        fields["body"] = ["type": "stack", "children": .array([fields["body"], probe].compactMap { $0 })]
        return .object(fields)
    }

    private static func merge(_ base: JsonValue?, _ over: JsonValue) -> JsonValue {
        guard case var .object(fields)? = base, case let .object(added) = over else { return over }
        for (key, value) in added { fields[key] = merge(fields[key], value) }
        return .object(fields)
    }
}

/// 画面を描き、アプリの役を渡す。
private struct ScreenTestStageView: View {
    @ObservedObject var stage: ScreenTestStage

    var body: some View {
        SduiView(document: stage.document, env: stage.env)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .sduiLayoutRecording(stage.recorder)
            .sduiNavigationResults(Results(stage: stage))
            .sduiConfiguration(SduiConfiguration(
                dataFetcher: Fetcher(stage: stage), actionHandler: Handler(stage: stage), components: stage.components
            ))
    }

    private struct Results: SduiNavigationResults {
        let stage: ScreenTestStage

        var hasPending: Bool { !stage.returned.isEmpty }

        func take() -> SduiNavigationStack.ResultDelivery? {
            stage.returned.isEmpty ? nil : stage.returned.removeFirst()
        }
    }

    private struct Fetcher: SduiDataFetcher {
        let stage: ScreenTestStage

        func fetch(_ request: JsonValue) async throws -> JsonValue { try await stage.fetch(request) }
    }

    private struct Handler: SduiActionHandler {
        let stage: ScreenTestStage

        func handle(_ action: SduiAction) async -> SduiActionResult { stage.handle(action) }
    }
}
