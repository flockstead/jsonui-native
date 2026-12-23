import Foundation
import XCTest
@testable import JsonUICore

/// 能力表 `schema/capabilities.json`（#1065）と、コアの組み込み関数の表が一致することを確かめる。公開前の検査は能力表で
/// 「知らない関数」「引数の数の違い」を知らせるので、表と実装がずれると検査が嘘をつく。Kotlin 側（`CapabilitiesTest`）と同じ判定。
final class CapabilitiesTests: XCTestCase {
    private func table() throws -> JsonValue {
        try Samples.load(Samples.root.deletingLastPathComponent().appendingPathComponent("capabilities.json"))
    }

    private func functions() throws -> [JsonValue] {
        try XCTUnwrap(table()["functions"]?.arrayValue, "capabilities.json: functions")
    }

    func testBuiltinFunctionNamesMatchTheTable() throws {
        var implemented = Set(JsonUIBuiltinFunctions.table.keys)
        implemented.formUnion(JsonUINumberFormat.table.keys)
        implemented.formUnion(JsonUIDateFunctions.table.keys)
        implemented.formUnion(JsonUITimeFunctions.table.keys)
        implemented.formUnion(JsonUIArrayFunctions.table.keys)
        implemented.insert(JsonUIBuiltinFunctions.matchesName)
        implemented.insert(JsonUIBuiltinFunctions.translateName)
        implemented.insert(JsonUIBuiltinFunctions.replaceName)
        let names = try functions().map { try XCTUnwrap($0["name"]?.stringValue, "name: \($0)") }
        XCTAssertEqual(names.count, Set(names).count, "capabilities.json に同じ名前が 2 回ある")
        XCTAssertEqual(implemented.sorted(), names.sorted())
    }

    /// 能力表の見本（example）で、範囲の中（minArgs〜maxArgs 個。上限なしは見本の数まで）は報告なしに null でない値、
    /// 範囲の外（minArgs−1 個・maxArgs+1 個）は報告なしの null になる。表の引数の数が実装とずれたら落ちる。
    func testArgumentCountsMatchTheTable() throws {
        let example = try XCTUnwrap(table()["exampleScope"]?.objectValue, "exampleScope")
        var strings: [String: String] = [:]
        for (key, value) in example["strings"]?.objectValue ?? [:] {
            strings[key] = try XCTUnwrap(value.stringValue, "strings.\(key)")
        }
        let scope = JsonUIScope(values: ["state": example["state"] ?? .null], strings: JsonUIStrings(strings))
        var failures: [String] = []
        for f in try functions() {
            let name = try XCTUnwrap(f["name"]?.stringValue, "name: \(f)")
            let min = try XCTUnwrap(f["minArgs"]?.numberValue.map { Int($0) }, "minArgs: \(f)")
            let max = f["maxArgs"]?.numberValue.map { Int($0) }
            let args = try XCTUnwrap(f["example"]?.arrayValue, "example: \(f)").map { try XCTUnwrap($0.stringValue, "example: \(f)") }
            guard let last = args.last, args.count >= min else {
                failures.append("\(name): example が空か minArgs より少ない")
                continue
            }
            for n in min ... args.count {
                let (value, codes) = call(name, Array(args.prefix(n)), scope)
                if value == .null || !codes.isEmpty { failures.append("\(name)/\(n) → \(value) \(codes)（範囲の中なら null でない）") }
            }
            for n in [min - 1, max.map { $0 + 1 }].compactMap({ $0 }).filter({ $0 >= 0 }) {
                let callArgs = (0 ..< n).map { $0 < args.count ? args[$0] : last }
                let (value, codes) = call(name, callArgs, scope)
                if value != .null || !codes.isEmpty { failures.append("\(name)/\(n) → \(value) \(codes)（範囲の外なら報告なしの null）") }
            }
        }
        XCTAssertEqual(failures, [])
    }

    /// 能力表の部品の type は、どれも組み込みとして読める（カスタムコンポーネント扱いの unknown にならない。#1068）。Kotlin と同じ判定。
    func testBuiltinComponentsMatchTheTable() throws {
        let table = try XCTUnwrap(table()["components"]?.arrayValue, "components")
        var failures: [String] = []
        for c in table {
            let type = try XCTUnwrap(c["type"]?.stringValue, "type: \(c)")
            if case .unknown = JsonUIComponent.resolve(type: type, props: [:], location: "props", report: nil) { failures.append(type) }
        }
        XCTAssertEqual(failures, [])
        // 逆向き：実装にあって表に無い type も無い（足したらスキーマと表も直す）。
        XCTAssertEqual(Set(table.compactMap { $0["type"]?.stringValue }), Set(JsonUIComponent.builtinTypes))
        // 表に無い type はカスタムコンポーネント（壊した実装の見張り）。
        guard case .unknown = JsonUIComponent.resolve(type: "textx", props: [:], location: "props", report: nil) else {
            return XCTFail("textx は組み込みでない")
        }
    }

