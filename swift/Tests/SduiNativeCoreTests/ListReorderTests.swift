import XCTest
@testable import SduiNativeCore

/// 共有の表 `schema/samples/lists/reorder.json`（行を指で並べ替える操作の判定）。Kotlin の `ListReorderTest` と同じ。
final class ListReorderTests: XCTestCase {
    func testReorderTable() throws {
        let rows = try XCTUnwrap(try Samples.load(Samples.root.appendingPathComponent("lists/reorder.json"))["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let name = row["name"]?.stringValue ?? ""
            func number(_ key: String) throws -> Double { try XCTUnwrap(row[key]?.numberValue, "\(name): \(key)") }
            switch row["kind"]?.stringValue {
            case "parse":
                let collector = IssueCollector()
                let component = SduiComponent.resolve(type: "list", props: row["props"]?.objectValue ?? [:], location: "props", report: collector.report)
                guard case let .list(list) = component else { XCTFail("\(name): not a list"); continue }
                let actual: JsonValue = list.reorder.map {
                    ["bind": .string($0.bind.description), "up": .string($0.moveUpLabel), "down": .string($0.moveDownLabel)]
                } ?? .null
                XCTAssertEqual(actual, row["expect"] ?? .null, name)
                XCTAssertEqual(collector.issues.map(\.key), (row["issues"]?.arrayValue ?? []).compactMap(\.stringValue), name)
            case "target":
                let frames = try (row["rows"]?.arrayValue ?? []).map { value -> SduiListReorder.Row in
                    let n = (value.arrayValue ?? []).compactMap(\.numberValue)
                    guard n.count == 3 else { throw NSError(domain: name, code: 1) }
                    return SduiListReorder.Row(index: Int(n[0]), start: n[1], end: n[2])
                }
                let actual = SduiListReorder.target(of: Int(try number("index")), start: try number("start"), end: try number("end"), rows: frames)
                XCTAssertEqual(actual, Int(try number("expect")), name)
            case "speed":
                let actual = SduiListReorder.edgeSpeed(at: try number("position"), picked: try number("picked"), start: try number("start"), end: try number("end"))
                XCTAssertEqual(actual, try number("expect"), accuracy: 1e-9, name)
            case "moved":
                let current = row["current"] ?? .null
                let items = row["items"]?.arrayValue ?? []
                let actual = SduiListReorder.moved(current, items: items, from: Int(try number("from")), to: Int(try number("to")))
                XCTAssertTrue((actual ?? .null).isIdentical(to: row["expect"]?["value"] ?? .null), name)
                XCTAssertEqual(SduiListReorder.mismatched(current, items: items), row["expect"]?["mismatched"]?.boolValue, name)
            default:
                XCTFail("unknown kind: \(name)")
            }
        }
    }

    /// 数でない枠・位置では動かさない（JSON の表に書けない値）。
    func testNumbersThatAreNotFinite() {
        XCTAssertEqual(SduiListReorder.target(of: 0, start: 0, end: 100, rows: [.init(index: 1, start: .nan, end: .nan)]), 0)
        XCTAssertEqual(SduiListReorder.edgeSpeed(at: .nan, picked: 50, start: 0, end: 100), 0)
        XCTAssertEqual(SduiListReorder.edgeSpeed(at: 0, picked: 50, start: 0, end: .infinity), 0)
    }
}
