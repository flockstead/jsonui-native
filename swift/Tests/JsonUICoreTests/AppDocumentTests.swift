import XCTest
@testable import JsonUICore

/// `schema/samples/app/`。Kotlin 側（`AppDocumentTest`）と同じ表・同じ判定。
final class AppDocumentTests: XCTestCase {
    func testAppTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("app/app.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 15)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let input = try XCTUnwrap(c["app"], name)
            let expectedIssues = (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue)
            if let error = c["error"]?.stringValue {
                do {
                    _ = try JsonUIAppDocument.parse(input)
                    XCTFail("\(name): expected \(error)")
                } catch JsonUIAppDocumentError.rootIsNotAnObject {
                    XCTAssertEqual(error, "rootIsNotAnObject", name)
                    XCTAssertEqual(expectedIssues, [], name)
                } catch let JsonUIAppDocumentError.noTabs(issues) {
                    XCTAssertEqual(error, "noTabs", name)
                    XCTAssertEqual(issues.map(\.key), expectedIssues, name)
                }
                continue
            }
            let app = try JsonUIAppDocument.parse(input)
            let reported = IssueBox()
            let scope = JsonUIScope(values: ["env": c["env"] ?? .object([:])])
            let tabs = app.resolve(in: scope) { reported.append($0) }
            // バーの色のトークンは、表の theme（無ければテーマなし）の scheme（無ければ light）の見た目で引く。
            let theme = c["theme"].map { JsonUITheme.parse($0, report: nil) }
            let scheme = c["scheme"]?.stringValue.flatMap(JsonUIColorScheme.init(rawValue:)) ?? .light
            let tabBar = app.tabBar?.resolved(theme: theme, scheme: scheme) { reported.append($0) }
            let navigationBar = app.navigationBar?.resolved(theme: theme, scheme: scheme) { reported.append($0) }
            XCTAssertEqual(app.issues.map(\.key) + reported.keys, expectedIssues, name)
            let expect = try XCTUnwrap(c["expect"], name)
            XCTAssertEqual(expect["version"]?.numberValue.map(Int.init), app.version, name)
            if let links = expect["links"]?.arrayValue {
                XCTAssertEqual(links.compactMap(\.stringValue), app.links.links.map(\.pattern), name)
            }
            XCTAssertEqual(expect["initialTab"]?.numberValue.map(Int.init), app.initialTab, name)
            XCTAssertEqual(expect["appearance"]?.stringValue, app.appearance?.rawValue, name)
            XCTAssertEqual(expect["theme"]?.stringValue, app.theme, name)
            XCTAssertEqual(expect["tabTransition"]?.stringValue ?? "standard", app.tabTransition.rawValue, name)
            // 期待値の `"tabBar": null` は、無いものとして読む（Kotlin の objectValue と同じ）。
            let expectedBar = expect["tabBar"].flatMap { $0 == .null ? nil : $0 }
            XCTAssertEqual(expectedBar?["tint"]?.stringValue, tabBar?.tint?.description, name)
            XCTAssertEqual(expectedBar?["background"]?.stringValue, tabBar?.background?.description, name)
            XCTAssertEqual(expectedBar == nil, tabBar == nil, name)
            let expectedNavigationBar = expect["navigationBar"].flatMap { $0 == .null ? nil : $0 }
            XCTAssertEqual(expectedNavigationBar?["background"]?.stringValue, navigationBar?.background?.description, name)
            XCTAssertEqual(expectedNavigationBar?["tint"]?.stringValue, navigationBar?.tint?.description, name)
            XCTAssertEqual(expectedNavigationBar?["title"]?.stringValue, navigationBar?.title?.description, name)
            XCTAssertEqual(expectedNavigationBar == nil, navigationBar == nil, name)
            let described: [JsonValue] = tabs.map { t in
                .object([
                    "id": .string(t.id), "label": .string(t.label), "icon": t.icon.map(JsonValue.string) ?? .null,
                    "selectedIcon": t.selectedIcon.map(JsonValue.string) ?? .null, "route": .string(t.route),
                    "params": t.params, "badge": t.badge.map(JsonValue.string) ?? .null,
                ])
            }
            // String の == は正規等価で比べるので、正規化した JSON（コードポイントの並び）で比べる。
            XCTAssertEqual(
                Array(JsonValue.array(described).canonicalJSON.unicodeScalars),
                Array((expect["tabs"] ?? .null).canonicalJSON.unicodeScalars),
                name
            )
        }
    }

    func testTabsTable() throws {
        // tabs-model-random.json は Lean の模型（formal/navigation）が決めた表。
        var cases: [JsonValue] = []
        for file in ["app/tabs.json", "app/tabs-model-random.json"] {
            cases += try XCTUnwrap(Samples.load(Samples.root.appendingPathComponent(file))["cases"]?.arrayValue, file)
        }
        var total = 0
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let roots = try XCTUnwrap(c["roots"]?.arrayValue, name).map { r in
                JsonUITabNavigation.Root(route: r["route"]?.stringValue ?? "", params: r["params"] ?? .null)
            }
            var tabs = try XCTUnwrap(JsonUITabNavigation(roots: roots, selected: Int(c["selected"]?.numberValue ?? 0)), name)
            check(name, tabs, try XCTUnwrap(c["initial"], name))
            for (i, step) in try XCTUnwrap(c["steps"]?.arrayValue, name).enumerated() {
                total += 1
                let event = try XCTUnwrap(step["event"]?.arrayValue, name)
                let changed = apply(&tabs, event)
                XCTAssertEqual(step["changed"]?.boolValue, changed, "\(name): step \(i) \(event.map(\.canonicalJSON))")
                check("\(name): step \(i)", tabs, step)
            }
        }
        XCTAssertGreaterThan(total, 30)
    }

    /// 空のタブでは作れない。保存した値から作り直せる（数が合わなければ作らない）。
    func testTabNavigationConstruction() throws {
        XCTAssertNil(JsonUITabNavigation(roots: []))
        let roots = [JsonUITabNavigation.Root(route: "a"), JsonUITabNavigation.Root(route: "b")]
        var tabs = try XCTUnwrap(JsonUITabNavigation(roots: roots))
        tabs.navigate("x")
        tabs.select(1)
        XCTAssertEqual(JsonUITabNavigation.restore(roots: roots, stacks: tabs.stacks, selected: 1), tabs)
        XCTAssertNil(JsonUITabNavigation.restore(roots: roots, stacks: [tabs.stacks[0]], selected: 0))
        XCTAssertNil(JsonUITabNavigation.restore(roots: roots, stacks: tabs.stacks, selected: 2))
        XCTAssertFalse(tabs.change(tab: 2) { $0.back() })
        XCTAssertTrue(tabs.change(tab: 0) { $0.back() })
        let app = try JsonUIAppDocument.parse(#"{"initialTab":"b","tabs":[{"id":"a","label":"A","route":"a"},{"id":"b","label":"B","route":"b"}]}"#)
        XCTAssertEqual(JsonUITabNavigation(app: app).selected, 1)
        XCTAssertEqual(app.tabIndex(forRoot: "b"), 1)
        XCTAssertNil(app.tabIndex(forRoot: "c"))
    }

    /// タブの移動になる `navigate` は、`root` でタブの最初の画面を指したときだけ（route は正規化せずに比べる）。Kotlin と同じ。
    func testSwitchesTab() throws {
        let tabs = try XCTUnwrap(JsonUITabNavigation(roots: [.init(route: "home"), .init(route: "が")]))
        XCTAssertTrue(tabs.switchesTab("home", presentation: .root))
        XCTAssertTrue(tabs.switchesTab("が", presentation: .root))
        XCTAssertFalse(tabs.switchesTab("\u{304B}\u{3099}", presentation: .root))
        XCTAssertFalse(tabs.switchesTab("home", presentation: .push()))
        XCTAssertFalse(tabs.switchesTab("home", presentation: .modal()))
        XCTAssertFalse(tabs.switchesTab("other", presentation: .root))
        XCTAssertFalse(tabs.switchesTab("", presentation: .root))
    }

    /// JSON の `navigate`（`presentation: "root"`）で `params` を書かなくても、移った先のタブは最初の画面に「戻る」
    /// （作り直さない。最初の画面の `id` とタブの `params` を残す。18.1 節）。ホスト（`JsonUITabHost`）と同じく、
    /// ランナーが渡した値をそのままタブの履歴に当てる。Kotlin と同じ。
    @MainActor
    func testJsonRootNavigateWithoutParamsReturnsToTheTabRoot() async throws {
        let roots = [
            JsonUITabNavigation.Root(route: "home"),
            JsonUITabNavigation.Root(route: "search", params: ["q": ""]),
            JsonUITabNavigation.Root(route: "me"),
        ]
        let handler = TabsHandler(try XCTUnwrap(JsonUITabNavigation(roots: roots)))
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            try JsonValue.parse(#"{"type":"navigate","route":"search","presentation":"root"}"#), location: "run", issues: &issues
        )
        XCTAssertEqual(issues.map(\.key), [])
        let runner = JsonUIActionRunner(store: JsonUIStore(state: .object([:])), handler: handler)
        let first = await withTimeout { await runner.run(list, at: "run", locals: [:]) }
        XCTAssertEqual(first, .completed)
        XCTAssertEqual(handler.tabs.selected, 1)
        // 表（tabs.json）の「root でタブの最初の画面を指すと、そのタブに移る」と同じ形: id 0 とタブの params のまま。
        XCTAssertEqual(describe(handler.tabs), [["0 home"], [#"0 search {"q":""}"#], ["0 me"]])
        // 同じアクションをもう一度実行しても、何も変わらない（表の「同じ root をもう一度」）。
        let second = await withTimeout { await runner.run(list, at: "run", locals: [:]) }
        XCTAssertEqual(second, .completed)
        XCTAssertEqual(handler.changed, [true, false])
        XCTAssertEqual(describe(handler.tabs), [["0 home"], [#"0 search {"q":""}"#], ["0 me"]])
    }

    /// `params` の無いタブ（見本のアプリの形）でも同じ。JSON の `root` で移った後に同じタブをもう一度押しても、
    /// 最初の画面は作り直さない（`id` と `state` を残す。18.1 節）。Kotlin と同じ。
    @MainActor
    func testJsonRootNavigateWithoutParamsKeepsTheRootForReselect() async throws {
        let roots = [JsonUITabNavigation.Root(route: "home"), JsonUITabNavigation.Root(route: "me")]
        let handler = TabsHandler(try XCTUnwrap(JsonUITabNavigation(roots: roots)))
        XCTAssertTrue(handler.tabs.navigate("cart"))
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            try JsonValue.parse(#"{"type":"navigate","route":"me","presentation":"root"}"#), location: "run", issues: &issues
        )
        XCTAssertEqual(issues.map(\.key), [])
        let runner = JsonUIActionRunner(store: JsonUIStore(state: .object([:])), handler: handler)
        let outcome = await withTimeout { await runner.run(list, at: "run", locals: [:]) }
        XCTAssertEqual(outcome, .completed)
        XCTAssertEqual(handler.tabs.selected, 1)
        XCTAssertEqual(describe(handler.tabs), [["0 home"], ["0 me"]])
        // 移った先のタブをもう一度押しても、最初の画面のまま（作り直さない）。
        XCTAssertFalse(handler.tabs.select(1))
        XCTAssertEqual(describe(handler.tabs), [["0 home"], ["0 me"]])
    }

    /// 選んでいるタブのアイコン: selectedIcon → icon.fill（絵があれば）→ icon。Kotlin と同じ。
    func testTabIconName() throws {
        let app = try JsonUIAppDocument.parse(#"""
        {"tabs":[{"id":"a","label":"A","route":"a","icon":"home"},
                 {"id":"b","label":"B","route":"b","icon":"star","selectedIcon":"heart"},
                 {"id":"c","label":"C","route":"c","icon":"mine"},
                 {"id":"d","label":"D","route":"d"}]}
        """#)
        let tabs = app.resolve(in: JsonUIScope(values: [:]), report: { _ in })
        let exists: (String) -> Bool = { $0 == "home.fill" }
        XCTAssertEqual(tabs.map { $0.iconName(selected: true, exists: exists) }, ["home.fill", "heart", "mine", nil])
        XCTAssertEqual(tabs.map { $0.iconName(selected: false, exists: exists) }, ["home", "star", "mine", nil])
    }

    private func apply(_ tabs: inout JsonUITabNavigation, _ event: [JsonValue]) -> Bool {
        switch event.first?.stringValue {
        case "select":
            return tabs.select(Int(event[1].numberValue ?? -1))
        case "navigate":
            let opening = presentation(event.count > 3 ? event[3].stringValue : nil, detents: event.count > 4 ? event[4] : nil)
            return tabs.navigate(event[1].stringValue ?? "", params: event.count > 2 ? event[2] : .null, presentation: opening)
        case "back":
            return tabs.changeCurrent { $0.back() }
        case "dismiss":
            return tabs.changeCurrent { $0.dismiss() }
        case "backToStart":
            return tabs.backToStart(Int(event[1].numberValue ?? -1))
        default:
            XCTFail("unknown event \(event)")
            return false
        }
    }

    private func check(_ name: String, _ tabs: JsonUITabNavigation, _ expected: JsonValue) {
        XCTAssertEqual(expected["selected"]?.numberValue.map(Int.init), tabs.selected, "\(name): selected")
        let described = describe(tabs)
        let rows = (expected["stacks"]?.arrayValue ?? []).map { ($0.arrayValue ?? []).compactMap(\.stringValue) }
        XCTAssertEqual(rows.map { $0.map { Array($0.unicodeScalars) } }, described.map { $0.map { Array($0.unicodeScalars) } }, "\(name): stacks")
    }
}

/// タブごとの履歴を表（tabs.json）の形で書く（`id route`。モーダルは `+`、`params` は正規化した JSON）。
private func describe(_ tabs: JsonUITabNavigation) -> [[String]] {
    tabs.stacks.map { stack in
        stack.entries.map { e in
            "\(e.id) \(e.modal ? "+" : "")\(e.route)" + (e.params == .null ? "" : " \(e.params.canonicalJSON)")
                + (e.sheet.map { " sheet:" + $0.detents.map(\.rawValue).joined(separator: ",") } ?? "")
        }
    }
}

/// ホスト（`JsonUITabHost`）と同じく、評価し終えた `navigate` をそのままタブの履歴に当てるハンドラ。
@MainActor
private final class TabsHandler: JsonUIActionHandler {
    var tabs: JsonUITabNavigation
    var changed: [Bool] = []

    init(_ tabs: JsonUITabNavigation) {
        self.tabs = tabs
    }

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .navigate(route, params, presentation, _) = action, let route = route.stringValue else { return .notHandled }
        changed.append(tabs.navigate(route, params: params, presentation: presentation))
        return .handled()
    }
}

/// 報告を集める（`JsonUIIssueReporter` は `@Sendable`）。
private final class IssueBox: @unchecked Sendable {
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var keys: [String] {
        lock.lock()
        defer { lock.unlock() }
        return issues.map(\.key)
    }
}
