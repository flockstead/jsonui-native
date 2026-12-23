#if canImport(SwiftUI)
import SwiftUI
import XCTest
@testable import SduiNative
import SduiNativeCore

/// `calendar` の選んだ日の丸の上の文字の色（仕様 13.1 節）。塗りの明るさで黒か白にする（Compose と同じ。#1478）。
@MainActor
final class SduiCalendarContentColorTests: XCTestCase {
    func testBrightTintGetsBlackDigits() {
        // ダークのテーマの強調色によくある、ほぼ白の塗り。
        XCTAssertEqual(SduiCalendarView.contentColor(on: SduiColor(red: 0xF2, green: 0xF0, blue: 0xEB), dark: true), .black)
        XCTAssertEqual(SduiCalendarView.contentColor(on: SduiColor(red: 0xFF, green: 0xD6, blue: 0x00), dark: false), .black)
    }

    func testDarkTintAndNoTintGetWhiteDigits() {
        XCTAssertEqual(SduiCalendarView.contentColor(on: SduiColor(red: 0x2F, green: 0x7A, blue: 0x52), dark: false), .white)
        XCTAssertEqual(SduiCalendarView.contentColor(on: nil, dark: true), .white)
    }

    func testTranslucentTintIsMeasuredOverTheGround() {
        // 透明な白は、ダークの地（黒）の上では暗く、ライトの地（白）の上では明るい。
        let clearWhite = SduiColor(red: 0xFF, green: 0xFF, blue: 0xFF, alpha: 0)
        XCTAssertEqual(SduiCalendarView.contentColor(on: clearWhite, dark: true), .white)
        XCTAssertEqual(SduiCalendarView.contentColor(on: clearWhite, dark: false), .black)
        // 境い目のあたり：灰色の相対輝度は #BBBBBB で約 0.497、#BCBCBC で約 0.503。
        XCTAssertGreaterThan(SduiCalendarView.luminance(of: SduiColor(red: 0xBC, green: 0xBC, blue: 0xBC), overDark: false), 0.5)
        XCTAssertLessThan(SduiCalendarView.luminance(of: SduiColor(red: 0xBA, green: 0xBA, blue: 0xBA), overDark: false), 0.5)
    }
}
#endif
