import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 上のバーを隠した画面（`bar: hidden`）の縦の `scroll` は、`barStyle` によらず安全領域の上の線で中身を切る（仕様 1.4 節、#370）。
/// 窓に描いて末尾までスクロールし、状態バーの帯にスクロールの中身（赤）が映らず、ルートの背景（黒）のままかを画素で見る。
/// Android は Compose のスクロールが自分の枠で切るので、同じ JSON で帯は黒のまま（見本のランディングページ `sale-lp` の形）。
@MainActor
final class StatusBandScrollTests: XCTestCase {
    /// 透かす指定の画面（見本のランディングページの形）。前は `ScrollView` が状態バーの裏まで中身を通していた。
    func testTransparentHiddenBarClipsScroll() throws {
        XCTAssertEqual(try bandColor(barStyle: "transparent", scrollIgnoresTop: false), .black)
    }

    func testScrollEdgeHiddenBarClipsScroll() throws {
        XCTAssertEqual(try bandColor(barStyle: "scrollEdge", scrollIgnoresTop: false), .black)
    }

    /// 透かさない画面（#370 で前からそろえていた形）。
    func testStandardHiddenBarClipsScroll() throws {
        XCTAssertEqual(try bandColor(barStyle: nil, scrollIgnoresTop: false), .black)
    }

    /// `ignoresSafeArea: top` を書いたスクロールは、今までどおり状態バーの裏まで中身を通す（この検査が帯の中身を見分けられる証にもなる）。
    func testIgnoresSafeAreaTopStillPassesUnderStatusBar() throws {
        XCTAssertEqual(try bandColor(barStyle: "transparent", scrollIgnoresTop: true), .red)
    }

    private enum Band: Equatable { case black, red, other(String) }

    /// 画面を描いて末尾までスクロールし、状態バーの帯の真ん中の画素の色を返す。
    private func bandColor(barStyle: String?, scrollIgnoresTop: Bool) throws -> Band {
        let style = barStyle.map { #", "barStyle": "\#($0)""# } ?? ""
        let ignores = scrollIgnoresTop ? #", "ignoresSafeArea": "top""# : ""
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "navigation": {"title": "帯", "bar": "hidden"\(style)},
         "body": {"type": "stack", "props": {"width": "fill", "height": "fill", "alignment": "top", "background": "#000000", "backgroundIgnoresSafeArea": "top"},
          "children": [
            {"type": "scroll", "id": "s", "props": {"width": "fill", "height": "fill"\(ignores)}, "children": [
              {"type": "column", "props": {"width": "fill", "height": 200, "background": "#00FF00"},
               "onAppear": {"type": "scrollTo", "target": "s", "to": "bottom", "animated": false}},
              {"type": "column", "props": {"width": "fill", "height": 3000, "background": "#FF0000"}}
            ]}
          ]}}
        """.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: NavigationStack { SduiView(document: document) })
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // 末尾まで動いたことを待つ（動かないまま帯を読むと、止まった中身は安全領域の線から置かれるので、切らない実装でも黒になる）。
        let deadline = Date().addingTimeInterval(5)
        while (Self.scrollView(in: window)?.contentOffset.y ?? 0) < 1000, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        let moved = try XCTUnwrap(Self.scrollView(in: window), "縦のスクロールが無い").contentOffset.y
        XCTAssertGreaterThan(moved, 1000, "末尾まで動かない")
        let top = window.safeAreaInsets.top
        guard top > 0 else { throw XCTSkip("状態バーの帯の無い窓") }
        let pixels = try XCTUnwrap(ScreenshotFile.pixels(ScreenshotFile.capture(window)))
        // 帯のすぐ下は、末尾まで動いた中身（赤）。動いたことを絵の上でも確かめる。
        XCTAssertEqual(Self.color(pixels, y: top + 8), .red, "帯の下が末尾の中身でない")
        // 帯の真ん中の高さ（状態バーの文字は OS が描くので絵に入らない）。
        return Self.color(pixels, y: top / 2)
    }

    /// 絵の、左から 1/4・高さ [y]（pt）の画素の色。
    private static func color(_ pixels: ScreenshotFile.Pixels, y: CGFloat) -> Band {
        let x = pixels.width / 4
        let row = min(pixels.height - 1, Int(y * ScreenshotFile.scale))
        let offset = (row * pixels.width + x) * 4
        let (r, g, b) = (pixels.bytes[offset], pixels.bytes[offset + 1], pixels.bytes[offset + 2])
        if r < 16, g < 16, b < 16 { return .black }
        if r > 240, g < 16, b < 16 { return .red }
        return .other(String(format: "#%02X%02X%02X", r, g, b))
    }

    /// 窓の中の、縦に長い中身を持つスクロール（画面の `scroll`）。
    private static func scrollView(in window: UIWindow) -> UIScrollView? {
        var pending: [UIView] = [window]
        while let view = pending.popLast() {
            if let scroll = view as? UIScrollView, scroll.contentSize.height > 2000 { return scroll }
            pending.append(contentsOf: view.subviews)
        }
        return nil
    }
}
