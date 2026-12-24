import XCTest
@testable import SduiNativeCore

/// `html` の表。並べ方は共有の表 `schema/samples/table/html-layout.json`（読み方は `components/html.json`）。Kotlin の `HtmlTableTest` と同じ。
final class HtmlTableTests: XCTestCase {
    private func samples() throws -> JsonValue { try Samples.load(Samples.root.appendingPathComponent("table/html-layout.json")) }

    private func table(_ value: JsonValue?) throws -> SduiMarkdownTable {
        func int(_ value: JsonValue?, _ key: String) throws -> Int { Int(try XCTUnwrap(value?[key]?.numberValue, key)) }
        let cells = try XCTUnwrap(value?["cells"]?.arrayValue).map { cell in
            SduiMarkdownTable.Cell(
                row: try int(cell, "row"), column: try int(cell, "column"), rowSpan: try int(cell, "rowSpan"),
                columnSpan: try int(cell, "columnSpan"), spans: [SduiTextSpan(text: try XCTUnwrap(cell["text"]?.stringValue))]
            )
        }
        return SduiMarkdownTable(columnCount: try int(value, "columnCount"), rowCount: try int(value, "rowCount"), cells: cells)
    }

    private func numbers(_ value: JsonValue?) throws -> [Double] { try XCTUnwrap(value?.arrayValue).map { $0.numberValue ?? .nan } }

    private func check(_ actual: [Double], _ expect: [Double], _ name: String) {
        XCTAssertEqual(actual.count, expect.count, name)
        for (a, e) in zip(actual, expect) { XCTAssertEqual(a, e, accuracy: 0.001, "\(name): \(actual)") }
    }

    func testColumnWidthsMatchTheSharedTable() throws {
        let cases = try XCTUnwrap(samples()["widths"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 15)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let table = try table(c["table"])
            let cells = try numbers(c["widths"])
            let available = c["available"]?.numberValue
            let widths = SduiHtmlTableLayout.columnWidths(table, cells: cells, available: available)
            check(widths, try numbers(c["expect"]), name)
            guard let available else { continue }
            XCTAssertEqual(c["scrolls"], .bool(widths.reduce(0, +) > available + 0.001), name)
            XCTAssertEqual(c["scrolls"], .bool(SduiHtmlTableLayout.readableWidth(table, cells: cells) > available + 0.001), name)
        }
    }

    func testRowHeightsMatchTheSharedTable() throws {
        let cases = try XCTUnwrap(samples()["heights"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 4)
        for c in cases {
            check(SduiHtmlTableLayout.rowHeights(try table(c["table"]), cells: try numbers(c["heights"])), try numbers(c["expect"]), c["name"]?.stringValue ?? "?")
        }
    }

    /// 500 行までは表、501 行からはマスの中身を縦に並べる。
    func testRowsOverTheCapSpreadTheTable() {
        func blocks(_ rows: Int) -> [SduiMarkdownBlock] {
            SduiHtml.parse("<table>" + String(repeating: "<tr><td>あ<td>い", count: rows) + "</table>", linkColor: nil, codeBackground: nil)
        }
        for rows in [499, 500] {
            guard case let .table(table)? = blocks(rows).first else { return XCTFail("\(rows)") }
            XCTAssertEqual(table.rowCount, rows)
        }
        XCTAssertEqual(blocks(501).count, 501 * 2)
    }
}
