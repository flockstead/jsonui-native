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

    /// 表のセルは、行の高さまで伸びた要素でも、余白と 1 行の文字が入る幅なら通し、入らない幅なら崩れとする。
    func testTallCellsOfATableAreJudgedByTheirWidth() {
        let font = UIFont.systemFont(ofSize: 24)
        let width = ("180g" as NSString).size(withAttributes: [.font: font]).width + 24
        let table = WordBreakCheck.TableText(bounds: CGRect(x: 0, y: 0, width: 326, height: 400), fontSize: 24, padding: 24)
        func broken(_ width: CGFloat, table: WordBreakCheck.TableText?) -> Bool {
            WordBreakCheck.isBroken(label: "180g", frame: CGRect(x: 0, y: 0, width: width, height: font.lineHeight * 2.8), table: table)
        }
        XCTAssertTrue(broken(width, table: nil))
        XCTAssertFalse(broken(width, table: table))
        XCTAssertTrue(broken(width - 1, table: table))
    }
}
