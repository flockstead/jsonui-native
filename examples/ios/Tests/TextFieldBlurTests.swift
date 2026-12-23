import JsonUI
import SwiftUI
import UIKit
import XCTest

/// `textField` からフォーカスが外れたら `onBlur` を実行する（仕様 13.1 節。#1427）。ほかの欄へ移ったとき、確定キーで外したとき
/// （`onSubmit` の後）、`onSubmit` の `focus` で次の欄へ移ったとき（移った後に前の欄の `onBlur`）。Android は `JsonUIFocusTest` が同じ形で見る。
@MainActor
final class TextFieldBlurTests: XCTestCase {
    func testLosingTheFocusRunsOnBlurAfterOnSubmit() throws {
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "state": {"a": "", "b": ""},
         "body": {"type": "column", "children": [
           {"type": "textField", "props": {"bind": "a", "placeholder": "一つ目", "submitLabel": "next"},
            "onSubmit": [{"type": "track", "name": "submitA"}, {"type": "focus", "id": "second"}],
            "onBlur": {"type": "track", "name": "blurA"}},
           {"type": "textField", "id": "second", "props": {"bind": "b", "placeholder": "二つ目"},
            "onSubmit": {"type": "track", "name": "submitB"},
            "onBlur": {"type": "track", "name": "blurB"}}
         ]}}
        """.utf8))
        let recorder = BlurRecorder()
        try render(view: JsonUIView(document: document).jsonUIActionHandler(recorder)) { window in
            let first = try field("一つ目", in: window)
            let second = try field("二つ目", in: window)
            XCTAssertTrue(first.becomeFirstResponder(), "一つ目の欄にフォーカスが移らない")
            Self.wait(seconds: 0.2)
            XCTAssertEqual(recorder.names, [], "フォーカスを得ただけで onBlur が走った")

            // ほかの欄へ移る。
            XCTAssertTrue(second.becomeFirstResponder(), "二つ目の欄にフォーカスが移らない")
            Self.waitUntil(seconds: 3) { recorder.names.count >= 1 }
            XCTAssertEqual(recorder.names, ["blurA"])

            // 確定キー（キーボードの確定キーと同じ入り口）。onSubmit の focus で一つ目から二つ目へ移る。
            XCTAssertTrue(first.becomeFirstResponder(), "一つ目の欄にフォーカスが戻らない")
            Self.waitUntil(seconds: 3) { recorder.names.count >= 2 }
            _ = first.delegate?.textFieldShouldReturn?(first)
            Self.waitUntil(seconds: 3) { recorder.names.count >= 4 && second.isFirstResponder }
            XCTAssertEqual(recorder.names, ["blurA", "blurB", "submitA", "blurA"])
            XCTAssertTrue(second.isFirstResponder, "onSubmit の focus で二つ目へ移らない")

            // 確定キーでキーボードを下げる（focus の無い onSubmit）。onSubmit の後に onBlur。
            _ = second.delegate?.textFieldShouldReturn?(second)
            Self.waitUntil(seconds: 3) { recorder.names.count >= 6 }
            XCTAssertEqual(recorder.names, ["blurA", "blurB", "submitA", "blurA", "submitB", "blurB"])
        }
    }

    private func field(_ placeholder: String, in window: UIWindow) throws -> UITextField {
        var found: UITextField?
        Self.waitUntil(seconds: 10) {
            found = Self.first(in: window) { ($0 as? UITextField)?.placeholder == placeholder } as? UITextField
            return found != nil
        }
        return try XCTUnwrap(found, "置き字「\(placeholder)」の入力欄が出ない")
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
            window.endEditing(true)
            window.isHidden = true
            window.rootViewController = nil
        }
        try read(window)
    }

    private static func waitUntil(seconds: TimeInterval, _ condition: () -> Bool) {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition(), Date() < deadline {
            wait(seconds: 0.05)
        }
    }

    private static func wait(seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }
}

/// `track` の名前を届いた順に残す。
@MainActor
private final class BlurRecorder: JsonUIActionHandler {
    private(set) var names: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}
