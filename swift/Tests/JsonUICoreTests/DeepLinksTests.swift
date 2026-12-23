import XCTest
@testable import JsonUICore

/// `schema/samples/app/links.json`。Kotlin 側（`DeepLinksTest`）と同じ表・同じ判定。
final class DeepLinksTests: XCTestCase {
    func testLinksTable() throws {
        // links-model-random.json は Lean の模型（formal/links）が決めた表。
        var cases: [JsonValue] = []
        for file in ["app/links.json", "app/links-model-random.json"] {
            cases += try XCTUnwrap(Samples.load(Samples.root.appendingPathComponent(file))["cases"]?.arrayValue, file)
        }
        XCTAssertGreaterThan(cases.count, 8)
        var rows = 0
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let links = JsonUIDeepLinks.parse(c["links"])
            let expectedIssues = (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue)
            XCTAssertEqual(links.issues.map(\.key), expectedIssues, name)
            for m in c["matches"]?.arrayValue ?? [] {
                let url = try XCTUnwrap(m["url"]?.stringValue, name)
                let allowed = m["canOpen"]?.arrayValue.map { $0.compactMap(\.stringValue) }
                let target = links.match(url) { route in allowed?.contains(route) ?? true }
                let actual: JsonValue = target.map {
                    .object(["route": .string($0.route), "params": $0.params, "presentation": .string($0.presentation.rawValue)])
                } ?? .null
                // String の == は正規等価で比べるので、正規化した JSON（コードポイントの並び）で比べる。
                XCTAssertEqual(
                    Array(actual.canonicalJSON.unicodeScalars), Array((m["expect"] ?? .null).canonicalJSON.unicodeScalars),
                    "\(name): \(url)"
                )
                rows += 1
            }
        }
        XCTAssertGreaterThan(rows, 40)
    }

    /// JSON のテキストからも読める（JSON として不正なら投げる）。
    func testParseText() throws {
        let links = try JsonUIDeepLinks.parse(#"[{"pattern": "/a/{x}", "route": "a", "params": {"x": "{x}"}}]"#)
        XCTAssertEqual(links.match("myapp://a/1"), JsonUIDeepLinks.Target(route: "a", params: .object(["x": .string("1")])))
        XCTAssertThrowsError(try JsonUIDeepLinks.parse("[{"))
    }

    /// アプリの骨格の links から当てられる。
    func testAppDocumentLinks() throws {
        let app = try JsonUIAppDocument.parse(
            #"{"tabs": [{"id": "home", "label": "ホーム", "route": "home"}], "links": [{"pattern": "/news", "route": "news"}]}"#
        )
        XCTAssertEqual(app.links.match("https://example.com/news")?.route, "news")
        XCTAssertNil(app.links.match("https://example.com/other"))
    }
}
