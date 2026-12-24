import XCTest
@testable import SduiNativeCore

/// `schema/samples/layout/scroll-hidden.json` の表。Kotlin 側（`HiddenScrollTargetsTest`）と同じ表・同じ判定。
final class HiddenScrollTargetsTests: XCTestCase {
    func testTable() throws {
        let file = Samples.root.appendingPathComponent("layout/scroll-hidden.json")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 23)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let document = try SduiDocument.parse(try XCTUnwrap(c["body"], name))
            let target = try XCTUnwrap(c["target"]?.stringValue, name)
            XCTAssertEqual(SduiHiddenScrollTargets.contains(document.body, target: target), try XCTUnwrap(c["expect"]?.boolValue, name), name)
        }
    }
}
