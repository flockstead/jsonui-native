import XCTest
@testable import SduiNativeCore

/// `schema/samples/navigation-stack/`。Kotlin 側（`NavigationStackTest`）と同じ表・同じ判定。
final class NavigationStackTests: XCTestCase {
    func testStackTables() throws {
        let files = try Samples.files("navigation-stack")
        XCTAssertFalse(files.isEmpty, "navigation-stack tables are missing")
        var total = 0
        for file in files {
            for c in try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent) {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                var stack = SduiNavigationStack(root: try XCTUnwrap(c["root"]?.stringValue, name), params: c["params"] ?? .null)
                try check(name, stack, XCTUnwrap(c["initial"], name))
                for (i, step) in try XCTUnwrap(c["steps"]?.arrayValue, name).enumerated() {
                    total += 1
                    let event = try XCTUnwrap(step["event"]?.arrayValue, name)
                    let before = stack
                    for _ in 0..<Int(step["repeat"]?.numberValue ?? 1) {
                        let changed = try apply(&stack, event)
                        XCTAssertEqual(step["changed"]?.boolValue, changed, "\(name): step \(i) \(event.map(\.canonicalJSON))")
                    }
                    check("\(name): step \(i)", stack, step)
                    // 移るときの動きと、動かす画面（transitions.json）。
                    if let motion = step["motion"]?.stringValue {
                        XCTAssertEqual(motion, before.transition(to: stack).rawValue, "\(name): step \(i) motion")
                    }
                    if let mover = step["mover"] {
                        XCTAssertEqual(mover.numberValue.map { Int($0) }, before.movingEntry(to: stack)?.id, "\(name): step \(i) mover")
                    }
                }
            }
        }
        XCTAssertGreaterThan(total, 50)
    }

    /// 保存した並びから作り直せる。番号は続きから振る。形の悪い並びは作らない。
    func testRestore() throws {
        var stack = SduiNavigationStack(root: "home")
        stack.push("a")
        stack.present("m")
        var restored = try XCTUnwrap(SduiNavigationStack.restore(stack.entries))
        XCTAssertEqual(stack, restored)
        restored.push("b")
        XCTAssertEqual(restored.entries.last?.id, 3)
        typealias Entry = SduiNavigationStack.Entry
        XCTAssertNil(SduiNavigationStack.restore([]))
        XCTAssertNil(SduiNavigationStack.restore([Entry(id: 0, route: "m", presentation: .modal())]))
        let root = Entry(id: 0, route: "a", presentation: .root)
        XCTAssertNotNil(SduiNavigationStack.restore([root]))
        XCTAssertNil(SduiNavigationStack.restore([root, Entry(id: 0, route: "b", presentation: .push())]))
        XCTAssertNil(SduiNavigationStack.restore([root] + (1..<101).map { Entry(id: $0, route: "a", presentation: .push()) }))
        XCTAssertNotNil(SduiNavigationStack.restore([root] + (1..<100).map { Entry(id: $0, route: "a", presentation: .push()) }))
        XCTAssertNil(SduiNavigationStack.restore([Entry(id: Int.max, route: "a", presentation: .root)]))
        // root なのは最初の画面だけ。
        XCTAssertNil(SduiNavigationStack.restore([Entry(id: 0, route: "a", presentation: .push())]))
        XCTAssertNil(SduiNavigationStack.restore([root, Entry(id: 1, route: "a", presentation: .root)]))
        // 範囲の外の左上のボタンは none。
        XCTAssertEqual(stack.leading(at: -1), SduiNavigationStack.Leading.none)
        XCTAssertEqual(stack.leading(at: 3), SduiNavigationStack.Leading.none)
        XCTAssertEqual(stack.layers.map { $0.map(\.route) }, [["home", "a"], ["m"]])
        // シートの始まりは modal として戻す。シートの高さも戻す。
        stack.present("s", sheet: SduiSheet(detents: [.large]))
        XCTAssertEqual(SduiNavigationStack.restore(stack.entries), stack)
    }

    /// シートの高さは低い順・重なりなしに並べ直す。空は既定（半分と全体）。開くのはいちばん低い高さ。
    func testSheetDetents() {
        XCTAssertEqual(SduiSheet(detents: [.large, .medium, .large]).detents, [.medium, .large])
        XCTAssertEqual(SduiSheet(detents: []), SduiSheet.standard)
        XCTAssertEqual(SduiSheet.standard.detents, [.medium, .large])
        XCTAssertEqual(SduiSheet(detents: [.large]).initial, .large)
        XCTAssertEqual(SduiSheet(detents: [.large, .medium]).initial, .medium)
        XCTAssertEqual(SduiSheet(detents: [.large, .medium]), SduiSheet(detents: [.medium, .large]))
    }

    private func apply(_ stack: inout SduiNavigationStack, _ event: [JsonValue]) throws -> Bool {
        let route = event.count > 1 ? event[1].stringValue ?? "" : ""
        let params = event.count > 2 ? event[2] : .null
        switch event.first?.stringValue {
        case "push": return stack.push(route, params: params)
        case "present": return stack.present(route, params: params)
        case "reset": return stack.reset(route, params: params)
        case "navigate":
            // 5 つめは sheet の高さ（文字列の配列。読めない値は表に書かない）。無ければ nil（既定の高さ）。
            let opening = presentation(event.count > 3 ? event[3].stringValue : nil, detents: event.count > 4 ? event[4] : nil)
            return stack.navigate(route, params: params, presentation: opening)
        case "back": return event.count > 1 ? stack.back(result: event[1]) : stack.back()
        case "dismiss": return stack.dismiss()
        case "popTo": return stack.pop(to: Int(try XCTUnwrap(event[1].numberValue)))
        case "open":
            // [open, route, presentation, onResult]。onResult はアクション列の JSON（読めない行は表に書かない）。
            var issues: [SduiIssue] = []
            let onResult = SduiActionList.parse(event[3], location: "onResult", issues: &issues)
            XCTAssertEqual(issues, [], "\(event)")
            // 5 つめは navigate を送った画面の id（無ければ nil）。
            let from = event.count > 4 ? event[4].numberValue.map { Int($0) } : nil
            return stack.navigate(route, params: .null, presentation: presentation(event[2].stringValue), onResult: onResult, from: from)
        case "move":
            // [move, route, presentation, transition]。onResult なしの navigate に移り方を付ける。
            let transition = try XCTUnwrap(event[3].stringValue.flatMap(SduiNavigationTransition.init(rawValue:)), "\(event)")
            return stack.navigate(route, params: .null, presentation: presentation(event[2].stringValue, transition: transition))
        case "close":
            // JsonValue は nil のリテラルで .null になるので、三項演算子で nil を書かない（値を返さない close にする）。
            let result: JsonValue? = event.count > 2 ? .some(event[2]) : .none
            return stack.close(Int(try XCTUnwrap(event[1].numberValue)), result: result)
        case "take":
            return stack.takeResult(for: Int(try XCTUnwrap(event[1].numberValue))) != nil
        case "restore":
            // 保存からの読み戻し（結果を待つ画面の id だけを残す）。
            stack = try XCTUnwrap(SduiNavigationStack.restore(stack.entries, awaitingResults: stack.awaitingResults))
            return true
        default:
            XCTFail("unknown event \(event)")
            return false
        }
    }

    private func check(_ name: String, _ stack: SduiNavigationStack, _ expected: JsonValue) {
        let described = stack.entries.map { e in
            "\(e.id) \(e.modal ? "+" : "")\(e.route)" + (e.params == .null ? "" : " \(e.params.canonicalJSON)")
                + (e.sheet.map { " sheet:" + $0.detents.map(\.rawValue).joined(separator: ",") } ?? "")
        }
        if let rows = expected["stack"]?.arrayValue {
            // String の == は正規等価で比べるので、コードポイントの並びで比べる（NFD の行を意味のあるものにする）。
            XCTAssertEqual(rows.map { $0.stringValue.map { Array($0.unicodeScalars) } }, described.map { Array($0.unicodeScalars) }, "\(name): stack")
        }
        if let transitions = expected["transitions"]?.arrayValue {
            XCTAssertEqual(transitions.map(\.stringValue), stack.entries.map { Optional($0.transition.rawValue) }, "\(name): transitions")
        }
        if let leading = expected["leading"]?.arrayValue {
            XCTAssertEqual(leading.map(\.stringValue), stack.entries.indices.map { Optional(stack.leading(at: $0).rawValue) }, "\(name): leading")
        }
        if let layers = expected["sheetLayers"]?.arrayValue {
            XCTAssertEqual(layers.map { $0.arrayValue?.compactMap(\.numberValue).map(Int.init) }, stack.sheetLayers.map { $0.map(\.id) }, "\(name): sheetLayers")
        }
        if let pending = expected["pending"] {
            let actual: JsonValue = stack.pendingResult.map {
                ["entry": .number(Double($0.entryID)), "result": $0.result, "onResult": .number(Double($0.onResult.steps.count))]
            } ?? .null
            XCTAssertEqual(pending.canonicalJSON.unicodeScalars.map(\.value), actual.canonicalJSON.unicodeScalars.map(\.value), "\(name): pending")
        }
        if let awaiting = expected["awaiting"]?.arrayValue {
            XCTAssertEqual(awaiting.compactMap(\.numberValue).map(Int.init), stack.awaitingResults.sorted(), "\(name): awaiting")
        }
        if let loses = expected["loses"]?.arrayValue {
            XCTAssertEqual(loses.compactMap(\.numberValue).map(Int.init), stack.entries.map(\.id).filter(stack.losesResult), "\(name): loses")
        }
        if let count = expected["count"]?.numberValue {
            XCTAssertEqual(Int(count), stack.entries.count, "\(name): count")
        }
        if let top = expected["top"]?.stringValue {
            XCTAssertEqual(Array(top.unicodeScalars), described.last.map { Array($0.unicodeScalars) }, "\(name): top")
        }
    }
}

/// 表の `presentation` と、シートの高さ（文字列の配列）・移り方。履歴の規則では知らない値は push（仕様 1.5 節。JSON では読む所で断る）。
func presentation(_ name: String?, detents: JsonValue? = nil, transition: SduiNavigationTransition = .standard) -> SduiPresentation {
    switch name {
    case "modal": .modal(transition: transition)
    case "sheet": .sheet(SduiSheet(detents: (detents?.arrayValue ?? []).compactMap { $0.stringValue.flatMap(SduiSheet.Detent.init(rawValue:)) }))
    case "root": .root
    default: .push(transition: transition)
    }
}
