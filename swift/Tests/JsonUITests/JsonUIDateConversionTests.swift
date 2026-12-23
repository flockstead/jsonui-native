#if canImport(SwiftUI)
import Foundation
import XCTest
@testable import JsonUI

/// `datePicker` の暦の部品と受け渡す日付の変換（仕様 13.1 節）。UTC の正午で変換し、端末のタイムゾーンで日がずれないこと。
final class JsonUIDateConversionTests: XCTestCase {
    func testRoundTripWithinThePickableRange() throws {
        for text in ["1582-10-15", "1582-10-16", "1900-02-28", "2000-02-29", "2024-02-29", "2026-11-21", "2026-12-31", "9999-12-31"] {
            let day = try XCTUnwrap(JsonUIDate(parsing: text))
            XCTAssertEqual(JsonUIDateConversion.day(JsonUIDateConversion.date(day))?.description, text)
        }
    }

    /// 変換は端末のタイムゾーンを使わない（日付の境目に近い UTC+14・UTC-12 にしても同じ日）。
    func testTheDayDoesNotDependOnTheDeviceTimeZone() throws {
        let saved = NSTimeZone.default
        defer { NSTimeZone.default = saved }
        let day = try XCTUnwrap(JsonUIDate(parsing: "2026-11-21"))
        for zone in ["Pacific/Kiritimati", "Etc/GMT+12", "Asia/Tokyo"] {
            NSTimeZone.default = try XCTUnwrap(TimeZone(identifier: zone))
            XCTAssertEqual(JsonUIDateConversion.day(JsonUIDateConversion.date(day))?.description, "2026-11-21", zone)
        }
    }
}
#endif
