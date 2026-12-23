import JsonUI
import SwiftUI
import UIKit
import XCTest

/// 縦の `scroll` の中の縦の `list`（自分ではスクロールしない）に `section` と `sectionHeader` を書いたときも、かたまりごとに
/// 見出しを行の前に描く（貼り付けない。仕様 14.1 節）。前は見出しを描かずに行だけを並べていた（Compose は描く）。
/// Compose の同じ確かめは `JsonUISectionInScrollTest`。
@MainActor
final class PlainSectionTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    func testSectionHeadersAreDrawnBeforeTheirRowsInsideAScroll() throws {
        let json = """
        {"version": 1,
         "state": {"rows": [{"id": "1", "day": "月曜", "name": "りんご"}, {"id": "2", "day": "月曜", "name": "みかん"},
                            {"id": "3", "day": "火曜", "name": "ぶどう"}]},
         "body": {"type": "scroll", "children": [
           {"type": "text", "props": {"text": "上の文"}},
           {"type": "list", "props": {"items": "${state.rows}", "key": "id", "section": "day"},
            "sectionHeader": {"type": "text", "props": {"text": "見出し ${item.day}"}},
            "template": {"type": "text", "props": {"text": "${item.name}"}}}
         ]}}
        """
        let labels = ["見出し 月曜", "りんご", "みかん", "見出し 火曜", "ぶどう"]
        let tops = try render(json, until: { window in labels.allSatisfy { Self.element(labeled: $0, in: window) != nil } }) { window in
            labels.map { label in Self.element(labeled: label, in: window)?.accessibilityFrame.minY }
        }
        let found = tops.compactMap { $0 }
        XCTAssertEqual(found.count, labels.count, "描かれていない要素がある（\(zip(labels, tops).map { "\($0): \(String(describing: $1))" })）")
        // 上から見出し・行の順に並ぶ。
        XCTAssertEqual(found, found.sorted(), "見出しと行の順が違う（\(zip(labels, found).map { "\($0): \($1)" })）")
    }

    /// [json] を新しい窓に描き、[ready] が真になるまで（5 秒まで）待ってから [read] で読む。
    private func render<T>(_ json: String, until ready: (UIWindow) -> Bool, read: (UIWindow) throws -> T) throws -> T {
        let document = try JsonUIDocument.parse(Data(json.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: JsonUIView(document: document))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        let deadline = Date().addingTimeInterval(5)
        while !ready(window), Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        return try read(window)
    }

    private static func element(labeled label: String, in root: NSObject) -> NSObject? {
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement, node.accessibilityLabel == label { return node }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
                continue
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                stack.append(contentsOf: (0 ..< count).compactMap { node.accessibilityElement(at: $0) as? NSObject })
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews)
            }
        }
        return nil
    }
}
