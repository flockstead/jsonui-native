import CoreGraphics
import XCTest

/// ``LayoutCheck`` の規則（Android の `LayoutCheckTest` と同じ場面）。
final class LayoutCheckTests: XCTestCase {
    private let root = LayoutCheck.Box(location: "body", type: "column", bounds: CGRect(x: 0, y: 0, width: 360, height: 800))

    private func box(_ location: String, _ type: String, _ rect: CGRect, keys: [String] = [], maxLines: Int? = nil, text: String? = nil, truncated: Bool? = nil, wrapped: Bool? = nil) -> LayoutCheck.Box {
        LayoutCheck.Box(location: location, itemKeys: keys, type: type, bounds: rect, maxLines: maxLines, text: text, truncated: truncated, wrapped: wrapped)
    }

    func testOverlappingTextsAreReported() {
        let a = box("body.children.0", "text", CGRect(x: 10, y: 10, width: 100, height: 20))
        let b = box("body.children.1", "text", CGRect(x: 50, y: 15, width: 100, height: 20))
        XCTAssertEqual(LayoutCheck.check([root, a, b]), ["重なり: text(body.children.0) と text(body.children.1)"])
        // 辺が触れるだけ（ゆらぎの中）は重なりではない。
        let touching = box("body.children.1", "text", CGRect(x: 109.5, y: 10, width: 100, height: 20))
        XCTAssertEqual(LayoutCheck.check([root, a, touching]), [])
    }

    func testOverlapsOutsideTheViewportAreIgnored() {
        // Lazy の並びが先に作った画面の外の項目は、置き直されないまま古い枠が残る。
        let a = box("body.children.0", "text", CGRect(x: 10, y: 900, width: 100, height: 20))
        let b = box("body.children.1", "text", CGRect(x: 50, y: 905, width: 100, height: 20))
        let tall = LayoutCheck.Box(location: "body", type: "column", bounds: CGRect(x: 0, y: 0, width: 360, height: 1000))
        XCTAssertEqual(LayoutCheck.check([tall, a, b], viewport: CGRect(x: 0, y: 0, width: 360, height: 800)), [])
        XCTAssertEqual(LayoutCheck.check([tall, a, b]).count, 1)
    }

    func testLayeredContainersAreSeparate() {
        let deck = box("body.children.0", "swipeCards", CGRect(x: 0, y: 0, width: 360, height: 400))
        let c1 = box("body.children.0.children.0", "text", CGRect(x: 10, y: 10, width: 100, height: 20), keys: ["a"])
        let c2 = box("body.children.0.children.0", "text", CGRect(x: 10, y: 10, width: 100, height: 20), keys: ["b"])
        XCTAssertEqual(LayoutCheck.check([root, deck, c1, c2]), [])
        let stack = box("body.children.0", "stack", CGRect(x: 0, y: 0, width: 360, height: 400))
        XCTAssertEqual(LayoutCheck.check([root, stack, c1, c2]).filter { $0.hasPrefix("重なり") }.count, 1)
    }

    func testItemsOfALazyListAreNotComparedWithEachOther() {
        // 見える所に来ていない項目は古い枠が残るので、同じ list の別の項目どうしは見ない（同じ項目の中は見る）。
        let list = box("body.children.0", "list", CGRect(x: 0, y: 0, width: 360, height: 60))
        let a = box("body.children.0.template", "text", CGRect(x: 0, y: 10, width: 150, height: 40), keys: ["a"])
        let b = box("body.children.0.template", "text", CGRect(x: 120, y: 10, width: 150, height: 40), keys: ["b"])
        XCTAssertEqual(LayoutCheck.check([root, list, a, b]), [])
        let inside = box("body.children.0.template.children.1", "text", CGRect(x: 100, y: 10, width: 100, height: 40), keys: ["a"])
        let label = box("body.children.0.template.children.0", "text", CGRect(x: 0, y: 10, width: 150, height: 40), keys: ["a"])
        XCTAssertEqual(LayoutCheck.check([root, list, label, inside]).count, 1)
        let stack = box("body.children.0", "stack", CGRect(x: 0, y: 0, width: 360, height: 60))
        XCTAssertEqual(LayoutCheck.check([root, stack, a, b]).count, 1)
    }

    func testChildrenOfAScrollAreNotComparedWithEachOther() {
        // iOS の scroll は子を LazyVStack で描き、見える所に来ていない子の古い枠が残るので、別の子どうしは見ない（同じ子の中は見る）。
        let scroll = box("body.children.0", "scroll", CGRect(x: 0, y: 0, width: 360, height: 800))
        let row = box("body.children.0.children.2.children.3.children.0", "text", CGRect(x: 16, y: 700, width: 200, height: 40))
        let heading = box("body.children.0.children.4.children.0", "text", CGRect(x: 16, y: 690, width: 200, height: 40))
        XCTAssertEqual(LayoutCheck.check([root, scroll, row, heading]), [])
        let sibling = box("body.children.0.children.2.children.3.children.1", "text", CGRect(x: 100, y: 700, width: 200, height: 40))
        XCTAssertEqual(LayoutCheck.check([root, scroll, row, sibling]).count, 1)
        // 子の番号の頭が同じでも（children.1 と children.12）別の子。
        let twelfth = box("body.children.0.children.12", "text", CGRect(x: 16, y: 700, width: 200, height: 40))
        let first = box("body.children.0.children.1", "text", CGRect(x: 16, y: 700, width: 200, height: 40))
        XCTAssertEqual(LayoutCheck.check([root, scroll, first, twelfth]), [])
        let column = box("body.children.0", "column", CGRect(x: 0, y: 0, width: 360, height: 800))
        XCTAssertEqual(LayoutCheck.check([root, column, row, heading]).count, 1)
    }

