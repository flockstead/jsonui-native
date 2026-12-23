import JsonUICore
import XCTest

/// `schema/samples/props/` の表。Kotlin 側（`PropsTest`）と同じ表・同じ判定。
/// 公開 API だけで読めることも確かめるので、`@testable` にしない。
final class PropsTests: XCTestCase {
    func testCustomPropsTables() throws {
        let files = try Samples.files("props")
        XCTAssertFalse(files.isEmpty, "props tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let props = try XCTUnwrap(c["props"]?.objectValue, "\(name): props is missing")
                let collector = IssueCollector()
                let reader = JsonUIProps(props, location: "props", theme: try StyleTests.theme(c, name), report: collector.report)
                let actual = try Self.read(reader, try XCTUnwrap(c["read"], "\(name): read is missing"), name)
                let expected = try XCTUnwrap(c["expect"], name)
                // strictlyEquals は -0 と 0 を同じとみなすので、符号も比べる。
                var sameSign = true
                if case let .number(a) = actual, case let .number(e) = expected, a == 0 { sameSign = a.sign == e.sign }
                XCTAssertTrue(actual.strictlyEquals(expected) && sameSign, "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(collector.issues.map(\.key), (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue), name)
            }
        }
        XCTAssertGreaterThan(total, 100)
    }

    /// アプリ独自の確かめは、同じ場所に invalidProp として報告する。
    func testReportUsesTheKeyLocation() {
        let collector = IssueCollector()
        JsonUIProps([:], location: "body.props", report: collector.report).report("rating", "expected 1 to 5 stars")
        XCTAssertEqual(collector.issues.map(\.key), ["invalidProp@body.props.rating"])
    }

    /// 表の read の通りに読み、結果を表の expect と同じ形にする。
    private static func read(_ reader: JsonUIProps, _ spec: JsonValue, _ name: String) throws -> JsonValue {
        let key = try XCTUnwrap(spec["key"]?.stringValue, "\(name): key is missing")
        var range: [Double]?
        if let r = spec["range"]?.arrayValue {
            let bounds = r.compactMap(\.numberValue)
            guard bounds.count == 2, bounds[0] <= bounds[1] else {
                XCTFail("\(name): range needs [lower, upper]")
                return .null
            }
            range = bounds
        }
        func str(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        func num(_ n: Double?) -> JsonValue { n.map(JsonValue.number) ?? .null }
        switch spec["kind"]?.stringValue {
        case "value": return reader.value(key) ?? .null
        case "string": return str(reader.string(key))
        case "text": return str(reader.text(key))
        case "number": return num(range.map { reader.number(key, in: $0[0]...$0[1]) } ?? reader.number(key))
        case "integer":
            let n = range.map { reader.integer(key, in: Int32($0[0])...Int32($0[1])) } ?? reader.integer(key)
            return num(n.map(Double.init))
        case "bool": return reader.bool(key).map(JsonValue.bool) ?? .null
        case "color": return str(reader.color(key)?.description)
        case "length": return num(reader.length(key))
        case "choice": return str(reader.choice(key, (spec["names"]?.arrayValue ?? []).compactMap(\.stringValue)))
        case "array": return reader.array(key).map(JsonValue.array) ?? .null
        case "fields": return reader.fields(key).map(JsonValue.object) ?? .null
        case "props":
            guard let inner = reader.props(key) else { return .null }
            return try read(inner, try XCTUnwrap(spec["inner"], "\(name): inner is missing"), name)
        case let kind: XCTFail("\(name): unknown kind \(kind ?? "nil")"); return .null
        }
    }
}
