import Foundation
import XCTest
@testable import SduiNativeCore

/// 共有の表 `schema/samples/table/columns.json`・`frozen.json`・`words.json`・`cells.json`。Kotlin 側（`TableLayoutTest`）と同じ表・同じ判定。
final class TableLayoutTests: XCTestCase {
    func testColumnWidthsMatchTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("table/columns.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let natural = try XCTUnwrap(c["natural"]?.arrayValue, name).map { $0.numberValue ?? .nan }
            let fixed = try XCTUnwrap(c["fixed"]?.arrayValue, name).map(\.numberValue)
            let expect = try XCTUnwrap(c["expect"]?.arrayValue, name).compactMap(\.numberValue)
            let available = c["available"]?.numberValue
            // words（途中で折り返せない語の幅）のある行は、語の幅を守る方で確かめる。
            let words = c["words"]?.arrayValue?.map { $0.numberValue ?? .nan }
            let widths = words.map { SduiTableLayout.columnWidths(natural: natural, words: $0, fixed: fixed, available: available) }
                ?? SduiTableLayout.columnWidths(natural: natural, fixed: fixed, available: available)
            XCTAssertEqual(widths.count, expect.count, name)
            for (actual, expected) in zip(widths, expect) {
                XCTAssertEqual(actual, expected, accuracy: 0.001, name)
            }
            if words == nil {
                // 語が無ければ、語の幅を守る方も同じ幅になる。
                XCTAssertEqual(SduiTableLayout.columnWidths(natural: natural, words: [], fixed: fixed, available: available), widths, name)
            }
        }
    }

    func testKeepsOneLineMatchesTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("table/words.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let text = try XCTUnwrap(c["text"]?.stringValue)
            XCTAssertEqual(.bool(SduiTableCellAppearance(text: text).keepsOneLine), c["expect"], text)
        }
    }

    func testFrozenWidthSumsTheLeadingColumns() {
        XCTAssertEqual(SduiTableLayout.frozenWidth([80, 40, 60], frozen: 0), 0)
        XCTAssertEqual(SduiTableLayout.frozenWidth([80, 40, 60], frozen: 1), 80)
        XCTAssertEqual(SduiTableLayout.frozenWidth([80, 40, 60], frozen: 2), 120)
        XCTAssertEqual(SduiTableLayout.frozenWidth([80, 40, 60], frozen: 5), 180)
        XCTAssertEqual(SduiTableLayout.frozenWidth([], frozen: -1), 0)
    }

    func testFrozenColumnsMatchTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("table/frozen.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let widths = try XCTUnwrap(c["widths"]?.arrayValue, name).compactMap(\.numberValue)
            let frozen = try XCTUnwrap(c["frozen"]?.numberValue, name)
            let expect = c["expect"]?.numberValue.map { Int($0) }
            let actual = SduiTableLayout.frozenColumns(widths, available: c["available"]?.numberValue, frozen: Int(frozen))
            XCTAssertEqual(actual, expect, name)
        }
        XCTAssertNil(SduiTableLayout.frozenColumns([200, 200], available: .nan, frozen: 1))
        XCTAssertNil(SduiTableLayout.frozenColumns([200, 200], available: .infinity, frozen: 1))
        XCTAssertNil(SduiTableLayout.frozenColumns([], available: 100, frozen: 1))
    }

    func testRowLocalsAreTheWrittenRowAndItsIndex() {
        let row: JsonValue = ["size": "M", "length": 69]
        let table = SduiComponent.Table(
            columns: [SduiTableColumn(title: "サイズ")], rows: [["M"]], rowSources: [SduiTableRowSource(item: row, index: 2)]
        )
        XCTAssertEqual(table.locals(ofRow: 0), ["item": row, "index": 2])
        XCTAssertNil(table.locals(ofRow: 1))
        XCTAssertNil(table.locals(ofRow: -1))
    }

    func testSortMatchesTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("table/sort.json"))
        let orders = try XCTUnwrap(table["order"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(orders.count, 10)
        for c in orders {
            let name = c["name"]?.stringValue ?? "?"
            let values = try XCTUnwrap(c["values"]?.arrayValue, name).map { Optional($0) }
            let expect = try XCTUnwrap(c["expect"]?.arrayValue, name).compactMap { $0.numberValue.map(Int.init) }
            XCTAssertEqual(SduiTableSort.order(values, descending: c["descending"]?.boolValue ?? false), expect, name)
        }
        for c in try XCTUnwrap(table["read"]?.arrayValue) {
            let name = c["name"]?.stringValue ?? "?"
            let columns = try XCTUnwrap(c["sortable"]?.arrayValue, name).map {
                SduiTableColumn(title: "", sortable: $0.boolValue ?? false)
            }
            let (sort, problem) = SduiTableSort.read(c["value"] ?? .null, columns: columns)
            let expected: SduiTableSort? = c["expect"].flatMap { e in
                e.isNull ? nil : SduiTableSort(column: Int(e["column"]?.numberValue ?? -1), descending: e["descending"]?.boolValue ?? false)
            }
            XCTAssertEqual(sort, expected, name)
            XCTAssertEqual(problem != nil, c["reported"]?.boolValue, name)
        }
        for c in try XCTUnwrap(table["next"]?.arrayValue) {
            let name = c["name"]?.stringValue ?? "?"
            let current: SduiTableSort? = c["current"].flatMap { e in
                e.isNull ? nil : SduiTableSort(column: Int(e["column"]?.numberValue ?? -1), descending: e["descending"]?.boolValue ?? false)
            }
            let column = Int(try XCTUnwrap(c["column"]?.numberValue, name))
            XCTAssertEqual(SduiTableSort.next(after: current, tapping: column), c["expect"], name)
        }
    }

    func testSortedTableMovesRowsWithTheirSources() {
        let table = SduiComponent.Table(
            columns: [SduiTableColumn(title: "サイズ", sortable: true)], rows: [["M"], ["S"]],
            rowSources: [
                SduiTableRowSource(item: ["M"], index: 0, values: ["M"]), SduiTableRowSource(item: ["S"], index: 1, values: ["S"]),
            ]
        )
        let sorted = table.sorted(by: SduiTableSort(column: 0, descending: true))
        XCTAssertEqual(sorted.rows, [["S"], ["M"]])
        XCTAssertEqual(sorted.locals(ofRow: 0)?["index"], 1)
        XCTAssertEqual(table.sorted(by: nil), table)
        XCTAssertEqual(table.sorted(by: SduiTableSort(column: 3)), table)
    }

    func testNaNAvailableIsUnbounded() {
        XCTAssertEqual(SduiTableLayout.columnWidths(natural: [60, 40], fixed: [nil, nil], available: .nan), [60, 40])
        XCTAssertEqual(SduiTableLayout.columnWidths(natural: [60, .nan], fixed: [nil, nil], available: .infinity), [60, 0])
        XCTAssertEqual(SduiTableLayout.columnWidths(natural: [], fixed: [], available: 100), [])
    }

    func testCellAppearanceMatchesTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("table/cells.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 8)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            guard case let .object(props)? = c["props"] else {
                XCTFail("\(name): props")
                continue
            }
            let collector = IssueCollector()
            let component = SduiComponent.resolve(type: "table", props: props, location: "props", theme: nil, report: collector.report)
            guard case let .table(t) = component else {
                XCTFail("\(name): not a table")
                continue
            }
            let actual: JsonValue = .array(t.lines().map { .array($0.map(Self.describe)) })
            XCTAssertEqual(actual, c["expect"], name)
            XCTAssertEqual(
                collector.issues.map(\.location).sorted(), (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(), name
            )
        }
    }

    private static func describe(_ a: SduiTableCellAppearance) -> JsonValue {
        func opt(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        return [
            "text": .string(a.text), "icon": opt(a.icon), "fills": .array(a.fills.map { .string($0.description) }),
            "color": opt(a.color?.description), "fontWeight": a.fontWeight.map { .number(Double($0)) } ?? .null,
            "textDecoration": opt(a.textDecoration?.rawValue), "alt": opt(a.alt), "header": .bool(a.header),
        ]
    }
}