    /// 能力表のアクションの見本は、報告なしに組み込みのアクションとして読める（アプリに渡す unknown にならない。#1068）。
    func testBuiltinActionsMatchTheTable() throws {
        let table = try XCTUnwrap(table()["actions"]?.arrayValue, "actions")
        var failures: [String] = []
        for a in table {
            let type = try XCTUnwrap(a["type"]?.stringValue, "type: \(a)")
            let example = try XCTUnwrap(a["example"], "example: \(a)")
            var issues: [JsonUIIssue] = []
            let action = JsonUIAction.parse(example, location: "a", issues: &issues)
            var bad = action == nil || !issues.isEmpty || action?.typeName != type
            if case .unknown? = action { bad = true }
            if bad { failures.append("\(type) → \(String(describing: action)) \(issues.map(\.code.rawValue))") }
        }
        XCTAssertEqual(failures, [])
        // 実装のアクションを足したら、スキーマと表も直す（件数で見張る。Kotlin と同じ）。
        XCTAssertEqual(table.count, 21)
    }

    /// 能力表の列挙（enums）の値は、どれも報告なしに読める（#1068）。アクションはパラメータに値を入れた見本、部品は props に値だけを
    /// 入れて、その props の場所に報告が出ないことを見る。表に無い値では報告が出ることも見る。共通の見た目（component "*"）は
    /// スタイルの表（style.json）が、追加の部品の見本はスタイル・部品の表が見る。Kotlin と同じ判定。
    func testEnumValuesAreReadWithoutReports() throws {
        let bogus = "bogus-value"
        let table = try table()
        var examples: [String: [String: JsonValue]] = [:]
        for a in table["actions"]?.arrayValue ?? [] {
            let type = try XCTUnwrap(a["type"]?.stringValue, "type: \(a)")
            examples[type] = try XCTUnwrap(a["example"]?.objectValue, "example: \(a)")
        }
        var failures: [String] = []
        for e in try XCTUnwrap(table["enums"]?.arrayValue, "enums") {
            let values = try XCTUnwrap(e["values"]?.arrayValue, "values: \(e)").map { try XCTUnwrap($0.stringValue, "values: \(e)") }
            // 表の値は報告なし。表に無い値（bogus）は報告あり（実装がそのキーを読まずに黙って飛ばしていないことの見張り）。
            for value in values + [bogus] {
                let expectReport = value == bogus
                if let action = e["action"]?.stringValue {
                    let param = try XCTUnwrap(e["param"]?.stringValue, "param: \(e)")
                    var example = try XCTUnwrap(examples[action], "actions に \(action) が無い")
                    example[param] = .string(value)
                    var issues: [JsonUIIssue] = []
                    let parsed = JsonUIAction.parse(.object(example), location: "a", issues: &issues)
                    var clean = parsed != nil && issues.isEmpty
                    if case .unknown? = parsed { clean = false }
                    if clean == expectReport { failures.append("\(action).\(param)=\(value) → \(issues.map(\.key))") }
                } else if let component = e["component"]?.stringValue, component != "*" {
                    let prop = try XCTUnwrap(e["prop"]?.stringValue, "prop: \(e)")
                    let collector = IssueCollector()
                    _ = JsonUIComponent.resolve(type: component, props: [prop: .string(value)], location: "props", report: collector.report)
                    let mine = collector.issues.filter { $0.location == "props.\(prop)" || $0.location.hasPrefix("props.\(prop).") }
                    if mine.isEmpty == expectReport { failures.append("\(component).\(prop)=\(value) → \(mine.map(\.key))") }
                }
            }
        }
        XCTAssertEqual(failures, [])
    }

    /// 能力表の追加（additions）のアクションの見本は、報告なしに読める（since の版のライブラリが読めるという約束。#1068）。Kotlin と同じ判定。
    func testActionAdditionsAreReadWithoutReports() throws {
        var failures: [String] = []
        for a in try XCTUnwrap(table()["additions"]?.arrayValue, "additions") where a["action"] != nil {
            let example = try XCTUnwrap(a["example"], "example: \(a)")
            var issues: [JsonUIIssue] = []
            let parsed = JsonUIAction.parse(example, location: "a", issues: &issues)
            var bad = parsed == nil || !issues.isEmpty
            if case .unknown? = parsed { bad = true }
            if bad { failures.append("\(a) → \(String(describing: parsed)) \(issues.map(\.key))") }
        }
        XCTAssertEqual(failures, [])
    }

    private func call(_ name: String, _ args: [String], _ scope: JsonUIScope) -> (JsonValue, [String]) {
        let collector = IssueCollector()
        let template = "${\(name)(\(args.joined(separator: ", ")))}"
        let value = JsonUIBinding.compile(.string(template), location: "", report: collector.report).evaluate(in: scope, report: collector.report)
        return (value, collector.issues.map(\.code.rawValue))
    }
}
