import Foundation
import XCTest
@testable import JsonUICore

/// 画面のユニットテストの実行器（`JsonUIScreenTest`、#1067）を、共有の表 `schema/samples/screen-tests/` で確かめる。
/// 失敗は手順の番号・確かめ・先で比べる（文言は比べない）。Kotlin 側（`ScreenTestTableTest`）と同じ表・同じ判定。
final class ScreenTestTableTests: XCTestCase {
    @MainActor
    func testScreenTestTables() async throws {
        let files = try Samples.files("screen-tests")
        XCTAssertFalse(files.isEmpty, "screen-tests tables are missing")
        var total = 0
        var failures: [String] = []
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, "\(file.lastPathComponent): no cases")
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "")"
                let document = try JsonUIDocument.parse(XCTUnwrap(c["screen"], "\(name): screen"))
                let test = try XCTUnwrap(c["test"], "\(name): test")
                guard let result = await withTimeout(10, { await JsonUIScreenTest.run(document, test: test) }) else {
                    failures.append("\(name): timed out")
                    continue
                }
                let actual = result.failures.map { "\($0.step) \($0.check.rawValue) \($0.target)" }
                let expected = (c["expect"]?["failures"]?.arrayValue ?? []).map { f in
                    "\(Int(f["step"]?.numberValue ?? 0)) \(f["check"]?.stringValue ?? "") \(f["target"]?.stringValue ?? "")"
                }
                // id の比べは正規化しないので、文字列の並びもコードポイントで比べる。
                if !actual.elementsEqual(expected, by: { $0.unicodeScalars.elementsEqual($1.unicodeScalars) }) {
                    failures.append("\(name): \(actual) (\(result.failures.map(\.message))), expected \(expected)")
                }
            }
        }
        XCTAssertEqual(failures, [])
        XCTAssertGreaterThanOrEqual(total, 10)
    }

    /// 画面のテストで id が無いときに添える近い id（#1405）。共有の表 `schema/samples/screen-test-ids/near.json`。Kotlin・エディタと同じ。
    func testNearIdsTable() throws {
        let file = try XCTUnwrap(Samples.files("screen-test-ids").first)
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        var failures: [String] = []
        for c in cases {
            let target = try XCTUnwrap(c["target"]?.stringValue)
            let ids = (c["ids"]?.arrayValue ?? []).compactMap(\.stringValue)
            let expected = (c["near"]?.arrayValue ?? []).compactMap(\.stringValue)
            let actual = screenTestNearIds(target, ids)
            if !actual.elementsEqual(expected, by: { $0.unicodeScalars.elementsEqual($1.unicodeScalars) }) {
                failures.append("\(c["name"]?.stringValue ?? ""): \(actual), expected \(expected)")
            }
        }
        XCTAssertEqual(failures, [])
    }
}
