import CoreGraphics
import XCTest

/// ``AlignCheck`` の規則（Android の `AlignCheckTest` と同じ場面。長さは pt）。
final class AlignCheckTests: XCTestCase {
    private let root = AlignCheck.Node(location: "body", type: "column", bounds: CGRect(x: 0, y: 0, width: 360, height: 800))

    /// 固定の [size]pt の丸を (50, 50) に置き、中身の文字を [childTop] から高さ [childHeight] で横の真ん中に置く。
    private func mark(_ type: String, childTop: CGFloat, alignment: String? = "center", size: Double = 32, childHeight: CGFloat = 17) -> [AlignCheck.Node] {
        let side = CGFloat(size)
        let box = AlignCheck.Node(
            location: "body.children.0", type: type, bounds: CGRect(x: 50, y: 50, width: side, height: side), alignment: alignment, width: size, height: size
        )
        let text = AlignCheck.Node(location: "body.children.0.children.0", type: "text", bounds: CGRect(x: 50 + side / 2 - 5, y: childTop, width: 10, height: childHeight))
        return [root, box, text]
    }

    func testAMarkWhoseContentSitsAtTheTopIsReported() {
        // #707：column の alignment: center は横だけ。中身が上に寄る（ずれ 7.5pt）。
        let found = AlignCheck.check(mark("column", childTop: 50))
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("真ん中のずれ: column(body.children.0)") == true, "\(found)")
        // stack は縦横とも真ん中。
        XCTAssertEqual(AlignCheck.check(mark("stack", childTop: 57.5)), [])
    }

    func testSmallOffsetsAndOtherBoxesAreNotReported() {
        // 32pt の箱は 2pt と短い辺の 1 割の大きいほう＝3.2pt まで（箱の真ん中は 66、中身の真ん中は childTop + 8.5）。
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 60.5)), [])
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 61)).count, 1)
        // 20pt の箱は 2pt まで（箱の真ん中は 60、中身の真ん中は childTop + 5）。
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 53, size: 20, childHeight: 10)), [])
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 52.5, size: 20, childHeight: 10)).count, 1)
        // 真ん中に寄せると書いていない箱・大きい箱・中身の無い箱は見ない。
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 50, alignment: "start")), [])
        XCTAssertEqual(AlignCheck.check(mark("column", childTop: 50, size: 65)), [])
        XCTAssertEqual(AlignCheck.check(Array(mark("column", childTop: 50).prefix(2))), [])
    }

    private let row = AlignCheck.Node(location: "body.children.0", type: "row", bounds: CGRect(x: 0, y: 0, width: 360, height: 100))

    private func chip(_ index: Int, _ height: CGFloat, painted: Bool = true, sized: Bool = false, width: String? = "fill") -> AlignCheck.Node {
        AlignCheck.Node(
            location: "body.children.0.children.\(index)", type: "column", bounds: CGRect(x: CGFloat(index) * 100, y: 0, width: 90, height: height),
            widthSpec: width, sizedHeight: sized, painted: painted
        )
    }

    func testPaintedSiblingsOfDifferentHeightsInARowAreReported() {
        // #714：時間のチップのうち 1 つだけ背が高い。
        let found = AlignCheck.check([root, row, chip(0, 45), chip(1, 45), chip(2, 65)])
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("高さの不揃い: row(body.children.0) に並べた column 3 個の高さが 45〜65pt") == true, "\(found)")
        // 1.5pt までは丸めのゆらぎ。
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45), chip(1, 46.5)]), [])
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45), chip(1, 47)]).count, 1)
    }

    func testUnpaintedSizedOrDifferentSiblingsAreNotCompared() {
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45, painted: false), chip(1, 65, painted: false)]), [])
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45, sized: true), chip(1, 65, sized: true)]), [])
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45, width: "80.0"), chip(1, 65)]), [])
        // 中身の幅の子（吹き出しと時刻など、違う物を並べることが多い）は比べない。
        XCTAssertEqual(AlignCheck.check([root, row, chip(0, 45, width: nil), chip(1, 65, width: nil)]), [])
        // column の中に縦に積んだものは並べたものではない。
        var column = row
        column.type = "column"
        XCTAssertEqual(AlignCheck.check([root, column, chip(0, 45), chip(1, 65)]), [])
    }

    func testGridItemsInTheSameLineAreCompared() {
        let grid = AlignCheck.Node(location: "body.children.0", type: "grid", bounds: CGRect(x: 0, y: 0, width: 360, height: 800))
        func card(_ key: String, _ x: CGFloat, _ y: CGFloat, _ height: CGFloat) -> AlignCheck.Node {
            AlignCheck.Node(location: "body.children.0.template", itemKeys: [key], type: "column", bounds: CGRect(x: x, y: y, width: 170, height: height), painted: true)
        }
        XCTAssertEqual(AlignCheck.check([root, grid, card("a", 0, 0, 200), card("b", 180, 0, 220)]).count, 1)
        // 別の行の項目どうし・窓の外の項目は比べない。
        XCTAssertEqual(AlignCheck.check([root, grid, card("a", 0, 0, 200), card("b", 0, 210, 220)]), [])
        XCTAssertEqual(
            AlignCheck.check([root, grid, card("a", 0, 0, 200), card("b", 180, 0, 220)], viewport: CGRect(x: 0, y: 0, width: 175, height: 800)), []
        )
    }

    /// 押し縮められたアイコン（#1199）。1pt までの不足は許す。
    func testSqueezedIconIsReported() {
        func icon(_ width: CGFloat, _ height: CGFloat = 20, size: Double? = 20) -> AlignCheck.Node {
            AlignCheck.Node(location: "body.children.1", type: "icon", bounds: CGRect(x: 10, y: 10, width: width, height: height), iconSize: size)
        }
        let found = AlignCheck.check([root, icon(6)])
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("押し縮められたアイコン: icon(body.children.1) の枠が 6.0x20.0pt") == true, "\(found)")
        XCTAssertEqual(AlignCheck.check([root, icon(20)]), [])
        XCTAssertEqual(AlignCheck.check([root, icon(19)]), [])
        XCTAssertEqual(AlignCheck.check([root, icon(18.5)]).count, 1)
        // padding を足した大きい枠・size を書いていない・窓の外のものは見ない
        XCTAssertEqual(AlignCheck.check([root, icon(34, 34)]), [])
        XCTAssertEqual(AlignCheck.check([root, icon(6, size: nil)]), [])
        XCTAssertEqual(AlignCheck.check([root, icon(6)], viewport: CGRect(x: 100, y: 100, width: 10, height: 10)), [])
    }
}
