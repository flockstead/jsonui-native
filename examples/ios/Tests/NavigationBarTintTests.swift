import JsonUI
import JsonUICore
import SwiftUI
import UIKit
import XCTest

/// 骨格の `navigationBar` の `tint`（バーのボタンの色）と `title`（題の文字の色。仕様 18 節、#1621）。`tint` はバーのボタンにだけ
/// 掛かり、画面の中のボタン・下のタブのバーには移らない。Compose の同じ確かめは `JsonUIAppBarContentTest`。
@MainActor
final class NavigationBarTintTests: XCTestCase {
    private static let app = """
    {"version": 1, "navigationBar": {"background": "#FFFFFF", "tint": "#FF0000", "title": "#0000FF"},
     "tabs": [{"id": "home", "label": "ホーム", "icon": "house", "route": "home"}]}
    """

    private static let screen = """
    {"version": 1,
     "navigation": {"title": "■■■■", "actions": [{"id": "fav", "label": "お気に入り", "icon": "heart.fill", "onTap": []}]},
     "body": {"type": "column", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF", "padding": {"top": 120}}, "children": [
       {"type": "button", "props": {"title": "■■■■ 押す"}, "onTap": []}
     ]}}
    """

    /// バー（上 14%）に tint の赤と題の青があり、その下（画面の中身と下のタブのバー）には赤が無い。
    func testTintColorsOnlyTheBarButtonsAndTitleColorsTheTitle() throws {
        let pixels = try draw()
        let barBottom = pixels.height * 14 / 100
        let restTop = pixels.height * 20 / 100
        let bar = count(pixels, rows: 0..<barBottom)
        let rest = count(pixels, rows: restTop..<pixels.height)
        XCTAssertGreaterThan(bar.red, 20, "バーのボタンが tint の赤でない")
        XCTAssertGreaterThan(bar.blue, 20, "題が title の青でない")
        XCTAssertEqual(rest.red, 0, "tint の赤が画面の中身か下のタブのバーに移った")
        XCTAssertGreaterThan(rest.colored, 20, "画面の中のボタンが描かれていない")
    }

    private func draw() throws -> ScreenshotFile.Pixels {
        let app = try JsonUIAppDocument.parse(Data(Self.app.utf8))
        let document = try JsonUIDocument.parse(Data(Self.screen.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .light
        window.rootViewController = UIHostingController(rootView: JsonUITabHost(app: app) { _, _ in JsonUIView(document: document) })
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        RunLoop.main.run(until: Date().addingTimeInterval(1))
        guard let pixels = ScreenshotFile.pixels(ScreenshotFile.capture(window)) else {
            throw XCTSkip("窓を絵にできない")
        }
        return pixels
    }

    /// 行の範囲の、純な赤（#FF0000）・純な青（#0000FF）と、白でも灰でもない色の画素の数。
    private func count(_ pixels: ScreenshotFile.Pixels, rows: Range<Int>) -> (red: Int, blue: Int, colored: Int) {
        var red = 0
        var blue = 0
        var colored = 0
        for y in rows {
            for x in 0..<pixels.width {
                let i = (y * pixels.width + x) * 4
                let r = Int(pixels.bytes[i]), g = Int(pixels.bytes[i + 1]), b = Int(pixels.bytes[i + 2])
                if r >= 240, g <= 20, b <= 20 { red += 1 }
                if b >= 240, r <= 20, g <= 20 { blue += 1 }
                if max(r, g, b) - min(r, g, b) > 60 { colored += 1 }
            }
        }
        return (red, blue, colored)
    }
}
