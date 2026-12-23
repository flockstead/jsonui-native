import XCTest
@testable import SduiNativeCore

/// `schema/samples/locale/tags.json`。Kotlin 側（`LocaleTest`）と同じ表・同じ判定。
final class LocaleTests: XCTestCase {
    func testTagsTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("locale/tags.json"))
        let rows = try XCTUnwrap(table["tags"]?.arrayValue)
        XCTAssertGreaterThan(rows.count, 30)
        for row in rows {
            let input = try XCTUnwrap(row["input"]?.stringValue)
            let locale = SduiLocale(tag: input)
            XCTAssertEqual(locale?.tag, row["tag"]?.stringValue, input)
            XCTAssertEqual(locale?.language, row["language"]?.stringValue, input)
        }
        let queries = try XCTUnwrap(table["query"]?.arrayValue)
        XCTAssertGreaterThan(queries.count, 8)
        for row in queries {
            let url = try XCTUnwrap(row["url"]?.stringValue)
            let locale = try XCTUnwrap(SduiLocale(tag: try XCTUnwrap(row["tag"]?.stringValue)))
            // String の == は正規等価で比べるので、コードポイントの並びで比べる。
            XCTAssertEqual(
                Array(locale.appendingQuery(to: url).unicodeScalars), Array(try XCTUnwrap(row["expect"]?.stringValue).unicodeScalars), url
            )
        }
    }

    /// 端末の言語は、いつも読める言語タグになる（読めなければ `en`）。
    func testDeviceIsAlwaysATag() {
        let device = SduiLocale.device
        XCTAssertEqual(SduiLocale(tag: device.tag), device)
        XCTAssertEqual(SduiLocale.fallback.tag, "en")
    }

    /// NFD の結合文字・異体字セレクタ付きの絵文字は ASCII でないので読めない。
    func testNonASCII() {
        XCTAssertNil(SduiLocale(tag: "ja-\u{304B}\u{3099}"))
        XCTAssertNil(SduiLocale(tag: "ja-\u{2764}\u{FE0F}"))
    }
}
