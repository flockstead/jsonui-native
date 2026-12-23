import JsonUI
import XCTest

/// 描画の記録の書き方と比べ方（``PaintRecord``。Android の `PaintRecordTest` と同じ）。
final class PaintRecordTests: XCTestCase {
    func testWritesOnlyWhatIsSet() {
        XCTAssertEqual(PaintRecord.style(JsonUIStyle()), "")
        var style = JsonUIStyle()
        style.padding = JsonUIEdgeInsets(top: 8, start: 12, bottom: 8, end: 16)
        style.background = JsonUIColor(red: 255, green: 0, blue: 0, alpha: 128)
        style.cornerRadius = 12
        style.border = JsonUIBorder(width: 1.5, color: JsonUIColor(red: 0, green: 0, blue: 0))
        XCTAssertEqual(PaintRecord.style(style), "pad=8,16,8,12 bg=#FF000080 r=12 border=1.5#000000")
        var text = JsonUITextStyle()
        text.fontSize = 15
        text.fontWeight = 700
        text.color = JsonUIColor(red: 0x11, green: 0x22, blue: 0x33)
        XCTAssertEqual(PaintRecord.textStyle(text), "font=15 weight=700 color=#112233")
        XCTAssertEqual(PaintRecord.num(1.0 / 3), "0.33")
    }

    func testPositionsAndSizesMayDifferByOne() {
        let line = "body.children.0 text @16,120 328x20 pad=8,8,8,8"
        XCTAssertTrue(PaintRecord.same(line, "body.children.0 text @17,119 329x21 pad=8,8,8,8"))
        // 2 違えば違う。
        XCTAssertFalse(PaintRecord.same(line, "body.children.0 text @18,120 328x20 pad=8,8,8,8"))
        // スタイルの値は文字どおり（余白の 1 の違いも落とす）。
        XCTAssertFalse(PaintRecord.same(line, "body.children.0 text @16,120 328x20 pad=8,8,8,9"))
        XCTAssertTrue(PaintRecord.same(line + " tl=#E5E4DF", line + " tl=#E4E1DB"))
        XCTAssertFalse(PaintRecord.same(line + " tl=#E5E4DF", line + " tl=#FFFFFF"))
        // 絵から読んだ色は 1 チャンネルあたり 3 までの違いを許す。
        XCTAssertTrue(PaintRecord.same(line + " fill=#102030", line + " fill=#132330"))
        XCTAssertFalse(PaintRecord.same(line + " fill=#102030", line + " fill=#142030"))
        XCTAssertFalse(PaintRecord.same(line + " fill=#102030", line + " tl=#102030"))
        XCTAssertEqual(PaintRecord.differences([line], [line, line]).count, 1)
        XCTAssertEqual(PaintRecord.differences([line], [line]), [])
    }

    /// 囲む list・grid の枠の外の項目は記録しない（SwiftUI が前もって作る項目の数が揺れるため。#1190）。かかる項目・項目の外は残す。
    func testItemsOutsideLazyContainerAreLeftOut() {
        let list = PaintRecord.Placed(location: "body.children.1", itemKeys: [], bounds: CGRect(x: 0, y: 333, width: 402, height: 401))
        func item(_ key: String, y: CGFloat, location: String = "body.children.1.template") -> PaintRecord.Placed {
            PaintRecord.Placed(location: location, itemKeys: [key], bounds: CGRect(x: 12, y: y, width: 378, height: 34))
        }
        XCTAssertTrue(PaintRecord.outsideLazyContainer(item("0", y: 252), [list]))
        // 上の端にちょうど接するだけ（重なりの高さ 0）も外
        XCTAssertTrue(PaintRecord.outsideLazyContainer(item("1", y: 299), [list]))
        // 1pt でもかかれば残す
        XCTAssertFalse(PaintRecord.outsideLazyContainer(item("2", y: 300), [list]))
        XCTAssertFalse(PaintRecord.outsideLazyContainer(item("10", y: 652), [list]))
        XCTAssertTrue(PaintRecord.outsideLazyContainer(item("12", y: 734), [list]))
        // 項目の外のノード・ほかの一覧の項目は見ない
        XCTAssertFalse(PaintRecord.outsideLazyContainer(PaintRecord.Placed(location: "body.children.0", itemKeys: [], bounds: .zero), [list]))
        XCTAssertFalse(PaintRecord.outsideLazyContainer(item("0", y: 0, location: "body.children.2.template"), [list]))
    }
}
