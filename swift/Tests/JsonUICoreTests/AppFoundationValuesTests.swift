import Foundation
import XCTest
@testable import JsonUICore

private enum ValueAction: JsonUIAppAction, Equatable {
    case pay(amount: Decimal)
    case open(url: URL)
    case upload(data: Data)
    case setTags(tags: [Int32])
    case pick(level: Level)
}

/// 未知の値を自分の `init(from:)` で `.unknown` に受ける enum（サーバが値を足しても読めるようにする書き方）。
private enum Level: String, Codable, Equatable {
    case low
    case high
    case unknown

    init(from decoder: any Decoder) throws {
        let text = try decoder.singleValueContainer().decode(String.self)
        self = Level(rawValue: text) ?? .unknown
    }
}

/// Foundation の型（Decimal・URL・Data）、リスト、自前の読み方の enum を `params` から読む。
final class AppFoundationValuesTests: XCTestCase {
    private func decode(_ name: String, _ params: JsonValue) -> JsonUIAppDecoding<ValueAction> {
        JsonUIAppDecoder.decode(ValueAction.self, name: name, params: params)
    }

    /// Decimal は数の 10 進の値で読む（0.1 が 0.1000000000000000055… にならない。2^60 は下の桁まで）。範囲外は形が違う。
    func testDecimalReadsTheDecimalValue() throws {
        let expected: [(Double, String)] = [
            (0.1, "0.1"), (1e-7, "0.0000001"), (1e16, "10000000000000000"), (0x1p60, "1152921504606846976"), (-2.5, "-2.5"),
        ]
        for (number, text) in expected {
            let result = decode("pay", ["amount": .number(number)])
            guard case let .decoded(.pay(amount)) = result else { XCTFail("\(number): got \(result)"); continue }
            XCTAssertEqual(amount, Decimal(string: text, locale: Locale(identifier: "en_US_POSIX")), "\(number)")
        }
        let over = decode("pay", ["amount": 1e300])
        guard case let .mismatch(reason) = over else { return XCTFail("got \(over)") }
        XCTAssertEqual(reason, "'amount' has a wrong value")
        for value: JsonValue in ["1", true] {
            let result = decode("pay", ["amount": value])
            guard case let .mismatch(reason) = result else { XCTFail("\(value): got \(result)"); continue }
            XCTAssertEqual(reason, "'amount' has a wrong type")
        }
    }

    /// URL は文字列で読む。空の文字列は値が違う。数・真偽値は形が違う。
    func testURLReadsAString() {
        let result = decode("open", ["url": "https://example.com/a?b=1"])
        guard case let .decoded(.open(url)) = result else { return XCTFail("got \(result)") }
        XCTAssertEqual(url.absoluteString, "https://example.com/a?b=1")
        let empty = decode("open", ["url": ""])
        guard case let .mismatch(reason) = empty else { return XCTFail("got \(empty)") }
        XCTAssertEqual(reason, "'url' has a wrong value")
        for value: JsonValue in [1, true] {
            let wrong = decode("open", ["url": value])
            guard case let .mismatch(reason) = wrong else { XCTFail("\(value): got \(wrong)"); continue }
            XCTAssertEqual(reason, "'url' has a wrong type")
        }
    }

    /// Data は Base64 の文字列で読む。Base64 でない文字列は値が違う。数・真偽値は形が違う。
    func testDataReadsBase64() {
        let result = decode("upload", ["data": "44GC"])
        guard case let .decoded(.upload(data)) = result else { return XCTFail("got \(result)") }
        XCTAssertEqual(data, Data("あ".utf8))
        let broken = decode("upload", ["data": "あ!"])
        guard case let .mismatch(reason) = broken else { return XCTFail("got \(broken)") }
        XCTAssertEqual(reason, "'data' has a wrong value")
        for value: JsonValue in [1, false] {
            let wrong = decode("upload", ["data": value])
            guard case let .mismatch(reason) = wrong else { XCTFail("\(value): got \(wrong)"); continue }
            XCTAssertEqual(reason, "'data' has a wrong type")
        }
    }

    /// リストの中の形が合わない値は、その添字までの場所で報告する。
    func testAListReportsTheIndex() {
        let result = decode("setTags", ["tags": [1, "x"]])
        guard case let .mismatch(reason) = result else { return XCTFail("got \(result)") }
        XCTAssertEqual(reason, "'tags.1' has a wrong type")
    }

    /// 自前の `init(from:)` で未知の値を受ける enum は、その読み方のまま（"zzz" は `.unknown`）。
    /// 正準等価でスカラーが違う文字列だけを断る照らし合わせが、これを止めない。
    func testAnEnumWithItsOwnDecodingKeepsUnknownValues() {
        let result = decode("pick", ["level": "zzz"])
        guard case .decoded(.pick(level: .unknown)) = result else { return XCTFail("got \(result)") }
        let known = decode("pick", ["level": "high"])
        guard case .decoded(.pick(level: .high)) = known else { return XCTFail("got \(known)") }
    }

    /// 添字のコンテナは、終わりで `decodeNil` を呼ぶと `valueNotFound`（Foundation の `JSONDecoder` と同じ）。
    func testDecodeNilAtTheEndThrows() throws {
        var container = try JsonUIValueDecoder([.null], codingPath: []).unkeyedContainer()
        XCTAssertTrue(try container.decodeNil())
        XCTAssertTrue(container.isAtEnd)
        XCTAssertThrowsError(try container.decodeNil()) { error in
            guard case DecodingError.valueNotFound = error else { return XCTFail("got \(error)") }
        }
    }
}
