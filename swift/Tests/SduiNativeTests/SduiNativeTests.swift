import Foundation
import XCTest
@testable import SduiNative

final class SduiNativeTests: XCTestCase {
    /// 版は SemVer で、Kotlin の版（`kotlin/gradle.properties` の `VERSION_NAME`）とそろっている（`scripts/version.sh`）。
    func testVersionMatchesKotlin() throws {
        let properties = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // SduiNativeTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // swift
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("kotlin/gradle.properties")
        let text = try String(contentsOf: properties, encoding: .utf8)
        let line = text.split(whereSeparator: \.isNewline).first { $0.hasPrefix("VERSION_NAME=") }
        XCTAssertEqual(line.map { String($0.dropFirst("VERSION_NAME=".count)) }, SduiNative.version)
        XCTAssertNotNil(SduiNative.version.range(of: #"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$"#, options: .regularExpression), SduiNative.version)
    }

    /// コアの型が sdui-json-native から使えること（再公開）。
    func testReexportsCore() throws {
        let document = try SduiDocument.parse(#"{"type":"text"}"#)
        XCTAssertEqual(document.body.type, "text")
    }
}