    func testAPanelOverThePageIsNotAnOverlap() {
        let page = box("body.children.0", "text", CGRect(x: 10, y: 10, width: 300, height: 20))
        let panel = box("body.children.1", "panel", CGRect(x: 0, y: 400, width: 360, height: 400))
        let inside = box("body.children.1.children.0", "text", CGRect(x: 10, y: 10, width: 300, height: 20))
        XCTAssertEqual(LayoutCheck.check([root, page, panel, inside]), [])
    }

    func testScrollingContentUnderAFloatingButtonIsNotAnOverlap() {
        let scroll = box("body.children.0", "scroll", CGRect(x: 0, y: 0, width: 360, height: 800))
        let content = box("body.children.0.children.0", "text", CGRect(x: 10, y: 700, width: 300, height: 20))
        let floating = box("body.children.1", "text", CGRect(x: 10, y: 700, width: 300, height: 20))
        XCTAssertEqual(LayoutCheck.check([root, scroll, content, floating]), [])
    }

    func testChildOutsideItsParentIsReportedExceptInsideScrolling() {
        let row = box("body.children.0", "row", CGRect(x: 0, y: 0, width: 360, height: 40))
        let below = box("body.children.0.children.0", "text", CGRect(x: 0, y: 30, width: 100, height: 20))
        XCTAssertEqual(LayoutCheck.check([root, row, below]), ["はみ出し: text(body.children.0.children.0) が親 row(body.children.0) の外へ 10pt"])
        XCTAssertEqual(LayoutCheck.check([root, box("body.children.0", "scroll", row.bounds), below]), [])
        // 場所の名前が前で一致するだけ（children.1 と children.10）は親子ではない。
        let other = box("body.children.1", "row", CGRect(x: 0, y: 0, width: 10, height: 10))
        let notChild = box("body.children.10", "text", CGRect(x: 100, y: 100, width: 10, height: 10))
        XCTAssertEqual(LayoutCheck.check([root, other, notChild]), [])
    }

    func testShortLabelWrappedToTheNextLineIsReported() {
        let claim = box("body.children.0", "text", CGRect(x: 300, y: 10, width: 40, height: 40), text: "受け取る", wrapped: true)
        XCTAssertEqual(LayoutCheck.check([root, claim]), ["割れ: 「受け取る」（text(body.children.0)、短い文字が幅を取られて次の行へ割れた）"])
        // 長い文・空白のある文・maxLines を書いた文字・折り返していない文字は見ない。
        let sentence = box("body.children.0", "text", CGRect(x: 0, y: 10, width: 100, height: 40), text: "はじめての方は最大", wrapped: true)
        let spaced = box("body.children.0", "text", CGRect(x: 0, y: 10, width: 40, height: 40), text: "15% OFF", wrapped: true)
        let limited = box("body.children.0", "text", CGRect(x: 0, y: 10, width: 40, height: 40), maxLines: 2, text: "受け取る", wrapped: true)
        let single = box("body.children.0", "text", CGRect(x: 0, y: 10, width: 80, height: 20), text: "受け取る", wrapped: false)
        for other in [sentence, spaced, limited, single] { XCTAssertEqual(LayoutCheck.check([root, other]), []) }
        // 書記素で数える（結合文字・絵文字も 1 文字）。
        XCTAssertTrue(LayoutCheck.isShortLabel("か\u{3099}❤️🍵"))
        XCTAssertFalse(LayoutCheck.isShortLabel(""))
        XCTAssertFalse(LayoutCheck.isShortLabel("１２３４５６７"))
    }

    func testTruncatedTextWithoutMaxLinesIsReported() {
        let text = box("body.children.0", "text", CGRect(x: 10, y: 10, width: 40, height: 20), text: "設定", truncated: true)
        XCTAssertEqual(LayoutCheck.check([root, text]), ["切れ(…): 「設定」（text(body.children.0)、maxLines を書いていない）"])
        XCTAssertEqual(LayoutCheck.check([root, box("body.children.0", "text", text.bounds, maxLines: 1, text: "設定", truncated: true)]), [])
        XCTAssertEqual(LayoutCheck.check([root, box("body.children.0", "text", text.bounds, text: "設定", truncated: false)]), [])
    }

    func testTruncatedTextInsidePickersIsReported() {
        let picker = box("body.children.0", "picker", CGRect(x: 10, y: 10, width: 60, height: 30), truncated: true)
        XCTAssertEqual(LayoutCheck.check([root, picker]), ["切れ(…): picker(body.children.0) の中の文字"])
        XCTAssertEqual(LayoutCheck.check([root, box("body.children.0", "picker", picker.bounds, truncated: false)]), [])
    }
}
