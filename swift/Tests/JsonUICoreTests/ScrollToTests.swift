import XCTest
@testable import JsonUICore

/// `schema/samples/layout/scroll-to.json` の表（`scrollTo` の `key` が指す先）。Kotlin 側（`ScrollToTest`）と同じ表・同じ判定。
final class ScrollToTests: XCTestCase {
    func testScrollToTable() throws {
        let file = Samples.root.appendingPathComponent("layout/scroll-to.json")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let key = try XCTUnwrap(c["key"]?.stringValue, name)
            let expect = try XCTUnwrap(c["expect"], name)
            if let document = c["document"] {
                let parsed = try JsonUIDocument.parse(document)
                XCTAssertEqual(parsed.issues.map(\.key), [], name)
                XCTAssertEqual(
                    JsonUIScrollRequest.childIndex(of: key, in: parsed.body.children), expect["child"]?.numberValue.map { Int($0) }, name
                )
            } else {
                let keys = try XCTUnwrap(c["entries"]?.arrayValue, name)
                let entries = try keys.enumerated().map { i, k in
                    JsonUIListEntry(index: i, item: .null, key: try XCTUnwrap(k.stringValue, name))
                }
                XCTAssertEqual(
                    JsonUIScrollRequest.entryIndex(of: key, in: entries), expect["entry"]?.numberValue.map { Int($0) }, name
                )
            }
        }
    }
}
