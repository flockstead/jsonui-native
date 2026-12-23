import Foundation
import XCTest
@testable import JsonUICore

/// `schema/samples/` の共有テスト表を読む。Kotlin 側（`SharedTableTest`）と同じ表・同じ判定。
enum Samples {
    static let root = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // JsonUICoreTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // swift
        .deletingLastPathComponent() // repo root
        .appendingPathComponent("schema/samples")

    static func files(_ dir: String) throws -> [URL] {
        try FileManager.default
            .contentsOfDirectory(at: root.appendingPathComponent(dir), includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    static func load(_ url: URL) throws -> JsonValue {
        try JsonValue.parse(Data(contentsOf: url))
    }
}

/// テスト表で使う、アプリ登録の関数。
let testFunctions = JsonUIFunctions([
    JsonUIFunction("double") { args in
        guard args.count == 1, case let .number(n) = args[0] else { return .null }
        return .number(n * 2)
    },
    // 組み込みと同じ名前。組み込みが優先するので呼ばれない（expressions/arrays.json）。
    JsonUIFunction("append") { _ in .string("app") },
    JsonUIFunction("filter") { _ in .string("app") },
])

final class SharedTableTests: XCTestCase {
    func testExpressionTables() throws {
        let files = try Samples.files("expressions")
        XCTAssertGreaterThanOrEqual(files.count, 10, "expression tables are missing")
        var total = 0
        for file in files {
            let table = try Samples.load(file)
            // 文言の表（16 節）。表の "strings" は キー → 文言。
            var strings: [String: String] = [:]
            for (key, value) in table["strings"]?.objectValue ?? [:] {
                strings[key] = try XCTUnwrap(value.stringValue, "\(file.lastPathComponent): strings.\(key)")
            }
            let scope = JsonUIScope(
                values: table["scope"]?.objectValue ?? [:],
                functions: testFunctions,
                strings: JsonUIStrings(strings)
            )
            let cases = try XCTUnwrap(table["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                total += 1
                let template = try XCTUnwrap(c["template"]?.stringValue, "\(file.lastPathComponent): \(c)")
                let expected = c["expect"] ?? .null
                let expectedIssues = (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted()
                let collector = IssueCollector()
                let binding = JsonUIBinding.compile(.string(template), location: "", report: collector.report)
                let actual = binding.evaluate(in: scope, report: collector.report)
                let label = "\(file.lastPathComponent): \(template.prefix(80))"
                XCTAssertTrue(actual.strictlyEquals(expected), "\(label) → \(actual), expected \(expected)")
                XCTAssertEqual(collector.issues.map(\.code.rawValue).sorted(), expectedIssues, label)
            }
        }
        XCTAssertGreaterThan(total, 100)
    }

    /// outline と同じ場所（子は読めた順の添字・スロットはキー）でノードを探す。
    static func node(at target: String, in node: JsonUINode, location: String) -> JsonUINode? {
        if location == target { return node }
        for (i, child) in node.children.enumerated() {
            if let found = self.node(at: target, in: child, location: "\(location).children.\(i)") { return found }
        }
        for (key, slot) in node.slots {
            if let found = self.node(at: target, in: slot, location: "\(location).\(key)") { return found }
        }
        return nil
    }

    func testParseTables() throws {
        let files = try Samples.files("parse")
        XCTAssertFalse(files.isEmpty)
        for file in files {
            let table = try Samples.load(file)
            let cases = try XCTUnwrap(table["cases"]?.arrayValue)
            XCTAssertFalse(cases.isEmpty)
            for c in cases {
                let name = c["name"]?.stringValue ?? "?"
                let input = c["input"] ?? .null
                // 部品の束（component-library.json）: 束を読み、それを使って画面をパースする。
                if let libraryError = c["libraryError"]?.stringValue {
                    XCTAssertThrowsError(try JsonUIComponentLibrary.parse(c["library"] ?? .null), name) { e in
                        XCTAssertEqual("\(e)", libraryError, name)
                    }
                    continue
                }
                let library = try c["library"].map { try JsonUIComponentLibrary.parse($0) } ?? .empty
                if let error = c["error"]?.stringValue {
                    XCTAssertThrowsError(try JsonUIDocument.parse(input, componentLibrary: library), name) { e in
                        XCTAssertEqual("\(e)", error, name)
                    }
                    continue
                }
                let document = try JsonUIDocument.parse(input, componentLibrary: library)
                let expect = try XCTUnwrap(c["expect"], name)
                if c["library"] != nil {
                    // 束のある行は、束の報告も必ず書く（書き忘れで比べずに通らないように）。
                    let libraryIssues = try XCTUnwrap(expect["libraryIssues"]?.arrayValue, "\(name): no libraryIssues")
                    XCTAssertEqual(library.issues.map(\.key).sorted(), libraryIssues.compactMap(\.stringValue).sorted(), name)
                    // 同じ JSON から読んだ束は等しい。
                    XCTAssertEqual(try JsonUIComponentLibrary.parse(c["library"] ?? .null), library, name)
                }
                if case let .bool(readsNow) = c["readsNow"] ?? .null {
                    XCTAssertEqual(document.readsNow, readsNow, name)
                }
                if let lines = expect["outlineLines"]?.numberValue {
                    // 行の多い表（展開の回数の上限など）は、行の数だけを比べる。
                    XCTAssertEqual(Double(document.outline().count), lines, name)
                } else {
                    let outline = (expect["outline"]?.arrayValue ?? []).compactMap(\.stringValue)
                    XCTAssertEqual(document.outline(), outline, name)
                }
                let issues = (expect["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted()
                XCTAssertEqual(document.issues.map(\.key).sorted(), issues, name)
                // 部品の中の一時スコープ（仕様 1.6 節）: at のノードの componentArgs を scope で評価した args。
                for entry in c["locals"]?.arrayValue ?? [] {
                    let at = entry["at"]?.stringValue ?? "?"
                    guard let node = Self.node(at: at, in: document.body, location: "body") else {
                        XCTFail("\(name): no node at \(at)")
                        continue
                    }
                    let scope = JsonUIScope(values: entry["scope"]?.objectValue ?? [:])
                    let args = node.componentArgs?.locals(in: scope, report: nil)["args"] ?? .null
                    let expected = entry["expect"] ?? .null
                    XCTAssertTrue(args.strictlyEquals(expected), "\(name) @\(at): \(args) != \(expected)")
                }
            }
        }
    }

    /// `schema/samples/documents` の見本は、どれも問題なく読める。
    func testDocumentSamplesParseCleanly() throws {
        let files = try Samples.files("documents")
        XCTAssertFalse(files.isEmpty)
        for file in files {
            let document = try JsonUIDocument.parse(Data(contentsOf: file))
            XCTAssertEqual(document.issues, [], file.lastPathComponent)
        }
    }

    /// `schema/samples/documents` の見本は、初めの `state` で描いても報告が出ない（`visible`・`props` の評価と、
    /// コンポーネント・スタイル・文字の見た目の読み方。`list` のテンプレートは項目が要るので見ない。Kotlin と同じ）。
    func testDocumentSamplesResolveCleanly() throws {
        for file in try Samples.files("documents") {
            let document = try JsonUIDocument.parse(Data(contentsOf: file))
            let scope = JsonUIScope(values: ["state": document.state])
            let collector = IssueCollector()
            let report = collector.report
            func walk(_ node: JsonUINode, _ location: String) {
                _ = node.visible?.evaluate(in: scope, report: report)
                let props = node.propsBinding.evaluate(in: scope, report: report).objectValue ?? [:]
                let at = "\(location).props"
                _ = JsonUIComponent.resolve(type: node.type, props: props, location: at, report: report)
                _ = JsonUIStyle.resolve(props, location: at, report: report)
                _ = JsonUITextStyle.resolve(props, location: at, report: report)
                for (i, child) in node.children.enumerated() { walk(child, "\(location).children.\(i)") }
                for (name, slot) in node.slots { walk(slot, "\(location).\(name)") }
            }
            walk(document.body, "body")
            XCTAssertEqual(collector.issues, [], file.lastPathComponent)
        }
    }

    /// 凍結した配信済みの JSON（`compat/<版>`。仕様 17 節）は、どれも問題なく読め、`outline()` が凍結したときと同じ。
    func testFrozenDocumentsStillParseTheSame() throws {
        let versions = try FileManager.default
            .contentsOfDirectory(at: Samples.root.appendingPathComponent("compat"), includingPropertiesForKeys: nil)
            .filter(\.hasDirectoryPath)
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        XCTAssertFalse(versions.isEmpty, "no frozen versions")
        for version in versions {
            let dir = "compat/\(version.lastPathComponent)"
            let outlines = try XCTUnwrap(
                Samples.load(version.appendingPathComponent("outlines.expect")).objectValue, "\(dir)/outlines.expect"
            )
            let files = try Samples.files(dir)
            XCTAssertFalse(files.isEmpty, dir)
            XCTAssertEqual(Set(outlines.keys), Set(files.map(\.lastPathComponent)), dir)
            for file in files {
                let name = "\(dir)/\(file.lastPathComponent)"
                let document = try JsonUIDocument.parse(Data(contentsOf: file))
                XCTAssertEqual(document.issues, [], name)
                let expected = (outlines[file.lastPathComponent]?.arrayValue ?? []).compactMap(\.stringValue)
                XCTAssertEqual(document.outline(), expected, name)
            }
        }
    }

    func testJsonTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("json/cases.json"))
        let ok = table["ok"]?.arrayValue ?? []
        let bad = table["error"]?.arrayValue ?? []
        XCTAssertFalse(ok.isEmpty || bad.isEmpty, "json table is empty")
        for c in ok {
            let name = c["name"]?.stringValue ?? "?"
            let input = try XCTUnwrap(c["input"]?.stringValue, name)
            let actual = try JsonValue.parse(input)
            let expected = c["expect"] ?? .null
            XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
        }
        for c in bad {
            let name = c["name"]?.stringValue ?? "?"
            let input = try XCTUnwrap(c["input"]?.stringValue, name)
            XCTAssertThrowsError(try JsonValue.parse(input), name)
        }
        // 正規等価なキーの扱い。期待値の JSON そのものもこのパーサで読むので、[キー, 値] の並びで書いてある。
        let keys = try XCTUnwrap(table["keys"]?.arrayValue, "keys are missing")
        XCTAssertFalse(keys.isEmpty)
        for c in keys {
            let name = c["name"]?.stringValue ?? "?"
            let input = try XCTUnwrap(c["input"]?.stringValue, name)
            let fields = try XCTUnwrap(JsonValue.parse(input).objectValue, name)
            let expected = try XCTUnwrap(c["expect"]?.arrayValue, name)
            XCTAssertEqual(fields.count, expected.count, name)
            for pair in expected {
                let key = try XCTUnwrap(pair[0]?.stringValue, name)
                let value = try XCTUnwrap(pair[1], name)
                XCTAssertTrue(fields.exactValue(forKey: key)?.strictlyEquals(value) ?? false, "\(name): \(key) in \(fields)")
            }
        }
    }
}

final class IssueCollector: @unchecked Sendable {
    private(set) var issues: [JsonUIIssue] = []
    private let lock = NSLock()

    var report: JsonUIIssueReporter {
        { [self] issue in
            lock.lock()
            issues.append(issue)
            lock.unlock()
        }
    }
}
