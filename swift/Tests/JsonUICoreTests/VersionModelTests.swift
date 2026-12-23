import XCTest
@testable import JsonUICore

/// `schema/samples/version/model-random.json`（Lean の模型 formal/version が決めた version の読み方）。
/// 画面ドキュメント・アプリの骨格・部品の束の version に versionText をそのまま埋め込んで読む。Kotlin の `VersionModelTest` と同じ。
final class VersionModelTests: XCTestCase {
    func testVersionTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("version/model-random.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 100)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let version = c["versionText"]?.stringValue.map { "\"version\":\($0)," } ?? ""
            let actual: Int
            let issues: [JsonUIIssue]
            switch c["kind"]?.stringValue {
            case "screen":
                let document = try JsonUIDocument.parse("{\(version)\"body\":{\"type\":\"text\"}}")
                actual = document.version
                issues = document.issues
            case "app":
                let app = try JsonUIAppDocument.parse("{\(version)\"tabs\":[{\"id\":\"t0\",\"label\":\"x\",\"route\":\"r0\"}]}")
                actual = app.version
                issues = app.issues
            case "library":
                let library = try JsonUIComponentLibrary.parse("{\(version)\"components\":{}}")
                actual = library.version
                issues = library.issues
            default:
                XCTFail("\(name): kind")
                continue
            }
            XCTAssertEqual(c["expected"]?.numberValue.map(Int.init), actual, name)
            XCTAssertEqual((c["issues"]?.arrayValue ?? []).compactMap(\.stringValue), issues.map(\.key), name)
        }
    }
}
