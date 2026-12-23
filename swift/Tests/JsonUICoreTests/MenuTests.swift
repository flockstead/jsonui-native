import Foundation
import XCTest
@testable import JsonUICore

/// `button`・`icon` の `menu`（仕様 13 節）の項目の文字。パースの結果は共有の表（`schema/samples/parse/documents.json`）で見る。
final class MenuTests: XCTestCase {
    private func items(_ menu: String) throws -> [JsonUIMenuItem] {
        let json = #"{"version":1,"body":{"type":"button","menu":"# + menu + #"}}"#
        return try JsonUIDocument.parse(Data(json.utf8)).body.menu
    }

    func testTitleEvaluatesTheLabelLikeEmbedding() throws {
        let menu = try items(#"[{"label":"${state.name}を削除 🐈"},{"label":1.5},{"label":true},{"label":"が❤️"},{"label":"${state.missing}"}]"#)
        let scope = JsonUIScope(values: ["state": .object(["name": .string("こもれび")])])
        let collector = IssueCollector()
        let titles = menu.enumerated().map { i, item in item.title(in: scope, report: collector.report, location: "body.menu.\(i)") }
        // 結合文字を正規化しないことを見るため、コードポイントの並びで比べる（String の == は正準等価で比べる）。
        let expected = ["こもれびを削除 🐈", "1.5", "true", "か\u{3099}❤️", ""]
        XCTAssertEqual(titles.map { Array($0.unicodeScalars) }, expected.map { Array($0.unicodeScalars) })
        XCTAssertEqual(collector.issues, [])
    }

    func testTitleReportsArraysAndObjects() throws {
        let menu = try items(#"[{"label":[1]},{"label":"${state.list}"}]"#)
        let scope = JsonUIScope(values: ["state": .object(["list": .array([.number(1)])])])
        let collector = IssueCollector()
        let titles = menu.enumerated().map { i, item in item.title(in: scope, report: collector.report, location: "body.menu.\(i)") }
        XCTAssertEqual(titles, ["", ""])
        XCTAssertEqual(collector.issues.map(\.key), ["invalidProp@body.menu.0.label", "invalidProp@body.menu.1.label"])
    }
}
