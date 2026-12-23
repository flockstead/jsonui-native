import UIKit
import XCTest

/// ``WordBreakCheck`` の判定（英数字の語の途中の折り返しだけを崩れとする。Android の `WordBreakCheckTest` と同じ例）。
final class WordBreakCheckTests: XCTestCase {
    func testABreakInsideAnAsciiWordIsReported() {
        XCTAssertEqual(WordBreakCheck.brokenWords(["hig", "h"]), ["hig / h（「high」）"])
        XCTAssertEqual(WordBreakCheck.brokenWords(["a qua", "rtile b"]), ["qua / rtile（「a quartile b」）"])
        XCTAssertEqual(WordBreakCheck.brokenWords(["TKT-20", "26"]), ["20 / 26（「TKT-2026」）"])
    }

    func testBreaksAtSpacesSymbolsAndJapaneseAreFine() {
        XCTAssertEqual(WordBreakCheck.brokenWords(["low ", "medium"]), [])
        XCTAssertEqual(WordBreakCheck.brokenWords(["example.com/", "t/42"]), [])
        XCTAssertEqual(WordBreakCheck.brokenWords(["誤り訂", "正の並び"]), [])
        XCTAssertEqual(WordBreakCheck.brokenWords(["が", "❤️abc"]), [])
        XCTAssertEqual(WordBreakCheck.brokenWords([]), [])
        XCTAssertEqual(WordBreakCheck.brokenWords(["high"]), [])
    }

    func testUnbreakableLabels() {
        XCTAssertTrue(WordBreakCheck.isUnbreakable("bottomEnd"))
        XCTAssertTrue(WordBreakCheck.isUnbreakable("15%OFF"))
        XCTAssertTrue(WordBreakCheck.isUnbreakable("¥480"))
        XCTAssertFalse(WordBreakCheck.isUnbreakable("low medium"))
        XCTAssertFalse(WordBreakCheck.isUnbreakable("会員GOLD"))
        XCTAssertFalse(WordBreakCheck.isUnbreakable("¥"))
        XCTAssertFalse(WordBreakCheck.isUnbreakable("A"))
        XCTAssertFalse(WordBreakCheck.isUnbreakable(""))
    }

    /// 1 行に収まった文字は通し、同じ幅で 2 行の高さなら崩れとする（字の大きさ 17 の system の書体で測った大きさ）。
    func testSizeOnlyJudgement() {
        let font = UIFont.systemFont(ofSize: 17)
        let width = ("bottomEnd" as NSString).size(withAttributes: [.font: font]).width
        XCTAssertFalse(WordBreakCheck.isBroken(label: "bottomEnd", frame: CGRect(x: 0, y: 0, width: width, height: font.lineHeight)))
        // 少し違う書体（幅が 1.2 倍）でも 1 行なら通す。
        XCTAssertFalse(WordBreakCheck.isBroken(label: "bottomEnd", frame: CGRect(x: 0, y: 0, width: width * 1.2, height: font.lineHeight)))
        XCTAssertTrue(WordBreakCheck.isBroken(label: "bottomEnd", frame: CGRect(x: 0, y: 0, width: width * 0.8, height: font.lineHeight * 2)))
        XCTAssertFalse(WordBreakCheck.isBroken(label: "low medium", frame: CGRect(x: 0, y: 0, width: width * 0.5, height: font.lineHeight * 2)))
        XCTAssertFalse(WordBreakCheck.isBroken(label: "bottomEnd", frame: .zero))
    }
}
