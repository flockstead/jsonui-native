import Foundation
import XCTest
@testable import JsonUI

final class JsonUITests: XCTestCase {
    /// 版は SemVer で、Kotlin の版（`kotlin/gradle.properties` の `VERSION_NAME`）とそろっている（`scripts/version.sh`）。
    func testVersionMatchesKotlin() throws {
        let properties = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // JsonUITests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // swift
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("kotlin/gradle.properties")
        let text = try String(contentsOf: properties, encoding: .utf8)
        let line = text.split(whereSeparator: \.isNewline).first { $0.hasPrefix("VERSION_NAME=") }
        XCTAssertEqual(line.map { String($0.dropFirst("VERSION_NAME=".count)) }, JsonUI.version)
        XCTAssertNotNil(JsonUI.version.range(of: #"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$"#, options: .regularExpression), JsonUI.version)
    }

    /// コアの型が JsonUI から使えること（再公開）。
    func testReexportsCore() throws {
        let document = try JsonUIDocument.parse(#"{"type":"text"}"#)
        XCTAssertEqual(document.body.type, "text")
    }
}
