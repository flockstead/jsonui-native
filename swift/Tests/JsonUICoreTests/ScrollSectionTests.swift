import XCTest
@testable import JsonUICore

/// `schema/samples/layout/sticky.json` の表（縦の `scroll` の子を `sticky` で区切る）。Kotlin 側（`ScrollSectionTest`）と同じ表・同じ判定。
final class ScrollSectionTests: XCTestCase {
    func testStickyTable() throws {
        let file = Samples.root.appendingPathComponent("layout/sticky.json")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let document = try JsonUIDocument.parse(try XCTUnwrap(c["document"], name))
            XCTAssertEqual(document.issues.map(\.key), [], name)
            let collector = IssueCollector()
            let scope = JsonUIScope(values: ["state": document.state])
            let sections = JsonUIScrollSection.sections(of: document.body.children, in: scope, report: collector.report)
            let actual = JsonValue.array(sections.map { section in
                ["header": section.header.map { .number(Double($0)) } ?? .null, "rows": .array(section.rows.map { .number(Double($0)) })]
            })
            let expected = try XCTUnwrap(c["expect"], name)
            XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
            XCTAssertEqual(collector.issues.map(\.key), [], name)
        }
    }

    /// 表の `shifts`（``JsonUIScrollSection/stickyShift(placed:natural:size:next:inset:)``。`stickyInset` の所に貼り付ける）。
    func testStickyShifts() throws {
        let file = Samples.root.appendingPathComponent("layout/sticky.json")
        let cases = try XCTUnwrap(Samples.load(file)["shifts"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let actual = JsonUIScrollSection.stickyShift(
                placed: try XCTUnwrap(c["placed"]?.numberValue, name),
                natural: c["natural"]?.numberValue,
                size: try XCTUnwrap(c["size"]?.numberValue, name),
                next: c["next"]?.numberValue,
                inset: try XCTUnwrap(c["inset"]?.numberValue, name)
            )
            XCTAssertEqual(actual, try XCTUnwrap(c["expect"]?.numberValue, name), name)
        }
    }

    /// 表の `layouts`（``JsonUIScrollSection/stickyShifts(headers:frames:inset:)``。測った枠から見出しごとにずらす長さを決める）。
    func testStickyLayouts() throws {
        let file = Samples.root.appendingPathComponent("layout/sticky.json")
        let cases = try XCTUnwrap(Samples.load(file)["layouts"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 8)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let headers = try XCTUnwrap(c["headers"]?.arrayValue, name).compactMap { $0.numberValue.map { Int($0) } }
            var frames: [Int: JsonUIScrollSpy.Frame] = [:]
            for (key, frame) in try XCTUnwrap(c["frames"]?.objectValue, name) {
                let index = try XCTUnwrap(Int(key), name)
                frames[index] = JsonUIScrollSpy.Frame(
                    top: try XCTUnwrap(frame["top"]?.numberValue, name), bottom: try XCTUnwrap(frame["bottom"]?.numberValue, name)
                )
            }
            var expected: [Int: Double] = [:]
            for (key, value) in try XCTUnwrap(c["expect"]?.objectValue, name) {
                expected[try XCTUnwrap(Int(key), name)] = try XCTUnwrap(value.numberValue, name)
            }
            let inset = try XCTUnwrap(c["inset"]?.numberValue, name)
            XCTAssertEqual(JsonUIScrollSection.stickyShifts(headers: headers, frames: frames, inset: inset), expected, name)
        }
    }
}
