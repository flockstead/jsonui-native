import Foundation
import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/table/columns.json`・`frozen.json`・`cells.json`。Kotlin 側（`TableLayoutTest`）と同じ表・同じ判定。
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
            let widths = JsonUITableLayout.columnWidths(natural: natural, fixed: fixed, available: c["available"]?.numberValue)
            XCTAssertEqual(widths.count, expect.count, name)
            for (actual, expected) in zip(widths, expect) {
                XCTAssertEqual(actual, expected, accuracy: 0.001, name)
            }
        }
    }

    func testFrozenWidthSumsTheLeadingColumns() {
        XCTAssertEqual(JsonUITableLayout.frozenWidth([80, 40, 60], frozen: 0), 0)
        XCTAssertEqual(JsonUITableLayout.frozenWidth([80, 40, 60], frozen: 1), 80)
        XCTAssertEqual(JsonUITableLayout.frozenWidth([80, 40, 60], frozen: 2), 120)
        XCTAssertEqual(JsonUITableLayout.frozenWidth([80, 40, 60], frozen: 5), 180)
        XCTAssertEqual(JsonUITableLayout.frozenWidth([], frozen: -1), 0)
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
            let actual = JsonUITableLayout.frozenColumns(widths, available: c["available"]?.numberValue, frozen: Int(frozen))
            XCTAssertEqual(actual, expect, name)
        }
        XCTAssertNil(JsonUITableLayout.frozenColumns([200, 200], available: .nan, frozen: 1))
        XCTAssertNil(JsonUITableLayout.frozenColumns([200, 200], available: .infinity, frozen: 1))
        XCTAssertNil(JsonUITableLayout.frozenColumns([], available: 100, frozen: 1))
    }

    func testRowLocalsAreTheWrittenRowAndItsIndex() {
        let row: JsonValue = ["size": "M", "length": 69]
        let table = JsonUIComponent.Table(
            columns: [JsonUITableColumn(title: "サイズ")], rows: [["M"]], rowSources: [JsonUITableRowSource(item: row, index: 2)]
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
            XCTAssertEqual(JsonUITableSort.order(values, descending: c["descending"]?.boolValue ?? false), expect, name)
        }
        for c in try XCTUnwrap(table["read"]?.arrayValue) {
            let name = c["name"]?.stringValue ?? "?"
            let columns = try XCTUnwrap(c["sortable"]?.arrayValue, name).map {
                JsonUITableColumn(title: "", sortable: $0.boolValue ?? false)
            }
            let (sort, problem) = JsonUITableSort.read(c["value"] ?? .null, columns: columns)
            let expected: JsonUITableSort? = c["expect"].flatMap { e in
                e.isNull ? nil : JsonUITableSort(column: Int(e["column"]?.numberValue ?? -1), descending: e["descending"]?.boolValue ?? false)
            }
            XCTAssertEqual(sort, expected, name)
            XCTAssertEqual(problem != nil, c["reported"]?.boolValue, name)
        }
        for c in try XCTUnwrap(table["next"]?.arrayValue) {
            let name = c["name"]?.stringValue ?? "?"
            let current: JsonUITableSort? = c["current"].flatMap { e in
                e.isNull ? nil : JsonUITableSort(column: Int(e["column"]?.numberValue ?? -1), descending: e["descending"]?.boolValue ?? false)
            }
            let column = Int(try XCTUnwrap(c["column"]?.numberValue, name))
            XCTAssertEqual(JsonUITableSort.next(after: current, tapping: column), c["expect"], name)
        }
    }

    func testSortedTableMovesRowsWithTheirSources() {
        let table = JsonUIComponent.Table(
            columns: [JsonUITableColumn(title: "サイズ", sortable: true)], rows: [["M"], ["S"]],
            rowSources: [
                JsonUITableRowSource(item: ["M"], index: 0, values: ["M"]), JsonUITableRowSource(item: ["S"], index: 1, values: ["S"]),
            ]
        )
        let sorted = table.sorted(by: JsonUITableSort(column: 0, descending: true))
        XCTAssertEqual(sorted.rows, [["S"], ["M"]])
        XCTAssertEqual(sorted.locals(ofRow: 0)?["index"], 1)
        XCTAssertEqual(table.sorted(by: nil), table)
        XCTAssertEqual(table.sorted(by: JsonUITableSort(column: 3)), table)
    }

    func testNaNAvailableIsUnbounded() {
        XCTAssertEqual(JsonUITableLayout.columnWidths(natural: [60, 40], fixed: [nil, nil], available: .nan), [60, 40])
        XCTAssertEqual(JsonUITableLayout.columnWidths(natural: [60, .nan], fixed: [nil, nil], available: .infinity), [60, 0])
        XCTAssertEqual(JsonUITableLayout.columnWidths(natural: [], fixed: [], available: 100), [])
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
            let component = JsonUIComponent.resolve(type: "table", props: props, location: "props", theme: nil, report: collector.report)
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

    private static func describe(_ a: JsonUITableCellAppearance) -> JsonValue {
        func opt(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        return [
            "text": .string(a.text), "icon": opt(a.icon), "fills": .array(a.fills.map { .string($0.description) }),
            "color": opt(a.color?.description), "fontWeight": a.fontWeight.map { .number(Double($0)) } ?? .null,
            "textDecoration": opt(a.textDecoration?.rawValue), "alt": opt(a.alt), "header": .bool(a.header),
        ]
    }
}
