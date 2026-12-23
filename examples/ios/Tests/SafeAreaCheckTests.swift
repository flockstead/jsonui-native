import XCTest

/// ``SafeAreaCheck`` の判定（純粋な関数）。窓は 400x800、安全な所は上 60・下 34 を除いた所。
final class SafeAreaCheckTests: XCTestCase {
    private let viewport = CGRect(x: 0, y: 0, width: 400, height: 800)
    private let safe = CGRect(x: 0, y: 60, width: 400, height: 706)

    private func node(_ rect: CGRect, tappable: Bool = true, scrolls: Bool = false, id: String? = "b") -> SafeAreaCheck.Node {
        SafeAreaCheck.Node(location: "body.children.0", type: "button", id: id, bounds: rect, tappable: tappable, scrolls: scrolls)
    }

    func testButtonUnderStatusBarIsReported() {
        let found = SafeAreaCheck.check([node(CGRect(x: 10, y: 12, width: 44, height: 44))], safe: safe, viewport: viewport)
        XCTAssertEqual(found, ["安全な所の外: button(#b) が状態バーの帯に 48pt 掛かる（帯は OS が上へ戻る操作に使い、押しにくい。ignoresSafeArea で中身ごと広げていないか）"])
    }

    func testButtonOverHomeBarIsReported() {
        let found = SafeAreaCheck.check([node(CGRect(x: 10, y: 740, width: 56, height: 56), id: nil)], safe: safe, viewport: viewport)
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found[0].hasPrefix("安全な所の外: button(body.children.0) がホームのバーの所に 30pt 掛かる"), "\(found)")
    }

    /// 縁の境界（``SafeAreaCheck/slack`` = 1。1pt の掛かりは通り、2pt で崩れ）。
    func testBoundary() {
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 0, y: 60, width: 44, height: 44))], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 0, y: 59, width: 44, height: 44))], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 0, y: 58, width: 44, height: 44))], safe: safe, viewport: viewport).count, 1)
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 0, y: 722, width: 44, height: 45))], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 0, y: 722, width: 44, height: 46))], safe: safe, viewport: viewport).count, 1)
    }

    /// 押せないもの・スクロールの中・窓の外・大きさの無い枠・上の縁を見ない画面（OS のバー）は見ない。
    func testIgnoredNodes() {
        let top = CGRect(x: 10, y: 0, width: 44, height: 44)
        XCTAssertEqual(SafeAreaCheck.check([node(top, tappable: false)], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(top, scrolls: true)], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 10, y: -100, width: 44, height: 44))], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(CGRect(x: 10, y: 0, width: 0, height: 44))], safe: safe, viewport: viewport), [])
        XCTAssertEqual(SafeAreaCheck.check([node(top)], safe: safe, viewport: viewport, checksTop: false), [])
    }

    func testTappableAndLookup() {
        let screen: NSDictionary = [
            "body": ["type": "column", "children": [
                ["type": "icon", "onTap": ["type": "back"]],
                ["type": "toggle"],
                ["type": "text"],
                ["type": "list", "template": ["type": "row", "onLongPress": ["type": "back"]]],
            ]],
        ]
        func tappable(_ location: String) -> Bool? { SafeAreaCheck.node(at: location, in: screen).map(SafeAreaCheck.tappable) }
        XCTAssertEqual(tappable("body.children.0"), true)
        XCTAssertEqual(tappable("body.children.1"), true)
        XCTAssertEqual(tappable("body.children.2"), false)
        XCTAssertEqual(tappable("body.children.3.template"), true)
        XCTAssertNil(tappable("body.children.9"))
        XCTAssertEqual(SafeAreaCheck.ancestors(of: "body.children.3.template"), ["body", "body.children", "body.children.3"])
        XCTAssertEqual(SafeAreaCheck.ancestors(of: "body"), [])
    }
}
