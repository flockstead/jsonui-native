import XCTest
@testable import JsonUICore

/// `schema/samples/lists/sections.json` の表（縦の `list` の項目を `section` で区切る）。Kotlin 側（`ListSectionTest`）と同じ表・同じ判定。
final class ListSectionTests: XCTestCase {
    func testSectionsTable() throws {
        let file = Samples.root.appendingPathComponent("lists/sections.json")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let props = try XCTUnwrap(c["props"]?.objectValue, name)
            let collector = IssueCollector()
            let component = JsonUIComponent.resolve(type: "list", props: props, location: "props", report: collector.report)
            guard case let .list(list) = component else { XCTFail("\(name): not a list"); continue }
            let actual = JsonValue.array(list.sections.map { section in
                ["header": section.header.map { .number(Double($0)) } ?? .null, "rows": .array(section.rows.map { .number(Double($0)) })]
            })
            let expected = try XCTUnwrap(c["expect"], name)
            XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
            XCTAssertEqual(collector.issues.map(\.key), c["issues"]?.arrayValue?.compactMap(\.stringValue), name)
        }
    }

    /// 項目を使い回す表は、`section` が変わったら作り直す（`items`・`key` が同じでも、前の区切りの値を使わない）。
    func testCacheRebuildsWhenSectionChanges() throws {
        let cache = JsonUIListEntryCache()
        let slot = cache.slot("list")
        let items: JsonValue = [["a": "あ", "b": "い"], ["a": "あ", "b": "う"]]
        func sections(_ path: String) -> [JsonUIListSection] {
            guard case let .list(list) = JsonUIComponent.resolve(
                type: "list", props: ["items": items, "section": .string(path)], location: "props", report: nil, entrySlot: slot
            ) else { return [] }
            return list.sections
        }
        XCTAssertEqual(sections("a").map(\.rows), [[0, 1]])
        XCTAssertEqual(sections("b").map(\.rows), [[0], [1]])
        XCTAssertEqual(sections("a").map(\.rows), [[0, 1]])
    }
}
