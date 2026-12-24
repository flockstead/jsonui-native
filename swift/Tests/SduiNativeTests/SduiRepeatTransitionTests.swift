#if canImport(SwiftUI)
import XCTest
@testable import SduiNative

/// `template` を繰り返す `row`・`column` の、項目の出入りで周りを動かすための値（仕様 1.1・13 節）。
@MainActor
final class SduiRepeatTransitionTests: XCTestCase {
    func testOnlyAHiddenItemChangesTheValue() throws {
        let document = try SduiDocument.parse(#"""
            {"version": 1, "body": {"type": "row", "props": {"items": []},
              "template": {"type": "text", "visible": "${item != 'が'}", "transition": "fade", "props": {"text": "${item}"}}}}
            """#)
        let node = document.body
        XCTAssertNotNil(node.firstChildTransitionAnimation)
        func hidden(_ items: [String]) -> Set<[Unicode.Scalar]> {
            node.hiddenTransitioningItems(in: SduiScope(values: [:]), entries: items.enumerated().map {
                SduiListEntry(index: $0.offset, item: .string($0.element), key: "k:" + $0.element)
            })
        }
        XCTAssertEqual(hidden(["あ"]), hidden(["あ", "❤️"]))
        XCTAssertEqual(hidden(["あ", "が"]).count, 1)
        XCTAssertNotEqual(hidden(["あ", "が"]), hidden(["あ", "い"]))
    }
}
#endif
