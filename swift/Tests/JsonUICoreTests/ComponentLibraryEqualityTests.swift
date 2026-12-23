import XCTest
@testable import JsonUICore

/// 部品の束の厳密な比べ方（``JsonUIComponentLibrary/strictlyEquals(_:)``）。
final class ComponentLibraryEqualityTests: XCTestCase {
    private func library(name: String = "札", arg: String = "題", value: String = "が", text: String = "❤️") throws -> JsonUIComponentLibrary {
        try .parse("""
        {"version":1,"components":{"\(name)":{"args":{"\(arg)":"\(value)"},"body":{"type":"text","props":{"text":"\(text)"}}}}}
        """)
    }

    /// 別々に読んだ同じ中身は同じ。名前・引数の名前・引数の値・中身のどれか 1 つでも違えば別。
    func testComparesEveryPart() throws {
        XCTAssertTrue(try library().strictlyEquals(library()))
        XCTAssertTrue(JsonUIComponentLibrary.empty.strictlyEquals(.empty))
        XCTAssertFalse(try library().strictlyEquals(.empty))
        XCTAssertFalse(try JsonUIComponentLibrary.empty.strictlyEquals(library()))
        XCTAssertFalse(try library().strictlyEquals(library(name: "帯")))
        XCTAssertFalse(try library().strictlyEquals(library(arg: "副題")))
        XCTAssertFalse(try library().strictlyEquals(library(value: "")))
        XCTAssertFalse(try library().strictlyEquals(library(text: "❤")))
    }

    /// 合成の違い（NFC と NFD）だけの差も別とみなす（`==` は同じとみなす）。
    func testDistinguishesCompositionForms() throws {
        let nfc = "が", nfd = "か\u{3099}"
        XCTAssertEqual(try library(value: nfc), try library(value: nfd))
        XCTAssertFalse(try library(name: nfc).strictlyEquals(library(name: nfd)))
        XCTAssertFalse(try library(arg: nfc).strictlyEquals(library(arg: nfd)))
        XCTAssertFalse(try library(value: nfc).strictlyEquals(library(value: nfd)))
        XCTAssertFalse(try library(text: nfc).strictlyEquals(library(text: nfd)))
    }
}
