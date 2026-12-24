import SduiNative
import SwiftUI
import UIKit
import XCTest

/// `textField` の文字も `text` と同じ書体・斜体・文字の間隔・線で描く（仕様 12 節）。1 行の欄と複数行の欄の両方。
/// Android は `SduiInputFontTest` が同じ形で見る。
@MainActor
final class TextFieldFontTests: XCTestCase {
    func testTheFieldUsesTheFontOfTheStyle() throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"v": "東京 Tokyo"}, "body": {"type": "column", "children": [
          \(field("plain", "")),
          \(field("mono", #""fontFamily": "monospace", "fontWeight": 700, "italic": true, "letterSpacing": 3"#)),
          \(field("monoAgain", #""fontFamily": "monospace", "fontWeight": 700, "italic": true, "letterSpacing": 3"#)),
          \(field("serif", #""fontFamily": "serif", "textDecoration": "underline""#)),
          \(field("custom", #""fontFamily": "@font/brand", "fontWeight": 700"#)),
          \(field("customAgain", #""fontFamily": "@font/brand", "fontWeight": 700"#)),
          \(field("light", #""fontWeight": 300"#)),
          \(field("lightItalic", #""fontWeight": 300, "italic": true"#)),
          \(field("black", #""fontWeight": 900"#)),
          \(field("blackItalic", #""fontWeight": 900, "italic": true"#)),
          \(field("unknown", #""fontFamily": "@font/none""#)),
          \(field("lines", #""fontFamily": "@font/brand", "italic": true, "letterSpacing": 3, "maxRows": 3"#))
        ]}}
        """.utf8))
        try render(view: SduiView(document: document).sduiFonts(["brand": "Georgia"]).dynamicTypeSize(.large)) { window in
            let plain = try line("plain", in: window)
            let system = try XCTUnwrap(plain.font).familyName
            XCTAssertNil(plain.defaultTextAttributes[.underlineStyle])

            let mono = try line("mono", in: window)
            let traits = try XCTUnwrap(mono.font).fontDescriptor.symbolicTraits
            XCTAssertTrue(traits.contains([.traitMonoSpace, .traitItalic, .traitBold]), "等幅・斜体・太字になっていない: \(traits)")
            XCTAssertEqual(mono.defaultTextAttributes[.kern] as? Double, 3)
            // 同じ指定から作った書体は等しい（等しくないと、描き直すたびに入れ直して変換中の文字を確定させる）。
            XCTAssertEqual(mono.font, try line("monoAgain", in: window).font)

            let serif = try line("serif", in: window)
            XCTAssertNotEqual(serif.font?.familyName, system)
            XCTAssertEqual(serif.defaultTextAttributes[.underlineStyle] as? Int, NSUnderlineStyle.single.rawValue)

            let custom = try XCTUnwrap(try line("custom", in: window).font)
            XCTAssertEqual(custom.familyName, "Georgia")
            XCTAssertTrue(custom.fontDescriptor.symbolicTraits.contains(.traitBold))
            XCTAssertEqual(custom, try line("customAgain", in: window).font)
            // 斜体にしても太さは変わらない。
            for name in ["light", "black"] {
                let upright = try weight(of: line(name, in: window).font)
                XCTAssertEqual(try weight(of: line("\(name)Italic", in: window).font), upright, accuracy: 0.05, name)
            }
            XCTAssertEqual(try line("unknown", in: window).font?.familyName, system, "登録の無い名前は標準の書体")

            let lines = try XCTUnwrap(find(in: window) { ($0 as? UITextView)?.accessibilityLabel == "lines" } as? UITextView)
            let attributes = lines.textStorage.attributes(at: 0, effectiveRange: nil)
            // 先頭の「東」は Georgia に無く、代わりの書体になる。欧文の「T」で見る。
            let latin = lines.textStorage.attributes(at: 3, effectiveRange: nil)[.font] as? UIFont
            XCTAssertEqual(latin?.familyName, "Georgia")
            XCTAssertEqual(latin?.fontDescriptor.symbolicTraits.contains(.traitItalic), true)
            XCTAssertEqual(attributes[.kern] as? Double, 3)
        }
    }

    private func weight(of font: UIFont?) throws -> Double {
        let traits = try XCTUnwrap(font).fontDescriptor.object(forKey: .traits) as? [UIFontDescriptor.TraitKey: Any]
        return try XCTUnwrap(traits?[.weight] as? Double)
    }

    private func field(_ name: String, _ style: String) -> String {
        #"{"type": "textField", "props": {"bind": "v", "placeholder": "\#(name)"\#(style.isEmpty ? "" : ", " + style)}}"#
    }

    private func line(_ placeholder: String, in window: UIWindow) throws -> UITextField {
        let found = find(in: window) { ($0 as? UITextField)?.placeholder == placeholder } as? UITextField
        return try XCTUnwrap(found, "置き字「\(placeholder)」の入力欄が出ない")
    }

    /// 出るまで待って探す（10 秒まで）。
    private func find(in window: UIWindow, where match: (UIView) -> Bool) -> UIView? {
        let end = Date().addingTimeInterval(10)
        while true {
            if let hit = Self.first(in: window, where: match) { return hit }
            if Date() >= end { return nil }
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
    }

    private static func first(in view: UIView, where match: (UIView) -> Bool) -> UIView? {
        if match(view) { return view }
        for child in view.subviews {
            if let hit = first(in: child, where: match) { return hit }
        }
        return nil
    }

    private func render(view: some View, read: (UIWindow) throws -> Void) throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        try read(window)
    }
}
