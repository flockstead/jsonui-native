#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// 共有のレイアウトの表（`schema/samples/layout/frames.json`）。Compose 側（`JsonUILayoutTest`）と同じ表・同じ判定。
/// 枠に描き、`id` の付いたノードの外枠を `root` の左上からの座標で比べる。
@MainActor
final class JsonUILayoutTests: XCTestCase {
    func testFramesMatchTheSharedTable() throws {
        let layout = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("schema/samples/layout")
        let table = try JsonValue.parse(Data(contentsOf: layout.appendingPathComponent("frames.json")))
        let width = try XCTUnwrap(table["width"]?.numberValue)
        let height = try XCTUnwrap(table["height"]?.numberValue)
        // Lean の模型（formal/layout の Linear.lean）が期待値を決めた、残りを分け合う並びの表も同じ枠で描く。
        let model = try JsonValue.parse(Data(contentsOf: layout.appendingPathComponent("linear-model-random.json")))
        XCTAssertEqual(model["width"]?.numberValue, width)
        XCTAssertEqual(model["height"]?.numberValue, height)
        let cases = try XCTUnwrap(table["cases"]?.arrayValue) + (model["cases"]?.arrayValue ?? [])
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            let name = row["name"]?.stringValue ?? "?"
            let document = try JsonUIDocument.parse(try XCTUnwrap(row["document"], name))
            XCTAssertEqual(document.issues, [], name)
            let recorder = JsonUIFrameRecorder()
            // 行の `theme`（任意）はテーマとして渡し、`direction` が `rtl` なら右から左で描く。
            let theme = row["theme"].map { JsonUITheme.parse($0, report: nil) }
            let direction: LayoutDirection = row["direction"]?.stringValue == "rtl" ? .rightToLeft : .leftToRight
            let renderer = ImageRenderer(
                content: JsonUIView(document: document)
                    .jsonUIComponents(Self.components)
                    .environment(\.jsonUITheme, theme)
                    // 表の説明どおりの画像ローダー: 渡された枠より大きく広がろうとする絵（Compose 側の GREEDY_IMAGE と同じ）。
                    .jsonUIImageProvider { _ in AnyView(Color.red.frame(minWidth: 1000, minHeight: 1000)) }
                    .environment(\.jsonUIFrameRecorder, recorder)
                    .environment(\.layoutDirection, direction)
                    .frame(width: width, height: height)
            )
            renderer.scale = 1
            XCTAssertNotNil(renderer.cgImage, name)
            let root = try XCTUnwrap(recorder.frames["root"], "\(name): root was not drawn")
            for (id, expected) in row["frames"]?.objectValue ?? [:] {
                let numbers = (expected.arrayValue ?? []).compactMap(\.numberValue)
                guard numbers.count == 4, let frame = recorder.frames[id] else {
                    XCTFail("\(name): \(id) was not drawn")
                    continue
                }
                let actual = [frame.minX - root.minX, frame.minY - root.minY, frame.width, frame.height].map(Double.init)
                // 0.5pt までのずれは、丸めの違いとみなす。
                let close = zip(actual, numbers).allSatisfy { abs($0 - $1) <= 0.5 }
                XCTAssertTrue(close, "\(name): \(id) is \(actual), expected \(numbers)")
            }
            for id in row["absent"]?.arrayValue ?? [] {
                if let id = id.stringValue {
                    XCTAssertNil(recorder.frames[id], "\(name): \(id) should not be drawn")
                }
            }
        }
    }

    /// 右から左の画面では、`start` の column にはみ出す子は左へはみ出す（右端をそろえる。#73）。
    /// 並べるものを収める Layout（`JsonUIContainerFrame`）は leading を左に置いて書いており、SwiftUI が向きに合わせて反転することに頼る。
    /// 表には向きの列が無いので、Swift だけで確かめる。
    func testOverflowFollowsTheRightToLeftLayout() throws {
        let document = try JsonUIDocument.parse(#"""
            {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "stack", "id": "big", "props": {"width": 500, "height": 20}},
              {"type": "stack", "id": "small", "props": {"width": 50, "height": 20}}
            ]}}
            """#)
        let recorder = JsonUIFrameRecorder()
        let renderer = ImageRenderer(
            content: JsonUIView(document: document)
                .environment(\.jsonUIFrameRecorder, recorder)
                .environment(\.layoutDirection, .rightToLeft)
                .frame(width: 320, height: 480)
        )
        renderer.scale = 1
        XCTAssertNotNil(renderer.cgImage)
        let root = try XCTUnwrap(recorder.frames["root"])
        let big = try XCTUnwrap(recorder.frames["big"])
        let small = try XCTUnwrap(recorder.frames["small"])
        XCTAssertEqual(big.maxX - root.minX, 320, accuracy: 0.5)
        XCTAssertEqual(big.minX - root.minX, -180, accuracy: 0.5)
        XCTAssertEqual(small.maxX - root.minX, 320, accuracy: 0.5)
    }

    /// row の中の文字は、spacer・広がる入力より先に測り、入るなら 1 行のまま（Compose の Row が weight の無い子を先に測るのと同じ）。
    /// spacer は View に包まれていて HStack が Spacer と見分けられず、残りを子の数で割って提案すると、文字が折り返していた。
    /// 文字の幅はフォントで変わり、共有の表に入れられないので、同じ文字を row の外で測った高さと比べる。
    func testTextInARowIsMeasuredBeforeTheSpacer() throws {
        for (filler, label) in [(#"{"type": "spacer"}"#, "spacer"), (#"{"type": "picker", "props": {"placeholder": "店舗"}}"#, "picker")] {
            let document = try JsonUIDocument.parse("""
                {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill"}, "children": [
                  {"type": "text", "id": "alone", "props": {"text": "こもれび珈琲です", "fontSize": 28}},
                  {"type": "row", "props": {"width": "fill"}, "children": [
                    {"type": "text", "id": "inRow", "props": {"text": "こもれび珈琲です", "fontSize": 28}},
                    \(filler),
                    {"type": "stack", "props": {"width": 60, "height": 20}}
                  ]}
                ]}}
                """)
            let recorder = JsonUIFrameRecorder()
            let renderer = ImageRenderer(
                content: JsonUIView(document: document)
                    .environment(\.jsonUIFrameRecorder, recorder)
                    .frame(width: 320, height: 480)
            )
            renderer.scale = 1
            XCTAssertNotNil(renderer.cgImage)
            let alone = try XCTUnwrap(recorder.frames["alone"])
            let inRow = try XCTUnwrap(recorder.frames["inRow"])
            // 320 から 60 と間隔を引いても、1 行の幅（28pt で 8 文字 ≒ 224pt）は入る。
            XCTAssertLessThan(alone.width, 320 - 60 - 16, label)
            XCTAssertEqual(inRow.height, alone.height, accuracy: 0.5, label)
            XCTAssertEqual(inRow.width, alone.width, accuracy: 0.5, label)
        }
    }

    /// datePicker・picker の文字は、入りきらなくても 1 行のまま末尾を … で切る（仕様 13.1 節の大きさ）。
    /// 文字の見た目が `lineLimit(nil)` を内側から掛け、外側の 1 行の指定を打ち消して折り返していた。
    func testNarrowPickersKeepOneLine() throws {
        let document = try JsonUIDocument.parse(#"""
            {"version": 1, "state": {"day": "2026-11-23", "store": "park"}, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "datePicker", "id": "wideDay", "props": {"bind": "day"}},
              {"type": "datePicker", "id": "narrowDay", "props": {"bind": "day", "width": 70}},
              {"type": "picker", "id": "widePicker", "props": {"bind": "store", "options": [{"value": "park", "label": "公園通り店"}]}},
              {"type": "picker", "id": "narrowPicker", "props": {"bind": "store", "width": 60, "options": [{"value": "park", "label": "公園通り店"}]}}
            ]}}
            """#)
        let recorder = JsonUIFrameRecorder()
        let renderer = ImageRenderer(
            content: JsonUIView(document: document)
                .environment(\.jsonUIFrameRecorder, recorder)
                .frame(width: 320, height: 480)
        )
        renderer.scale = 1
        XCTAssertNotNil(renderer.cgImage)
        for (wide, narrow) in [("wideDay", "narrowDay"), ("widePicker", "narrowPicker")] {
            let wideFrame = try XCTUnwrap(recorder.frames[wide])
            let narrowFrame = try XCTUnwrap(recorder.frames[narrow])
            XCTAssertEqual(narrowFrame.height, wideFrame.height, accuracy: 0.5, narrow)
        }
    }

    /// 表の説明どおりのテスト用のコンポーネント（Compose 側の `JsonUILayoutTest` と同じ）。
    static let components: JsonUIComponents = {
        var components = JsonUIComponents()
        // props の w × h の枠に、1 つ目の子を左上に重ねる。
        components.register("testBox") { node in
            AnyView(ZStack(alignment: .topLeading) {
                Color.clear.frame(width: node.props.length("w") ?? 0, height: node.props.length("h") ?? 0)
                node.child(0)
            })
        }
        // 何も描かない。
        components.register("testEmpty") { _ in AnyView(EmptyView()) }
        // 組み込みが優先するので使われない。
        components.register("stack") { _ in AnyView(Color.clear.frame(width: 1, height: 1)) }
        return components
    }()
}
#endif
